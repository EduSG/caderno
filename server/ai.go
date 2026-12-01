package main

// "Gerar com Claude": o servidor pede ao Claude um documento no formato de
// document.go e devolve os blocos já posicionados; o app insere na página.
//
// Cada pessoa usa a própria chave da API, guardada no aparelho dela. A chave
// chega no cabeçalho X-Anthropic-Key, vale só para aquela chamada e nunca é
// gravada (nem em log): o custo fica com quem gera.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
	"github.com/gofiber/fiber/v2"
)

const aiSystem = `Você escreve documentação de estudo para o Caderno, um caderno pessoal de estudos. Escreva em português do Brasil, com clareza e sem enrolação, para alguém que está aprendendo o assunto.

Entregue o resultado chamando a ferramenta write_document uma única vez, com o documento completo. Não escreva o documento fora da ferramenta.

` + docFormatGuide

// generator gera documentos; é uma interface para os testes não chamarem a API.
type generator interface {
	generate(ctx context.Context, prompt, pageTitle, pageText string) (title string, blocks []DocBlock, err error)
}

type claudeGenerator struct {
	client anthropic.Client
	model  string
}

func newClaudeGenerator(apiKey, model string) *claudeGenerator {
	return &claudeGenerator{client: anthropic.NewClient(option.WithAPIKey(apiKey)), model: model}
}

var errRefused = errors.New("o Claude recusou este pedido; tente reformular")

const docToolDescription = "Entrega o documento pronto para o Caderno."

// esquema da ferramenta write_document, o mesmo para todos os provedores
var docToolSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"title": map[string]any{"type": "string", "description": "título curto da página"},
		"blocks": map[string]any{
			"type": "array",
			"items": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"kind":     map[string]any{"type": "string", "enum": []string{"text", "drawing"}},
					"markdown": map[string]any{"type": "string"},
					"elements": map[string]any{"type": "array", "items": map[string]any{"type": "object"}},
					"width":    map[string]any{"type": "string", "enum": []string{"full", "half"}},
				},
				"required": []string{"kind"},
			},
		},
	},
	"required": []string{"title", "blocks"},
}

// userPrompt monta o pedido com o contexto da página.
func userPrompt(prompt, pageTitle, pageText string) string {
	var user strings.Builder
	if pageTitle != "" {
		fmt.Fprintf(&user, "A página se chama %q.\n", pageTitle)
	}
	if strings.TrimSpace(pageText) != "" {
		// o conteúdo atual entra como contexto, delimitado, para o modelo não repetir
		fmt.Fprintf(&user, "Conteúdo que a página já tem (não repita; complemente):\n<pagina>\n%s\n</pagina>\n", truncate(pageText, 60_000))
	}
	fmt.Fprintf(&user, "Pedido: %s", prompt)
	return user.String()
}

// parseDocument valida a entrada da ferramenta, que pode chegar truncada ou inválida.
func parseDocument(raw string) (string, []DocBlock, error) {
	var out struct {
		Title  string     `json:"title"`
		Blocks []DocBlock `json:"blocks"`
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return "", nil, fmt.Errorf("resposta inválida do modelo: %w", err)
	}
	// o botão "Gerar" não busca imagens: um endereço inventado pelo modelo não vira pedido do servidor
	for _, b := range out.Blocks {
		if b.Kind == "image" {
			return "", nil, errors.New("resposta inválida do modelo: o botão Gerar não aceita imagens")
		}
	}
	if err := validateDoc(out.Blocks); err != nil {
		return "", nil, fmt.Errorf("resposta inválida do modelo: %w", err)
	}
	return out.Title, out.Blocks, nil
}

func (g *claudeGenerator) generate(ctx context.Context, prompt, pageTitle, pageText string) (string, []DocBlock, error) {

	tool := anthropic.BetaToolParam{
		Name:                "write_document",
		Description:         anthropic.String(docToolDescription),
		InputSchema:         anthropic.BetaToolInputSchemaParam{Properties: docToolSchema["properties"], Required: []string{"title", "blocks"}},
		EagerInputStreaming: anthropic.Bool(true),
	}
	params := anthropic.BetaMessageNewParams{
		Model:     g.model,
		MaxTokens: 32000,
		System:    []anthropic.BetaTextBlockParam{{Text: aiSystem, CacheControl: anthropic.NewBetaCacheControlEphemeralParam()}},
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(userPrompt(prompt, pageTitle, pageText)))},
		Tools:     []anthropic.BetaToolUnionParam{{OfTool: &tool}},
		// se o pedido for recusado por um classificador, o servidor tenta o modelo recomendado
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
	}
	stream := g.client.Beta.Messages.NewStreaming(ctx, params)
	msg := anthropic.BetaMessage{}
	for stream.Next() {
		if err := msg.Accumulate(stream.Current()); err != nil {
			return "", nil, err
		}
	}
	if err := stream.Err(); err != nil {
		return "", nil, err
	}
	switch msg.StopReason {
	case anthropic.BetaStopReasonRefusal:
		return "", nil, errRefused
	case anthropic.BetaStopReasonMaxTokens:
		return "", nil, errors.New("o documento ficou grande demais; peça algo mais focado")
	}
	for _, block := range msg.Content {
		if tu, ok := block.AsAny().(anthropic.BetaToolUseBlock); ok && tu.Name == "write_document" {
			return parseDocument(tu.JSON.Input.Raw())
		}
	}
	return "", nil, errors.New("o Claude não entregou o documento; tente de novo")
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "\n[…]"
}

// Cabeçalhos da geração. A chave é de quem pede, vale só para a chamada e não é gravada.
const (
	providerHeader = "X-AI-Provider"
	keyHeader      = "X-AI-Key"
	modelHeader    = "X-AI-Model"
	legacyKey      = "X-Anthropic-Key" // apps da versão 0.4.0
)

type provider struct {
	label   string
	keyOK   func(string) bool
	models  []string // o primeiro é o padrão
	keyHelp string
}

var providers = map[string]provider{
	"claude": {
		label:   "Claude",
		keyOK:   func(k string) bool { return strings.HasPrefix(k, "sk-ant-") && len(k) >= 20 },
		keyHelp: "a chave da Anthropic começa com sk-ant-",
	},
	"deepseek": {
		label:   "DeepSeek",
		keyOK:   func(k string) bool { return strings.HasPrefix(k, "sk-") && len(k) >= 20 },
		models:  []string{"deepseek-v4-pro", "deepseek-flash"},
		keyHelp: "a chave da DeepSeek começa com sk-",
	},
}

type aiService struct {
	claudeModel string
	jobs        *genJobs
	// cria o gerador para o provedor, a chave e o modelo de quem pediu; nos testes, um falso
	newGen func(provider, key, model string) generator
}

func newAIService(claudeModel string) *aiService {
	return &aiService{claudeModel: claudeModel, jobs: newGenJobs(), newGen: func(p, key, model string) generator {
		if p == "deepseek" {
			return newDeepSeekGenerator(key, model)
		}
		return newClaudeGenerator(key, model)
	}}
}

// apiDetail é o motivo que a API deu, para mostrar a quem pediu (é a chave dela).
// Não vai para o log do servidor. Segredos com cara de chave são cortados.
func apiDetail(err error) string {
	msg := ""
	var a *anthropic.Error
	var d *deepSeekError
	switch {
	case errors.As(err, &a):
		msg = a.Message
		if code := a.ErrorCode(); code != "" {
			msg = strings.TrimSpace(msg + " [" + string(code) + "]")
		}
	case errors.As(err, &d):
		msg = d.message
	}
	msg = secretLike.ReplaceAllString(strings.TrimSpace(msg), "***")
	if len(msg) > 300 {
		msg = msg[:300] + "…"
	}
	return msg
}

var secretLike = regexp.MustCompile(`(sk-|cad_)[A-Za-z0-9_-]{6,}`)

// statusError é um erro de API com código HTTP, de qualquer provedor.
func statusOf(err error) (int, bool) {
	var a *anthropic.Error
	if errors.As(err, &a) {
		return a.StatusCode, true
	}
	var d *deepSeekError
	if errors.As(err, &d) {
		return d.status, true
	}
	return 0, false
}

func (s *aiService) routes(r fiber.Router, a *auth) {
	r.Post("/ai/document", func(c *fiber.Ctx) error {
		if _, err := a.owner(c); err != nil {
			return err
		}
		name := c.Get(providerHeader, "claude")
		p, ok := providers[name]
		if !ok {
			return fiber.NewError(fiber.StatusBadRequest, "provedor desconhecido")
		}
		key := strings.TrimSpace(c.Get(keyHeader, c.Get(legacyKey)))
		if !p.keyOK(key) {
			return fiber.NewError(fiber.StatusBadRequest, fmt.Sprintf("informe sua chave da API do %s em Ajustes → Inteligência artificial (%s)", p.label, p.keyHelp))
		}
		model := s.claudeModel
		if len(p.models) > 0 {
			model = p.models[0]
			if m := c.Get(modelHeader); m != "" {
				if !slices.Contains(p.models, m) {
					return fiber.NewError(fiber.StatusBadRequest, "modelo não suportado")
				}
				model = m
			}
		}
		var in struct {
			Prompt    string `json:"prompt"`
			PageTitle string `json:"pageTitle"`
			PageText  string `json:"pageText"`
			StartY    int    `json:"startY"`
		}
		if err := c.BodyParser(&in); err != nil || strings.TrimSpace(in.Prompt) == "" {
			return fiber.NewError(fiber.StatusBadRequest, "descreva o que deve ser escrito")
		}
		if len(in.Prompt) > 4000 {
			return fiber.NewError(fiber.StatusBadRequest, "pedido longo demais (máximo de 4000 caracteres)")
		}
		run := func(ctx context.Context) (fiber.Map, int, string) {
			started := time.Now()
			title, blocks, err := s.newGen(name, key, model).generate(ctx, strings.TrimSpace(in.Prompt), in.PageTitle, in.PageText)
			if err != nil {
				code, msg := genFailure(p.label, err)
				log.Printf("gerar com %s (%s): falhou em %s: %s", p.label, model, time.Since(started).Round(time.Second), msg)
				return nil, code, msg
			}
			log.Printf("gerar com %s (%s): pronto em %s, %d blocos", p.label, model, time.Since(started).Round(time.Second), len(blocks))
			return fiber.Map{"title": title, "blocks": layoutDoc(blocks, max(0, in.StartY))}, 200, ""
		}
		// apps a partir da 0.5.1 pedem em segundo plano: a Cloudflare corta respostas que passam de 100 s
		if c.Query("async") == "1" {
			owner, _ := a.owner(c)
			id := s.jobs.start(owner, run)
			return c.Status(fiber.StatusAccepted).JSON(fiber.Map{"job": id})
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 5*time.Minute)
		defer cancel()
		out, code, msg := run(ctx)
		if code != 200 {
			return fiber.NewError(code, msg)
		}
		return c.JSON(out)
	})

	r.Get("/ai/document/:job", func(c *fiber.Ctx) error {
		owner, err := a.owner(c)
		if err != nil {
			return err
		}
		j, ok := s.jobs.get(owner, c.Params("job"))
		if !ok {
			return fiber.NewError(fiber.StatusNotFound, "geração não encontrada (o servidor pode ter reiniciado); tente de novo")
		}
		switch {
		case !j.done:
			return c.JSON(fiber.Map{"status": "running", "seconds": int(time.Since(j.started).Seconds())})
		case j.code != 200:
			return c.JSON(fiber.Map{"status": "error", "error": j.msg, "code": j.code})
		}
		return c.JSON(fiber.Map{"status": "done", "result": j.out})
	})
}

// genFailure traduz o erro do provedor numa mensagem para a pessoa, sem repassar o texto da API.
func genFailure(label string, err error) (int, string) {
	code, ok := statusOf(err)
	if !ok {
		if errors.Is(err, context.DeadlineExceeded) {
			return fiber.StatusGatewayTimeout, fmt.Sprintf("o %s demorou mais de 5 minutos; tente um pedido menor", label)
		}
		return fiber.StatusBadGateway, err.Error()
	}
	log.Printf("gerar com %s: a API respondeu %d", label, code)
	detail := apiDetail(err)
	low := strings.ToLower(detail)
	switch {
	case strings.Contains(low, "credit balance") || strings.Contains(low, "insufficient balance") || strings.Contains(low, "insufficient_quota"):
		return fiber.StatusBadGateway, fmt.Sprintf("sua conta da API do %s está sem créditos; adicione saldo no painel da API (no Claude: console.anthropic.com → Billing). A assinatura do app não vale para a API", label)
	case detail != "":
		return fiber.StatusBadGateway, fmt.Sprintf("o %s recusou o pedido (%d): %s", label, code, detail)
	}
	switch code {
	case 401, 403:
		return fiber.StatusBadGateway, fmt.Sprintf("o %s recusou sua chave da API (%d); confira em Ajustes", label, code)
	case 402:
		return fiber.StatusBadGateway, fmt.Sprintf("sua conta do %s está sem saldo", label)
	case 429:
		return fiber.StatusBadGateway, "sua conta da API atingiu o limite de uso; tente mais tarde"
	case 400, 422:
		return fiber.StatusBadGateway, fmt.Sprintf("o %s recusou o pedido (%d); confira créditos e permissões da sua chave", label, code)
	}
	return fiber.StatusBadGateway, fmt.Sprintf("o serviço do %s não respondeu (%d); tente de novo em instantes", label, code)
}
