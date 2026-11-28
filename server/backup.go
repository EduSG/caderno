package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
)

const keepBackups = 14

// só os arquivos com este nome entram na rotação; o resto da pasta não é tocado
var dailyName = regexp.MustCompile(`^caderno-\d{4}-\d{2}-\d{2}\.db$`)

type backups struct {
	db  *sql.DB
	dir string
	mu  sync.Mutex
	err string

	remote       *remoteConfig // nil: sem cópia externa
	remoteName   string        // pasta deste caderno no destino
	remoteErr    string
	remoteLastAt int64
}

type BackupStatus struct {
	Dir          string `json:"dir"`
	LastAt       int64  `json:"lastAt"`
	Count        int    `json:"count"`
	Error        string `json:"error"`
	Remote       string `json:"remote"`
	RemoteLastAt int64  `json:"remoteLastAt"`
	RemoteError  string `json:"remoteError"`
}

func (b *backups) files() []string {
	entries, err := os.ReadDir(b.dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if e.Type().IsRegular() && dailyName.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	slices.Sort(out)
	return out
}

func verify(path string) error {
	db, err := sql.Open("sqlite", "file:"+path+"?mode=ro")
	if err != nil {
		return err
	}
	defer db.Close()
	var result string
	if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&result); err != nil {
		return err
	}
	if result != "ok" {
		return errors.New("integridade: " + result)
	}
	return nil
}

// run faz o backup do dia. Sem force, não refaz se ele já existe. A cópia só
// ganha o nome final depois de verificada, e só então as antigas são apagadas.
func (b *backups) run(now time.Time, force bool) (err error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	defer func() {
		if err != nil {
			b.err = err.Error()
		} else {
			b.err = ""
		}
	}()
	if err = os.MkdirAll(b.dir, 0o700); err != nil {
		return err
	}
	final := filepath.Join(b.dir, "caderno-"+now.Format(time.DateOnly)+".db")
	// depois do backup local (novo ou já existente), a cópia externa
	defer func() {
		if err != nil || b.remote == nil {
			return
		}
		if rerr := b.pushRemote(final); rerr != nil {
			b.remoteErr = rerr.Error()
			log.Printf("backup externo: %v", rerr)
		} else {
			b.remoteErr, b.remoteLastAt = "", time.Now().UnixMilli()
		}
	}()
	if _, statErr := os.Stat(final); statErr == nil && !force {
		return nil
	}
	tmp := final + ".tmp"
	os.Remove(tmp)
	defer os.Remove(tmp)
	if _, err = b.db.Exec(`VACUUM INTO ?`, tmp); err != nil {
		return fmt.Errorf("copiar o banco: %w", err)
	}
	if err = os.Chmod(tmp, 0o600); err != nil {
		return err
	}
	if err = verify(tmp); err != nil {
		return fmt.Errorf("verificar a cópia: %w", err)
	}
	if err = os.Rename(tmp, final); err != nil {
		return err
	}
	files := b.files()
	for i := 0; i < len(files)-keepBackups; i++ {
		if err = os.Remove(filepath.Join(b.dir, files[i])); err != nil {
			return err
		}
	}
	return nil
}

func (b *backups) status() BackupStatus {
	files := b.files()
	out := BackupStatus{Dir: b.dir, Count: len(files)}
	if abs, err := filepath.Abs(b.dir); err == nil {
		out.Dir = abs
	}
	if len(files) > 0 {
		if info, err := os.Stat(filepath.Join(b.dir, files[len(files)-1])); err == nil {
			out.LastAt = info.ModTime().UnixMilli()
		}
	}
	b.mu.Lock()
	out.Error = b.err
	if b.remote != nil {
		out.Remote, out.RemoteError, out.RemoteLastAt = b.remote.where, b.remoteErr, b.remoteLastAt
	}
	b.mu.Unlock()
	return out
}

func (s *server) backupRoutes(r fiber.Router) {
	r.Get("/backup/status", func(c *fiber.Ctx) error { return c.JSON(s.backups.status()) })
	r.Post("/backup/run", func(c *fiber.Ctx) error {
		if err := s.backups.run(time.Now(), true); err != nil {
			log.Printf("backup manual: %v", err)
			return fiber.NewError(fiber.StatusInternalServerError, "o backup falhou: "+err.Error())
		}
		return c.JSON(s.backups.status())
	})
}
