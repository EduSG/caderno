package main

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/anthropics/anthropic-sdk-go/v2"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func fakeDeepSeek(t *testing.T, status int, reply any) (*deepSeekGenerator, *map[string]any) {
	t.Helper()
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer sk-deepseek-0123456789abcdef" {
			w.WriteHeader(401)
			return
		}
		json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(reply)
	}))
	t.Cleanup(srv.Close)
	g := newDeepSeekGenerator("sk-deepseek-0123456789abcdef", "deepseek-v4-pro")
	g.baseURL = srv.URL
	return g, &got
}

func TestDeepSeekGenerator(t *testing.T) {
	args, _ := json.Marshal(map[string]any{"title": "Canais", "blocks": doc()})
	g, got := fakeDeepSeek(t, 200, map[string]any{"choices": []any{map[string]any{"finish_reason": "tool_calls", "message": map[string]any{
		"tool_calls": []any{map[string]any{"type": "function", "function": map[string]any{"name": "write_document", "arguments": string(args)}}}}}}})
	title, blocks, err := g.generate(context.Background(), "canais", "Go", "texto atual")
	if err != nil || title != "Canais" || len(blocks) != 3 {
		t.Fatalf("%q %d %v", title, len(blocks), err)
	}
	req := *got
	if req["model"] != "deepseek-v4-pro" || !strings.Contains(req["messages"].([]any)[1].(map[string]any)["content"].(string), "texto atual") {
		t.Fatalf("pedido: %v", req)
	}
	tool := req["tools"].([]any)[0].(map[string]any)["function"].(map[string]any)
	if tool["name"] != "write_document" || tool["parameters"].(map[string]any)["type"] != "object" {
		t.Fatalf("ferramenta: %v", tool)
	}

	for name, tc := range map[string]struct {
		status int
		reply  any
		want   string
	}{
		"chave recusada": {401, map[string]any{}, "401"},
		"sem saldo":      {402, map[string]any{}, "402"},
		"cortado":        {200, map[string]any{"choices": []any{map[string]any{"finish_reason": "length", "message": map[string]any{}}}}, "grande demais"},
		"sem ferramenta": {200, map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]any{"content": "olá"}}}}, "não entregou"},
		"json inválido":  {200, map[string]any{"choices": []any{map[string]any{"message": map[string]any{"tool_calls": []any{map[string]any{"function": map[string]any{"name": "write_document", "arguments": `{"title":`}}}}}}}, "inválida"},
	} {
		g, _ := fakeDeepSeek(t, tc.status, tc.reply)
		if _, _, err := g.generate(context.Background(), "x", "", ""); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// JSON no texto, sem chamada de ferramenta, também vale
	g, _ = fakeDeepSeek(t, 200, map[string]any{"choices": []any{map[string]any{"message": map[string]any{"content": string(args)}}}})
	if _, _, err := g.generate(context.Background(), "x", "", ""); err != nil {
		t.Fatal(err)
	}
}

func TestProvidersRoute(t *testing.T) {
	kc := newFakeManager(t)
	h := newHarness(t, authConfig{managerURL: kc.url, realm: "seygo"})
	_, ana := loginSession(h.do, "ana", "certa")
	gen := &fakeGen{}
	h.ai.newGen = gen.factory
	post := func(headers map[string]string) int {
		b, _ := json.Marshal(map[string]any{"prompt": "canais"})
		req := httptest.NewRequest("POST", "/api/ai/document", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+ana.Token)
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		res, _ := h.app.Test(req, 5000)
		io.ReadAll(res.Body)
		return res.StatusCode
	}
	ds := "sk-deepseek-0123456789abcdef"
	cases := []struct {
		headers map[string]string
		want    int
	}{
		{map[string]string{providerHeader: "deepseek", keyHeader: ds}, 200},
		{map[string]string{providerHeader: "deepseek", keyHeader: ds, modelHeader: "deepseek-flash"}, 200},
		{map[string]string{providerHeader: "deepseek", keyHeader: ds, modelHeader: "gpt-qualquer"}, 400},
		{map[string]string{providerHeader: "deepseek", keyHeader: "sk-curta"}, 400},
		{map[string]string{providerHeader: "openai", keyHeader: ds}, 400},
		{map[string]string{legacyKey: "sk-ant-chave-antiga-0123456789"}, 200}, // app 0.4.0
	}
	for i, c := range cases {
		if got := post(c.headers); got != c.want {
			t.Errorf("caso %d: %d, esperado %d", i, got, c.want)
		}
	}
	want := []string{"deepseek|" + ds + "|deepseek-v4-pro", "deepseek|" + ds + "|deepseek-flash", "claude|sk-ant-chave-antiga-0123456789|teste"}
	if strings.Join(gen.keys, ",") != strings.Join(want, ",") {
		t.Fatalf("geradores: %v", gen.keys)
	}
}

// O motivo da API chega para quem pediu, sem chaves; falta de crédito vira uma explicação.
func TestGenFailureShowsReason(t *testing.T) {
	_, msg := genFailure("Claude", &anthropic.Error{StatusCode: 400, Message: "Your credit balance is too low to access the Anthropic API."})
	if !strings.Contains(msg, "sem créditos") {
		t.Errorf("crédito: %s", msg)
	}
	_, msg = genFailure("Claude", &anthropic.Error{StatusCode: 400, Message: "model: unknown model sk-ant-api03-segredo123"})
	if !strings.Contains(msg, "unknown model") || strings.Contains(msg, "segredo123") {
		t.Errorf("motivo: %s", msg)
	}
	_, msg = genFailure("DeepSeek", &deepSeekError{status: 402, message: "Insufficient Balance"})
	if !strings.Contains(msg, "sem créditos") {
		t.Errorf("deepseek: %s", msg)
	}
	_, msg = genFailure("Claude", &anthropic.Error{StatusCode: 500})
	if !strings.Contains(msg, "não respondeu") {
		t.Errorf("sem motivo: %s", msg)
	}
}
