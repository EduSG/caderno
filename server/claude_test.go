package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func doc() []DocBlock {
	return []DocBlock{
		{Kind: "text", Markdown: "## Canais\nUm canal liga goroutines. Palavra-chave: rendezvous.", Width: "half"},
		{Kind: "drawing", Width: "half", Elements: []map[string]any{
			{"type": "rectangle", "id": "a", "x": 0.0, "y": 0.0, "width": 180.0, "height": 70.0, "label": map[string]any{"text": "Produtor"}},
			{"type": "rectangle", "id": "b", "x": 300.0, "y": 0.0, "width": 180.0, "height": 70.0, "label": map[string]any{"text": "Consumidor"}},
			{"type": "arrow", "x": 180.0, "y": 35.0, "start": map[string]any{"id": "a"}, "end": map[string]any{"id": "b"}},
		}},
		{Kind: "text", Markdown: "Resumo final."},
	}
}

func TestDocumentLayoutAndValidation(t *testing.T) {
	blocks := layoutDoc(doc(), 10)
	if len(blocks) != 3 {
		t.Fatal(len(blocks))
	}
	a, b, c := blocks[0], blocks[1], blocks[2]
	if a["x"] != 0 || b["x"] != 12 || a["w"] != 12 || a["y"] != 10 || b["y"] != 10 {
		t.Fatalf("lado a lado: %v %v", a, b)
	}
	if c["w"] != 24 || c["y"].(int) <= 10+max(a["h"].(int), b["h"].(int))-1 {
		t.Fatalf("texto final: %v", c)
	}
	for _, bad := range [][]DocBlock{
		nil,
		{{Kind: "text", Markdown: "  "}},
		{{Kind: "drawing"}},
		{{Kind: "drawing", Elements: []map[string]any{{"type": "image"}}}},
		{{Kind: "video", Markdown: "x"}},
		{{Kind: "text", Markdown: "x", Width: "third"}},
	} {
		if validateDoc(bad) == nil {
			t.Errorf("aceitou %v", bad)
		}
	}
}

// rpc chama uma ferramenta do MCP como um cliente faria.
func rpc(t *testing.T, h harness, token, tool string, args any) (int, string) {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": tool, "arguments": args}})
	req := httptest.NewRequest("POST", "/mcp", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Mcp-Protocol-Version", "2025-06-18")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := h.app.Test(req, 10000)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(out)
}

func TestMCPWithTokens(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	_, bia := loginSession(h.do, "bia", "certa")

	if code, _ := rpc(t, h, "", "listar_paginas", map[string]any{}); code != 401 {
		t.Fatalf("sem token: %d", code)
	}
	if code, _ := rpc(t, h, ana.Token, "listar_paginas", map[string]any{}); code != 401 {
		t.Fatal("o token de sessão não pode valer como token do MCP")
	}
	code, b := h.do("POST", "/api/tokens", ana.Token, map[string]string{"name": "Claude Code"})
	expect(t, code, 201, b)
	token := decode[map[string]string](t, b)["token"]
	if !strings.HasPrefix(token, "cad_") {
		t.Fatal(token)
	}

	code, out := rpc(t, h, token, "criar_pagina", map[string]any{"title": "Canais em Go", "tags": []string{"go"}, "blocks": doc()})
	if code != 200 || !strings.Contains(out, "https://caderno.teste/p/") {
		t.Fatalf("criar: %d %s", code, out)
	}
	_, b = h.do("GET", "/api/pages", ana.Token, nil)
	pages := decode[[]PageMeta](t, b)
	if len(pages) != 1 || pages[0].Title != "Canais em Go" {
		t.Fatalf("página: %s", b)
	}
	id := pages[0].ID
	// a busca já encontra o Markdown e o texto do desenho, antes de a página abrir
	for _, q := range []string{"rendezvous", "consumidor"} {
		_, out = rpc(t, h, token, "buscar", map[string]any{"query": q})
		if !strings.Contains(out, id) {
			t.Fatalf("buscar %q: %s", q, out)
		}
	}
	_, out = rpc(t, h, token, "ler_pagina", map[string]any{"id": id})
	for _, want := range []string{"# Canais em Go", "## Canais", "Produtor", "Resumo final."} {
		if !strings.Contains(out, want) {
			t.Fatalf("ler: falta %q em %s", want, out)
		}
	}
	_, out = rpc(t, h, token, "adicionar_a_pagina", map[string]any{"id": id, "blocks": []DocBlock{{Kind: "text", Markdown: "Acrescentado depois."}}})
	_, b = h.do("GET", "/api/pages/"+id, ana.Token, nil)
	page := decode[Page](t, b)
	if page.Version != 2 || !strings.Contains(string(page.Blocks), "Acrescentado depois.") {
		t.Fatalf("acrescentar: %s / %s", out, b)
	}
	_, out = rpc(t, h, token, "criar_pagina", map[string]any{"title": "x", "blocks": []DocBlock{{Kind: "drawing"}}})
	if !strings.Contains(out, `"isError":true`) {
		t.Fatalf("documento inválido deveria dar erro: %s", out)
	}

	// o token da Ana não enxerga o caderno da Bia, e vice-versa
	_, b = h.do("POST", "/api/tokens", bia.Token, map[string]string{})
	biaToken := decode[map[string]string](t, b)["token"]
	_, out = rpc(t, h, biaToken, "listar_paginas", map[string]any{})
	if strings.Contains(out, id) || !strings.Contains(out, "vazio") {
		t.Fatalf("isolamento: %s", out)
	}
	_, out = rpc(t, h, biaToken, "ler_pagina", map[string]any{"id": id})
	if !strings.Contains(out, "não encontrada") {
		t.Fatalf("leu página alheia: %s", out)
	}
	// revogar corta o acesso; a Bia não revoga o da Ana
	_, b = h.do("GET", "/api/tokens", ana.Token, nil)
	tokID := decode[[]APIToken](t, b)[0].ID
	code, b = h.do("DELETE", "/api/tokens/"+tokID, bia.Token, nil)
	expect(t, code, 404, b)
	code, b = h.do("DELETE", "/api/tokens/"+tokID, ana.Token, nil)
	expect(t, code, 204, b)
	if code, _ := rpc(t, h, token, "listar_paginas", map[string]any{}); code != 401 {
		t.Fatal("token revogado continuou valendo")
	}
	var stored int
	h.auth.db.QueryRow(`SELECT COUNT(*) FROM api_tokens WHERE token_hash = ?`, token).Scan(&stored)
	if stored != 0 {
		t.Fatal("token em claro no banco")
	}
}

type fakeGen struct {
	mu   sync.Mutex
	keys []string
	fail error
}

func (f *fakeGen) factory(p, key, model string) generator {
	f.mu.Lock()
	f.keys = append(f.keys, p+"|"+key+"|"+model)
	f.mu.Unlock()
	return f
}

func (f *fakeGen) generate(_ context.Context, prompt, _, _ string) (string, []DocBlock, error) {
	if f.fail != nil {
		return "", nil, f.fail
	}
	return "Sobre " + prompt, doc(), nil
}

func TestGenerateWithOwnKey(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	gen := &fakeGen{}
	h.ai.newGen = gen.factory
	post := func(token, key string, body any) (int, []byte) {
		t.Helper()
		b, _ := json.Marshal(body)
		req := httptest.NewRequest("POST", "/api/ai/document", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if key != "" {
			req.Header.Set(legacyKey, key)
		}
		res, err := h.app.Test(req, 5000)
		if err != nil {
			t.Fatal(err)
		}
		out, _ := io.ReadAll(res.Body)
		return res.StatusCode, out
	}
	key := "sk-ant-chave-da-ana-0123456789"
	code, b := post("", key, map[string]any{"prompt": "canais"})
	expect(t, code, 401, b)
	code, b = post(ana.Token, "", map[string]any{"prompt": "canais"})
	expect(t, code, 400, b)
	code, b = post(ana.Token, "chave-qualquer", map[string]any{"prompt": "canais"})
	expect(t, code, 400, b)
	code, b = post(ana.Token, key, map[string]any{"prompt": " "})
	expect(t, code, 400, b)
	code, b = post(ana.Token, key, map[string]any{"prompt": "canais", "startY": 40})
	expect(t, code, 200, b)
	out := decode[struct {
		Title  string           `json:"title"`
		Blocks []map[string]any `json:"blocks"`
	}](t, b)
	if out.Title != "Sobre canais" || out.Blocks[0]["y"].(float64) != 40 {
		t.Fatalf("resposta: %s", b)
	}
	if len(gen.keys) != 1 || gen.keys[0] != "claude|"+key+"|teste" {
		t.Fatalf("a geração deveria usar a chave de quem pediu: %v", gen.keys)
	}
	gen.fail = errors.New("falhou")
	code, b = post(ana.Token, key, map[string]any{"prompt": "canais"})
	expect(t, code, 502, b)
	// a chave não fica em lugar nenhum do disco
	filepath.Walk(h.dir, func(p string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			if data, _ := os.ReadFile(p); bytes.Contains(data, []byte(key)) {
				t.Errorf("a chave foi gravada em %s", p)
			}
		}
		return nil
	})
}

type memStore struct {
	mu   sync.Mutex
	objs map[string][]byte
}

func (m *memStore) put(_ context.Context, k string, d []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.objs[k] = d
	return nil
}
func (m *memStore) exists(_ context.Context, k string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, ok := m.objs[k]
	return ok, nil
}
func (m *memStore) list(_ context.Context, p string) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []string
	for k := range m.objs {
		if strings.HasPrefix(k, p+"/") {
			out = append(out, k)
		}
	}
	return out, nil
}
func (m *memStore) remove(_ context.Context, k string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.objs, k)
	return nil
}

func TestEncryptedRemoteBackups(t *testing.T) {
	sealed, err := encrypt("senha-bem-comprida", []byte("SQLite format 3 segredo"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte("segredo")) {
		t.Fatal("conteúdo legível no arquivo criptografado")
	}
	if out, err := decrypt("senha-bem-comprida", sealed); err != nil || string(out) != "SQLite format 3 segredo" {
		t.Fatal(out, err)
	}
	if _, err := decrypt("outra-senha-qualquer", sealed); err == nil {
		t.Fatal("abriu com a senha errada")
	}
	sealed[len(sealed)-1] ^= 1
	if _, err := decrypt("senha-bem-comprida", sealed); err == nil {
		t.Fatal("aceitou arquivo adulterado")
	}

	dir := t.TempDir()
	db, err := openDB(filepath.Join(dir, "caderno.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.Exec(`INSERT INTO pages (id,title,created_at,updated_at) VALUES ('p','nota secreta',1,1)`)
	store := &memStore{objs: map[string][]byte{"caderno/outro/caderno-2026-01-01.db.enc": []byte("de outra pessoa")}}
	b := &backups{db: db, dir: filepath.Join(dir, "copias"), remote: &remoteConfig{store: store, prefix: "caderno", pass: "senha-bem-comprida", where: "bucket"}, remoteName: "ana"}
	start := time.Date(2026, 1, 1, 8, 0, 0, 0, time.Local)
	for i := range keepRemote + 5 {
		if err := b.run(start.AddDate(0, 0, i), false); err != nil {
			t.Fatal(err)
		}
	}
	keys, _ := store.list(context.Background(), "caderno/ana")
	slices.Sort(keys)
	if len(keys) != keepRemote || keys[0] != "caderno/ana/caderno-2026-01-06.db.enc" {
		t.Fatalf("retenção externa: %d %v", len(keys), keys[:2])
	}
	if _, ok := store.objs["caderno/outro/caderno-2026-01-01.db.enc"]; !ok {
		t.Fatal("apagou cópia de outro caderno")
	}
	if st := b.status(); st.RemoteError != "" || st.RemoteLastAt == 0 || st.Remote != "bucket" {
		t.Fatalf("status: %+v", st)
	}
	// a cópia externa, descriptografada, abre como banco do app
	plain, err := decrypt("senha-bem-comprida", store.objs[keys[len(keys)-1]])
	if err != nil {
		t.Fatal(err)
	}
	restored := filepath.Join(t.TempDir(), "caderno.db")
	os.WriteFile(restored, plain, 0o600)
	rdb, err := openDB(restored)
	if err != nil {
		t.Fatal(err)
	}
	defer rdb.Close()
	var title string
	if err := rdb.QueryRow(`SELECT title FROM pages WHERE id='p'`).Scan(&title); err != nil || title != "nota secreta" {
		t.Fatal(title, err)
	}
	// o comando de descriptografar
	in, out := filepath.Join(dir, "in.enc"), filepath.Join(dir, "out.db")
	os.WriteFile(in, store.objs[keys[0]], 0o600)
	t.Setenv("CADERNO_BACKUP_KEY", "senha-bem-comprida")
	if err := decryptCommand([]string{in, out}); err != nil {
		t.Fatal(err)
	}
	if err := decryptCommand([]string{in, out}); err == nil {
		t.Fatal("sobrescreveu um arquivo existente")
	}
}

func TestRemoteConfigFromEnv(t *testing.T) {
	t.Setenv("CADERNO_S3_ENDPOINT", "")
	if r, err := remoteFromEnv(); r != nil || err != nil {
		t.Fatal("sem endpoint deveria ficar desligado")
	}
	t.Setenv("CADERNO_S3_ENDPOINT", "https://minio.local:9000")
	t.Setenv("CADERNO_S3_BUCKET", "backups")
	t.Setenv("CADERNO_S3_ACCESS_KEY", "a")
	t.Setenv("CADERNO_S3_SECRET_KEY", "b")
	t.Setenv("CADERNO_BACKUP_KEY", "curta")
	if _, err := remoteFromEnv(); err == nil {
		t.Fatal("aceitou senha curta")
	}
	t.Setenv("CADERNO_BACKUP_KEY", "uma-senha-longa-o-bastante")
	r, err := remoteFromEnv()
	if err != nil || r.where != "backups em minio.local:9000" || r.prefix != "caderno" {
		t.Fatalf("%+v %v", r, err)
	}
}

// Em segundo plano: o pedido volta na hora e o resultado é buscado depois, só pelo dono.
func TestGenerateInBackground(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	_, bia := loginSession(h.do, "bia", "certa")
	gen := &fakeGen{}
	h.ai.newGen = gen.factory
	start := func() string {
		t.Helper()
		b, _ := json.Marshal(map[string]any{"prompt": "canais"})
		req := httptest.NewRequest("POST", "/api/ai/document?async=1", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+ana.Token)
		req.Header.Set(keyHeader, "sk-ant-chave-da-ana-0123456789")
		res, err := h.app.Test(req, 5000)
		if err != nil {
			t.Fatal(err)
		}
		out, _ := io.ReadAll(res.Body)
		expect(t, res.StatusCode, 202, out)
		return decode[struct {
			Job string `json:"job"`
		}](t, out).Job
	}
	type status struct {
		Status string         `json:"status"`
		Error  string         `json:"error"`
		Result map[string]any `json:"result"`
	}
	wait := func(id string) status {
		t.Helper()
		for range 200 {
			code, b := h.do("GET", "/api/ai/document/"+id, ana.Token, nil)
			expect(t, code, 200, b)
			if s := decode[status](t, b); s.Status != "running" {
				return s
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatal("a geração não terminou")
		return status{}
	}
	id := start()
	if s := wait(id); s.Status != "done" || s.Result["title"] != "Sobre canais" {
		t.Fatalf("resultado: %+v", s)
	}
	code, b := h.do("GET", "/api/ai/document/"+id, bia.Token, nil)
	expect(t, code, 404, b)
	code, b = h.do("GET", "/api/ai/document/naoexiste", ana.Token, nil)
	expect(t, code, 404, b)
	gen.fail = errors.New("falhou")
	if s := wait(start()); s.Status != "error" || s.Error == "" {
		t.Fatalf("erro: %+v", s)
	}
}
