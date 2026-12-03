package main

// Servidor MCP: o Claude (Claude Code, Claude Desktop) lê e escreve no caderno.
//
// Com login, cada conexão usa um token criado em Ajustes; o token só abre o
// caderno de quem o criou. Sem login (uso local), o endpoint fica aberto, mas o
// servidor já só aceita escutar em 127.0.0.1 nesse modo.

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strings"
	"sync"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/adaptor"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const tokenSchema = `
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);`

type APIToken struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	CreatedAt  int64  `json:"createdAt"`
	LastUsedAt *int64 `json:"lastUsedAt"`
}

// tokenRoutes: criar, listar e revogar tokens da própria conta.
func (a *auth) tokenRoutes(r fiber.Router) {
	r.Get("/tokens", func(c *fiber.Ctx) error {
		owner, err := a.owner(c)
		if err != nil {
			return err
		}
		if !a.enabled() {
			return c.JSON([]APIToken{})
		}
		rows, err := a.db.Query(`SELECT id,name,created_at,last_used_at FROM api_tokens WHERE owner=? ORDER BY created_at DESC`, owner)
		if err != nil {
			return err
		}
		defer rows.Close()
		out := []APIToken{}
		for rows.Next() {
			var t APIToken
			if err := rows.Scan(&t.ID, &t.Name, &t.CreatedAt, &t.LastUsedAt); err != nil {
				return err
			}
			out = append(out, t)
		}
		return c.JSON(out)
	})
	r.Post("/tokens", func(c *fiber.Ctx) error {
		owner, err := a.owner(c)
		if err != nil {
			return err
		}
		if !a.enabled() {
			return fiber.NewError(fiber.StatusBadRequest, "sem login, o MCP local não precisa de token")
		}
		var in struct {
			Name string `json:"name"`
		}
		_ = c.BodyParser(&in)
		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = "Claude"
		}
		var n int
		if err := a.db.QueryRow(`SELECT COUNT(*) FROM api_tokens WHERE owner=?`, owner).Scan(&n); err != nil {
			return err
		}
		if n >= 10 {
			return fiber.NewError(fiber.StatusBadRequest, "limite de 10 tokens; revogue um antigo")
		}
		// prefixo reconhecível, para ninguém confundir com outra credencial
		token := "cad_" + newID() + newID()
		id := newID()
		if _, err := a.db.Exec(`INSERT INTO api_tokens (id,token_hash,owner,name,created_at) VALUES (?,?,?,?,?)`, id, hashToken(token), owner, name, a.now().UnixMilli()); err != nil {
			return err
		}
		// o token só aparece aqui; depois, apenas o hash fica guardado
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"id": id, "name": name, "token": token})
	})
	r.Delete("/tokens/:id", func(c *fiber.Ctx) error {
		owner, err := a.owner(c)
		if err != nil {
			return err
		}
		return affected(a.db.Exec(`DELETE FROM api_tokens WHERE id=? AND owner=?`, c.Params("id"), owner))(c)
	})
}

// tokenOwner devolve o caderno do token, ou erro.
func (a *auth) tokenOwner(c *fiber.Ctx) (string, error) {
	if !a.enabled() {
		return localOwner, nil
	}
	token := bearer(c)
	var id, owner string
	err := a.db.QueryRow(`SELECT id, owner FROM api_tokens WHERE token_hash=?`, hashToken(token)).Scan(&id, &owner)
	if err == sql.ErrNoRows || token == "" {
		return "", fiber.NewError(fiber.StatusUnauthorized, "token inválido; crie um em Ajustes → Conectar ao Claude")
	}
	if err != nil {
		return "", err
	}
	_, _ = a.db.Exec(`UPDATE api_tokens SET last_used_at=? WHERE id=?`, a.now().UnixMilli(), id)
	return owner, nil
}

type mcpCache struct {
	mu      sync.Mutex
	servers map[*server]*mcp.Server
}

func (m *mcpCache) get(s *server, publicURL string, tickets *uploadTickets) *mcp.Server {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.servers == nil {
		m.servers = map[*server]*mcp.Server{}
	}
	if srv := m.servers[s]; srv != nil {
		return srv
	}
	srv := newMCPServer(s, publicURL, tickets)
	m.servers[s] = srv
	return srv
}

func text(format string, args ...any) *mcp.CallToolResult {
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: fmt.Sprintf(format, args...)}}}
}

func failed(err error) *mcp.CallToolResult {
	r := text("%v", err)
	r.IsError = true
	return r
}

type (
	noInput struct{}
	queryIn struct {
		Query string `json:"query" jsonschema:"o que procurar; ignora acentos"`
	}
	pageIDIn struct {
		ID string `json:"id" jsonschema:"id da página"`
	}
	createIn struct {
		Title    string     `json:"title" jsonschema:"título da página"`
		ParentID string     `json:"parentId,omitempty" jsonschema:"id da página pai, para criar como subpágina"`
		Tags     []string   `json:"tags,omitempty" jsonschema:"tags sem #"`
		Blocks   []DocBlock `json:"blocks" jsonschema:"conteúdo, em ordem de leitura"`
	}
	imageIn struct {
		ID      string `json:"id" jsonschema:"id da página"`
		URL     string `json:"url,omitempty" jsonschema:"endereço público da imagem"`
		Data    string `json:"data,omitempty" jsonschema:"imagem em base64, só para imagens pequenas"`
		Caption string `json:"caption,omitempty" jsonschema:"legenda"`
		Width   string `json:"width,omitempty" jsonschema:"full (padrão) ou half"`
	}
	appendIn struct {
		ID     string     `json:"id" jsonschema:"id da página"`
		Blocks []DocBlock `json:"blocks" jsonschema:"blocos a acrescentar no fim"`
	}
)

func newMCPServer(s *server, publicURL string, tickets *uploadTickets) *mcp.Server {
	srv := mcp.NewServer(&mcp.Implementation{Name: "caderno", Title: "Caderno", Version: "0.5.0"}, &mcp.ServerOptions{
		Instructions: "Caderno de estudos do usuário. Leia antes de escrever: use buscar e ler_pagina para não duplicar conteúdo. Escreva em português do Brasil.",
	})
	link := func(id string) string { return strings.TrimRight(publicURL, "/") + "/p/" + id }

	mcp.AddTool(srv, &mcp.Tool{Name: "listar_paginas", Description: "Lista as páginas do caderno (id, título, página pai e área)."},
		func(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, any, error) {
			rows, err := s.db.QueryContext(ctx, `SELECT p.id, p.title, COALESCE(p.parent_id,''), COALESCE(t.name,'') FROM pages p LEFT JOIN topics t ON t.id = p.topic_id WHERE p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 500`)
			if err != nil {
				return failed(err), nil, nil
			}
			defer rows.Close()
			var sb strings.Builder
			for rows.Next() {
				var id, title, parent, area string
				if err := rows.Scan(&id, &title, &parent, &area); err != nil {
					return failed(err), nil, nil
				}
				fmt.Fprintf(&sb, "- %s (id %s", title, id)
				if parent != "" {
					fmt.Fprintf(&sb, ", dentro de %s", parent)
				}
				if area != "" {
					fmt.Fprintf(&sb, ", área %s", area)
				}
				sb.WriteString(")\n")
			}
			if sb.Len() == 0 {
				return text("O caderno está vazio."), nil, nil
			}
			return text("%s", sb.String()), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "buscar", Description: "Busca no texto das páginas, inclusive dentro dos desenhos."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in queryIn) (*mcp.CallToolResult, any, error) {
			q := ftsQuery(in.Query)
			if q == "" {
				return failed(fmt.Errorf("informe o que procurar")), nil, nil
			}
			rows, err := s.db.QueryContext(ctx, `SELECT p.id, p.title, snippet(pages_fts, 2, '«', '»', '…', 14)
				FROM pages_fts JOIN pages p ON p.id = pages_fts.page_id
				WHERE pages_fts MATCH ? AND p.deleted_at IS NULL ORDER BY bm25(pages_fts, 0, 8, 1, 4) LIMIT 15`, q)
			if err != nil {
				return failed(err), nil, nil
			}
			defer rows.Close()
			var sb strings.Builder
			for rows.Next() {
				var id, title, snip string
				if err := rows.Scan(&id, &title, &snip); err != nil {
					return failed(err), nil, nil
				}
				fmt.Fprintf(&sb, "- %s (id %s): %s\n", title, id, snip)
			}
			if sb.Len() == 0 {
				return text("Nada encontrado."), nil, nil
			}
			return text("%s", sb.String()), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "ler_pagina", Description: "Lê uma página como Markdown. Desenhos aparecem como a lista dos seus textos; animações, como o código e o roteiro dos passos; wireframes, como as telas, os componentes e os requisitos numerados."},
		func(_ context.Context, _ *mcp.CallToolRequest, in pageIDIn) (*mcp.CallToolResult, any, error) {
			md, err := s.pageMarkdown(in.ID)
			if err != nil {
				return failed(fmt.Errorf("página não encontrada")), nil, nil
			}
			return text("%s", md), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "criar_pagina", Description: "Cria uma página de documentação com texto, desenhos do Excalidraw, animações de algoritmos e arquitetura (2D ou 3D), wireframes de telas com requisitos e imagens.\n\n" + docFormatGuide + mcpImageGuide},
		func(ctx context.Context, _ *mcp.CallToolRequest, in createIn) (*mcp.CallToolResult, any, error) {
			if strings.TrimSpace(in.Title) == "" {
				return failed(fmt.Errorf("a página precisa de um título")), nil, nil
			}
			if err := s.resolveImages(ctx, in.Blocks); err != nil {
				return failed(err), nil, nil
			}
			id, err := s.createDocPage(in.Title, in.ParentID, in.Tags, in.Blocks)
			if err != nil {
				return failed(err), nil, nil
			}
			return text("Página criada: %s\nid: %s\nOs desenhos são montados quando a página é aberta pela primeira vez.", link(id), id), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "adicionar_a_pagina", Description: "Acrescenta texto, desenhos, animações, wireframes e imagens no fim de uma página existente. A versão anterior fica no histórico.\n\n" + docFormatGuide + mcpImageGuide},
		func(ctx context.Context, _ *mcp.CallToolRequest, in appendIn) (*mcp.CallToolResult, any, error) {
			if err := s.pageExists(in.ID); err != nil {
				return failed(err), nil, nil
			}
			if err := s.resolveImages(ctx, in.Blocks); err != nil {
				return failed(err), nil, nil
			}
			if err := s.appendDoc(in.ID, in.Blocks); err != nil {
				if isNotFound(err) {
					err = fmt.Errorf("página não encontrada")
				}
				return failed(err), nil, nil
			}
			return text("Conteúdo acrescentado em %s", link(in.ID)), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "adicionar_imagem", Description: "Coloca uma imagem (PNG, JPEG, GIF ou WebP, até 15 MB) no fim de uma página.\n\n" +
		"- Arquivo no seu computador (print, gráfico gerado): chame só com id (e caption/width se quiser), sem url nem data. A resposta traz um comando curl com um link de envio de uso único; execute-o trocando o caminho do arquivo. O envio já coloca a imagem na página.\n" +
		"- Imagem que já está na internet: informe url.\n" +
		"- data (base64) serve para programas que geram a chamada; não transcreva arquivos em base64 à mão."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in imageIn) (*mcp.CallToolResult, any, error) {
			if err := s.pageExists(in.ID); err != nil {
				return failed(err), nil, nil
			}
			block := DocBlock{Kind: "image", URL: in.URL, Data: in.Data, Caption: in.Caption, Width: in.Width}
			if in.URL == "" && in.Data == "" {
				if in.Width != "" && in.Width != "full" && in.Width != "half" {
					return failed(fmt.Errorf("width deve ser full ou half")), nil, nil
				}
				ticket, err := tickets.issue(uploadTicket{s: s, pageID: in.ID, caption: in.Caption, width: in.Width})
				if err != nil {
					return failed(err), nil, nil
				}
				endpoint := strings.TrimRight(publicURL, "/") + "/mcp/imagens/" + ticket
				return text("Envie o arquivo com o comando abaixo, trocando o caminho (o link vale %d minutos e um envio):\ncurl -sS -F 'file=@/caminho/da/imagem.png' '%s'", int(ticketTTL.Minutes()), endpoint), nil, nil
			}
			blocks := []DocBlock{block}
			if err := validateDoc(blocks); err != nil {
				return failed(err), nil, nil
			}
			if err := s.resolveImages(ctx, blocks); err != nil {
				return failed(err), nil, nil
			}
			if err := s.appendDoc(in.ID, blocks); err != nil {
				return failed(err), nil, nil
			}
			return text("Imagem colocada em %s", link(in.ID)), nil, nil
		})
	mcp.AddTool(srv, &mcp.Tool{Name: "substituir_pagina", Description: "Troca TODO o conteúdo de uma página existente por um documento novo (para refazer ou reorganizar). A versão anterior fica no histórico da página.\n\n" + docFormatGuide + mcpImageGuide},
		func(ctx context.Context, _ *mcp.CallToolRequest, in appendIn) (*mcp.CallToolResult, any, error) {
			if err := s.pageExists(in.ID); err != nil {
				return failed(err), nil, nil
			}
			if err := s.resolveImages(ctx, in.Blocks); err != nil {
				return failed(err), nil, nil
			}
			if err := s.replaceDoc(in.ID, in.Blocks); err != nil {
				return failed(err), nil, nil
			}
			return text("Conteúdo substituído em %s (a versão anterior está no histórico)", link(in.ID)), nil, nil
		})

	s.addOrganizeTools(srv)
	return srv
}

// mcpRoute atende /mcp no protocolo HTTP "streamable", sem sessão.
func mcpRoute(a *auth, books *notebooks, publicURL string, tickets *uploadTickets) fiber.Handler {
	cache := &mcpCache{}
	return func(c *fiber.Ctx) error {
		owner, err := a.tokenOwner(c)
		if err != nil {
			c.Set("WWW-Authenticate", `Bearer realm="caderno"`)
			return err
		}
		nb, err := books.get(owner, true)
		if err != nil {
			return err
		}
		srv := cache.get(nb.s, publicURL, tickets)
		h := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return srv }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true})
		return adaptor.HTTPHandler(h)(c)
	}
}
