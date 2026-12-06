package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
)

type PageMeta struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Icon      string   `json:"icon"`
	ParentID  *string  `json:"parentId"`
	TopicID   *string  `json:"topicId"`
	SourceID  *string  `json:"sourceId"`
	Status    string   `json:"status"`
	Tags      []string `json:"tags"`
	Version   int      `json:"version"`
	CreatedAt int64    `json:"createdAt"`
	UpdatedAt int64    `json:"updatedAt"`
	DeletedAt *int64   `json:"deletedAt"`
	CardCount int      `json:"cardCount"`
}

type Page struct {
	PageMeta
	Width     string          `json:"width"`
	Blocks    json.RawMessage `json:"blocks"`
	Backlinks []Ref           `json:"backlinks"`
}

type Ref struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

const metaCols = `p.id, p.title, p.icon, p.parent_id, p.topic_id, p.source_id, p.status, p.tags, p.version, p.created_at, p.updated_at, p.deleted_at,
  (SELECT COUNT(*) FROM cards c WHERE c.page_id = p.id)`

type scanner interface{ Scan(...any) error }

func scanMeta(s scanner, m *PageMeta, extra ...any) error {
	var tags string
	dest := append([]any{&m.ID, &m.Title, &m.Icon, &m.ParentID, &m.TopicID, &m.SourceID, &m.Status, &tags, &m.Version, &m.CreatedAt, &m.UpdatedAt, &m.DeletedAt, &m.CardCount}, extra...)
	if err := s.Scan(dest...); err != nil {
		return err
	}
	m.Tags = []string{}
	return json.Unmarshal([]byte(tags), &m.Tags)
}

func (s *server) getPage(id string) (*Page, error) {
	p := &Page{Backlinks: []Ref{}}
	var blocks string
	row := s.db.QueryRow(`SELECT `+metaCols+`, p.width, p.blocks FROM pages p WHERE p.id = ?`, id)
	if err := scanMeta(row, &p.PageMeta, &p.Width, &blocks); err != nil {
		return nil, err
	}
	p.Blocks = json.RawMessage(blocks)
	rows, err := s.db.Query(`SELECT p.id, p.title FROM links l JOIN pages p ON p.id = l.from_id
		WHERE l.to_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var r Ref
		if err := rows.Scan(&r.ID, &r.Title); err != nil {
			return nil, err
		}
		p.Backlinks = append(p.Backlinks, r)
	}
	return p, rows.Err()
}

type pageInput struct {
	Title string `json:"title"`
	// ausente no pedido = não mexer (um app antigo salvando a página não apaga o ícone)
	Icon     *string         `json:"icon"`
	ParentID *string         `json:"parentId"`
	TopicID  *string         `json:"topicId"`
	SourceID *string         `json:"sourceId"`
	Status   string          `json:"status"`
	Tags     []string        `json:"tags"`
	Width    string          `json:"width"`
	Blocks   json.RawMessage `json:"blocks"`
	Version  int             `json:"version"`
}

func (in *pageInput) normalize() error {
	if in.Status == "" {
		in.Status = "estudando"
	}
	if in.Width == "" {
		in.Width = "wide"
	}
	if err := cleanIcon(in.Icon); err != nil {
		return err
	}
	if len(in.Blocks) == 0 {
		in.Blocks = json.RawMessage(`[]`)
	}
	var arr []json.RawMessage
	if err := json.Unmarshal(in.Blocks, &arr); err != nil || arr == nil {
		return fiber.NewError(fiber.StatusBadRequest, "blocks precisa ser uma lista")
	}
	tags, seen := []string{}, map[string]bool{}
	for _, t := range in.Tags {
		t = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(t, "#")))
		if t != "" && !seen[t] {
			seen[t] = true
			tags = append(tags, t)
		}
	}
	in.Tags = tags
	return nil
}

// cleanIcon aceita um emoji (que pode juntar vários códigos) ou vazio.
func cleanIcon(icon *string) error {
	if icon == nil {
		return nil
	}
	*icon = strings.TrimSpace(*icon)
	if utf8.RuneCountInString(*icon) > 16 || strings.ContainsFunc(*icon, unicode.IsControl) {
		return fiber.NewError(fiber.StatusBadRequest, "ícone inválido: use um emoji")
	}
	return nil
}

func index(tx *sql.Tx, id string, in *pageInput) error {
	text, links := extract(in.Blocks)
	if _, err := tx.Exec(`DELETE FROM pages_fts WHERE page_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO pages_fts (page_id, title, body, tags) VALUES (?,?,?,?)`, id, in.Title, text, strings.Join(in.Tags, " ")); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM links WHERE from_id = ?`, id); err != nil {
		return err
	}
	for _, to := range links {
		if to == id {
			continue
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO links (from_id, to_id) VALUES (?,?)`, id, to); err != nil {
			return err
		}
	}
	return nil
}

func (s *server) pageRoutes(r fiber.Router) {
	r.Get("/pages", func(c *fiber.Ctx) error {
		where := "p.deleted_at IS NULL"
		if c.Query("trash") == "1" {
			where = "p.deleted_at IS NOT NULL"
		}
		rows, err := s.db.Query(`SELECT ` + metaCols + ` FROM pages p WHERE ` + where + ` ORDER BY p.updated_at DESC`)
		if err != nil {
			return err
		}
		defer rows.Close()
		out := []PageMeta{}
		for rows.Next() {
			var m PageMeta
			if err := scanMeta(rows, &m); err != nil {
				return err
			}
			out = append(out, m)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return c.JSON(out)
	})

	r.Post("/pages", func(c *fiber.Ctx) error {
		var in pageInput
		if err := c.BodyParser(&in); err != nil {
			return fiber.ErrBadRequest
		}
		if err := in.normalize(); err != nil {
			return err
		}
		id, now := newID(), nowMs()
		tags, _ := json.Marshal(in.Tags)
		err := s.tx(func(tx *sql.Tx) error {
			if err := checkParent(tx, id, &in); err != nil {
				return err
			}
			_, err := tx.Exec(`INSERT INTO pages (id,title,topic_id,source_id,status,tags,width,blocks,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
				id, in.Title, in.TopicID, in.SourceID, in.Status, string(tags), in.Width, string(in.Blocks), now, now)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE pages SET parent_id=?, icon=COALESCE(?, icon) WHERE id=?`, in.ParentID, in.Icon, id); err != nil {
				return err
			}
			return index(tx, id, &in)
		})
		if err != nil {
			return err
		}
		p, err := s.getPage(id)
		if err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(p)
	})

	r.Get("/pages/:id", func(c *fiber.Ctx) error {
		p, err := s.getPage(c.Params("id"))
		if err != nil {
			return err
		}
		return c.JSON(p)
	})

	// Salva a página inteira. A versão enviada precisa ser a atual, senão 409:
	// assim a web e o desktop abertos ao mesmo tempo não se sobrescrevem.
	r.Put("/pages/:id", func(c *fiber.Ctx) error {
		id := c.Params("id")
		var in pageInput
		if err := c.BodyParser(&in); err != nil {
			return fiber.ErrBadRequest
		}
		if err := in.normalize(); err != nil {
			return err
		}
		tags, _ := json.Marshal(in.Tags)
		now := nowMs()
		err := s.tx(func(tx *sql.Tx) error {
			old, err := loadContent(tx, id)
			if err != nil {
				return err
			}
			if old.version != in.Version {
				return errConflict
			}
			if err := checkParent(tx, id, &in); err != nil {
				return err
			}
			// a cópia do estado anterior entra na mesma transação que o sobrescreve
			if err := keepVersion(tx, id, old, content{title: in.Title, width: in.Width, blocks: string(in.Blocks)}, now); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE pages SET title=?, icon=COALESCE(?, icon), parent_id=?, topic_id=?, source_id=?, status=?, tags=?, width=?, blocks=?, version=version+1, updated_at=?
				WHERE id=?`, in.Title, in.Icon, in.ParentID, in.TopicID, in.SourceID, in.Status, string(tags), in.Width, string(in.Blocks), now, id); err != nil {
				return err
			}
			return index(tx, id, &in)
		})
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"version": in.Version + 1, "updatedAt": now})
	})

	// Alteração pontual de status (quadro e tabela).
	r.Patch("/pages/:id/status", func(c *fiber.Ctx) error {
		var in struct {
			Status string `json:"status"`
		}
		if err := c.BodyParser(&in); err != nil {
			return fiber.ErrBadRequest
		}
		return affected(s.db.Exec(`UPDATE pages SET status=?, version=version+1, updated_at=? WHERE id=?`, in.Status, nowMs(), c.Params("id")))(c)
	})

	r.Delete("/pages/:id", func(c *fiber.Ctx) error {
		if c.Query("forever") == "1" {
			id := c.Params("id")
			err := s.tx(func(tx *sql.Tx) error {
				res, err := tx.Exec(`DELETE FROM pages WHERE id=? AND deleted_at IS NOT NULL`, id)
				if err != nil {
					return err
				}
				if n, _ := res.RowsAffected(); n == 0 {
					return sql.ErrNoRows
				}
				_, err = tx.Exec(`DELETE FROM pages_fts WHERE page_id=?`, id)
				return err
			})
			if err != nil {
				return err
			}
			return c.SendStatus(fiber.StatusNoContent)
		}
		query := `UPDATE pages SET deleted_at=? WHERE id=? AND deleted_at IS NULL`
		args := []any{nowMs(), c.Params("id")}
		if c.Query("subpages") == "1" {
			// só desce por páginas fora da lixeira: é a árvore que a pessoa está vendo
			query = `WITH RECURSIVE tree(id) AS (
				SELECT id FROM pages WHERE id=? AND deleted_at IS NULL
				UNION SELECT p.id FROM pages p JOIN tree t ON p.parent_id = t.id WHERE p.deleted_at IS NULL)
				UPDATE pages SET deleted_at=? WHERE id IN (SELECT id FROM tree)`
			args = []any{c.Params("id"), nowMs()}
		}
		return affected(s.db.Exec(query, args...))(c)
	})

	// Restaura a página e as subpáginas que foram para a lixeira junto com ela
	// (mesmo instante de exclusão).
	r.Post("/pages/:id/restore", func(c *fiber.Ctx) error {
		id := c.Params("id")
		err := s.tx(func(tx *sql.Tx) error {
			var deletedAt sql.NullInt64
			if err := tx.QueryRow(`SELECT deleted_at FROM pages WHERE id=?`, id).Scan(&deletedAt); err != nil {
				return err
			}
			_, err := tx.Exec(`WITH RECURSIVE tree(id) AS (
				SELECT ?
				UNION SELECT p.id FROM pages p JOIN tree t ON p.parent_id = t.id WHERE p.deleted_at = ?)
				UPDATE pages SET deleted_at=NULL WHERE id IN (SELECT id FROM tree)`, id, deletedAt)
			return err
		})
		if err != nil {
			return err
		}
		return c.SendStatus(fiber.StatusNoContent)
	})

	r.Get("/search", func(c *fiber.Ctx) error {
		type hit struct {
			ID      string `json:"id"`
			Title   string `json:"title"`
			Snippet string `json:"snippet"`
		}
		out := []hit{}
		q := ftsQuery(c.Query("q"))
		if q == "" {
			return c.JSON(out)
		}
		// \x02 e \x03 marcam o trecho encontrado; o cliente faz o destaque sem innerHTML.
		topic := c.Query("topic")
		rows, err := s.db.Query(`SELECT p.id, p.title, snippet(pages_fts, 2, char(2), char(3), '…', 14)
			FROM pages_fts JOIN pages p ON p.id = pages_fts.page_id
			WHERE pages_fts MATCH ? AND p.deleted_at IS NULL AND (? = '' OR p.topic_id = ?)
			ORDER BY bm25(pages_fts, 0, 8, 1, 4) LIMIT 30`, q, topic, topic)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var h hit
			if err := rows.Scan(&h.ID, &h.Title, &h.Snippet); err != nil {
				return err
			}
			out = append(out, h)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return c.JSON(out)
	})
}

func affected(res sql.Result, err error) fiber.Handler {
	return func(c *fiber.Ctx) error {
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return sql.ErrNoRows
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}

func isNotFound(err error) bool { return errors.Is(err, sql.ErrNoRows) }
