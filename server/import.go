package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"path/filepath"
	"regexp"
	"time"

	"github.com/gofiber/fiber/v2"
)

var hexID = regexp.MustCompile(`^[0-9a-f]{32}$`)

type importPage struct {
	pageInput
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
}

// A importação entra inteira ou não entra. Os ids vêm do cliente porque os
// links entre as notas precisam apontar para eles; os pais vêm antes dos filhos.
func (s *server) importRoutes(r fiber.Router) {
	r.Post("/import", func(c *fiber.Ctx) error {
		var in struct {
			Pages []importPage `json:"pages"`
		}
		if err := c.BodyParser(&in); err != nil || len(in.Pages) == 0 {
			return fiber.NewError(fiber.StatusBadRequest, "nada para importar")
		}
		// cópia do banco como estava, para poder voltar atrás
		safety := filepath.Join(s.dataDir, fmt.Sprintf("antes-da-importacao-%s.db", time.Now().Format("20060102-150405.000")))
		if _, err := s.db.Exec(`VACUUM INTO ?`, safety); err != nil {
			return err
		}
		err := s.tx(func(tx *sql.Tx) error {
			for i := range in.Pages {
				p := &in.Pages[i]
				if !hexID.MatchString(p.ID) {
					return fiber.NewError(fiber.StatusBadRequest, "id inválido na importação")
				}
				if err := p.normalize(); err != nil {
					return err
				}
				if err := checkParent(tx, p.ID, &p.pageInput); err != nil {
					return err
				}
				now := nowMs()
				if p.CreatedAt <= 0 {
					p.CreatedAt = now
				}
				if p.UpdatedAt <= 0 {
					p.UpdatedAt = now
				}
				tags, _ := json.Marshal(p.Tags)
				if _, err := tx.Exec(`INSERT INTO pages (id,title,parent_id,topic_id,source_id,status,tags,width,blocks,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
					p.ID, p.Title, p.ParentID, p.TopicID, p.SourceID, p.Status, string(tags), p.Width, string(p.Blocks), p.CreatedAt, p.UpdatedAt); err != nil {
					return err
				}
				if err := index(tx, p.ID, &p.pageInput); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"imported": len(in.Pages), "safetyCopy": safety})
	})
}
