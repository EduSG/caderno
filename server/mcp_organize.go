package main

// Ferramentas do MCP para organizar o caderno: áreas, ícones, títulos e o lugar de
// cada página na árvore. Não apagam nada.

import (
	"context"
	"database/sql"
	"fmt"
	"regexp"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

type (
	areaIn struct {
		Name  string `json:"name" jsonschema:"nome da área (ex.: Golang)"`
		Color string `json:"color,omitempty" jsonschema:"cor #rrggbb; padrão #7f9fc4"`
		Icon  string `json:"icon,omitempty" jsonschema:"um emoji"`
	}
	organizeIn struct {
		ID       string  `json:"id" jsonschema:"id da página"`
		Title    *string `json:"title,omitempty" jsonschema:"novo título"`
		Icon     *string `json:"icon,omitempty" jsonschema:"um emoji; vazio tira o ícone"`
		AreaID   *string `json:"areaId,omitempty" jsonschema:"id da área; vazio tira a página da área"`
		ParentID *string `json:"parentId,omitempty" jsonschema:"id da nova página pai; vazio leva para a raiz"`
	}
)

func (s *server) addOrganizeTools(srv *mcp.Server) {
	mcp.AddTool(srv, &mcp.Tool{Name: "listar_areas", Description: "Lista as áreas de estudo (id, nome, ícone e quantas páginas cada uma tem)."},
		func(ctx context.Context, _ *mcp.CallToolRequest, _ noInput) (*mcp.CallToolResult, any, error) {
			rows, err := s.db.QueryContext(ctx, `SELECT t.id, t.name, t.icon, t.archived,
				(SELECT COUNT(*) FROM pages p WHERE p.topic_id = t.id AND p.deleted_at IS NULL)
				FROM topics t ORDER BY t.name COLLATE NOCASE`)
			if err != nil {
				return failed(err), nil, nil
			}
			defer rows.Close()
			var sb strings.Builder
			for rows.Next() {
				var id, name, icon string
				var archived bool
				var n int
				if err := rows.Scan(&id, &name, &icon, &archived, &n); err != nil {
					return failed(err), nil, nil
				}
				if icon != "" {
					icon += " "
				}
				fmt.Fprintf(&sb, "- %s%s (id %s, %d páginas", icon, name, id, n)
				if archived {
					sb.WriteString(", arquivada")
				}
				sb.WriteString(")\n")
			}
			if sb.Len() == 0 {
				return text("Ainda não há áreas."), nil, nil
			}
			return text("%s", sb.String()), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "criar_area", Description: "Cria uma área de estudo. Se já existir uma com o mesmo nome, devolve a existente."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in areaIn) (*mcp.CallToolResult, any, error) {
			name := strings.TrimSpace(in.Name)
			if name == "" {
				return failed(fmt.Errorf("a área precisa de um nome")), nil, nil
			}
			var id string
			err := s.db.QueryRowContext(ctx, `SELECT id FROM topics WHERE name = ? COLLATE NOCASE`, name).Scan(&id)
			if err == nil {
				return text("A área %q já existe: id %s", name, id), nil, nil
			}
			if err != sql.ErrNoRows {
				return failed(err), nil, nil
			}
			color := in.Color
			if !hexColor.MatchString(color) {
				color = "#7f9fc4"
			}
			icon := in.Icon
			if err := cleanIcon(&icon); err != nil {
				return failed(err), nil, nil
			}
			id = newID()
			if _, err := s.db.ExecContext(ctx, `INSERT INTO topics (id,name,color,icon,weekly_goal_minutes,created_at) VALUES (?,?,?,?,0,?)`, id, name, color, icon, nowMs()); err != nil {
				return failed(err), nil, nil
			}
			return text("Área criada: %s (id %s)", name, id), nil, nil
		})

	mcp.AddTool(srv, &mcp.Tool{Name: "organizar_pagina", Description: "Muda título, ícone, área ou página pai de uma página. Só os campos informados mudam; o conteúdo não é tocado."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in organizeIn) (*mcp.CallToolResult, any, error) {
			if err := s.pageExists(in.ID); err != nil {
				return failed(err), nil, nil
			}
			err := s.tx(func(tx *sql.Tx) error {
				if in.Title != nil {
					t := strings.TrimSpace(*in.Title)
					if t == "" {
						return fmt.Errorf("o título não pode ficar vazio")
					}
					if _, err := tx.Exec(`UPDATE pages SET title=? WHERE id=?`, t, in.ID); err != nil {
						return err
					}
					if _, err := tx.Exec(`UPDATE pages_fts SET title=? WHERE page_id=?`, t, in.ID); err != nil {
						return err
					}
				}
				if in.Icon != nil {
					if err := cleanIcon(in.Icon); err != nil {
						return err
					}
					if _, err := tx.Exec(`UPDATE pages SET icon=? WHERE id=?`, *in.Icon, in.ID); err != nil {
						return err
					}
				}
				if in.AreaID != nil {
					var area any
					if *in.AreaID != "" {
						var n int
						if err := tx.QueryRow(`SELECT COUNT(*) FROM topics WHERE id=?`, *in.AreaID).Scan(&n); err != nil {
							return err
						}
						if n == 0 {
							return fmt.Errorf("área não encontrada; use listar_areas")
						}
						area = *in.AreaID
					}
					if _, err := tx.Exec(`UPDATE pages SET topic_id=? WHERE id=?`, area, in.ID); err != nil {
						return err
					}
				}
				if in.ParentID != nil {
					p := pageInput{ParentID: in.ParentID}
					if *in.ParentID != "" {
						var n int
						if err := tx.QueryRow(`SELECT COUNT(*) FROM pages WHERE id=? AND deleted_at IS NULL`, *in.ParentID).Scan(&n); err != nil {
							return err
						}
						if n == 0 {
							return fmt.Errorf("página pai não encontrada")
						}
					}
					if err := checkParent(tx, in.ID, &p); err != nil {
						return err
					}
					if _, err := tx.Exec(`UPDATE pages SET parent_id=? WHERE id=?`, p.ParentID, in.ID); err != nil {
						return err
					}
				}
				// versão sobe: um editor aberto na página vê que ela mudou
				_, err := tx.Exec(`UPDATE pages SET version=version+1, updated_at=? WHERE id=?`, nowMs(), in.ID)
				return err
			})
			if err != nil {
				return failed(err), nil, nil
			}
			return text("Página organizada."), nil, nil
		})
}
