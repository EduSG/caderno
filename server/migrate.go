package main

import (
	"database/sql"
	"fmt"
	"log"
	"os"
	"strings"
	"time"
)

// Colunas adicionadas depois da primeira versão. CREATE TABLE IF NOT EXISTS não
// altera tabela existente, então elas entram por ALTER TABLE.
var addedColumns = []struct{ table, column, definition string }{
	{"pages", "parent_id", "TEXT REFERENCES pages(id) ON DELETE SET NULL"},
	{"cards", "front_image", "TEXT NOT NULL DEFAULT ''"},
	{"cards", "back_image", "TEXT NOT NULL DEFAULT ''"},
	{"sessions", "task_id", "TEXT REFERENCES tasks(id) ON DELETE SET NULL"},
	{"pages", "icon", "TEXT NOT NULL DEFAULT ''"},
	{"topics", "icon", "TEXT NOT NULL DEFAULT ''"},
}

func hasColumn(db *sql.DB, table, column string) (bool, error) {
	var n int
	err := db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?`, table, column).Scan(&n)
	return n > 0, err
}

// migrate cria o que falta. Antes de alterar um banco que já tem dados, guarda
// uma cópia dele ao lado.
func migrate(db *sql.DB, path string) error {
	var existing int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'pages'`).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		var pending []int
		for i, c := range addedColumns {
			ok, err := hasColumn(db, c.table, c.column)
			if err != nil {
				return err
			}
			if !ok {
				pending = append(pending, i)
			}
		}
		if len(pending) > 0 {
			copyPath := fmt.Sprintf("%s.antes-da-migracao-%s", strings.TrimSuffix(path, ".db"), time.Now().Format("20060102-150405")) + ".db"
			if _, err := db.Exec(`VACUUM INTO ?`, copyPath); err != nil {
				return fmt.Errorf("cópia de segurança antes da migração: %w", err)
			}
			if err := os.Chmod(copyPath, 0o600); err != nil {
				return err
			}
			log.Printf("atualizando o banco; cópia anterior em %s", copyPath)
			tx, err := db.Begin()
			if err != nil {
				return err
			}
			defer tx.Rollback()
			for _, i := range pending {
				c := addedColumns[i]
				if _, err := tx.Exec(`ALTER TABLE ` + c.table + ` ADD COLUMN ` + c.column + ` ` + c.definition); err != nil {
					return err
				}
			}
			if err := tx.Commit(); err != nil {
				return err
			}
		}
	}
	if _, err := db.Exec(schema); err != nil {
		return err
	}
	// banco novo: as tabelas acabaram de ser criadas sem as colunas extras
	for _, c := range addedColumns {
		ok, err := hasColumn(db, c.table, c.column)
		if err != nil {
			return err
		}
		if !ok {
			if _, err := db.Exec(`ALTER TABLE ` + c.table + ` ADD COLUMN ` + c.column + ` ` + c.definition); err != nil {
				return err
			}
		}
	}
	return nil
}
