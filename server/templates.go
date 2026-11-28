package main

import (
	"encoding/json"

	"github.com/gofiber/fiber/v2"
)

type Template struct {
	ID     string          `json:"id"`
	Name   string          `json:"name"`
	Width  string          `json:"width"`
	Blocks json.RawMessage `json:"blocks"`
}

func (s *server) templateRoutes(r fiber.Router) {
	r.Get("/templates", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,name,width,blocks FROM templates ORDER BY name COLLATE NOCASE`,
			func(sc scanner, t *Template) error {
				var blocks string
				err := sc.Scan(&t.ID, &t.Name, &t.Width, &blocks)
				t.Blocks = json.RawMessage(blocks)
				return err
			})
	})
	r.Post("/templates", func(c *fiber.Ctx) error {
		var t Template
		var blocks []json.RawMessage
		if err := c.BodyParser(&t); err != nil || t.Name == "" || json.Unmarshal(t.Blocks, &blocks) != nil || len(blocks) == 0 {
			return fiber.NewError(fiber.StatusBadRequest, "modelo precisa de nome e blocos")
		}
		if t.Width == "" {
			t.Width = "wide"
		}
		t.ID = newID()
		if _, err := s.db.Exec(`INSERT INTO templates (id,name,width,blocks,created_at) VALUES (?,?,?,?,?)`, t.ID, t.Name, t.Width, string(t.Blocks), nowMs()); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(t)
	})
	r.Delete("/templates/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM templates WHERE id=?`, c.Params("id")))(c)
	})
}
