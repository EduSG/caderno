package main

import (
	"encoding/json"
	"math"
	"testing"
)

func TestRouteArrows(t *testing.T) {
	var els []map[string]any
	json.Unmarshal([]byte(`[
	 {"type":"rectangle","id":"a","x":0,"y":0,"width":100,"height":50},
	 {"type":"ellipse","id":"b","x":300,"y":0,"width":100,"height":50},
	 {"type":"arrow","x":0,"y":0,"start":{"id":"a"},"end":{"id":"b"}},
	 {"type":"arrow","x":5,"y":5,"start":{"id":"a"},"end":{"id":"nao-existe"}}]`), &els)
	routeArrows(els)
	a := els[2]
	if a["x"].(float64) != 106 || a["y"].(float64) != 25 {
		t.Fatalf("início da seta: %v,%v", a["x"], a["y"])
	}
	end := a["points"].([]any)[1].([]any)
	if math.Abs(end[0].(float64)-188) > 0.01 || end[1].(float64) != 0 {
		t.Fatalf("fim da seta: %v", end)
	}
	if els[3]["x"].(float64) != 5 {
		t.Fatal("seta com forma inexistente deveria ficar como veio")
	}
}

func TestTextRowsCloseToMeasured(t *testing.T) {
	// alturas medidas no app (linhas de 8 px) para textos reais
	code := "```go\n" + repeat("x := 1\n", 57) + "```"
	if r := textRows(code, 24); r < 160 || r > 175 {
		t.Fatalf("57 linhas de código: %d (medido 167)", r)
	}
	if r := textRows("## Título\n\nUm parágrafo curto.", 24); r < 12 || r > 22 {
		t.Fatalf("título + parágrafo: %d", r)
	}
}

func repeat(s string, n int) (out string) {
	for range n {
		out += s
	}
	return
}
