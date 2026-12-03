package main

import (
	"archive/zip"
	"bytes"
	"cmp"
	"encoding/json"
	"fmt"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

var extensions = map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}

var reservedNames = map[string]bool{"con": true, "prn": true, "aux": true, "nul": true}

// fileName transforma um título em nome de arquivo válido no Linux, no Windows
// e dentro de [[ ]]. Nunca contém barra nem "..".
func fileName(title string) string {
	s := strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`\/:*?"<>|#^[]`, r) {
			return ' '
		}
		return r
	}, title)
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 80 {
		s = string(r[:80])
	}
	s = strings.Trim(s, ". ")
	if s == "" {
		return "Sem título"
	}
	base := strings.ToLower(strings.SplitN(s, ".", 2)[0])
	if reservedNames[base] || (len(base) == 4 && (strings.HasPrefix(base, "com") || strings.HasPrefix(base, "lpt"))) {
		return "_" + s
	}
	return s
}

type exportPage struct {
	id, title, status, tags, blocks, topic, source string
	parent                                         string
	created, updated                               int64
}

type exportBlock struct {
	Type string `json:"type"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
	Data struct {
		Doc      json.RawMessage            `json:"doc"`
		Elements []json.RawMessage          `json:"elements"`
		Files    map[string]json.RawMessage `json:"files"`
		AssetID  string                     `json:"assetId"`
		Caption  string                     `json:"caption"`
		Anim     map[string]any             `json:"anim"`
		Wire     map[string]any             `json:"wire"`
	} `json:"data"`
}

func yamlString(s string) string {
	b, _ := json.Marshal(s) // uma string JSON também é YAML válido
	return string(b)
}

// exportMarkdown monta um zip com uma nota por página. Subpáginas viram pastas.
// O layout livre não existe em Markdown: os blocos saem na ordem de leitura.
func (s *server) exportMarkdown() ([]byte, error) {
	rows, err := s.db.Query(`SELECT p.id, p.title, p.status, p.tags, p.blocks, COALESCE(t.name,''), COALESCE(so.title,''),
		COALESCE(p.parent_id,''), p.created_at, p.updated_at
		FROM pages p LEFT JOIN topics t ON t.id = p.topic_id LEFT JOIN sources so ON so.id = p.source_id
		WHERE p.deleted_at IS NULL ORDER BY p.created_at, p.id`)
	if err != nil {
		return nil, err
	}
	var pages []exportPage
	for rows.Next() {
		var p exportPage
		if err := rows.Scan(&p.id, &p.title, &p.status, &p.tags, &p.blocks, &p.topic, &p.source, &p.parent, &p.created, &p.updated); err != nil {
			rows.Close()
			return nil, err
		}
		pages = append(pages, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	byID := map[string]*exportPage{}
	names := map[string]string{}
	used := map[string]bool{}
	hasChildren := map[string]bool{}
	// nomes únicos no vault inteiro, para [[nome]] não ficar ambíguo
	for i := range pages {
		p := &pages[i]
		byID[p.id] = p
		base := fileName(p.title)
		name := base
		for n := 2; used[strings.ToLower(name)]; n++ {
			name = fmt.Sprintf("%s %d", base, n)
		}
		used[strings.ToLower(name)] = true
		names[p.id] = name
	}
	for _, p := range pages {
		if byID[p.parent] != nil {
			hasChildren[p.parent] = true
		}
	}
	folder := func(p *exportPage) string {
		var parts []string
		if hasChildren[p.id] {
			parts = []string{names[p.id]}
		}
		seen := map[string]bool{p.id: true}
		for cur := byID[p.parent]; cur != nil && !seen[cur.id]; cur = byID[cur.parent] {
			seen[cur.id] = true
			parts = append([]string{names[cur.id]}, parts...)
		}
		return path.Join(parts...)
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	write := func(name string, data []byte, modified int64) error {
		f, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: time.UnixMilli(modified)})
		if err != nil {
			return err
		}
		_, err = f.Write(data)
		return err
	}
	md := mdWriter{linkName: func(id string) (string, bool) { n, ok := names[id]; return n, ok }}
	assets := map[string]string{}

	for i := range pages {
		p := &pages[i]
		var blocks []exportBlock
		if err := json.Unmarshal([]byte(p.blocks), &blocks); err != nil {
			return nil, fmt.Errorf("página %s: %w", p.id, err)
		}
		slices.SortStableFunc(blocks, func(a, b exportBlock) int { return cmp.Or(cmp.Compare(a.Y, b.Y), cmp.Compare(a.X, b.X)) })

		var tags []string
		if err := json.Unmarshal([]byte(p.tags), &tags); err != nil {
			return nil, err
		}
		front := []string{"---", "status: " + p.status}
		if p.topic != "" {
			front = append(front, "area: "+yamlString(p.topic))
		}
		if p.source != "" {
			front = append(front, "fonte: "+yamlString(p.source))
		}
		if len(tags) > 0 {
			list, _ := json.Marshal(tags)
			front = append(front, "tags: "+string(list))
		}
		front = append(front, "criado: "+time.UnixMilli(p.created).Format(time.RFC3339), "atualizado: "+time.UnixMilli(p.updated).Format(time.RFC3339), "---")
		parts := []string{strings.Join(front, "\n")}

		drawings := 0
		for _, b := range blocks {
			switch b.Type {
			case "text":
				if text := md.document(b.Data.Doc); text != "" {
					parts = append(parts, text)
				}
			case "drawing":
				if len(b.Data.Elements) == 0 {
					continue
				}
				drawings++
				name := fmt.Sprintf("%s desenho %d.excalidraw", names[p.id], drawings)
				files := b.Data.Files
				if files == nil {
					files = map[string]json.RawMessage{}
				}
				scene, err := json.Marshal(map[string]any{"type": "excalidraw", "version": 2, "source": "caderno", "elements": b.Data.Elements, "appState": map[string]any{}, "files": files})
				if err != nil {
					return nil, err
				}
				if err := write("_anexos/"+name, scene, p.updated); err != nil {
					return nil, err
				}
				parts = append(parts, "![["+name+"]]")
				// o código dos blocos de código também sai como texto
				for _, raw := range b.Data.Elements {
					var el struct {
						IsDeleted  bool `json:"isDeleted"`
						CustomData struct {
							Code string `json:"code"`
							Lang string `json:"lang"`
						} `json:"customData"`
					}
					if json.Unmarshal(raw, &el) == nil && !el.IsDeleted && el.CustomData.Code != "" {
						parts = append(parts, codeFence(el.CustomData.Code, el.CustomData.Lang))
					}
				}
			case "anim":
				// o Obsidian não toca a animação: sai o código e o roteiro dos passos
				if b.Data.Anim != nil {
					parts = append(parts, animationSummary(b.Data.Anim))
				}
			case "wire":
				// no Obsidian, as telas viram a lista de componentes e de requisitos
				if b.Data.Wire != nil {
					parts = append(parts, wireframeSummary(b.Data.Wire))
				}
			case "image":
				name, done := assets[b.Data.AssetID]
				if !done {
					var mime string
					var data []byte
					err := s.db.QueryRow(`SELECT mime, data FROM assets WHERE id=?`, b.Data.AssetID).Scan(&mime, &data)
					if isNotFound(err) {
						continue
					}
					if err != nil {
						return nil, err
					}
					name = b.Data.AssetID + extensions[mime]
					if err := write("_anexos/"+name, data, p.updated); err != nil {
						return nil, err
					}
					assets[b.Data.AssetID] = name
				}
				if caption := strings.NewReplacer("[", "", "]", "", "|", "-", "\n", " ").Replace(b.Data.Caption); caption != "" {
					parts = append(parts, "![["+name+"|"+caption+"]]")
				} else {
					parts = append(parts, "![["+name+"]]")
				}
			}
		}
		file := path.Join(folder(p), names[p.id]+".md")
		if err := write(file, []byte(strings.Join(parts, "\n\n")+"\n"), p.updated); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (s *server) exportRoutes(r fiber.Router) {
	r.Get("/export/markdown", func(c *fiber.Ctx) error {
		data, err := s.exportMarkdown()
		if err != nil {
			return err
		}
		c.Attachment("caderno-markdown.zip")
		return c.Send(data)
	})
}
