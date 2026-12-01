package main

// Cofre de senhas. A criptografia acontece no app: o servidor recebe e guarda só o
// envelope cifrado (AES-256-GCM com chave derivada da senha mestra por PBKDF2) e
// nunca vê a senha mestra nem as senhas guardadas. Sem a senha mestra não há como
// abrir, nem pelo servidor, nem pelos backups.
//
// O cofre não entra na busca, no MCP, na exportação em Markdown nem no contexto da IA.

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/gofiber/fiber/v2"
)

const vaultSchema = `
CREATE TABLE IF NOT EXISTS vault (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`

const vaultMaxBytes = 8 << 20

// vaultEnvelope é o formato que o app grava. O servidor só confere a forma.
type vaultEnvelope struct {
	V   int `json:"v"`
	KDF struct {
		Alg        string `json:"alg"`
		Iterations int    `json:"iterations"`
		Salt       string `json:"salt"`
	} `json:"kdf"`
	IV string `json:"iv"`
	CT string `json:"ct"`
}

func (e *vaultEnvelope) valid() bool {
	salt, err1 := base64.StdEncoding.DecodeString(e.KDF.Salt)
	iv, err2 := base64.StdEncoding.DecodeString(e.IV)
	ct, err3 := base64.StdEncoding.DecodeString(e.CT)
	return e.V == 1 && e.KDF.Alg == "PBKDF2-SHA256" && e.KDF.Iterations >= 100_000 && e.KDF.Iterations <= 10_000_000 &&
		err1 == nil && err2 == nil && err3 == nil && len(salt) >= 16 && len(iv) == 12 && len(ct) >= 16
}

func (s *server) vaultRoutes(r fiber.Router) {
	r.Get("/vault", func(c *fiber.Ctx) error {
		var data string
		var version, updated int64
		err := s.db.QueryRow(`SELECT data, version, updated_at FROM vault WHERE id = 1`).Scan(&data, &version, &updated)
		if errors.Is(err, sql.ErrNoRows) {
			return c.JSON(fiber.Map{"exists": false})
		}
		if err != nil {
			return err
		}
		c.Set("Cache-Control", "no-store")
		return c.JSON(fiber.Map{"exists": true, "data": json.RawMessage(data), "version": version, "updatedAt": updated})
	})

	// version é a que o app abriu (0 para criar). Se outra aba ou aparelho salvou
	// antes, a gravação é recusada em vez de apagar o que o outro salvou.
	r.Put("/vault", func(c *fiber.Ctx) error {
		if len(c.Body()) > vaultMaxBytes {
			return fiber.NewError(fiber.StatusRequestEntityTooLarge, "cofre grande demais")
		}
		var in struct {
			Data    json.RawMessage `json:"data"`
			Version int64           `json:"version"`
		}
		var env vaultEnvelope
		if err := json.Unmarshal(c.Body(), &in); err != nil || json.Unmarshal(in.Data, &env) != nil || !env.valid() {
			return fiber.NewError(fiber.StatusBadRequest, "cofre inválido")
		}
		data, _ := json.Marshal(env) // guarda só os campos conhecidos
		now := nowMs()
		var res sql.Result
		var err error
		if in.Version == 0 {
			res, err = s.db.Exec(`INSERT INTO vault (id, data, version, updated_at) VALUES (1, ?, 1, ?) ON CONFLICT(id) DO NOTHING`, string(data), now)
		} else {
			res, err = s.db.Exec(`UPDATE vault SET data = ?, version = version + 1, updated_at = ? WHERE id = 1 AND version = ?`, string(data), now, in.Version)
		}
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fiber.NewError(fiber.StatusConflict, "o cofre mudou em outro lugar; tranque e abra de novo")
		}
		return c.JSON(fiber.Map{"version": in.Version + 1, "updatedAt": now})
	})

	r.Delete("/vault", func(c *fiber.Ctx) error {
		if _, err := s.db.Exec(`DELETE FROM vault`); err != nil {
			return err
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
}
