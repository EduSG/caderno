package main

// Organização do dia a dia: espaços (um por trabalho ou área da vida), tarefas
// num quadro e compromissos na agenda. Tudo fica no banco de cada usuário.

import (
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

const plannerSchema = `
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  wip_limit INTEGER NOT NULL DEFAULT 3 CHECK (wip_limit >= 0),
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'entrada' CHECK (status IN ('entrada','a_fazer','fazendo','aguardando','feito')),
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  -- só a data, sem hora: não muda de dia por causa do fuso
  due_date TEXT NOT NULL DEFAULT '',
  waiting_for TEXT NOT NULL DEFAULT '',
  checklist TEXT NOT NULL DEFAULT '[]',
  page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
  position REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status, position);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  space_id TEXT REFERENCES spaces(id) ON DELETE SET NULL,
  -- bloco reservado para uma tarefa; some junto com ela
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  all_day INTEGER NOT NULL DEFAULT 0,
  -- com horário: instantes em ms; dia inteiro: datas (fim inclusivo)
  start_at INTEGER NOT NULL DEFAULT 0,
  end_at INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  tz TEXT NOT NULL DEFAULT '',
  repeat TEXT NOT NULL DEFAULT '' CHECK (repeat IN ('','daily','weekdays','weekly','monthly')),
  repeat_until TEXT NOT NULL DEFAULT '',
  -- ocorrências removidas de uma série (datas locais)
  exdates TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`

var isoDate = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func validDate(s string) bool {
	if !isoDate.MatchString(s) {
		return false
	}
	_, err := time.Parse(time.DateOnly, s)
	return err == nil
}

type Space struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Color    string `json:"color"`
	Position int    `json:"position"`
	WipLimit int    `json:"wipLimit"`
	Archived bool   `json:"archived"`
}

type ChecklistItem struct {
	ID   string `json:"id"`
	Text string `json:"text"`
	Done bool   `json:"done"`
}

type Task struct {
	ID         string          `json:"id"`
	SpaceID    *string         `json:"spaceId"`
	Title      string          `json:"title"`
	Notes      string          `json:"notes"`
	Status     string          `json:"status"`
	Priority   int             `json:"priority"`
	DueDate    string          `json:"dueDate"`
	WaitingFor string          `json:"waitingFor"`
	Checklist  []ChecklistItem `json:"checklist"`
	PageID     *string         `json:"pageId"`
	Position   float64         `json:"position"`
	CreatedAt  int64           `json:"createdAt"`
	UpdatedAt  int64           `json:"updatedAt"`
	DoneAt     *int64          `json:"doneAt"`
}

type Event struct {
	ID          string   `json:"id"`
	SpaceID     *string  `json:"spaceId"`
	TaskID      *string  `json:"taskId"`
	Title       string   `json:"title"`
	Notes       string   `json:"notes"`
	AllDay      bool     `json:"allDay"`
	StartAt     int64    `json:"startAt"`
	EndAt       int64    `json:"endAt"`
	StartDate   string   `json:"startDate"`
	EndDate     string   `json:"endDate"`
	TZ          string   `json:"tz"`
	Repeat      string   `json:"repeat"`
	RepeatUntil string   `json:"repeatUntil"`
	Exdates     []string `json:"exdates"`
}

var taskStatuses = map[string]bool{"entrada": true, "a_fazer": true, "fazendo": true, "aguardando": true, "feito": true}

func (t *Task) normalize() error {
	t.Title = strings.TrimSpace(t.Title)
	if t.Title == "" {
		return fiber.NewError(fiber.StatusBadRequest, "a tarefa precisa de um título")
	}
	if t.Status == "" {
		t.Status = "entrada"
	}
	if !taskStatuses[t.Status] {
		return fiber.NewError(fiber.StatusBadRequest, "status inválido")
	}
	if t.Priority < 0 || t.Priority > 3 {
		return fiber.NewError(fiber.StatusBadRequest, "prioridade deve ser de 0 a 3")
	}
	if t.DueDate != "" && !validDate(t.DueDate) {
		return fiber.NewError(fiber.StatusBadRequest, "prazo inválido")
	}
	if t.Checklist == nil {
		t.Checklist = []ChecklistItem{}
	}
	if t.SpaceID != nil && *t.SpaceID == "" {
		t.SpaceID = nil
	}
	if t.PageID != nil && *t.PageID == "" {
		t.PageID = nil
	}
	return nil
}

func (e *Event) normalize() error {
	e.Title = strings.TrimSpace(e.Title)
	if e.Title == "" {
		return fiber.NewError(fiber.StatusBadRequest, "o compromisso precisa de um título")
	}
	if e.AllDay {
		if !validDate(e.StartDate) || !validDate(e.EndDate) || e.EndDate < e.StartDate {
			return fiber.NewError(fiber.StatusBadRequest, "datas inválidas")
		}
		e.StartAt, e.EndAt = 0, 0
	} else {
		if e.StartAt <= 0 || e.EndAt <= e.StartAt {
			return fiber.NewError(fiber.StatusBadRequest, "o fim precisa ser depois do início")
		}
		e.StartDate, e.EndDate = "", ""
	}
	switch e.Repeat {
	case "", "daily", "weekdays", "weekly", "monthly":
	default:
		return fiber.NewError(fiber.StatusBadRequest, "repetição inválida")
	}
	if e.RepeatUntil != "" && !validDate(e.RepeatUntil) {
		return fiber.NewError(fiber.StatusBadRequest, "fim da repetição inválido")
	}
	if e.Exdates == nil {
		e.Exdates = []string{}
	}
	for _, d := range e.Exdates {
		if !validDate(d) {
			return fiber.NewError(fiber.StatusBadRequest, "data removida inválida")
		}
	}
	if e.SpaceID != nil && *e.SpaceID == "" {
		e.SpaceID = nil
	}
	if e.TaskID != nil && *e.TaskID == "" {
		e.TaskID = nil
	}
	return nil
}

const taskCols = `id,space_id,title,notes,status,priority,due_date,waiting_for,checklist,page_id,position,created_at,updated_at,done_at`

func scanTask(sc scanner, t *Task) error {
	var checklist string
	if err := sc.Scan(&t.ID, &t.SpaceID, &t.Title, &t.Notes, &t.Status, &t.Priority, &t.DueDate, &t.WaitingFor, &checklist, &t.PageID, &t.Position, &t.CreatedAt, &t.UpdatedAt, &t.DoneAt); err != nil {
		return err
	}
	return json.Unmarshal([]byte(checklist), &t.Checklist)
}

const eventCols = `id,space_id,task_id,title,notes,all_day,start_at,end_at,start_date,end_date,tz,repeat,repeat_until,exdates`

func scanEvent(sc scanner, e *Event) error {
	var ex string
	if err := sc.Scan(&e.ID, &e.SpaceID, &e.TaskID, &e.Title, &e.Notes, &e.AllDay, &e.StartAt, &e.EndAt, &e.StartDate, &e.EndDate, &e.TZ, &e.Repeat, &e.RepeatUntil, &ex); err != nil {
		return err
	}
	return json.Unmarshal([]byte(ex), &e.Exdates)
}

// doneAt marca quando a tarefa chegou em "feito" e limpa se ela sair de lá.
const doneAtExpr = `CASE WHEN ?='feito' THEN COALESCE(done_at, ?) ELSE NULL END`

func (s *server) plannerRoutes(r fiber.Router) {
	r.Get("/spaces", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT id,name,color,position,wip_limit,archived FROM spaces ORDER BY archived, position, name COLLATE NOCASE`,
			func(sc scanner, v *Space) error {
				return sc.Scan(&v.ID, &v.Name, &v.Color, &v.Position, &v.WipLimit, &v.Archived)
			})
	})
	saveSpace := func(c *fiber.Ctx) error {
		var v Space
		if err := c.BodyParser(&v); err != nil || strings.TrimSpace(v.Name) == "" {
			return fiber.NewError(fiber.StatusBadRequest, "o espaço precisa de um nome")
		}
		v.Name = strings.TrimSpace(v.Name)
		if v.WipLimit < 0 {
			v.WipLimit = 0
		}
		if id := c.Params("id"); id != "" {
			return affected(s.db.Exec(`UPDATE spaces SET name=?,color=?,position=?,wip_limit=?,archived=? WHERE id=?`,
				v.Name, v.Color, v.Position, v.WipLimit, v.Archived, id))(c)
		}
		v.ID = newID()
		if err := s.db.QueryRow(`SELECT COALESCE(MAX(position),0)+1 FROM spaces`).Scan(&v.Position); err != nil {
			return err
		}
		if _, err := s.db.Exec(`INSERT INTO spaces (id,name,color,position,wip_limit,created_at) VALUES (?,?,?,?,?,?)`,
			v.ID, v.Name, v.Color, v.Position, v.WipLimit, nowMs()); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(v)
	}
	r.Post("/spaces", saveSpace)
	r.Put("/spaces/:id", saveSpace)
	r.Delete("/spaces/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM spaces WHERE id=?`, c.Params("id")))(c)
	})

	r.Get("/tasks", func(c *fiber.Ctx) error {
		// tarefas feitas há mais de 60 dias saem do quadro
		since := time.Now().AddDate(0, 0, -60).UnixMilli()
		return list(s, c, `SELECT `+taskCols+` FROM tasks WHERE status <> 'feito' OR done_at >= ? ORDER BY position`, scanTask, since)
	})
	r.Post("/tasks", func(c *fiber.Ctx) error {
		var t Task
		if err := c.BodyParser(&t); err != nil {
			return fiber.ErrBadRequest
		}
		if err := t.normalize(); err != nil {
			return err
		}
		t.ID, t.CreatedAt = newID(), nowMs()
		t.UpdatedAt = t.CreatedAt
		// nova tarefa entra no topo da coluna
		if err := s.db.QueryRow(`SELECT COALESCE(MIN(position),1)-1 FROM tasks WHERE status=?`, t.Status).Scan(&t.Position); err != nil {
			return err
		}
		checklist, _ := json.Marshal(t.Checklist)
		if _, err := s.db.Exec(`INSERT INTO tasks (`+taskCols+`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?='feito' THEN ? ELSE NULL END)`,
			t.ID, t.SpaceID, t.Title, t.Notes, t.Status, t.Priority, t.DueDate, t.WaitingFor, string(checklist), t.PageID, t.Position, t.CreatedAt, t.UpdatedAt, t.Status, t.CreatedAt); err != nil {
			return err
		}
		if t.Status == "feito" {
			t.DoneAt = &t.CreatedAt
		}
		return c.Status(fiber.StatusCreated).JSON(t)
	})
	r.Put("/tasks/:id", func(c *fiber.Ctx) error {
		var t Task
		if err := c.BodyParser(&t); err != nil {
			return fiber.ErrBadRequest
		}
		if err := t.normalize(); err != nil {
			return err
		}
		now := nowMs()
		checklist, _ := json.Marshal(t.Checklist)
		return affected(s.db.Exec(`UPDATE tasks SET space_id=?,title=?,notes=?,status=?,priority=?,due_date=?,waiting_for=?,checklist=?,page_id=?,updated_at=?,done_at=`+doneAtExpr+` WHERE id=?`,
			t.SpaceID, t.Title, t.Notes, t.Status, t.Priority, t.DueDate, t.WaitingFor, string(checklist), t.PageID, now, t.Status, now, c.Params("id")))(c)
	})
	// arrastar no quadro: muda a coluna e a posição
	r.Patch("/tasks/:id/move", func(c *fiber.Ctx) error {
		var in struct {
			Status   string  `json:"status"`
			Position float64 `json:"position"`
		}
		if err := c.BodyParser(&in); err != nil || !taskStatuses[in.Status] {
			return fiber.NewError(fiber.StatusBadRequest, "status inválido")
		}
		now := nowMs()
		return affected(s.db.Exec(`UPDATE tasks SET status=?,position=?,updated_at=?,done_at=`+doneAtExpr+` WHERE id=?`,
			in.Status, in.Position, now, in.Status, now, c.Params("id")))(c)
	})
	r.Delete("/tasks/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM tasks WHERE id=?`, c.Params("id")))(c)
	})

	r.Get("/events", func(c *fiber.Ctx) error {
		return list(s, c, `SELECT `+eventCols+` FROM events ORDER BY all_day DESC, start_at, start_date`, scanEvent)
	})
	saveEvent := func(c *fiber.Ctx) error {
		var e Event
		if err := c.BodyParser(&e); err != nil {
			return fiber.ErrBadRequest
		}
		if err := e.normalize(); err != nil {
			return err
		}
		ex, _ := json.Marshal(e.Exdates)
		now := nowMs()
		if id := c.Params("id"); id != "" {
			return affected(s.db.Exec(`UPDATE events SET space_id=?,task_id=?,title=?,notes=?,all_day=?,start_at=?,end_at=?,start_date=?,end_date=?,tz=?,repeat=?,repeat_until=?,exdates=?,updated_at=? WHERE id=?`,
				e.SpaceID, e.TaskID, e.Title, e.Notes, e.AllDay, e.StartAt, e.EndAt, e.StartDate, e.EndDate, e.TZ, e.Repeat, e.RepeatUntil, string(ex), now, id))(c)
		}
		e.ID = newID()
		if _, err := s.db.Exec(`INSERT INTO events (`+eventCols+`,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			e.ID, e.SpaceID, e.TaskID, e.Title, e.Notes, e.AllDay, e.StartAt, e.EndAt, e.StartDate, e.EndDate, e.TZ, e.Repeat, e.RepeatUntil, string(ex), now, now); err != nil {
			return err
		}
		return c.Status(fiber.StatusCreated).JSON(e)
	}
	r.Post("/events", saveEvent)
	r.Put("/events/:id", saveEvent)
	r.Delete("/events/:id", func(c *fiber.Ctx) error {
		return affected(s.db.Exec(`DELETE FROM events WHERE id=?`, c.Params("id")))(c)
	})
}
