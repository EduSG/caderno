package main

import (
	"io"
	"os"
	"path/filepath"

	"github.com/gofiber/fiber/v2"
)

// A leitura é pública porque <img> não envia Authorization (e o desktop é outra
// origem). O id tem 128 bits aleatórios, então funciona como link secreto.
func (s *server) publicAssetRoutes(r fiber.Router) {
	r.Get("/assets/:id", func(c *fiber.Ctx) error {
		var mime string
		var data []byte
		if err := s.db.QueryRow(`SELECT mime, data FROM assets WHERE id=?`, c.Params("id")).Scan(&mime, &data); err != nil {
			return err
		}
		c.Set("Content-Type", mime)
		c.Set("Cache-Control", "private, max-age=31536000, immutable")
		c.Set("X-Content-Type-Options", "nosniff")
		return c.Send(data)
	})
}

func (s *server) assetRoutes(r fiber.Router) {
	r.Post("/assets", func(c *fiber.Ctx) error {
		fh, err := c.FormFile("file")
		if err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "arquivo ausente")
		}
		f, err := fh.Open()
		if err != nil {
			return err
		}
		defer f.Close()
		data, err := io.ReadAll(f)
		if err != nil {
			return err
		}
		id, err := s.storeImage(data)
		if err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"id": id})
	})

	// Cópia consistente do banco inteiro, mesmo com o app em uso.
	r.Get("/backup", func(c *fiber.Ctx) error {
		tmp := filepath.Join(s.dataDir, "backup-"+newID()+".db")
		defer os.Remove(tmp)
		if _, err := s.db.Exec(`VACUUM INTO ?`, tmp); err != nil {
			return err
		}
		data, err := os.ReadFile(tmp)
		if err != nil {
			return err
		}
		c.Attachment("caderno-backup.db")
		return c.Send(data)
	})
}
