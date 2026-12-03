package main

// Animações de programação (bloco "anim" no app, ver app/src/anim/types.ts).
// A cena é só dados: o app desenha e anima. Aqui conferimos o formato para o
// Claude receber o erro na hora, em vez de uma página com um bloco quebrado.
// O app valida de novo ao abrir (parseAnim) e descarta campos desconhecidos.

import (
	"encoding/json"
	"fmt"
	"strings"
)

const animGuide = `
Animações ({"kind":"animation","animation":{...}}): explicam algoritmos e estruturas passo a passo, com play/pausa, um passo de cada vez, e o código ao lado com a linha atual destacada. Cada passo é uma FOTO COMPLETA do estado (não uma diferença); o app anima a passagem de uma foto para a seguinte. Prefira animações a desenhos quando algo MUDA ao longo do tempo (ordenação, busca, percurso, recursão).
- Campos comuns: "kind" ("array", "graph", "stack" ou "flow"), "title", "code": {"lang":"python","source":"..."} (opcional, mas ajuda muito), "view": "3d" (opcional, em array, graph e flow: barras, esferas e componentes sobre uma mesa que se pode girar), "steps": [...] (até 500). Em cada passo: "note" (uma frase explicando o que acontece AGORA) e "line" (linha do code.source em execução, a partir de 1).
- array: passo {"values":[5,2,8], "marks":{"0":"compare","1":"compare"}, "pointers":{"i":0,"j":1}}. Marcas: compare, swap, done, active, muted. Valores iguais mantêm a identidade pela ordem em que aparecem, então numa troca eles deslizam de lugar. Números viram barras; textos viram células.
- graph: no topo "nodes":[{"id":"A","label":"A","x":0,"y":0}], "edges":[{"from":"A","to":"B","label":"5"}], "directed": true|false, "layout": "tree" (camadas a partir do primeiro nó, filhos pela ordem das arestas), "circle" ou "manual" (usa x/y; y cresce para baixo). Passo: {"nodes":{"A":"current","B":"frontier"}, "edges":{"A>B":"used"}, "labels":{"B":"d=5"}, "show":["A","B"], "list":{"name":"fila","items":["B","C"]}}. Marcas de nó: current, visited, frontier, done, found, muted. De aresta: active, used, muted (chave "origem>destino"; sem direção vale nos dois sentidos). "show" limita os nós visíveis (para estruturas que crescem, como inserção em árvore); "list" mostra uma fila ou pilha auxiliar.
- stack (pilha de chamadas, para recursão): passo {"frames":[{"name":"fat(3)","vars":{"n":3}},{"name":"fat(2)","vars":{"n":2},"ret":2}]}, da base para o topo. "ret" mostra o valor devolvido antes do quadro sair.
- flow (ARQUITETURA: load balancer, filas, consumers, cache, pub/sub, microsserviços, retry, circuit breaker…): no topo "nodes":[{"id":"lb","label":"Load balancer","type":"lb"}] e "links":[{"from":"c","to":"lb","label":"HTTPS"}]. type: client, user, lb, gateway, service, queue, topic, db, cache, consumer, producer, storage, external (define ícone e forma). Sem x/y, as colunas saem das ligações (da esquerda para a direita); com x/y em todos, x é a coluna e y a linha. Passo: {"packets":[{"from":"c","to":"lb","label":"#1","kind":"request"},{"from":"lb","to":"s1","label":"#1","kind":"request","hop":1}], "nodes":{"s1":"busy","s2":"down"}, "links":{"lb>s2":"down"}, "labels":{"s1":"2 conexões"}, "items":{"q":["m3","m4"]}}. packets são as mensagens que viajam NESTE passo (kind: request, response, error, event); "hop" encadeia: hop 1 sai quando hop 0 chega (cliente → LB → servidor no mesmo passo). Marcas: active, busy, down, ok, muted. "items" mostra o que está dentro do componente (mensagens na fila, chaves no cache). O estado também é foto completa: repita labels e items em todo passo. Bom "code" para flow: a config (nginx, YAML) ou o código do consumer/handler, com "line" acompanhando.
- Boas animações: 8 a 40 passos, um acontecimento por passo, notas curtas e concretas ("8 > 3: troca"), primeiro passo apresentando o estado inicial e o último resumindo (com a complexidade quando fizer sentido). Ponha um texto antes explicando a ideia e use a animação para mostrá-la.`

var (
	arrayMarks  = map[string]bool{"compare": true, "swap": true, "done": true, "active": true, "muted": true}
	nodeMarks   = map[string]bool{"current": true, "visited": true, "frontier": true, "done": true, "muted": true, "found": true}
	edgeMarks   = map[string]bool{"active": true, "used": true, "muted": true}
	flowMarks   = map[string]bool{"active": true, "busy": true, "down": true, "ok": true, "muted": true}
	linkMarks   = map[string]bool{"active": true, "down": true, "muted": true}
	flowTypes   = map[string]bool{"client": true, "user": true, "lb": true, "gateway": true, "service": true, "queue": true, "topic": true, "db": true, "cache": true, "consumer": true, "producer": true, "storage": true, "external": true}
	packetKinds = map[string]bool{"request": true, "response": true, "error": true, "event": true}
)

func isScalar(v any) bool {
	switch v.(type) {
	case float64, string:
		return true
	}
	return false
}

func checkMarks(v any, allowed map[string]bool, what string) error {
	if v == nil {
		return nil
	}
	m, ok := v.(map[string]any)
	if !ok {
		return fmt.Errorf("%s precisa ser um objeto", what)
	}
	for k, mark := range m {
		if s, _ := mark.(string); !allowed[s] {
			return fmt.Errorf("destaque %v em %s.%s não existe", mark, what, k)
		}
	}
	return nil
}

func validateAnimation(a map[string]any) error {
	if raw, _ := json.Marshal(a); len(raw) > 1_000_000 {
		return fmt.Errorf("animação grande demais (até 1 MB)")
	}
	kind, _ := a["kind"].(string)
	if kind != "array" && kind != "graph" && kind != "stack" && kind != "flow" {
		return fmt.Errorf(`animation.kind deve ser "array", "graph", "stack" ou "flow"`)
	}
	steps, _ := a["steps"].([]any)
	if len(steps) == 0 || len(steps) > 500 {
		return fmt.Errorf("a animação precisa de 1 a 500 passos")
	}
	if c, ok := a["code"]; ok {
		cm, _ := c.(map[string]any)
		if _, ok := cm["source"].(string); !ok {
			return fmt.Errorf(`code precisa ser {"lang":"...","source":"..."}`)
		}
	}
	ids := map[string]bool{}
	if kind == "graph" {
		nodes, _ := a["nodes"].([]any)
		if len(nodes) == 0 || len(nodes) > 80 {
			return fmt.Errorf("o grafo precisa de 1 a 80 nós")
		}
		for i, n := range nodes {
			nm, _ := n.(map[string]any)
			id, _ := nm["id"].(string)
			if id == "" || ids[id] {
				return fmt.Errorf("nó %d: id vazio ou repetido", i+1)
			}
			ids[id] = true
		}
		edges, _ := a["edges"].([]any)
		for i, e := range edges {
			em, _ := e.(map[string]any)
			from, _ := em["from"].(string)
			to, _ := em["to"].(string)
			if !ids[from] || !ids[to] {
				return fmt.Errorf("aresta %d: from e to precisam ser ids de nós", i+1)
			}
		}
	}
	if kind == "flow" {
		nodes, _ := a["nodes"].([]any)
		if len(nodes) == 0 || len(nodes) > 40 {
			return fmt.Errorf("o fluxo precisa de 1 a 40 componentes")
		}
		for i, n := range nodes {
			nm, _ := n.(map[string]any)
			id, _ := nm["id"].(string)
			if id == "" || ids[id] {
				return fmt.Errorf("componente %d: id vazio ou repetido", i+1)
			}
			if t, ok := nm["type"]; ok {
				if ts, _ := t.(string); !flowTypes[ts] {
					return fmt.Errorf("componente %q: type %v não existe", id, t)
				}
			}
			ids[id] = true
		}
		links, _ := a["links"].([]any)
		for i, e := range links {
			em, _ := e.(map[string]any)
			from, _ := em["from"].(string)
			to, _ := em["to"].(string)
			if !ids[from] || !ids[to] {
				return fmt.Errorf("ligação %d: from e to precisam ser ids de componentes", i+1)
			}
		}
	}
	for i, raw := range steps {
		s, ok := raw.(map[string]any)
		if !ok {
			return fmt.Errorf("passo %d precisa ser um objeto", i+1)
		}
		fail := func(err error) error { return fmt.Errorf("passo %d: %w", i+1, err) }
		if note, ok := s["note"]; ok {
			if _, ok := note.(string); !ok {
				return fail(fmt.Errorf("note precisa ser texto"))
			}
		}
		if line, ok := s["line"]; ok {
			if f, ok := line.(float64); !ok || f < 1 || f != float64(int(f)) {
				return fail(fmt.Errorf("line é o número da linha, a partir de 1"))
			}
		}
		switch kind {
		case "array":
			values, ok := s["values"].([]any)
			if !ok || len(values) > 64 {
				return fail(fmt.Errorf("values precisa ser uma lista de até 64 números ou textos"))
			}
			for _, v := range values {
				if !isScalar(v) {
					return fail(fmt.Errorf("values só aceita números e textos"))
				}
			}
			if err := checkMarks(s["marks"], arrayMarks, "marks"); err != nil {
				return fail(err)
			}
			if p, ok := s["pointers"]; ok {
				pm, ok := p.(map[string]any)
				if !ok {
					return fail(fmt.Errorf(`pointers é {"nome": índice}`))
				}
				for k, v := range pm {
					if f, ok := v.(float64); !ok || f != float64(int(f)) {
						return fail(fmt.Errorf("pointers.%s precisa ser um índice inteiro", k))
					}
				}
			}
		case "stack":
			frames, ok := s["frames"].([]any)
			if !ok || len(frames) > 40 {
				return fail(fmt.Errorf("frames precisa ser uma lista de até 40 quadros"))
			}
			for j, f := range frames {
				fm, _ := f.(map[string]any)
				if _, ok := fm["name"].(string); !ok {
					return fail(fmt.Errorf("quadro %d precisa de name", j+1))
				}
				if vars, ok := fm["vars"]; ok {
					vm, ok := vars.(map[string]any)
					if !ok {
						return fail(fmt.Errorf(`quadro %d: vars é {"nome": valor}`, j+1))
					}
					for _, v := range vm {
						if !isScalar(v) {
							return fail(fmt.Errorf("quadro %d: vars só aceita números e textos", j+1))
						}
					}
				}
			}
		case "flow":
			if err := checkMarks(s["nodes"], flowMarks, "nodes"); err != nil {
				return fail(err)
			}
			if err := checkMarks(s["links"], linkMarks, "links"); err != nil {
				return fail(err)
			}
			if p, ok := s["packets"]; ok {
				list, ok := p.([]any)
				if !ok || len(list) > 30 {
					return fail(fmt.Errorf("packets é uma lista de até 30 mensagens"))
				}
				for j, raw := range list {
					pm, _ := raw.(map[string]any)
					from, _ := pm["from"].(string)
					to, _ := pm["to"].(string)
					if !ids[from] || !ids[to] {
						return fail(fmt.Errorf("mensagem %d: from e to precisam ser ids de componentes", j+1))
					}
					if k, ok := pm["kind"]; ok {
						if ks, _ := k.(string); !packetKinds[ks] {
							return fail(fmt.Errorf("mensagem %d: kind %v não existe (request, response, error, event)", j+1, k))
						}
					}
					if h, ok := pm["hop"]; ok {
						if f, ok := h.(float64); !ok || f < 0 || f > 5 || f != float64(int(f)) {
							return fail(fmt.Errorf("mensagem %d: hop é um inteiro de 0 a 5", j+1))
						}
					}
				}
			}
			for _, key := range []string{"labels", "items"} {
				if m, ok := s[key]; ok {
					mm, ok := m.(map[string]any)
					if !ok {
						return fail(fmt.Errorf(`%s é {"componente": ...}`, key))
					}
					for id := range mm {
						if !ids[id] {
							return fail(fmt.Errorf("%s cita o componente %q, que não existe", key, id))
						}
					}
				}
			}
		case "graph":
			if err := checkMarks(s["nodes"], nodeMarks, "nodes"); err != nil {
				return fail(err)
			}
			if err := checkMarks(s["edges"], edgeMarks, "edges"); err != nil {
				return fail(err)
			}
			if show, ok := s["show"]; ok {
				list, ok := show.([]any)
				if !ok {
					return fail(fmt.Errorf("show é uma lista de ids de nós"))
				}
				for _, id := range list {
					if sid, _ := id.(string); !ids[sid] {
						return fail(fmt.Errorf("show cita o nó %v, que não existe", id))
					}
				}
			}
			if l, ok := s["list"]; ok {
				lm, _ := l.(map[string]any)
				if _, ok := lm["items"].([]any); !ok {
					return fail(fmt.Errorf(`list é {"name":"fila","items":[...]}`))
				}
			}
		}
	}
	return nil
}

// animationText é o que a busca e o Claude enxergam de uma animação.
func animationText(a map[string]any) string {
	var parts []string
	if t, _ := a["title"].(string); t != "" {
		parts = append(parts, t)
	}
	if c, ok := a["code"].(map[string]any); ok {
		if src, _ := c["source"].(string); src != "" {
			parts = append(parts, src)
		}
	}
	steps, _ := a["steps"].([]any)
	for _, s := range steps {
		if sm, ok := s.(map[string]any); ok {
			if n, _ := sm["note"].(string); n != "" {
				parts = append(parts, n)
			}
		}
	}
	return strings.Join(parts, "\n")
}

// animationSummary resume a animação em Markdown para ler_pagina e a exportação.
func animationSummary(a map[string]any) string {
	title, _ := a["title"].(string)
	if title == "" {
		title = "sem título"
	}
	steps, _ := a["steps"].([]any)
	out := fmt.Sprintf("[animação (%v, %d passos): %s]", a["kind"], len(steps), title)
	if c, ok := a["code"].(map[string]any); ok {
		if src, _ := c["source"].(string); src != "" {
			lang, _ := c["lang"].(string)
			out += "\n\n" + codeFence(src, lang)
		}
	}
	var notes []string
	for _, s := range steps {
		if sm, ok := s.(map[string]any); ok {
			if n, _ := sm["note"].(string); n != "" {
				notes = append(notes, fmt.Sprintf("%d. %s", len(notes)+1, n))
			}
		}
	}
	if len(notes) > 0 {
		out += "\n\n" + strings.Join(notes, "\n")
	}
	return out
}
