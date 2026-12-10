package main

// Documentos escritos pelo Claude (MCP ou botão "Gerar com Claude").
//
// O Claude descreve o conteúdo em Markdown e os desenhos no formato de esqueleto
// do Excalidraw. O servidor só monta o layout; quem converte Markdown para o
// editor e esqueleto para elementos do Excalidraw é o próprio app, na primeira
// vez que a página abre (ver app/src/lib/materialize.ts). Até lá, a busca e a
// leitura usam o Markdown e os textos do esqueleto.

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"github.com/gofiber/fiber/v2"
)

// Guia de estilo usado no prompt do botão e nas descrições das ferramentas MCP.
const docFormatGuide = `Formato do documento:
- blocks: lista em ordem de leitura. Cada bloco é {"kind":"text","markdown":"..."}, {"kind":"drawing","elements":[...]}, {"kind":"animation","animation":{...}} ou {"kind":"wireframe","wireframe":{...}} (ver Animações e Wireframes, abaixo).
- width: "full" (padrão) ou "half". Dois blocos "half" seguidos ficam lado a lado: use para pôr um desenho ao lado do texto que ele explica.
- markdown: títulos (##, ###), listas, listas de tarefas (- [ ]), tabelas, citações, **negrito**, *itálico*, ==marca-texto==, ` + "`código`" + ` e blocos de código com linguagem (` + "```go" + `). Comece com um parágrafo curto de contexto; não repita o título da página.
- Matemática em LaTeX (KaTeX): $\log_2 n$ ou $x^{2}$ dentro do texto (sem espaço colado aos cifrões) e $$ em linhas próprias para a fórmula em destaque. Use fórmulas para potências, logaritmos, frações, somatórios e complexidade ($O(n \log n)$); para dinheiro escreva "R$ 10", com espaço.
- Links entre páginas: [[Título exato de outra página]] ou [[Título|texto do link]] viram links clicáveis (use listar_paginas para os títulos). Ligue as páginas: a página central de um assunto aponta para as subpáginas, e cada subpágina aponta para as vizinhas e para a central, para dar para navegar pela área.
- elements: esqueleto do Excalidraw. Formas: {"type":"rectangle"|"ellipse"|"diamond","id":"a","x":0,"y":0,"width":180,"height":70,"label":{"text":"Nome"}}. Texto solto: {"type":"text","x":0,"y":0,"text":"..."}. Setas ligadas às formas (a posição sai das formas; não precisa de x/y): {"type":"arrow","start":{"id":"a"},"end":{"id":"b"},"label":{"text":"chama"}}. Linhas: {"type":"line","x":0,"y":0,"points":[[0,0],[200,0]]}.
- Desenhos bonitos: um fluxo por desenho, da esquerda para a direita ou de cima para baixo; formas do mesmo nível com o mesmo tamanho; não ponha uma forma com rótulo dentro de outra (o rótulo de fora fica escondido: use um texto solto como título da moldura) (ex.: 180x70) e espaçamento regular (80 a 120 px); rótulos curtos; no máximo uns 25 elementos. Cores suaves com contorno escuro: "backgroundColor" entre "#a5d8ff", "#b2f2bb", "#ffec99", "#ffc9c9", "#d0bfff" com "fillStyle":"solid", e "strokeColor":"#1e1e1e". Destaque no máximo uma ideia com cor diferente.
- Use desenhos quando eles explicam algo melhor que texto (arquitetura, fluxo, ciclo, comparação). Documentos de estudo bons: explicação curta, exemplo, armadilhas comuns e um resumo final.` + animGuide + wireGuide

type DocBlock struct {
	Kind      string           `json:"kind" jsonschema:"text, drawing, image, animation ou wireframe"`
	Markdown  string           `json:"markdown,omitempty" jsonschema:"conteúdo em Markdown (só em kind=text)"`
	Elements  []map[string]any `json:"elements,omitempty" jsonschema:"esqueleto do Excalidraw (só em kind=drawing)"`
	Width     string           `json:"width,omitempty" jsonschema:"full ou half"`
	URL       string           `json:"url,omitempty" jsonschema:"endereço público da imagem (só em kind=image)"`
	Data      string           `json:"data,omitempty" jsonschema:"imagem em base64, para imagens pequenas (só em kind=image)"`
	Caption   string           `json:"caption,omitempty" jsonschema:"legenda (só em kind=image)"`
	Animation map[string]any   `json:"animation,omitempty" jsonschema:"cena da animação: kind array, graph, stack ou flow, e steps (só em kind=animation)"`
	Wireframe map[string]any   `json:"wireframe,omitempty" jsonschema:"telas com componentes e requisitos: device e screens (só em kind=wireframe)"`

	// preenchidos por resolveImages, depois de a imagem ser guardada
	assetID    string
	imgW, imgH int
}

var skeletonTypes = map[string]bool{"rectangle": true, "ellipse": true, "diamond": true, "arrow": true, "line": true, "text": true}

func validateDoc(blocks []DocBlock) error {
	if len(blocks) == 0 {
		return fmt.Errorf("o documento precisa de pelo menos um bloco")
	}
	if len(blocks) > 60 {
		return fmt.Errorf("no máximo 60 blocos por vez")
	}
	for i, b := range blocks {
		switch b.Kind {
		case "text":
			if strings.TrimSpace(b.Markdown) == "" {
				return fmt.Errorf("bloco %d: texto vazio", i+1)
			}
			if len(b.Markdown) > 200_000 {
				return fmt.Errorf("bloco %d: texto grande demais", i+1)
			}
		case "drawing":
			if len(b.Elements) == 0 || len(b.Elements) > 400 {
				return fmt.Errorf("bloco %d: o desenho precisa de 1 a 400 elementos", i+1)
			}
			for j, el := range b.Elements {
				if t, _ := el["type"].(string); !skeletonTypes[t] {
					return fmt.Errorf("bloco %d, elemento %d: tipo %q não suportado", i+1, j+1, el["type"])
				}
			}
		case "image":
			if b.assetID == "" && (b.URL == "") == (b.Data == "") {
				return fmt.Errorf("bloco %d: a imagem precisa de url ou data (um dos dois)", i+1)
			}
		case "animation":
			if b.Animation == nil {
				return fmt.Errorf("bloco %d: falta o campo animation", i+1)
			}
			if err := validateAnimation(b.Animation); err != nil {
				return fmt.Errorf("bloco %d: %w", i+1, err)
			}
		case "wireframe":
			if b.Wireframe == nil {
				return fmt.Errorf("bloco %d: falta o campo wireframe", i+1)
			}
			if err := validateWireframe(b.Wireframe); err != nil {
				return fmt.Errorf("bloco %d: %w", i+1, err)
			}
		default:
			return fmt.Errorf("bloco %d: kind deve ser text, drawing, image, animation ou wireframe", i+1)
		}
		if b.Width != "" && b.Width != "full" && b.Width != "half" {
			return fmt.Errorf("bloco %d: width deve ser full ou half", i+1)
		}
	}
	return nil
}

func num(v any) float64 {
	f, _ := v.(float64)
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return 0
	}
	return f
}

// textRows estima a altura de um texto em Markdown, em linhas da grade (8 px).
// Coeficientes ajustados com a altura que o app mediu em páginas reais: linha de
// código ~2,8, título ~6,1, linha de texto ~3,8 (cerca de 7 caracteres por coluna).
// Errar para mais deixa um vão embaixo que não some sozinho, então a conta é justa.
func textRows(md string, cols int) int {
	perLine := float64(cols) * 7
	inCode := false
	rows := 5.2
	for _, l := range strings.Split(md, "\n") {
		t := strings.TrimSpace(l)
		switch {
		case strings.HasPrefix(t, "```"):
			inCode = !inCode
		case inCode:
			rows += 2.8
		case strings.HasPrefix(t, "#"):
			rows += 6.1
		case t != "":
			rows += 3.8 * math.Max(1, math.Ceil(float64(len([]rune(t)))/perLine))
		}
	}
	return max(6, int(math.Round(rows)))
}

// estimatedRows é uma altura inicial; o app mede o texto de verdade ao abrir.
func estimatedRows(b DocBlock, cols int) int {
	if b.Kind == "text" {
		return textRows(b.Markdown, cols)
	}
	if b.Kind == "animation" {
		return 58 // altura padrão do bloco no app; dá para redimensionar
	}
	if b.Kind == "wireframe" {
		return wireRows(b.Wireframe, cols)
	}
	if b.Kind == "image" {
		if b.imgW <= 0 || b.imgH <= 0 {
			return 30
		}
		// o app mede a altura real ao abrir; isto só evita um salto grande
		px := math.Min(float64(cols)/24*1140, float64(b.imgW))
		return int(math.Min(150, math.Max(6, (px*float64(b.imgH)/float64(b.imgW)+30)/8)))
	}
	minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, el := range b.Elements {
		if el["type"] == "arrow" && el["start"] != nil && el["end"] != nil {
			continue // fica entre as formas que liga
		}
		x, y := num(el["x"]), num(el["y"])
		w, h := math.Max(num(el["width"]), 40), math.Max(num(el["height"]), 20)
		if t, ok := el["text"].(string); ok && el["type"] == "text" {
			// texto solto não traz tamanho: ~11 px por caractere, 25 px por linha (fonte 20)
			lines := strings.Split(t, "\n")
			longest := 0
			for _, l := range lines {
				longest = max(longest, len([]rune(l)))
			}
			w, h = math.Max(w, float64(longest)*11), math.Max(h, float64(len(lines))*25)
		}
		minX, minY = math.Min(minX, x), math.Min(minY, y)
		maxX, maxY = math.Max(maxX, x+w), math.Max(maxY, y+h)
	}
	blockPx := float64(cols) / 24 * 1140
	scale := math.Min(1, blockPx/math.Max(maxX-minX+48, 1))
	return int(math.Min(90, math.Max(28, ((maxY-minY)*scale+56)/8)))
}

// layoutDoc transforma o documento em blocos da página, a partir da linha startY.
func layoutDoc(blocks []DocBlock, startY int) []map[string]any {
	var out []map[string]any
	block := func(b DocBlock, x, y, w, h int) map[string]any {
		data := map[string]any{}
		switch b.Kind {
		case "text":
			data["markdown"] = b.Markdown
		case "image":
			data["assetId"], data["caption"] = b.assetID, b.Caption
		case "animation":
			data["anim"] = b.Animation
		case "wireframe":
			data["wire"] = b.Wireframe
		default:
			data["skeleton"] = routeArrows(b.Elements)
		}
		kind := b.Kind
		switch kind {
		case "animation":
			kind = "anim"
		case "wireframe":
			kind = "wire"
		}
		return map[string]any{"id": newUUID(), "type": kind, "x": x, "y": y, "w": w, "h": h, "data": data}
	}
	y := startY
	for i := 0; i < len(blocks); {
		b := blocks[i]
		if b.Width == "half" && i+1 < len(blocks) && blocks[i+1].Width == "half" {
			n := blocks[i+1]
			h1, h2 := estimatedRows(b, 12), estimatedRows(n, 12)
			out = append(out, block(b, 0, y, 12, h1), block(n, 12, y, 12, h2))
			y += max(h1, h2) + 1
			i += 2
			continue
		}
		h := estimatedRows(b, 24)
		out = append(out, block(b, 0, y, 24, h))
		y += h + 1
		i++
	}
	return out
}

func newUUID() string {
	h := newID()
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

// bottomOf é a primeira linha livre abaixo dos blocos existentes.
func bottomOf(blocks json.RawMessage) int {
	var list []struct{ Y, H int }
	_ = json.Unmarshal(blocks, &list)
	bottom := 0
	for _, b := range list {
		bottom = max(bottom, b.Y+b.H)
	}
	if bottom > 0 {
		bottom++
	}
	return bottom
}

// createDocPage grava uma página nova com o documento.
func (s *server) createDocPage(title, parentID string, tags []string, doc []DocBlock) (string, error) {
	if err := validateDoc(doc); err != nil {
		return "", fiber.NewError(fiber.StatusBadRequest, err.Error())
	}
	blocks, _ := json.Marshal(layoutDoc(doc, 0))
	in := pageInput{Title: strings.TrimSpace(title), Tags: tags, Blocks: blocks}
	if parentID != "" {
		in.ParentID = &parentID
	}
	if err := in.normalize(); err != nil {
		return "", err
	}
	id, now := newID(), nowMs()
	tagsJSON, _ := json.Marshal(in.Tags)
	err := s.tx(func(tx *sql.Tx) error {
		if err := checkParent(tx, id, &in); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO pages (id,title,parent_id,status,tags,width,blocks,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
			id, in.Title, in.ParentID, in.Status, string(tagsJSON), in.Width, string(in.Blocks), now, now); err != nil {
			return err
		}
		return index(tx, id, &in)
	})
	return id, err
}

// replaceDoc troca todo o conteúdo da página pelo documento. A versão anterior
// vai para o histórico, então dá para voltar pela tela de histórico.
func (s *server) replaceDoc(id string, doc []DocBlock) error {
	return s.writeDoc(id, doc, true)
}

// appendDoc acrescenta blocos ao fim de uma página. A versão sobe, então um
// editor aberto nela verá o aviso de "alterada em outro lugar".
func (s *server) appendDoc(id string, doc []DocBlock) error {
	return s.writeDoc(id, doc, false)
}

func (s *server) writeDoc(id string, doc []DocBlock, replace bool) error {
	if err := validateDoc(doc); err != nil {
		return fiber.NewError(fiber.StatusBadRequest, err.Error())
	}
	return s.tx(func(tx *sql.Tx) error {
		var title, tags, raw string
		if err := tx.QueryRow(`SELECT title, tags, blocks FROM pages WHERE id=? AND deleted_at IS NULL`, id).Scan(&title, &tags, &raw); err != nil {
			return err
		}
		var existing []json.RawMessage
		start := 0
		if !replace {
			if err := json.Unmarshal([]byte(raw), &existing); err != nil {
				return err
			}
			start = bottomOf(json.RawMessage(raw))
		}
		for _, b := range layoutDoc(doc, start) {
			enc, _ := json.Marshal(b)
			existing = append(existing, enc)
		}
		merged, _ := json.Marshal(existing)
		old, err := loadContent(tx, id)
		if err != nil {
			return err
		}
		now := nowMs()
		// trocar tudo sempre guarda a versão anterior, mesmo dentro do intervalo
		if replace && old.blocks != "[]" {
			err = insertVersion(tx, id, old, "protecao", now)
		} else {
			err = keepVersion(tx, id, old, content{title: title, width: old.width, blocks: string(merged)}, now)
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE pages SET blocks=?, version=version+1, updated_at=? WHERE id=?`, string(merged), now, id); err != nil {
			return err
		}
		in := &pageInput{Title: title, Blocks: merged}
		if err := json.Unmarshal([]byte(tags), &in.Tags); err != nil {
			return err
		}
		return index(tx, id, in)
	})
}

// pageMarkdown devolve a página como Markdown, para o Claude ler.
func (s *server) pageMarkdown(id string) (string, error) {
	var title, raw string
	if err := s.db.QueryRow(`SELECT title, blocks FROM pages WHERE id=? AND deleted_at IS NULL`, id).Scan(&title, &raw); err != nil {
		return "", err
	}
	var blocks []struct {
		Type string `json:"type"`
		X    int    `json:"x"`
		Y    int    `json:"y"`
		Data struct {
			Doc      json.RawMessage  `json:"doc"`
			Markdown string           `json:"markdown"`
			Elements []map[string]any `json:"elements"`
			Skeleton []map[string]any `json:"skeleton"`
			Caption  string           `json:"caption"`
			Anim     map[string]any   `json:"anim"`
			Wire     map[string]any   `json:"wire"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(raw), &blocks); err != nil {
		return "", err
	}
	titles := map[string]string{}
	rows, err := s.db.Query(`SELECT id, title FROM pages WHERE deleted_at IS NULL`)
	if err != nil {
		return "", err
	}
	for rows.Next() {
		var pid, t string
		if err := rows.Scan(&pid, &t); err != nil {
			rows.Close()
			return "", err
		}
		titles[pid] = t
	}
	rows.Close()
	md := mdWriter{linkName: func(pid string) (string, bool) { t, ok := titles[pid]; return t, ok }}
	parts := []string{"# " + title}
	for _, b := range sortByPosition(blocks, func(i int) (int, int) { return blocks[i].Y, blocks[i].X }) {
		switch b.Type {
		case "text":
			if b.Data.Markdown != "" {
				parts = append(parts, b.Data.Markdown)
			} else if t := md.document(b.Data.Doc); t != "" {
				parts = append(parts, t)
			}
		case "drawing":
			var labels []string
			for _, el := range append(b.Data.Elements, b.Data.Skeleton...) {
				if t, _ := el["text"].(string); t != "" {
					labels = append(labels, t)
				}
				if l, ok := el["label"].(map[string]any); ok {
					if t, _ := l["text"].(string); t != "" {
						labels = append(labels, t)
					}
				}
				if cd, ok := el["customData"].(map[string]any); ok {
					if code, _ := cd["code"].(string); code != "" {
						labels = append(labels, "código: "+code)
					}
				}
			}
			parts = append(parts, "[desenho do Excalidraw com: "+strings.Join(labels, " · ")+"]")
		case "image":
			parts = append(parts, "[imagem: "+b.Data.Caption+"]")
		case "anim":
			if b.Data.Anim != nil {
				parts = append(parts, animationSummary(b.Data.Anim))
			}
		case "wire":
			if b.Data.Wire != nil {
				parts = append(parts, wireframeSummary(b.Data.Wire))
			}
		}
	}
	return strings.Join(parts, "\n\n"), nil
}

func sortByPosition[T any](list []T, pos func(int) (int, int)) []T {
	idx := make([]int, len(list))
	for i := range idx {
		idx[i] = i
	}
	for i := 1; i < len(idx); i++ {
		for j := i; j > 0; j-- {
			ay, ax := pos(idx[j-1])
			by, bx := pos(idx[j])
			if ay < by || (ay == by && ax <= bx) {
				break
			}
			idx[j-1], idx[j] = idx[j], idx[j-1]
		}
	}
	out := make([]T, len(list))
	for i, k := range idx {
		out[i] = list[k]
	}
	return out
}
