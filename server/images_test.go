package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"regexp"
	"strings"
	"testing"
	"time"
)

type testBlock struct {
	Type string         `json:"type"`
	Data map[string]any `json:"data"`
}

func testPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, w, h))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func upload(t *testing.T, h harness, path string, data []byte) (int, string) {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	f, _ := form.CreateFormFile("file", "print.png")
	f.Write(data)
	form.Close()
	req := httptest.NewRequest("POST", path, &body)
	req.Header.Set("Content-Type", form.FormDataContentType())
	res, err := h.app.Test(req, 10000)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(out)
}

func TestMCPImages(t *testing.T) {
	h := newHarness(t, authConfig{})
	img := testPNG(t, 400, 200)
	code, b := h.do("POST", "/api/pages", "", map[string]any{"title": "Com imagem"})
	expect(t, code, 201, b)
	id := decode[Page](t, b).ID
	page := func() (Page, []testBlock) {
		_, b := h.do("GET", "/api/pages/"+id, "", nil)
		p := decode[Page](t, b)
		return p, decode[[]testBlock](t, p.Blocks)
	}

	// base64
	_, out := rpc(t, h, "", "adicionar_imagem", map[string]any{"id": id, "data": "data:image/png;base64," + base64.StdEncoding.EncodeToString(img), "caption": "diagrama"})
	_, blocks := page()
	if len(blocks) != 1 || blocks[0].Type != "image" || blocks[0].Data["caption"] != "diagrama" {
		t.Fatalf("base64: %s / %+v", out, blocks)
	}
	assetID, _ := blocks[0].Data["assetId"].(string)
	code, got := h.do("GET", "/api/assets/"+assetID, "", nil)
	if code != 200 || !bytes.Equal(got, img) {
		t.Fatalf("imagem guardada: %d", code)
	}

	// link de envio: coloca a imagem na página e vale uma vez só
	_, out = rpc(t, h, "", "adicionar_imagem", map[string]any{"id": id, "caption": "print"})
	path := regexp.MustCompile(`/mcp/imagens/[0-9a-f]{32}`).FindString(out)
	if path == "" {
		t.Fatalf("sem link: %s", out)
	}
	if code, out := upload(t, h, path, []byte("<svg></svg>")); code != 415 {
		t.Fatalf("svg: %d %s", code, out)
	}
	// o envio que falhou não gastou o link
	if code, out := upload(t, h, path, img); code != 201 {
		t.Fatalf("envio: %d %s", code, out)
	}
	if code, _ := upload(t, h, path, img); code != 404 {
		t.Fatalf("link reaproveitado: %d", code)
	}
	if _, blocks = page(); len(blocks) != 2 || blocks[1].Data["caption"] != "print" {
		t.Fatalf("depois do envio: %+v", blocks)
	}

	// endereço: a rede interna é recusada
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.Write(img) }))
	defer source.Close()
	_, out = rpc(t, h, "", "adicionar_imagem", map[string]any{"id": id, "url": source.URL})
	if !strings.Contains(out, `"isError":true`) || !strings.Contains(out, "rede interna") {
		t.Fatalf("deveria recusar 127.0.0.1: %s", out)
	}
	allowImageAddress = func(netip.Addr) bool { return true }
	defer func() { allowImageAddress = publicAddress }()
	_, out = rpc(t, h, "", "criar_pagina", map[string]any{"title": "Nova", "blocks": []map[string]any{{"kind": "text", "markdown": "antes"}, {"kind": "image", "url": source.URL, "caption": "baixada"}}})
	if strings.Contains(out, `"isError":true`) {
		t.Fatalf("criar com imagem: %s", out)
	}
	if _, err := fetchImage(context.Background(), "file:///etc/passwd"); err == nil {
		t.Fatal("aceitou file://")
	}

	// erros não alteram a página
	for _, bad := range []map[string]any{
		{"id": id, "data": "%%%"},
		{"id": id, "data": base64.StdEncoding.EncodeToString([]byte("texto"))},
		{"id": id, "url": source.URL, "data": "aaaa"},
		{"id": id, "width": "third"},
		{"id": "nao-existe"},
	} {
		if _, out = rpc(t, h, "", "adicionar_imagem", bad); !strings.Contains(out, `"isError":true`) {
			t.Errorf("aceitou %v: %s", bad, out)
		}
	}
	if _, blocks = page(); len(blocks) != 2 {
		t.Fatalf("página mudou: %+v", blocks)
	}
}

func TestPublicAddress(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.100.100.100", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1"} {
		if publicAddress(netip.MustParseAddr(ip)) {
			t.Errorf("%s não é público", ip)
		}
	}
	for _, ip := range []string{"93.184.216.34", "2606:4700::1111"} {
		if !publicAddress(netip.MustParseAddr(ip)) {
			t.Errorf("%s é público", ip)
		}
	}
}

func TestGenerateRejectsImages(t *testing.T) {
	if _, _, err := parseDocument(`{"title":"x","blocks":[{"kind":"image","url":"http://x/y.png"}]}`); err == nil {
		t.Fatal("o botão Gerar aceitou imagem")
	}
}

func TestDeleteWithSubpagesAndIcons(t *testing.T) {
	do := testApp(t)
	create := func(body map[string]any) Page {
		code, b := do("POST", "/api/pages", "", body)
		expect(t, code, 201, b)
		return decode[Page](t, b)
	}
	root := create(map[string]any{"title": "Pai", "icon": "📚"})
	child := create(map[string]any{"title": "Filha", "parentId": root.ID})
	grand := create(map[string]any{"title": "Neta", "parentId": child.ID})
	old := create(map[string]any{"title": "Já na lixeira", "parentId": root.ID})
	other := create(map[string]any{"title": "Outra"})
	alive := func() map[string]bool {
		_, b := do("GET", "/api/pages", "", nil)
		out := map[string]bool{}
		for _, p := range decode[[]PageMeta](t, b) {
			out[p.ID] = true
		}
		return out
	}
	code, b := do("DELETE", "/api/pages/"+old.ID, "", nil)
	expect(t, code, 204, b)
	time.Sleep(5 * time.Millisecond)

	code, b = do("DELETE", "/api/pages/"+root.ID+"?subpages=1", "", nil)
	expect(t, code, 204, b)
	if got := alive(); len(got) != 1 || !got[other.ID] {
		t.Fatalf("excluir com subpáginas: %v", got)
	}
	code, b = do("DELETE", "/api/pages/"+root.ID+"?subpages=1", "", nil)
	expect(t, code, 404, b)

	// volta o grupo, mas não o que já estava na lixeira antes
	code, b = do("POST", "/api/pages/"+root.ID+"/restore", "", nil)
	expect(t, code, 204, b)
	if got := alive(); len(got) != 4 || !got[grand.ID] || got[old.ID] {
		t.Fatalf("restaurar: %v", got)
	}
	// sem subpages=1 só a própria página sai
	code, b = do("DELETE", "/api/pages/"+child.ID, "", nil)
	expect(t, code, 204, b)
	if got := alive(); got[child.ID] || !got[grand.ID] {
		t.Fatalf("excluir só uma: %v", got)
	}

	// ícone: salvar sem o campo mantém, vazio remove, texto longo é recusado
	icon := func() string {
		_, b := do("GET", "/api/pages/"+root.ID, "", nil)
		return decode[Page](t, b).Icon
	}
	code, b = do("PUT", "/api/pages/"+root.ID, "", map[string]any{"title": "Pai", "version": 1})
	expect(t, code, 200, b)
	if icon() != "📚" {
		t.Fatal("ícone perdido: " + icon())
	}
	code, b = do("PUT", "/api/pages/"+root.ID, "", map[string]any{"title": "Pai", "icon": "", "version": 2})
	expect(t, code, 200, b)
	if icon() != "" {
		t.Fatal("ícone não removido")
	}
	code, b = do("POST", "/api/pages", "", map[string]any{"title": "x", "icon": strings.Repeat("a", 40)})
	expect(t, code, 400, b)

	code, b = do("POST", "/api/topics", "", map[string]any{"name": "Go", "color": "#5aa", "icon": "👨‍👩‍👧‍👦"})
	expect(t, code, 201, b)
	topic := decode[Topic](t, b)
	code, b = do("PUT", "/api/topics/"+topic.ID, "", map[string]any{"name": "Golang", "color": "#5aa"})
	expect(t, code, 204, b)
	_, b = do("GET", "/api/topics", "", nil)
	if list := decode[[]Topic](t, b); *list[0].Icon != "👨‍👩‍👧‍👦" || list[0].Name != "Golang" {
		t.Fatalf("área: %s", b)
	}
}
