package main

// Wireframes de requisitos (bloco "wire" no app, ver app/src/wire/types.ts).
// Telas com componentes, cada um podendo levar um requisito numerado e um link
// para outra tela. Aqui só conferimos o formato; o app posiciona o que vier sem
// x/y e numera os requisitos (RF01, RN01, RNF01) na ordem de leitura.

import (
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
)

const wireGuide = `
Wireframes ({"kind":"wireframe","wireframe":{...}}): telas de um sistema em esboço cinza, para levantar e discutir REQUISITOS. Cada componente pode ter um requisito, que ganha um número (RF01 funcional, RN01 regra de negócio, RNF01 não funcional) e aparece na lista ao lado; componentes com "to" levam a outra tela no modo Navegar, como um protótipo clicável. Use quando a pessoa descrever uma funcionalidade, tela, fluxo ou sistema a construir.
- Topo: "title", "device" ("desktop" 1280x800, "tablet" 820x1100 ou "mobile" 390x780; padrão desktop), "screens": [{"id":"lista","name":"Lista de clientes","note":"objetivo da tela e quem usa","items":[...]}] (até 40 telas).
- Componente: {"kind":"button","text":"Salvar","variant":"primary","req":{"kind":"func","text":"Valida os campos obrigatórios e salva; mostra o erro em cada campo inválido"},"to":"lista"}. "to" é o id ou o nome de outra tela. req.kind: func, rule ou nfr (um texto puro em "req" vira func).
- kinds: navbar (texto: "Marca, Item, Item"), sidebar ("Item, Item"; o primeiro fica ativo), tabbar (barra de baixo do celular), heading, text (vazio = linhas de exemplo), button (variant primary, secondary, danger), link, input / textarea / select (texto = rótulo), checkbox, radio ("Opção, Opção"), toggle, search (texto = placeholder), tabs ("Aba, Aba"), card (título), list ("Item, Item"), table ("Coluna, Coluna"), image (legenda), avatar, chart (título), alert (variant info, success, warning, error), badge, modal (título; desenha um fundo escurecido), box (área tracejada com nome), divider, rect (retângulo puro, com texto opcional no meio; variant outline, filled ou dashed: para o que não tem componente pronto, como mapas, players, blocos de layout).
- Posição: deixe x/y de fora e o app empilha de cima para baixo, na ordem (navbar no topo com a largura toda, sidebar à esquerda empurrando o conteúdo, tabbar no pé). Componentes seguidos com o mesmo "row" (qualquer número) ficam lado a lado. Para controle fino, x, y, w, h em pixels do aparelho (margem de 24, espaços de 16 a 24).
- Decisões (o que acontece ao usar o componente, principalmente os ERROS): "cases":[{"kind":"ok","if":"credenciais válidas","to":"painel"},{"kind":"error","if":"senha errada","then":"mostra 'E-mail ou senha inválidos' e limpa a senha"},{"kind":"error","if":"5 tentativas erradas","then":"bloqueia por 15 minutos"},{"kind":"alt","if":"primeiro acesso","to":"trocar-senha"}]. kind: ok, error ou alt; "if" é a condição (obrigatória), "then" o que o sistema faz, "to" a tela seguinte (sem "to", continua na mesma). No modo Navegar a pessoa simula cada caminho; no modo Fluxo vira um losango com um ramo por caso. Ponha decisões nos botões e ações importantes, cobrindo validação, falha de rede, permissão e regra de negócio.
- Aparência (opcional, para deixar a tela mais realista): "style":{"fill":"#2563eb","ink":"#ffffff","stroke":"#1d4ed8","strokeWidth":1,"dash":"solid","radius":12,"shadow":"md","opacity":1,"fontSize":15,"bold":true} em qualquer componente; cores em #rrggbb (ou #rrggbbaa, transparent), dash solid/dashed/dotted, shadow sm/md/lg. Na tela, "bg":"#f8fafc" muda o fundo. Sem style, o componente segue o tema em cinza, que é o certo para esboço; use style quando pedirem cores da marca ou uma tela com cara de produto, e mantenha uma paleta curta e coerente.
- "flow" (opcional, no topo): um diagrama Mermaid escrito à mão que substitui o fluxo gerado das telas. Normalmente deixe de fora: o fluxo gerado dos links e das decisões já fica certo.
- Bons wireframes: uma tela por passo do fluxo (lista → cadastro → detalhe), cada tela com "note" explicando o objetivo, e requisitos concretos e testáveis nos componentes que fazem algo (validações, regras, mensagens, permissões, desempenho). Ponha um texto antes com o contexto e, se fizer sentido, um texto depois com perguntas em aberto.`

var (
	wireKinds = map[string]string{
		"navbar": "Barra do topo", "sidebar": "Menu lateral", "tabbar": "Barra de abas", "heading": "Título", "text": "Parágrafo",
		"button": "Botão", "link": "Link", "input": "Campo", "textarea": "Texto longo", "select": "Seleção", "checkbox": "Caixa de marcar",
		"radio": "Opções", "toggle": "Interruptor", "search": "Busca", "tabs": "Abas", "card": "Cartão", "list": "Lista", "table": "Tabela",
		"image": "Imagem", "avatar": "Avatar", "chart": "Gráfico", "alert": "Aviso", "badge": "Etiqueta", "modal": "Janela (modal)",
		"box": "Área", "divider": "Divisória", "rect": "Retângulo",
	}
	wireVariants = map[string]map[string]bool{
		"button": {"primary": true, "secondary": true, "danger": true},
		"alert":  {"info": true, "success": true, "warning": true, "error": true},
		"rect":   {"outline": true, "filled": true, "dashed": true},
	}
	wireDevices = map[string]bool{"desktop": true, "tablet": true, "mobile": true}
	reqPrefix   = map[string]string{"func": "RF", "rule": "RN", "nfr": "RNF"}
)

type wireCase struct {
	Kind string `json:"kind"`
	If   string `json:"if"`
	Then string `json:"then"`
	To   string `json:"to"`
}

var caseMarks = map[string]string{"ok": "✓", "error": "✗", "alt": "↪"}

// aparência própria do componente; o app limita os números
type wireStyle struct {
	Fill        string   `json:"fill"`
	Ink         string   `json:"ink"`
	Stroke      string   `json:"stroke"`
	StrokeWidth *float64 `json:"strokeWidth"`
	Dash        string   `json:"dash"`
	Radius      *float64 `json:"radius"`
	Shadow      string   `json:"shadow"`
	Opacity     *float64 `json:"opacity"`
	FontSize    *float64 `json:"fontSize"`
	Bold        bool     `json:"bold"`
}

var colorRe = regexp.MustCompile(`^(transparent|#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8}))$`)

func (st *wireStyle) validate(at string) error {
	if st == nil {
		return nil
	}
	for name, c := range map[string]string{"fill": st.Fill, "ink": st.Ink, "stroke": st.Stroke} {
		if c != "" && !colorRe.MatchString(c) {
			return fmt.Errorf("%s: style.%s %q não é uma cor: use #rrggbb ou transparent", at, name, c)
		}
	}
	if st.Dash != "" && st.Dash != "solid" && st.Dash != "dashed" && st.Dash != "dotted" {
		return fmt.Errorf("%s: style.dash %q não existe: use solid, dashed ou dotted", at, st.Dash)
	}
	if st.Shadow != "" && st.Shadow != "none" && st.Shadow != "sm" && st.Shadow != "md" && st.Shadow != "lg" {
		return fmt.Errorf("%s: style.shadow %q não existe: use sm, md ou lg", at, st.Shadow)
	}
	return nil
}

type wireItem struct {
	Style   *wireStyle `json:"style"`
	Cases   []wireCase `json:"cases"`
	Kind    string     `json:"kind"`
	Text    string     `json:"text"`
	Variant string     `json:"variant"`
	To      string     `json:"to"`
	X       *float64   `json:"x"`
	Y       *float64   `json:"y"`
	Req     any        `json:"req"`
}

type wireScreen struct {
	Bg    string     `json:"bg"`
	ID    string     `json:"id"`
	Name  string     `json:"name"`
	Note  string     `json:"note"`
	Items []wireItem `json:"items"`
}

type wireDoc struct {
	Flow    string       `json:"flow"`
	Title   string       `json:"title"`
	Device  string       `json:"device"`
	Screens []wireScreen `json:"screens"`
}

func decodeWire(w map[string]any) (wireDoc, error) {
	var d wireDoc
	raw, _ := json.Marshal(w)
	if len(raw) > 1_000_000 {
		return d, fmt.Errorf("wireframe grande demais (até 1 MB)")
	}
	if err := json.Unmarshal(raw, &d); err != nil {
		return d, fmt.Errorf("formato do wireframe: %v", err)
	}
	return d, nil
}

// req devolve o tipo e o texto do requisito ("" quando não há)
func (i wireItem) req() (string, string) {
	switch r := i.Req.(type) {
	case string:
		return "func", strings.TrimSpace(r)
	case map[string]any:
		k, _ := r["kind"].(string)
		if k == "" {
			k = "func"
		}
		t, _ := r["text"].(string)
		return k, strings.TrimSpace(t)
	}
	return "", ""
}

func screenName(s wireScreen, i int) string {
	if strings.TrimSpace(s.Name) != "" {
		return strings.TrimSpace(s.Name)
	}
	return fmt.Sprintf("Tela %d", i+1)
}

func validateWireframe(w map[string]any) error {
	d, err := decodeWire(w)
	if err != nil {
		return err
	}
	if d.Device != "" && !wireDevices[d.Device] {
		return fmt.Errorf("device %q não existe: use desktop, tablet ou mobile", d.Device)
	}
	if len(d.Screens) == 0 {
		return fmt.Errorf("o wireframe precisa de pelo menos uma tela em screens")
	}
	if len(d.Screens) > 40 {
		return fmt.Errorf("no máximo 40 telas")
	}
	if len(d.Flow) > 20000 {
		return fmt.Errorf("flow grande demais (até 20 mil caracteres)")
	}
	refs := map[string]bool{}
	for i, s := range d.Screens {
		refs[strings.ToLower(screenName(s, i))] = true
		id := s.ID
		if id == "" {
			id = fmt.Sprintf("s%d", i+1)
		}
		refs[strings.ToLower(id)] = true
	}
	for si, s := range d.Screens {
		if s.Items == nil {
			return fmt.Errorf("tela %d: falta a lista items", si+1)
		}
		if s.Bg != "" && !colorRe.MatchString(s.Bg) {
			return fmt.Errorf("tela %d: bg %q não é uma cor: use #rrggbb", si+1, s.Bg)
		}
		if len(s.Items) > 300 {
			return fmt.Errorf("tela %d: no máximo 300 componentes", si+1)
		}
		for ii, it := range s.Items {
			at := fmt.Sprintf("tela %d, componente %d", si+1, ii+1)
			if _, ok := wireKinds[it.Kind]; !ok {
				return fmt.Errorf("%s: kind %q não existe", at, it.Kind)
			}
			if it.Variant != "" && !wireVariants[it.Kind][it.Variant] {
				return fmt.Errorf("%s: variant %q não existe para %s", at, it.Variant, it.Kind)
			}
			if k, _ := it.req(); k != "" && reqPrefix[k] == "" {
				return fmt.Errorf("%s: req.kind %q não existe: use func, rule ou nfr", at, k)
			}
			if it.To != "" && !refs[strings.ToLower(it.To)] {
				return fmt.Errorf("%s: o link %q não aponta para nenhuma tela", at, it.To)
			}
			if err := it.Style.validate(at); err != nil {
				return err
			}
			if len(it.Cases) > 12 {
				return fmt.Errorf("%s: no máximo 12 decisões por componente", at)
			}
			for ci, c := range it.Cases {
				if c.Kind != "" && caseMarks[c.Kind] == "" {
					return fmt.Errorf("%s, decisão %d: kind %q não existe: use ok, error ou alt", at, ci+1, c.Kind)
				}
				if strings.TrimSpace(c.If) == "" {
					return fmt.Errorf("%s, decisão %d: falta a condição em if", at, ci+1)
				}
				if c.To != "" && !refs[strings.ToLower(c.To)] {
					return fmt.Errorf("%s, decisão %d: vai para %q, que não é nenhuma tela", at, ci+1, c.To)
				}
			}
		}
	}
	return nil
}

// wireRows estima a altura do bloco como o app a calcula (WireBlock.tsx, Stage): a
// primeira tela do aparelho inteira, na largura do palco, até 720 px de altura (80%
// de uma janela de 900). O app mede ao abrir; a conta é justa para não sobrar vão.
func wireRows(w map[string]any, cols int) int {
	dw, dh := 1280.0, 800.0
	switch d, _ := w["device"].(string); d {
	case "tablet":
		dw, dh = 820, 1100
	case "mobile":
		dw, dh = 390, 780
	}
	block := float64(cols)/24*1140 - 20
	stage, extra := block-300, 100.0 // painel de requisitos ao lado; cabeçalho e abas
	if block < 760 {
		stage, extra = block, 100+370 // painel embaixo
	}
	scale := math.Min(1, math.Min((stage-32)/dw, (720-32)/dh))
	return int((dh*scale + 32 + extra) / 8)
}

// itemLabel é o nome do componente na lista: Botão "Entrar"
func itemLabel(it wireItem) string {
	label := wireKinds[it.Kind]
	switch it.Kind {
	case "navbar", "sidebar", "tabbar", "tabs", "table", "radio", "list", "divider", "avatar":
		return label
	}
	first := strings.TrimSpace(strings.SplitN(it.Text, "\n", 2)[0])
	if first == "" {
		return label
	}
	if r := []rune(first); len(r) > 40 {
		first = string(r[:39]) + "…"
	}
	return fmt.Sprintf("%s %q", label, first)
}

type numberedReq struct {
	code, text string
	item       wireItem
}

// wireReqs numera como o app: por tipo, tela a tela, de cima para baixo e da esquerda para a direita.
// Componentes sem posição seguem a ordem da lista (o app os empilha nessa ordem).
func wireReqs(d wireDoc) [][]numberedReq {
	count := map[string]int{}
	out := make([][]numberedReq, len(d.Screens))
	for si, s := range d.Screens {
		idx := make([]int, len(s.Items))
		for i := range idx {
			idx[i] = i
		}
		allPlaced := true
		for _, it := range s.Items {
			if it.X == nil || it.Y == nil {
				allPlaced = false
			}
		}
		if allPlaced {
			sort.SliceStable(idx, func(a, b int) bool {
				p, q := s.Items[idx[a]], s.Items[idx[b]]
				if *p.Y != *q.Y {
					return *p.Y < *q.Y
				}
				return *p.X < *q.X
			})
		}
		for _, i := range idx {
			it := s.Items[i]
			k, t := it.req()
			if t == "" || reqPrefix[k] == "" {
				continue
			}
			count[k]++
			out[si] = append(out[si], numberedReq{code: fmt.Sprintf("%s%02d", reqPrefix[k], count[k]), text: t, item: it})
		}
	}
	return out
}

// wireframeText é o que a busca enxerga
func wireframeText(w map[string]any) string {
	d, err := decodeWire(w)
	if err != nil {
		return ""
	}
	parts := []string{d.Title}
	for _, s := range d.Screens {
		parts = append(parts, s.Name, s.Note)
		for _, it := range s.Items {
			_, t := it.req()
			parts = append(parts, it.Text, t)
			for _, c := range it.Cases {
				parts = append(parts, c.If, c.Then)
			}
		}
	}
	var out []string
	for _, p := range parts {
		if strings.TrimSpace(p) != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, "\n")
}

// wireframeSummary descreve as telas e os requisitos em Markdown, para ler_pagina e a exportação
func wireframeSummary(w map[string]any) string {
	d, err := decodeWire(w)
	if err != nil {
		return "[wireframe ilegível]"
	}
	title := d.Title
	if title == "" {
		title = "sem título"
	}
	device := d.Device
	if device == "" {
		device = "desktop"
	}
	names := map[string]string{}
	for i, s := range d.Screens {
		id := s.ID
		if id == "" {
			id = fmt.Sprintf("s%d", i+1)
		}
		names[strings.ToLower(id)] = screenName(s, i)
		names[strings.ToLower(screenName(s, i))] = screenName(s, i)
	}
	reqs := wireReqs(d)
	var b strings.Builder
	fmt.Fprintf(&b, "[wireframe (%s, %d telas): %s]", device, len(d.Screens), title)
	for si, s := range d.Screens {
		fmt.Fprintf(&b, "\n\n#### Tela: %s", screenName(s, si))
		if s.Note != "" {
			b.WriteString("\n\n" + s.Note)
		}
		var comps []string
		for _, it := range s.Items {
			c := itemLabel(it)
			if it.To != "" {
				c += " → " + names[strings.ToLower(it.To)]
			}
			comps = append(comps, c)
		}
		if len(comps) > 0 {
			b.WriteString("\n\nComponentes: " + strings.Join(comps, ", ") + ".")
		}
		if len(reqs[si]) > 0 {
			b.WriteString("\n")
			for _, r := range reqs[si] {
				fmt.Fprintf(&b, "\n- **%s** (%s): %s", r.code, itemLabel(r.item), r.text)
				if r.item.To != "" {
					fmt.Fprintf(&b, " → leva a %q", names[strings.ToLower(r.item.To)])
				}
				writeCases(&b, r.item, names)
			}
		}
		// decisões de componentes sem requisito
		for _, it := range s.Items {
			if k, t := it.req(); len(it.Cases) > 0 && (t == "" || reqPrefix[k] == "") {
				fmt.Fprintf(&b, "\n- %s:", itemLabel(it))
				writeCases(&b, it, names)
			}
		}
	}
	if d.Flow != "" {
		b.WriteString("\n\n#### Fluxo\n\n" + codeFence(d.Flow, "mermaid"))
	}
	return b.String()
}

func writeCases(b *strings.Builder, it wireItem, names map[string]string) {
	for _, c := range it.Cases {
		mark := caseMarks[c.Kind]
		if mark == "" {
			mark = caseMarks["alt"]
		}
		fmt.Fprintf(b, "\n  - %s %s", mark, c.If)
		if c.Then != "" {
			b.WriteString(": " + c.Then)
		}
		if c.To != "" {
			b.WriteString(" → " + names[strings.ToLower(c.To)])
		}
	}
}
