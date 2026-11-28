package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
)

// genJob é uma geração em andamento. Fica só na memória: a chave da API não é guardada,
// só o resultado, e some 15 minutos depois de pronto.
type genJob struct {
	owner   string
	started time.Time
	done    bool
	out     fiber.Map
	code    int
	msg     string
	ended   time.Time
}

type genJobs struct {
	mu   sync.Mutex
	jobs map[string]*genJob
}

func newGenJobs() *genJobs { return &genJobs{jobs: map[string]*genJob{}} }

const jobTTL = 15 * time.Minute

func (g *genJobs) start(owner string, run func(context.Context) (fiber.Map, int, string)) string {
	b := make([]byte, 16)
	rand.Read(b)
	id := hex.EncodeToString(b)
	j := &genJob{owner: owner, started: time.Now()}
	g.mu.Lock()
	g.sweep()
	g.jobs[id] = j
	g.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		out, code, msg := run(ctx)
		g.mu.Lock()
		j.done, j.out, j.code, j.msg, j.ended = true, out, code, msg, time.Now()
		g.mu.Unlock()
	}()
	return id
}

// get devolve uma cópia; só o dono da geração enxerga.
func (g *genJobs) get(owner, id string) (genJob, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	j, ok := g.jobs[id]
	if !ok || j.owner != owner {
		return genJob{}, false
	}
	return *j, true
}

func (g *genJobs) sweep() {
	for id, j := range g.jobs {
		if j.done && time.Since(j.ended) > jobTTL {
			delete(g.jobs, id)
		}
	}
}
