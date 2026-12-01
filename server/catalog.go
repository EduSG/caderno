package main

import (
	"encoding/json"

	"github.com/gofiber/fiber/v2"
)

type Topic struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
	// ausente no pedido = não mexer
	Icon              *string `json:"icon"`
	WeeklyGoalMinutes int     `json:"weeklyGoalMinutes"`
	Archived          bool    `json:"archived"`
}

type Source struct {
	ID        string  `json:"id"`
	Kind      string  `json:"kind"`
	Title     string  `json:"title"`
	Author    string  `json:"author"`
	URL       string  `json:"url"`
	Unit      string  `json:"unit"`
	Total     int     `json:"total"`
	Current   int     `json:"current"`
	Status    string  `json:"status"`
	TopicID   *string `json:"topicId"`
	UpdatedAt int64   `json:"updatedAt"`
}

type View struct {
	ID     string          `json:"id"`
	Name   string          `json:"name"`
	Config json.RawMessage `json:"config"`
}

func (s *server) catalogRoutes(r fiber.Router) {
	r.Get("/topics", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,name,color,icon,weekly_goal_minutes,archived FROM topics ORDER BY name COLLATE NOCASE`,
			func(sc scanner, t *Topic) error {
				return sc.Scan(&t.ID, &t.Name, &t.Color, &t.Icon, &t.WeeklyGoalMinutes, &t.Archived)
			})
	})
	saveTopic := func(c *fiber.Ctx) error {
		var t Topic
		if err := c.BodyParser(&t); err != nil || t.Name == "" {
			return fiber.NewError(fiber.StatusBadRequest, "nome é obrigatório")
		}
		if err := cleanIcon(t.Icon); err != nil {
			return err
		}
		if id := c.Params("id"); id != "" {
			return affected(s.db.Exec(`UPDATE topics SET name=?,color=?,icon=COALESCE(?,icon),weekly_goal_minutes=?,archived=? WHERE id=?`,
				t.Name, t.Color, t.Icon, t.WeeklyGoalMinutes, t.Archived, id))(c)
		}
		t.ID = newID()
		if t.Icon == nil {
			t.Icon = new(string)
		}
		if _, err := s.db.Exec(`INSERT INTO topics (id,name,color,icon,weekly_goal_minutes,created_at) VALUES (?,?,?,?,?,?)`,
			t.ID, t.Name, t.Color, *t.Icon, t.WeeklyGoalMinutes, nowMs()); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(t)
	}
	r.Post("/topics", saveTopic)
	r.Put("/topics/:id", saveTopic)
	r.Delete("/topics/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM topics WHERE id=?`, c.Params("id")))(c)
	})

	r.Get("/sources", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,kind,title,author,url,unit,total,current,status,topic_id,updated_at FROM sources ORDER BY updated_at DESC`,
			func(sc scanner, v *Source) error {
				return sc.Scan(&v.ID, &v.Kind, &v.Title, &v.Author, &v.URL, &v.Unit, &v.Total, &v.Current, &v.Status, &v.TopicID, &v.UpdatedAt)
			})
	})
	saveSource := func(c *fiber.Ctx) error {
		var v Source
		if err := c.BodyParser(&v); err != nil || v.Title == "" {
			return fiber.NewError(fiber.StatusBadRequest, "título é obrigatório")
		}
		if v.Total > 0 && v.Current > v.Total {
			v.Current = v.Total
		}
		v.UpdatedAt = nowMs()
		if id := c.Params("id"); id != "" {
			return affected(s.db.Exec(`UPDATE sources SET kind=?,title=?,author=?,url=?,unit=?,total=?,current=?,status=?,topic_id=?,updated_at=? WHERE id=?`,
				v.Kind, v.Title, v.Author, v.URL, v.Unit, v.Total, v.Current, v.Status, v.TopicID, v.UpdatedAt, id))(c)
		}
		v.ID = newID()
		if _, err := s.db.Exec(`INSERT INTO sources (id,kind,title,author,url,unit,total,current,status,topic_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
			v.ID, v.Kind, v.Title, v.Author, v.URL, v.Unit, v.Total, v.Current, v.Status, v.TopicID, v.UpdatedAt, v.UpdatedAt); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(v)
	}
	r.Post("/sources", saveSource)
	r.Put("/sources/:id", saveSource)
	r.Delete("/sources/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM sources WHERE id=?`, c.Params("id")))(c)
	})

	r.Get("/views", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,name,config FROM views ORDER BY created_at`,
			func(sc scanner, v *View) error {
				var cfg string
				err := sc.Scan(&v.ID, &v.Name, &cfg)
				v.Config = json.RawMessage(cfg)
				return err
			})
	})
	r.Post("/views", func(c *fiber.Ctx) error {
		var v View
		if err := c.BodyParser(&v); err != nil || v.Name == "" || !json.Valid(v.Config) {
			return fiber.NewError(fiber.StatusBadRequest, "visão inválida")
		}
		v.ID = newID()
		if _, err := s.db.Exec(`INSERT INTO views (id,name,config,created_at) VALUES (?,?,?,?)`, v.ID, v.Name, string(v.Config), nowMs()); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(v)
	})
	r.Delete("/views/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM views WHERE id=?`, c.Params("id")))(c)
	})
}

func list[T any](s *server, c *fiber.Ctx, query string, scan func(scanner, *T) error, args ...any) error {
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var v T
		if err := scan(rows, &v); err != nil {
			return err
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return c.JSON(out)
}
