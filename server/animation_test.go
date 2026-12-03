package main

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

func TestMCPAnimation(t *testing.T) {
	h := newHarness(t, authConfig{})
	ids := regexp.MustCompile(`id:? ([0-9a-f]{32})`)
	call := func(tool string, args map[string]any) string {
		t.Helper()
		code, out := rpc(t, h, "", tool, args)
		if code != 200 {
			t.Fatalf("%s: %d %s", tool, code, out)
		}
		return out
	}
	anim := map[string]any{
		"kind":  "array",
		"title": "Troca simples",
		"code":  map[string]any{"lang": "python", "source": "v[0], v[1] = v[1], v[0]"},
		"steps": []any{
			map[string]any{"values": []any{2, 1}, "marks": map[string]any{"0": "compare", "1": "compare"}, "note": "2 maior que 1", "line": 1},
			map[string]any{"values": []any{1, 2}, "marks": map[string]any{"0": "swap", "1": "swap"}, "note": "trocados de lugar"},
		},
	}
	out := call("criar_pagina", map[string]any{"title": "Animada", "blocks": []map[string]any{
		{"kind": "text", "markdown": "Uma troca."},
		{"kind": "animation", "animation": anim},
	}})
	id := ids.FindStringSubmatch(out)[1]

	nb, _ := h.books.get(localOwner, false)
	var raw string
	if err := nb.s.db.QueryRow(`SELECT blocks FROM pages WHERE id=?`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var blocks []struct {
		Type string
		H    int
		Data map[string]any
	}
	if err := json.Unmarshal([]byte(raw), &blocks); err != nil {
		t.Fatal(err)
	}
	if len(blocks) != 2 || blocks[1].Type != "anim" || blocks[1].Data["anim"] == nil || blocks[1].H != 58 {
		t.Fatalf("bloco de animação errado: %s", raw)
	}
	if out := call("buscar", map[string]any{"query": "trocados"}); !strings.Contains(out, id) {
		t.Fatalf("a busca não viu as notas da animação: %s", out)
	}
	if out := call("ler_pagina", map[string]any{"id": id}); !strings.Contains(out, "[animação (array, 2 passos): Troca simples]") || !strings.Contains(out, "2. trocados de lugar") {
		t.Fatalf("ler_pagina sem a animação: %s", out)
	}

	bad := []struct {
		anim map[string]any
		want string
	}{
		{map[string]any{"kind": "video", "steps": []any{map[string]any{}}}, `animation.kind`},
		{map[string]any{"kind": "array", "steps": []any{}}, "1 a 500 passos"},
		{map[string]any{"kind": "array", "steps": []any{map[string]any{"values": []any{1}, "marks": map[string]any{"0": "pisca"}}}}, "pisca"},
		{map[string]any{"kind": "graph", "nodes": []any{map[string]any{"id": "a"}}, "edges": []any{map[string]any{"from": "a", "to": "b"}}, "steps": []any{map[string]any{}}}, "aresta 1"},
		{map[string]any{"kind": "graph", "nodes": []any{map[string]any{"id": "a"}}, "steps": []any{map[string]any{"show": []any{"z"}}}}, "nó z"},
		{map[string]any{"kind": "stack", "steps": []any{map[string]any{"frames": []any{map[string]any{"vars": map[string]any{}}}}}}, "quadro 1 precisa de name"},
		{map[string]any{"kind": "flow", "nodes": []any{map[string]any{"id": "a", "type": "nuvem"}}, "steps": []any{map[string]any{}}}, "nuvem"},
		{map[string]any{"kind": "flow", "nodes": []any{map[string]any{"id": "a"}}, "steps": []any{map[string]any{"packets": []any{map[string]any{"from": "a", "to": "x"}}}}}, "mensagem 1"},
		{map[string]any{"kind": "flow", "nodes": []any{map[string]any{"id": "a"}}, "steps": []any{map[string]any{"packets": []any{map[string]any{"from": "a", "to": "a", "hop": 9}}}}}, "hop"},
	}
	for _, c := range bad {
		out := call("adicionar_a_pagina", map[string]any{"id": id, "blocks": []map[string]any{{"kind": "animation", "animation": c.anim}}})
		if !strings.Contains(out, c.want) {
			t.Errorf("esperava erro com %q, veio: %s", c.want, out)
		}
	}
	flow := map[string]any{
		"kind":  "flow",
		"title": "LB",
		"nodes": []any{map[string]any{"id": "c", "type": "client"}, map[string]any{"id": "lb", "type": "lb"}, map[string]any{"id": "s1", "type": "service"}},
		"links": []any{map[string]any{"from": "c", "to": "lb"}, map[string]any{"from": "lb", "to": "s1"}},
		"steps": []any{map[string]any{
			"packets": []any{map[string]any{"from": "c", "to": "lb", "kind": "request"}, map[string]any{"from": "lb", "to": "s1", "kind": "request", "hop": 1}},
			"nodes":   map[string]any{"s1": "busy"},
			"labels":  map[string]any{"s1": "1 conexão"},
			"items":   map[string]any{"lb": []any{"#1"}},
			"note":    "balanceando a carga",
		}},
	}
	if out := call("adicionar_a_pagina", map[string]any{"id": id, "blocks": []map[string]any{{"kind": "animation", "animation": flow}}}); !strings.Contains(out, "acrescentado") {
		t.Fatalf("recusou um fluxo válido: %s", out)
	}
	if out := call("buscar", map[string]any{"query": "balanceando"}); !strings.Contains(out, id) {
		t.Fatalf("a busca não viu a nota do fluxo: %s", out)
	}
	if out := call("adicionar_a_pagina", map[string]any{"id": id, "blocks": []map[string]any{{"kind": "animation"}}}); !strings.Contains(out, "falta o campo animation") {
		t.Errorf("aceitou animação vazia: %s", out)
	}
}
