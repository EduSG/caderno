package main

import (
	"bytes"
	"compress/gzip"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"time"

	"github.com/gofiber/fiber/v2"
)

var errConflict = fiber.NewError(fiber.StatusConflict, "a página foi alterada em outro lugar")

const (
	// entre duas cópias automáticas
	versionInterval = 10 * time.Minute
	keepAll         = 48 * time.Hour
	keepDaily       = 30 * 24 * time.Hour
	keepWeekly      = 365 * 24 * time.Hour
)

type content struct {
	title, width, blocks string
	version              int
	updatedAt            int64
}

func loadContent(tx *sql.Tx, id string) (content, error) {
	var c content
	err := tx.QueryRow(`SELECT title, width, blocks, version, updated_at FROM pages WHERE id=?`, id).
		Scan(&c.title, &c.width, &c.blocks, &c.version, &c.updatedAt)
	return c, err
}

type blockSize struct {
	text, elements int
	image          bool
}

func (b blockSize) empty() bool { return b.text == 0 && b.elements == 0 && !b.image }

// measure resume quanto conteúdo há em cada bloco.
func measure(blocks string) map[string]blockSize {
	var list []struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Data struct {
			Doc      json.RawMessage   `json:"doc"`
			Elements []json.RawMessage `json:"elements"`
			AssetID  string            `json:"assetId"`
		} `json:"data"`
	}
	out := map[string]blockSize{}
	if json.Unmarshal([]byte(blocks), &list) != nil {
		return out
	}
	for _, b := range list {
		wrapped, _ := json.Marshal([]any{map[string]any{"type": "text", "data": map[string]any{"doc": b.Data.Doc}}})
		text, _ := extract(wrapped)
		out[b.ID] = blockSize{text: len([]rune(text)), elements: len(b.Data.Elements), image: b.Data.AssetID != ""}
	}
	return out
}

// bigLoss diz se a mudança apaga muita coisa de uma vez: um bloco com conteúdo,
// ou boa parte de um texto ou desenho.
func bigLoss(before, after map[string]blockSize) bool {
	lost := func(old, now, atLeast int) bool { return old-now >= atLeast && (old-now)*10 > old*3 }
	for id, old := range before {
		now, ok := after[id]
		if !ok && !old.empty() {
			return true
		}
		if ok && (lost(old.text, now.text, 200) || lost(old.elements, now.elements, 3) || (old.image && !now.image)) {
			return true
		}
	}
	return false
}

func hasContent(sizes map[string]blockSize) bool {
	for _, s := range sizes {
		if !s.empty() {
			return true
		}
	}
	return false
}

// keepVersion guarda o estado atual antes de ser substituído por `next`: no
// máximo uma vez a cada versionInterval, ou na hora se houver perda grande.
func keepVersion(tx *sql.Tx, pageID string, old, next content, now int64) error {
	if old.title == next.title && old.width == next.width && old.blocks == next.blocks {
		return nil
	}
	before := measure(old.blocks)
	if !hasContent(before) {
		return nil
	}
	reason := "auto"
	if bigLoss(before, measure(next.blocks)) {
		reason = "protecao"
	} else {
		var last sql.NullInt64
		if err := tx.QueryRow(`SELECT MAX(created_at) FROM page_versions WHERE page_id=?`, pageID).Scan(&last); err != nil {
			return err
		}
		if last.Valid && now-last.Int64 < versionInterval.Milliseconds() {
			return nil
		}
	}
	return insertVersion(tx, pageID, old, reason, now)
}

func insertVersion(tx *sql.Tx, pageID string, c content, reason string, now int64) error {
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	if _, err := zw.Write([]byte(c.blocks)); err != nil {
		return err
	}
	if err := zw.Close(); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO page_versions (id,page_id,created_at,saved_at,reason,title,width,blocks) VALUES (?,?,?,?,?,?,?,?)`,
		newID(), pageID, now, c.updatedAt, reason, c.title, c.width, buf.Bytes()); err != nil {
		return err
	}
	return pruneVersions(tx, pageID, now)
}

type stamp struct {
	id        string
	createdAt int64
}

// expired recebe as cópias da mais nova para a mais velha e devolve as que saem:
// tudo fica por 48h, depois uma por dia até 30 dias e uma por semana até um ano.
func expired(list []stamp, now int64) []string {
	var out []string
	seen := map[string]bool{}
	for _, v := range list {
		age := time.Duration(now-v.createdAt) * time.Millisecond
		t := time.UnixMilli(v.createdAt)
		var bucket string
		switch {
		case age <= keepAll:
			continue
		case age <= keepDaily:
			bucket = t.Format(time.DateOnly)
		case age <= keepWeekly:
			y, w := t.ISOWeek()
			bucket = fmt.Sprintf("%d-semana-%d", y, w)
		default:
			out = append(out, v.id)
			continue
		}
		if seen[bucket] {
			out = append(out, v.id)
		}
		seen[bucket] = true
	}
	return out
}

func pruneVersions(tx *sql.Tx, pageID string, now int64) error {
	rows, err := tx.Query(`SELECT id, created_at FROM page_versions WHERE page_id=? ORDER BY created_at DESC`, pageID)
	if err != nil {
		return err
	}
	var list []stamp
	for rows.Next() {
		var v stamp
		if err := rows.Scan(&v.id, &v.createdAt); err != nil {
			rows.Close()
			return err
		}
		list = append(list, v)
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range expired(list, now) {
		if _, err := tx.Exec(`DELETE FROM page_versions WHERE id=?`, id); err != nil {
			return err
		}
	}
	return nil
}

// checkParent evita ciclos na árvore. Um pai que não existe mais vira nenhum.
func checkParent(tx *sql.Tx, id string, in *pageInput) error {
	if in.ParentID == nil || *in.ParentID == "" {
		in.ParentID = nil
		return nil
	}
	seen := map[string]bool{}
	for cur := *in.ParentID; cur != ""; {
		if cur == id || seen[cur] {
			return fiber.NewError(fiber.StatusBadRequest, "uma página não pode ficar dentro dela mesma")
		}
		seen[cur] = true
		var parent sql.NullString
		err := tx.QueryRow(`SELECT parent_id FROM pages WHERE id=?`, cur).Scan(&parent)
		if isNotFound(err) {
			if cur == *in.ParentID {
				in.ParentID = nil
			}
			return nil
		}
		if err != nil {
			return err
		}
		cur = parent.String
	}
	return nil
}

type VersionMeta struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	SavedAt   int64  `json:"savedAt"`
	Reason    string `json:"reason"`
	Title     string `json:"title"`
}

type Version struct {
	VersionMeta
	Width  string          `json:"width"`
	Blocks json.RawMessage `json:"blocks"`
}

type rowQuerier interface {
	QueryRow(string, ...any) *sql.Row
}

func readVersion(q rowQuerier, pageID, id string) (*Version, error) {
	v := &Version{}
	var packed []byte
	if err := q.QueryRow(`SELECT id,created_at,saved_at,reason,title,width,blocks FROM page_versions WHERE id=? AND page_id=?`, id, pageID).
		Scan(&v.ID, &v.CreatedAt, &v.SavedAt, &v.Reason, &v.Title, &v.Width, &packed); err != nil {
		return nil, err
	}
	zr, err := gzip.NewReader(bytes.NewReader(packed))
	if err != nil {
		return nil, err
	}
	raw, err := io.ReadAll(zr)
	v.Blocks = raw
	return v, err
}

func (s *server) versionRoutes(r fiber.Router) {
	r.Get("/pages/:id/versions", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,created_at,saved_at,reason,title FROM page_versions WHERE page_id=? ORDER BY created_at DESC`,
			func(sc scanner, v *VersionMeta) error {
				return sc.Scan(&v.ID, &v.CreatedAt, &v.SavedAt, &v.Reason, &v.Title)
			}, c.Params("id"))
	})
	r.Get("/pages/:id/versions/:vid", func(c *fiber.Ctx) error {
		v, err := readVersion(s.db, c.Params("id"), c.Params("vid"))
		if err != nil {
			return err
		}
		return c.JSON(v)
	})
	// Restaura título, largura e blocos. O estado atual também vira uma cópia,
	// então a restauração pode ser desfeita.
	r.Post("/pages/:id/versions/:vid/restore", func(c *fiber.Ctx) error {
		id := c.Params("id")
		var in struct {
			Version int `json:"version"`
		}
		if err := c.BodyParser(&in); err != nil {
			return fiber.ErrBadRequest
		}
		err := s.tx(func(tx *sql.Tx) error {
			old, err := loadContent(tx, id)
			if err != nil {
				return err
			}
			if old.version != in.Version {
				return errConflict
			}
			v, err := readVersion(tx, id, c.Params("vid"))
			if err != nil {
				return err
			}
			now := nowMs()
			if err := insertVersion(tx, id, old, "restauracao", now); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE pages SET title=?, width=?, blocks=?, version=version+1, updated_at=? WHERE id=?`,
				v.Title, v.Width, string(v.Blocks), now, id); err != nil {
				return err
			}
			var tags string
			if err := tx.QueryRow(`SELECT tags FROM pages WHERE id=?`, id).Scan(&tags); err != nil {
				return err
			}
			restored := &pageInput{Title: v.Title, Blocks: v.Blocks}
			if err := json.Unmarshal([]byte(tags), &restored.Tags); err != nil {
				return err
			}
			return index(tx, id, restored)
		})
		if err != nil {
			return err
		}
		p, err := s.getPage(id)
		if err != nil {
			return err
		}
		return c.JSON(p)
	})
}
