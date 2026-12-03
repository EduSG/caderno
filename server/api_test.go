package main

import (
	"bytes"
	"encoding/json"
	"github.com/gofiber/fiber/v2"
	"io"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

type requester func(method, path, token string, body any) (int, []byte)

// testApp sobe o app sem login.
func testApp(t *testing.T) requester {
	t.Helper()
	do, _ := testAppAuth(t, authConfig{})
	return do
}

type harness struct {
	ai    *aiService
	do    requester
	auth  *auth
	app   *fiber.App
	dir   string
	books *notebooks
}

func testAppAuth(t *testing.T, cfg authConfig) (requester, *auth) {
	t.Helper()
	h := newHarness(t, cfg)
	return h.do, h.auth
}

func newHarness(t *testing.T, cfg authConfig) harness {
	t.Helper()
	dir := t.TempDir()
	authDB, err := openAuthDB(filepath.Join(dir, "auth.db"))
	if err != nil {
		t.Fatal(err)
	}
	books := newNotebooks(dir, "")
	t.Cleanup(func() { books.close(); authDB.Close() })
	a := newAuth(cfg, authDB)
	ai := newAIService("teste")
	app := newApp(books, a, ai, "http://localhost:5180", "", "https://caderno.teste")
	do := func(method, path, token string, body any) (int, []byte) {
		t.Helper()
		var r io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			r = bytes.NewReader(b)
		}
		req := httptest.NewRequest(method, path, r)
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		res, err := app.Test(req, 5000)
		if err != nil {
			t.Fatal(err)
		}
		out, _ := io.ReadAll(res.Body)
		return res.StatusCode, out
	}
	return harness{ai: ai, do: do, auth: a, app: app, dir: dir, books: books}
}

func expect(t *testing.T, got, want int, body []byte) {
	t.Helper()
	if got != want {
		t.Fatalf("status %d, esperado %d: %s", got, want, body)
	}
}

func decode[T any](t *testing.T, b []byte) (v T) {
	t.Helper()
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatalf("%v: %s", err, b)
	}
	return v
}

func TestPagesSearchLinksAndConflict(t *testing.T) {
	do := testApp(t)
	code, b := do("POST", "/api/pages", "", map[string]any{"title": "Destino"})
	expect(t, code, 201, b)
	target := decode[Page](t, b)

	blocks := []map[string]any{
		{"id": "a", "type": "text", "data": map[string]any{"doc": map[string]any{"type": "doc", "content": []any{
			map[string]any{"type": "paragraph", "content": []any{
				map[string]any{"type": "text", "text": "Concorrência em Go "},
				map[string]any{"type": "wikilink", "attrs": map[string]any{"id": target.ID, "title": "Destino"}},
			}},
		}}}},
		{"id": "b", "type": "drawing", "data": map[string]any{"elements": []any{
			map[string]any{"text": "escalonador"},
			map[string]any{"customData": map[string]any{"code": "func despachar() {}"}},
		}}},
	}
	code, b = do("POST", "/api/pages", "", map[string]any{"title": "Goroutines", "tags": []string{"#Go", "go"}, "blocks": blocks})
	expect(t, code, 201, b)
	p := decode[Page](t, b)
	if len(p.Tags) != 1 || p.Tags[0] != "go" {
		t.Fatalf("tags: %v", p.Tags)
	}

	// sem acento e por prefixo, inclusive texto de dentro do desenho
	for _, q := range []string{"concorrencia", "escalon", "gorout", "despachar"} {
		code, b = do("GET", "/api/search?q="+q, "", nil)
		expect(t, code, 200, b)
		if !bytes.Contains(b, []byte(p.ID)) {
			t.Fatalf("busca %q não achou: %s", q, b)
		}
	}
	// sintaxe de FTS digitada não pode quebrar a busca
	code, b = do("GET", "/api/search?q=%22+OR+(+*", "", nil)
	expect(t, code, 200, b)

	_, b = do("GET", "/api/pages/"+target.ID, "", nil)
	if bl := decode[Page](t, b).Backlinks; len(bl) != 1 || bl[0].ID != p.ID {
		t.Fatalf("backlinks: %v", bl)
	}

	upd := map[string]any{"title": "Goroutines 2", "status": "revisar", "width": "full", "blocks": blocks, "version": 1}
	code, b = do("PUT", "/api/pages/"+p.ID, "", upd)
	expect(t, code, 200, b)
	code, b = do("PUT", "/api/pages/"+p.ID, "", upd)
	expect(t, code, 409, b)
	code, b = do("PUT", "/api/pages/inexistente", "", upd)
	expect(t, code, 404, b)
	code, b = do("PATCH", "/api/pages/"+p.ID+"/status", "", map[string]string{"status": "xpto"})
	expect(t, code, 400, b)

	code, b = do("DELETE", "/api/pages/"+p.ID+"?forever=1", "", nil)
	expect(t, code, 404, b) // só apaga de vez o que está na lixeira
	code, b = do("DELETE", "/api/pages/"+p.ID, "", nil)
	expect(t, code, 204, b)
	_, b = do("GET", "/api/search?q=gorout", "", nil)
	if bytes.Contains(b, []byte(p.ID)) {
		t.Fatal("página na lixeira apareceu na busca")
	}
	code, b = do("DELETE", "/api/pages/"+p.ID+"?forever=1", "", nil)
	expect(t, code, 204, b)
}

func TestReviewAndTimer(t *testing.T) {
	do := testApp(t)
	code, b := do("POST", "/api/cards", "", map[string]string{"front": "O que é um canal?", "back": "Um tubo tipado"})
	expect(t, code, 201, b)
	id := decode[Card](t, b).ID

	_, b = do("GET", "/api/cards/due", "", nil)
	due := decode[[]Card](t, b)
	if len(due) != 1 || len(due[0].Preview) != 4 || due[0].Preview[3] <= due[0].Preview[0] {
		t.Fatalf("fila: %s", b)
	}
	code, b = do("POST", "/api/cards/"+id+"/review", "", map[string]int{"rating": 4})
	expect(t, code, 200, b)
	_, b = do("GET", "/api/cards/due", "", nil)
	if len(decode[[]Card](t, b)) != 0 {
		t.Fatalf("cartão fácil continua vencido: %s", b)
	}
	code, b = do("POST", "/api/cards/"+id+"/review", "", map[string]int{"rating": 7})
	expect(t, code, 400, b)

	for range 2 {
		code, b = do("POST", "/api/sessions", "", map[string]any{})
		expect(t, code, 201, b)
	}
	_, b = do("GET", "/api/sessions", "", nil)
	running := 0
	for _, s := range decode[[]Session](t, b) {
		if s.EndedAt == nil {
			running++
		}
	}
	if running != 1 {
		t.Fatalf("%d cronômetros rodando", running)
	}
}

func TestCatalog(t *testing.T) {
	do := testApp(t)
	code, b := do("POST", "/api/topics", "", map[string]any{"name": "Go", "color": "#5aa"})
	expect(t, code, 201, b)
	topic := decode[Topic](t, b)
	code, b = do("POST", "/api/sources", "", map[string]any{"title": "Livro", "kind": "livro", "status": "fila", "unit": "páginas", "total": 10, "current": 50, "topicId": topic.ID})
	expect(t, code, 201, b)
	if decode[Source](t, b).Current != 10 {
		t.Fatalf("progresso não limitado: %s", b)
	}
	code, b = do("POST", "/api/views", "", map[string]any{"name": "Por área", "config": map[string]any{"groupBy": "topic"}})
	expect(t, code, 201, b)
	code, b = do("GET", "/api/backup", "", nil)
	if code != 200 || !bytes.HasPrefix(b, []byte("SQLite format 3")) {
		t.Fatalf("backup inválido (%d)", code)
	}
}

// O app desktop roda em outra origem: o preflight precisa liberar os cabeçalhos do botão Gerar.
func TestCORSAllowsAIHeaders(t *testing.T) {
	dir := t.TempDir()
	authDB, err := openAuthDB(filepath.Join(dir, "auth.db"))
	if err != nil {
		t.Fatal(err)
	}
	books := newNotebooks(dir, "")
	t.Cleanup(func() { books.close(); authDB.Close() })
	app := newApp(books, newAuth(authConfig{}, authDB), newAIService("teste"), "http://localhost:5180", "", "https://caderno.teste")
	req := httptest.NewRequest("OPTIONS", "/api/ai/document", nil)
	req.Header.Set("Origin", "http://localhost:5180")
	req.Header.Set("Access-Control-Request-Method", "POST")
	req.Header.Set("Access-Control-Request-Headers", "x-ai-provider,x-ai-key,x-ai-model")
	res, err := app.Test(req, 5000)
	if err != nil {
		t.Fatal(err)
	}
	allowed := strings.ToLower(res.Header.Get("Access-Control-Allow-Headers"))
	for _, h := range []string{"x-ai-provider", "x-ai-key", "x-ai-model"} {
		if !strings.Contains(allowed, h) {
			t.Errorf("preflight não libera %s: %q", h, allowed)
		}
	}
}

// Sem login, o servidor local recusa nomes que não sejam de loopback (DNS rebinding).
func TestLocalServerRejectsOtherHosts(t *testing.T) {
	loopbackOnly = true
	t.Cleanup(func() { loopbackOnly = false })
	dir := t.TempDir()
	books := newNotebooks(dir, "")
	t.Cleanup(books.close)
	app := newApp(books, newAuth(authConfig{}, nil), newAIService("teste"), "tauri://localhost", "", "http://127.0.0.1:3041")
	for host, want := range map[string]int{"127.0.0.1:3041": 200, "localhost:3041": 200, "malicioso.example:3041": 421} {
		req := httptest.NewRequest("GET", "/api/pages", nil)
		req.Host = host
		res, err := app.Test(req, 5000)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != want {
			t.Errorf("%s: %d, esperado %d", host, res.StatusCode, want)
		}
	}
}
