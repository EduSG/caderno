package main

import (
	"encoding/json"
	"strings"
)

// extract percorre o JSON dos blocos e devolve o texto pesquisável (blocos de
// texto e textos dentro dos desenhos) e os ids das páginas citadas com [[ ]].
func extract(blocks json.RawMessage) (text string, links []string) {
	var list []struct {
		Type string          `json:"type"`
		Data json.RawMessage `json:"data"`
	}
	if json.Unmarshal(blocks, &list) != nil {
		return "", nil
	}
	var sb strings.Builder
	seen := map[string]bool{}

	var walk func(n map[string]any)
	walk = func(n map[string]any) {
		switch n["type"] {
		case "text":
			if s, ok := n["text"].(string); ok {
				sb.WriteString(s)
			}
		case "inlineMath", "blockMath":
			// a fórmula entra na busca como o LaTeX que a escreve
			attrs, _ := n["attrs"].(map[string]any)
			if latex, ok := attrs["latex"].(string); ok {
				sb.WriteString(" " + latex + " ")
			}
		case "wikilink":
			attrs, _ := n["attrs"].(map[string]any)
			if title, ok := attrs["title"].(string); ok {
				sb.WriteString(title)
			}
			if id, ok := attrs["id"].(string); ok && id != "" && !seen[id] {
				seen[id] = true
				links = append(links, id)
			}
		}
		if children, ok := n["content"].([]any); ok {
			for _, ch := range children {
				if m, ok := ch.(map[string]any); ok {
					walk(m)
				}
			}
			// separa parágrafos, mas não trechos formatados do mesmo parágrafo
			sb.WriteByte('\n')
		}
	}

	for _, b := range list {
		var data struct {
			Doc      map[string]any `json:"doc"`
			Markdown string         `json:"markdown"`
			Skeleton []struct {
				Text  string `json:"text"`
				Label struct {
					Text string `json:"text"`
				} `json:"label"`
			} `json:"skeleton"`
			Caption  string         `json:"caption"`
			Anim     map[string]any `json:"anim"`
			Wire     map[string]any `json:"wire"`
			Elements []struct {
				Text       string `json:"text"`
				CustomData struct {
					Code string `json:"code"`
				} `json:"customData"`
				IsDeleted bool `json:"isDeleted"`
			} `json:"elements"`
		}
		if json.Unmarshal(b.Data, &data) != nil {
			continue
		}
		if data.Doc != nil {
			walk(data.Doc)
		}
		for _, el := range data.Elements {
			if el.IsDeleted {
				continue
			}
			// texto solto no desenho e o código dos blocos de código (que são imagens)
			for _, s := range []string{el.Text, el.CustomData.Code} {
				if s != "" {
					sb.WriteString(s + "\n")
				}
			}
		}
		if data.Markdown != "" {
			sb.WriteString(data.Markdown + "\n")
		}
		for _, el := range data.Skeleton {
			for _, s := range []string{el.Text, el.Label.Text} {
				if s != "" {
					sb.WriteString(s + "\n")
				}
			}
		}
		if data.Caption != "" {
			sb.WriteString(data.Caption + "\n")
		}
		if data.Anim != nil {
			sb.WriteString(animationText(data.Anim) + "\n")
		}
		if data.Wire != nil {
			sb.WriteString(wireframeText(data.Wire) + "\n")
		}
	}
	return strings.TrimSpace(sb.String()), links
}

// ftsQuery transforma o que foi digitado em uma consulta FTS5 segura,
// com busca por prefixo em cada termo.
func ftsQuery(input string) string {
	var terms []string
	for _, f := range strings.Fields(input) {
		terms = append(terms, `"`+strings.ReplaceAll(f, `"`, `""`)+`"*`)
	}
	return strings.Join(terms, " ")
}
