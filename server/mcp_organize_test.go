package main

import (
	"regexp"
	"strings"
	"testing"
)

func TestMCPOrganize(t *testing.T) {
	h := newHarness(t, authConfig{}) // sem login: o MCP fica aberto em 127.0.0.1
	ids := regexp.MustCompile(`id:? ([0-9a-f]{32})`)
	call := func(tool string, args map[string]any) string {
		t.Helper()
		code, out := rpc(t, h, "", tool, args)
		if code != 200 {
			t.Fatalf("%s: %d %s", tool, code, out)
		}
		return out
	}
	area := ids.FindStringSubmatch(call("criar_area", map[string]any{"name": "Golang", "icon": "🐹"}))[1]
	if again := call("criar_area", map[string]any{"name": "golang"}); !strings.Contains(again, area) {
		t.Fatalf("criou área repetida: %s", again)
	}
	block := []map[string]any{{"kind": "text", "markdown": "oi"}}
	pai := ids.FindStringSubmatch(call("criar_pagina", map[string]any{"title": "Pai", "blocks": block}))[1]
	filho := ids.FindStringSubmatch(call("criar_pagina", map[string]any{"title": "Filho", "blocks": block}))[1]

	call("organizar_pagina", map[string]any{"id": filho, "parentId": pai, "areaId": area, "title": "Filho novo", "icon": "📘"})
	var parent, topic, title, icon string
	nb, _ := h.books.get(localOwner, false)
	if err := nb.s.db.QueryRow(`SELECT parent_id, topic_id, title, icon FROM pages WHERE id=?`, filho).Scan(&parent, &topic, &title, &icon); err != nil {
		t.Fatal(err)
	}
	if parent != pai || topic != area || title != "Filho novo" || icon != "📘" {
		t.Fatalf("não organizou: %s %s %s %s", parent, topic, title, icon)
	}
	if out := call("buscar", map[string]any{"query": "novo"}); !strings.Contains(out, filho) {
		t.Fatalf("busca não viu o título novo: %s", out)
	}
	// ciclo é recusado
	if out := call("organizar_pagina", map[string]any{"id": pai, "parentId": filho}); !strings.Contains(out, "dentro dela mesma") {
		t.Fatalf("aceitou ciclo: %s", out)
	}
	// vazio tira da área e leva para a raiz
	call("organizar_pagina", map[string]any{"id": filho, "parentId": "", "areaId": ""})
	var p2, t2 *string
	nb.s.db.QueryRow(`SELECT parent_id, topic_id FROM pages WHERE id=?`, filho).Scan(&p2, &t2)
	if p2 != nil || t2 != nil {
		t.Fatal("não voltou para a raiz")
	}
	if out := call("listar_areas", map[string]any{}); !strings.Contains(out, "🐹 Golang") {
		t.Fatalf("listar_areas: %s", out)
	}
}

func TestMCPReplacePage(t *testing.T) {
	h := newHarness(t, authConfig{})
	ids := regexp.MustCompile(`id:? ([0-9a-f]{32})`)
	_, out := rpc(t, h, "", "criar_pagina", map[string]any{"title": "P", "blocks": []map[string]any{{"kind": "text", "markdown": "antigo"}, {"kind": "text", "markdown": "também antigo"}}})
	id := ids.FindStringSubmatch(out)[1]
	_, out = rpc(t, h, "", "substituir_pagina", map[string]any{"id": id, "blocks": []map[string]any{{"kind": "text", "markdown": "novo"}}})
	if !strings.Contains(out, "substituído") {
		t.Fatal(out)
	}
	_, out = rpc(t, h, "", "ler_pagina", map[string]any{"id": id})
	if strings.Contains(out, "antigo") || !strings.Contains(out, "novo") {
		t.Fatalf("conteúdo não foi trocado: %s", out)
	}
	nb, _ := h.books.get(localOwner, false)
	var n int
	nb.s.db.QueryRow(`SELECT COUNT(*) FROM page_versions WHERE page_id=?`, id).Scan(&n)
	if n == 0 {
		t.Fatal("a versão anterior não foi guardada")
	}
}
