package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func wireJSON(t *testing.T, s string) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestValidateWireframe(t *testing.T) {
	ok := wireJSON(t, `{"device":"mobile","screens":[
		{"name":"Login","items":[{"kind":"input","text":"E-mail","req":"Formato de e-mail"},{"kind":"button","text":"Entrar","to":"Início"}]},
		{"id":"home","name":"Início","items":[]}]}`)
	if err := validateWireframe(ok); err != nil {
		t.Fatal(err)
	}
	bad := map[string]string{
		`{"screens":[]}`: "pelo menos uma tela",
		`{"device":"tv","screens":[{"items":[]}]}`:                                  `device "tv"`,
		`{"screens":[{"items":[{"kind":"carrossel"}]}]}`:                            `tela 1, componente 1: kind "carrossel"`,
		`{"screens":[{"items":[{"kind":"button","variant":"azul"}]}]}`:              `variant "azul"`,
		`{"screens":[{"items":[{"kind":"button","to":"Nada"}]}]}`:                   `"Nada" não aponta`,
		`{"screens":[{"items":[{"kind":"button","req":{"kind":"x","text":"a"}}]}]}`: "func, rule ou nfr",
		`{"screens":[{"name":"A"}]}`:                                                "falta a lista items",
	}
	for in, want := range bad {
		err := validateWireframe(wireJSON(t, in))
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: esperava %q, veio %v", in, want, err)
		}
	}
}

func TestWireframeDocBlock(t *testing.T) {
	w := wireJSON(t, `{"title":"Clientes","screens":[
		{"name":"Lista","note":"Atendentes consultam.","items":[
			{"kind":"button","text":"Novo","x":900,"y":80,"req":{"kind":"func","text":"Abre o cadastro"},"to":"Cadastro"},
			{"kind":"search","x":24,"y":80,"req":"Busca por nome"},
			{"kind":"table","text":"Nome, E-mail","x":24,"y":140,"req":{"kind":"nfr","text":"Carrega em até 1 s"}}]},
		{"name":"Cadastro","items":[{"kind":"input","text":"CPF","req":{"kind":"rule","text":"CPF único"}}]}]}`)
	blocks := []DocBlock{{Kind: "wireframe", Wireframe: w}}
	if err := validateDoc(blocks); err != nil {
		t.Fatal(err)
	}
	out := layoutDoc(blocks, 0)
	if out[0]["type"] != "wire" || out[0]["data"].(map[string]any)["wire"] == nil || out[0]["h"] != wireRows(w, 24) {
		t.Fatalf("bloco inesperado: %v", out[0])
	}
	sum := wireframeSummary(w)
	for _, want := range []string{
		"[wireframe (desktop, 2 telas): Clientes]",
		"#### Tela: Lista\n\nAtendentes consultam.",
		`Botão "Novo" → Cadastro`,
		// mesma numeração do app: por tipo, na ordem de leitura
		"- **RF01** (Busca): Busca por nome",
		`- **RF02** (Botão "Novo"): Abre o cadastro → leva a "Cadastro"`,
		"- **RNF01** (Tabela): Carrega em até 1 s",
		`- **RN01** (Campo "CPF"): CPF único`,
	} {
		if !strings.Contains(sum, want) {
			t.Errorf("faltou %q em:\n%s", want, sum)
		}
	}
	if txt := wireframeText(w); !strings.Contains(txt, "CPF único") || !strings.Contains(txt, "Atendentes") {
		t.Errorf("texto da busca: %s", txt)
	}
}

func TestWireframeCases(t *testing.T) {
	w := wireJSON(t, `{"flow":"flowchart TD\n  A-->B","screens":[
		{"name":"Login","items":[{"kind":"button","text":"Entrar","cases":[
			{"kind":"ok","if":"credenciais válidas","to":"Painel"},
			{"kind":"error","if":"senha errada","then":"mostra o erro"}]}]},
		{"name":"Painel","items":[]}]}`)
	if err := validateWireframe(w); err != nil {
		t.Fatal(err)
	}
	sum := wireframeSummary(w)
	for _, want := range []string{"- Botão \"Entrar\":", "  - ✓ credenciais válidas → Painel", "  - ✗ senha errada: mostra o erro", "```mermaid\nflowchart TD"} {
		if !strings.Contains(sum, want) {
			t.Errorf("faltou %q em:\n%s", want, sum)
		}
	}
	bad := map[string]string{
		`{"screens":[{"items":[{"kind":"button","cases":[{"kind":"boom","if":"x"}]}]}]}`: "ok, error ou alt",
		`{"screens":[{"items":[{"kind":"button","cases":[{"kind":"ok"}]}]}]}`:            "falta a condição",
		`{"screens":[{"items":[{"kind":"button","cases":[{"if":"x","to":"Nada"}]}]}]}`:   `"Nada", que não é nenhuma tela`,
	}
	for in, want := range bad {
		if err := validateWireframe(wireJSON(t, in)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: esperava %q, veio %v", in, want, err)
		}
	}
}

func TestWireframeStyle(t *testing.T) {
	ok := wireJSON(t, `{"screens":[{"bg":"#f8fafc","items":[{"kind":"button","style":{"fill":"#2563eb","ink":"#fff","stroke":"transparent","radius":12,"shadow":"md","bold":true}}]}]}`)
	if err := validateWireframe(ok); err != nil {
		t.Fatal(err)
	}
	bad := map[string]string{
		`{"screens":[{"items":[{"kind":"button","style":{"fill":"azul"}}]}]}`: `style.fill "azul" não é uma cor`,
		`{"screens":[{"items":[{"kind":"button","style":{"dash":"wavy"}}]}]}`: "solid, dashed ou dotted",
		`{"screens":[{"items":[{"kind":"button","style":{"shadow":"xl"}}]}]}`: "sm, md ou lg",
		`{"screens":[{"bg":"red","items":[]}]}`:                               `bg "red" não é uma cor`,
	}
	for in, want := range bad {
		if err := validateWireframe(wireJSON(t, in)); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: esperava %q, veio %v", in, want, err)
		}
	}
}
