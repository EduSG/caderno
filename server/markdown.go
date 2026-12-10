package main

import (
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Conversão do documento do editor (JSON do TipTap) para Markdown.

type mdNode struct {
	Type    string         `json:"type"`
	Text    string         `json:"text"`
	Attrs   map[string]any `json:"attrs"`
	Content []mdNode       `json:"content"`
	Marks   []struct {
		Type  string         `json:"type"`
		Attrs map[string]any `json:"attrs"`
	} `json:"marks"`
}

func attr(m map[string]any, key string) string {
	s, _ := m[key].(string)
	return s
}

type mdWriter struct {
	// linkName devolve o nome do arquivo da página citada, se ela for exportada
	linkName func(id string) (string, bool)
}

var (
	mdSpecial   = regexp.MustCompile("([\\\\`*_\\[\\]<])")
	mdLineStart = regexp.MustCompile(`^(\s*)([#>+-]|\d+[.)])(\s|$)`)
)

func escapeText(s string) string { return mdSpecial.ReplaceAllString(s, `\$1`) }

// escapeLineStart impede que um parágrafo comum vire título, lista ou citação.
func escapeLineStart(line string) string {
	m := mdLineStart.FindStringSubmatchIndex(line)
	if m == nil {
		return line
	}
	// em "1." a barra vai antes do ponto; nos demais, antes do próprio símbolo
	at := m[4]
	if line[at] >= '0' && line[at] <= '9' {
		at = m[5] - 1
	}
	return line[:at] + `\` + line[at:]
}

func codeSpan(s string) string {
	fence := "`"
	for strings.Contains(s, fence) {
		fence += "`"
	}
	if strings.HasPrefix(s, "`") || strings.HasSuffix(s, "`") {
		s = " " + s + " "
	}
	return fence + s + fence
}

func codeFence(code, lang string) string {
	fence := "```"
	for strings.Contains(code, fence) {
		fence += "`"
	}
	return fence + lang + "\n" + strings.TrimRight(code, "\n") + "\n" + fence
}

type run struct {
	text, link string
	marks      []string
}

func (w mdWriter) inline(nodes []mdNode) string {
	var runs []run
	var out strings.Builder
	flush := func() {
		for _, r := range runs {
			core := strings.TrimSpace(r.text)
			if core == "" {
				out.WriteString(r.text)
				continue
			}
			// espaços ficam fora das marcas, senão o Markdown não as reconhece
			lead := r.text[:strings.Index(r.text, core)]
			tail := r.text[len(lead)+len(core):]
			if slices.Contains(r.marks, "code") {
				core = codeSpan(core)
			} else {
				core = escapeText(core)
				for _, m := range []struct{ mark, token string }{{"italic", "*"}, {"bold", "**"}, {"strike", "~~"}, {"highlight", "=="}} {
					if slices.Contains(r.marks, m.mark) {
						core = m.token + core + m.token
					}
				}
				// sem sintaxe própria no Markdown: HTML, que o Obsidian e o GitHub entendem
				for _, m := range []struct{ mark, tag string }{{"underline", "u"}, {"superscript", "sup"}, {"subscript", "sub"}} {
					if slices.Contains(r.marks, m.mark) {
						core = "<" + m.tag + ">" + core + "</" + m.tag + ">"
					}
				}
			}
			if r.link != "" {
				core = "[" + core + "](<" + strings.ReplaceAll(r.link, ">", "%3E") + ">)"
			}
			out.WriteString(lead + core + tail)
		}
		runs = nil
	}
	for _, n := range nodes {
		switch n.Type {
		case "text":
			r := run{text: n.Text}
			for _, m := range n.Marks {
				if m.Type == "link" {
					r.link = attr(m.Attrs, "href")
				} else {
					r.marks = append(r.marks, m.Type)
				}
			}
			slices.Sort(r.marks)
			if k := len(runs) - 1; k >= 0 && runs[k].link == r.link && slices.Equal(runs[k].marks, r.marks) {
				runs[k].text += r.text
			} else {
				runs = append(runs, r)
			}
		case "hardBreak":
			flush()
			out.WriteString("\n")
		case "inlineMath":
			flush()
			if latex := strings.TrimSpace(attr(n.Attrs, "latex")); latex != "" {
				out.WriteString("$" + latex + "$")
			}
		case "wikilink":
			flush()
			title, label := attr(n.Attrs, "title"), attr(n.Attrs, "label")
			name, ok := w.linkName(attr(n.Attrs, "id"))
			switch {
			case !ok:
				out.WriteString(escapeText(cmpOr(label, title)))
			case label != "" && label != name:
				out.WriteString("[[" + name + "|" + strings.NewReplacer("[", "", "]", "", "|", "-").Replace(label) + "]]")
			default:
				out.WriteString("[[" + name + "]]")
			}
		}
	}
	flush()
	return out.String()
}

func cmpOr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func indent(s, first, rest string) string {
	lines := strings.Split(s, "\n")
	for i := range lines {
		prefix := rest
		if i == 0 {
			prefix = first
		}
		if lines[i] == "" {
			prefix = strings.TrimRight(prefix, " ")
		}
		lines[i] = prefix + lines[i]
	}
	return strings.Join(lines, "\n")
}

func (w mdWriter) blocks(nodes []mdNode, sep string) string {
	var out []string
	for _, n := range nodes {
		if s := w.block(n); s != "" {
			out = append(out, s)
		}
	}
	return strings.Join(out, sep)
}

func (w mdWriter) block(n mdNode) string {
	switch n.Type {
	case "paragraph":
		lines := strings.Split(w.inline(n.Content), "\n")
		for i := range lines {
			lines[i] = escapeLineStart(lines[i])
		}
		return strings.Join(lines, "\n")
	case "heading":
		level, _ := n.Attrs["level"].(float64)
		return strings.Repeat("#", max(1, int(level))) + " " + w.inline(n.Content)
	case "codeBlock":
		var code strings.Builder
		for _, c := range n.Content {
			code.WriteString(c.Text)
		}
		return codeFence(code.String(), attr(n.Attrs, "language"))
	case "blockquote":
		return indent(w.blocks(n.Content, "\n\n"), "> ", "> ")
	case "horizontalRule":
		return "---"
	case "blockMath":
		if latex := strings.TrimSpace(attr(n.Attrs, "latex")); latex != "" {
			return "$$\n" + latex + "\n$$"
		}
		return ""
	case "bulletList", "orderedList", "taskList":
		start := 1
		if v, ok := n.Attrs["start"].(float64); ok {
			start = int(v)
		}
		var items []string
		for i, item := range n.Content {
			marker := "- "
			if n.Type == "orderedList" {
				marker = strconv.Itoa(start+i) + ". "
			}
			pad := strings.Repeat(" ", len(marker))
			if n.Type == "taskList" {
				box := "[ ] "
				if done, _ := item.Attrs["checked"].(bool); done {
					box = "[x] "
				}
				items = append(items, indent(w.blocks(item.Content, "\n"), marker+box, pad))
			} else {
				items = append(items, indent(w.blocks(item.Content, "\n"), marker, pad))
			}
		}
		return strings.Join(items, "\n")
	case "table":
		var rows []string
		for i, row := range n.Content {
			var cells []string
			for _, cell := range row.Content {
				text := strings.ReplaceAll(w.blocks(cell.Content, " "), "\n", " ")
				cells = append(cells, strings.ReplaceAll(text, "|", `\|`))
			}
			rows = append(rows, "| "+strings.Join(cells, " | ")+" |")
			if i == 0 {
				rows = append(rows, "|"+strings.Repeat(" --- |", max(1, len(cells))))
			}
		}
		return strings.Join(rows, "\n")
	}
	return w.blocks(n.Content, "\n\n")
}

func (w mdWriter) document(raw json.RawMessage) string {
	var doc mdNode
	if json.Unmarshal(raw, &doc) != nil {
		return ""
	}
	return w.blocks(doc.Content, "\n\n")
}
