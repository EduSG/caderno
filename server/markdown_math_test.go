package main

import (
	"strings"
	"testing"
)

func TestMarkdownMathAndMarks(t *testing.T) {
	doc := `{"type":"doc","content":[
		{"type":"paragraph","content":[
			{"type":"text","text":"2"},{"type":"text","text":"10","marks":[{"type":"superscript"}]},
			{"type":"text","text":", H"},{"type":"text","text":"2","marks":[{"type":"subscript"}]},{"type":"text","text":"O, "},
			{"type":"text","text":"importante","marks":[{"type":"highlight"}]},{"type":"text","text":" e "},
			{"type":"text","text":"sublinhado","marks":[{"type":"underline"}]},{"type":"text","text":": "},
			{"type":"inlineMath","attrs":{"latex":"\\log_2 n"}}]},
		{"type":"blockMath","attrs":{"latex":"\\frac{a}{b}"}},
		{"type":"blockMath","attrs":{"latex":"  "}}]}`
	got := mdWriter{linkName: func(string) (string, bool) { return "", false }}.document([]byte(doc))
	want := "2<sup>10</sup>, H<sub>2</sub>O, ==importante== e <u>sublinhado</u>: $\\log_2 n$\n\n$$\n\\frac{a}{b}\n$$"
	if got != want {
		t.Fatalf("got\n%s\nwant\n%s", got, want)
	}
	text, _ := extract([]byte(`[{"type":"text","data":{"doc":` + doc + `}}]`))
	if !strings.Contains(text, `\log_2 n`) || !strings.Contains(text, `\frac{a}{b}`) {
		t.Fatalf("fórmulas fora da busca: %q", text)
	}
}
