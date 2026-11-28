package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/golang-jwt/jwt/v5"
)

func TestEachUserHasOwnNotebook(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	do := h.do
	enter := func(user string) session {
		t.Helper()
		code, s := loginSession(do, user, "certa")
		if code != 200 || s.Token == "" || !ownerKey.MatchString(s.Owner) {
			t.Fatalf("login %s: %d %+v", user, code, s)
		}
		return s
	}
	ana, bia := enter("ana"), enter("bia")
	if ana.Owner == bia.Owner {
		t.Fatal("duas pessoas no mesmo caderno")
	}

	// Ana cria um pouco de tudo
	secret := "segredo-da-ana"
	_, b := do("POST", "/api/pages", ana.Token, map[string]any{"title": secret, "tags": []string{secret}})
	page := decode[Page](t, b)
	do("POST", "/api/topics", ana.Token, map[string]any{"name": secret, "color": "#000"})
	do("POST", "/api/sources", ana.Token, map[string]any{"title": secret, "kind": "livro", "status": "fila"})
	do("POST", "/api/views", ana.Token, map[string]any{"name": secret, "config": map[string]any{}})
	do("POST", "/api/templates", ana.Token, map[string]any{"name": secret, "blocks": []any{textBlock("a", secret)}})
	do("POST", "/api/cards", ana.Token, map[string]any{"pageId": page.ID, "front": secret, "back": secret})
	do("POST", "/api/sessions", ana.Token, map[string]any{})

	// Bia não vê nada disso, por nenhuma rota de leitura
	for _, path := range []string{"/api/pages", "/api/pages?trash=1", "/api/topics", "/api/sources", "/api/views", "/api/templates",
		"/api/cards", "/api/cards/due", "/api/sessions", "/api/reviews", "/api/search?q=segredo", "/api/pages/" + page.ID + "/versions"} {
		code, b := do("GET", path, bia.Token, nil)
		expect(t, code, 200, b)
		if strings.TrimSpace(string(b)) != "[]" {
			t.Errorf("%s vazou: %s", path, b)
		}
	}
	// nem alcança a página da Ana sabendo o id
	for _, r := range []struct{ method, path string }{
		{"GET", "/api/pages/" + page.ID}, {"PUT", "/api/pages/" + page.ID}, {"PATCH", "/api/pages/" + page.ID + "/status"},
		{"DELETE", "/api/pages/" + page.ID}, {"POST", "/api/pages/" + page.ID + "/restore"},
	} {
		code, b := do(r.method, r.path, bia.Token, map[string]any{"title": "invadida", "status": "revisar", "version": 1})
		expect(t, code, 404, b)
	}
	// backup e exportação trazem só o próprio caderno
	for _, path := range []string{"/api/backup", "/api/export/markdown"} {
		code, b := do("GET", path, bia.Token, nil)
		if code != 200 || bytes.Contains(b, []byte(secret)) {
			t.Fatalf("%s da Bia: %d", path, code)
		}
	}
	_, b = do("GET", "/api/backup", ana.Token, nil)
	if !bytes.Contains(b, []byte(secret)) {
		t.Fatal("o backup da Ana deveria conter os dados dela")
	}
	_, b = do("GET", "/api/pages/"+page.ID, ana.Token, nil)
	if decode[Page](t, b).Title != secret {
		t.Fatal("a página da Ana mudou")
	}
	// os arquivos ficam em pastas separadas
	for _, owner := range []string{ana.Owner, bia.Owner} {
		if _, err := os.Stat(filepath.Join(h.dir, "users", owner, "caderno.db")); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(filepath.Join(h.dir, "caderno.db")); err == nil {
		t.Fatal("com login não pode existir caderno compartilhado")
	}

	// CPF ou e-mail da mesma conta caem no mesmo caderno
	byCPF, byEmail := enter("123.456.789-09"), enter("dono@exemplo.com")
	if byCPF.Owner != byEmail.Owner {
		t.Fatal("CPF e e-mail abriram cadernos diferentes")
	}
}

func TestImagesBelongToTheNotebook(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	_, bia := loginSession(h.do, "bia", "certa")

	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	part, _ := w.CreateFormFile("file", "a.png")
	part.Write([]byte("\x89PNG\r\n\x1a\n0000"))
	w.Close()
	req := httptest.NewRequest("POST", "/api/assets", &body)
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+ana.Token)
	res, err := h.app.Test(req, 5000)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(res.Body)
	expect(t, res.StatusCode, 201, raw)
	var out struct{ ID string }
	json.Unmarshal(raw, &out)

	code, b := h.do("GET", "/api/assets/"+out.ID+"?o="+ana.Owner, "", nil)
	expect(t, code, 200, b)
	missing := strings.Repeat("f", 32)
	for _, owner := range []string{bia.Owner, missing, "", "..", "..%2F..", "../" + ana.Owner} {
		code, b := h.do("GET", "/api/assets/"+out.ID+"?o="+owner, "", nil)
		expect(t, code, 404, b)
	}
	if _, err := os.Stat(filepath.Join(h.dir, "users", missing)); err == nil {
		t.Fatal("pedir uma imagem criou um caderno")
	}
}

func TestSecurityHeadersAndUnknownRoutes(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	req := httptest.NewRequest("GET", "/api/pages", nil)
	req.Header.Set("Authorization", "Bearer "+ana.Token)
	req.Header.Set("Origin", "http://localhost:5180")
	res, err := h.app.Test(req, 5000)
	if err != nil {
		t.Fatal(err)
	}
	for header, want := range map[string]string{"X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "http://localhost:5180"} {
		if got := res.Header.Get(header); got != want {
			t.Errorf("%s = %q", header, got)
		}
	}
	code, b := h.do("GET", "/api/nao-existe", ana.Token, nil)
	expect(t, code, 404, b)
	code, b = h.do("GET", "/api/nao-existe", "", nil)
	expect(t, code, 401, b)
}

func TestTokenWithoutSubjectIsRejected(t *testing.T) {
	kc := newFakeManager(t)
	kc.claims = func(u string) jwt.MapClaims {
		return jwt.MapClaims{"typ": "Bearer", "preferred_username": u, "exp": 4102444800}
	}
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	if code, s := loginSession(h.do, "ana", "certa"); code == 200 || s.Token != "" {
		t.Fatalf("aceitou token sem sub: %d", code)
	}
}
