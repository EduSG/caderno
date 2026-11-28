package main

import (
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	fsrs "github.com/open-spaced-repetition/go-fsrs/v3"
)

type Card struct {
	ID        string  `json:"id"`
	PageID    *string `json:"pageId"`
	PageTitle *string `json:"pageTitle"`
	TopicID   *string `json:"topicId"`
	Front     string  `json:"front"`
	Back      string  `json:"back"`
	// cartões de ocultação: ids de imagens com o trecho coberto e revelado
	FrontImage string `json:"frontImage"`
	BackImage  string `json:"backImage"`
	Suspended  bool   `json:"suspended"`
	Due        int64  `json:"due"`
	State      int    `json:"state"`
	Reps       uint64 `json:"reps"`
	Lapses     uint64 `json:"lapses"`
	// Intervalo previsto (ms) para cada nota, de "errei" a "fácil".
	Preview []int64 `json:"preview,omitempty"`

	fsrs fsrs.Card
}

var scheduler = fsrs.NewFSRS(fsrs.DefaultParam())

const cardSelect = `SELECT c.id, c.page_id, p.title, p.topic_id, c.front, c.back, c.suspended, c.due, c.fsrs, c.front_image, c.back_image
  FROM cards c LEFT JOIN pages p ON p.id = c.page_id`

func scanCard(sc scanner, c *Card) error {
	var raw string
	if err := sc.Scan(&c.ID, &c.PageID, &c.PageTitle, &c.TopicID, &c.Front, &c.Back, &c.Suspended, &c.Due, &raw, &c.FrontImage, &c.BackImage); err != nil {
		return err
	}
	if err := json.Unmarshal([]byte(raw), &c.fsrs); err != nil {
		return err
	}
	c.State, c.Reps, c.Lapses = int(c.fsrs.State), c.fsrs.Reps, c.fsrs.Lapses
	return nil
}

// scanDueCard acrescenta a previsão de intervalos usada na tela de revisão.
func scanDueCard(sc scanner, c *Card) error {
	if err := scanCard(sc, c); err != nil {
		return err
	}
	now := time.Now()
	options := scheduler.Repeat(c.fsrs, now)
	for _, r := range []fsrs.Rating{fsrs.Again, fsrs.Hard, fsrs.Good, fsrs.Easy} {
		c.Preview = append(c.Preview, options[r].Card.Due.Sub(now).Milliseconds())
	}
	return nil
}

type Session struct {
	ID        string  `json:"id"`
	TopicID   *string `json:"topicId"`
	PageID    *string `json:"pageId"`
	SourceID  *string `json:"sourceId"`
	TaskID    *string `json:"taskId"`
	StartedAt int64   `json:"startedAt"`
	EndedAt   *int64  `json:"endedAt"`
	Note      string  `json:"note"`
}

func (s *server) studyRoutes(r fiber.Router) {
	r.Get("/cards", func(c *fiber.Ctx) error {
		return list(s, c, cardSelect+` ORDER BY c.created_at DESC`, scanCard)
	})

	// Fila de revisão: vencidos, ignorando suspensos e páginas na lixeira.
	r.Get("/cards/due", func(c *fiber.Ctx) error {
		return list(s, c, cardSelect+` WHERE c.suspended = 0 AND c.due <= ? AND p.deleted_at IS NULL
			ORDER BY c.due LIMIT 200`, scanDueCard, nowMs())
	})

	r.Post("/cards", func(c *fiber.Ctx) error {
		var in Card
		if err := c.BodyParser(&in); err != nil || strings.TrimSpace(in.Front) == "" || strings.TrimSpace(in.Back) == "" {
			return fiber.NewError(fiber.StatusBadRequest, "frente e verso são obrigatórios")
		}
		f := fsrs.NewCard()
		f.Due = time.Now()
		raw, _ := json.Marshal(f)
		in.ID, in.Due = newID(), f.Due.UnixMilli()
		if _, err := s.db.Exec(`INSERT INTO cards (id,page_id,front,back,front_image,back_image,due,fsrs,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
			in.ID, in.PageID, in.Front, in.Back, in.FrontImage, in.BackImage, in.Due, string(raw), nowMs()); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(in)
	})

	r.Put("/cards/:id", func(c *fiber.Ctx) error {
		var in Card
		if err := c.BodyParser(&in); err != nil || strings.TrimSpace(in.Front) == "" || strings.TrimSpace(in.Back) == "" {
			return fiber.NewError(fiber.StatusBadRequest, "frente e verso são obrigatórios")
		}
		return affected(s.db.Exec(`UPDATE cards SET front=?,back=?,suspended=? WHERE id=?`, in.Front, in.Back, in.Suspended, c.Params("id")))(c)
	})

	r.Delete("/cards/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM cards WHERE id=?`, c.Params("id")))(c)
	})

	r.Post("/cards/:id/review", func(c *fiber.Ctx) error {
		var in struct {
			Rating int `json:"rating"`
		}
		if err := c.BodyParser(&in); err != nil || in.Rating < 1 || in.Rating > 4 {
			return fiber.NewError(fiber.StatusBadRequest, "nota deve ser de 1 a 4")
		}
		id, now := c.Params("id"), time.Now()
		var due int64
		err := s.tx(func(tx *sql.Tx) error {
			var raw string
			if err := tx.QueryRow(`SELECT fsrs FROM cards WHERE id=?`, id).Scan(&raw); err != nil {
				return err
			}
			var f fsrs.Card
			if err := json.Unmarshal([]byte(raw), &f); err != nil {
				return err
			}
			next := scheduler.Next(f, now, fsrs.Rating(in.Rating)).Card
			out, _ := json.Marshal(next)
			due = next.Due.UnixMilli()
			if _, err := tx.Exec(`UPDATE cards SET fsrs=?, due=? WHERE id=?`, string(out), due, id); err != nil {
				return err
			}
			_, err := tx.Exec(`INSERT INTO reviews (id,card_id,rating,reviewed_at) VALUES (?,?,?,?)`, newID(), id, in.Rating, now.UnixMilli())
			return err
		})
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"due": due})
	})

	r.Get("/sessions", func(c *fiber.Ctx) error {
		since := int64(c.QueryInt("since", 0))
		return list(s, c, `SELECT id,topic_id,page_id,source_id,task_id,started_at,ended_at,note FROM sessions
			WHERE started_at >= ? OR ended_at IS NULL ORDER BY started_at DESC`,
			func(sc scanner, v *Session) error {
				return sc.Scan(&v.ID, &v.TopicID, &v.PageID, &v.SourceID, &v.TaskID, &v.StartedAt, &v.EndedAt, &v.Note)
			}, since)
	})

	// Sem startedAt/endedAt inicia o cronômetro (encerrando o anterior).
	// Com os dois, registra um estudo feito fora do app.
	r.Post("/sessions", func(c *fiber.Ctx) error {
		var in Session
		if err := c.BodyParser(&in); err != nil {
			return fiber.ErrBadRequest
		}
		manual := in.StartedAt != 0 || in.EndedAt != nil
		if manual && (in.StartedAt <= 0 || in.EndedAt == nil || *in.EndedAt <= in.StartedAt) {
			return fiber.NewError(fiber.StatusBadRequest, "período inválido")
		}
		in.ID = newID()
		err := s.tx(func(tx *sql.Tx) error {
			if !manual {
				in.StartedAt = nowMs()
				if _, err := tx.Exec(`UPDATE sessions SET ended_at=? WHERE ended_at IS NULL`, in.StartedAt); err != nil {
					return err
				}
			}
			_, err := tx.Exec(`INSERT INTO sessions (id,topic_id,page_id,source_id,task_id,started_at,ended_at,note) VALUES (?,?,?,?,?,?,?,?)`,
				in.ID, in.TopicID, in.PageID, in.SourceID, in.TaskID, in.StartedAt, in.EndedAt, in.Note)
			return err
		})
		if err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(in)
	})

	r.Post("/sessions/:id/stop", func(c *fiber.Ctx) error {
		var in struct {
			Note string `json:"note"`
		}
		_ = c.BodyParser(&in)
		return affected(s.db.Exec(`UPDATE sessions SET ended_at=?, note=? WHERE id=? AND ended_at IS NULL`, nowMs(), in.Note, c.Params("id")))(c)
	})

	r.Delete("/sessions/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM sessions WHERE id=?`, c.Params("id")))(c)
	})

	r.Get("/reviews", func(c *fiber.Ctx) error {
		since := int64(c.QueryInt("since", 0))
		type rev struct {
			Rating     int   `json:"rating"`
			ReviewedAt int64 `json:"reviewedAt"`
		}
		return list(s, c, `SELECT rating,reviewed_at FROM reviews WHERE reviewed_at >= ? ORDER BY reviewed_at`,
			func(sc scanner, v *rev) error { return sc.Scan(&v.Rating, &v.ReviewedAt) }, since)
	})
}
