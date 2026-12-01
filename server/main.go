package main

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/compress"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/gofiber/fiber/v2/middleware/recover"
)

type server struct {
	db      *sql.DB
	dataDir string
	backups *backups
}

func (s *server) tx(fn func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func errorHandler(c *fiber.Ctx, err error) error {
	code, msg := fiber.StatusInternalServerError, "erro interno"
	var fe *fiber.Error
	switch {
	case errors.As(err, &fe):
		code, msg = fe.Code, fe.Message
	case isNotFound(err):
		code, msg = fiber.StatusNotFound, "não encontrado"
	case strings.Contains(err.Error(), "constraint failed"):
		code, msg = fiber.StatusBadRequest, "dados inválidos"
	default:
		log.Printf("%s %s: %v", c.Method(), c.Path(), err)
	}
	return c.Status(code).JSON(fiber.Map{"error": msg})
}

const bodyLimit = 64 << 20

// loopbackOnly faz o servidor sem login recusar pedidos endereçados a outro nome que não
// 127.0.0.1 ou localhost. Sem isso, um site poderia apontar um domínio próprio para
// 127.0.0.1 (DNS rebinding) e ler o caderno pelo navegador de quem o visitasse.
var loopbackOnly bool

func loopbackHost(host string) bool {
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	return host == "127.0.0.1" || host == "localhost" || host == "[::1]" || host == "::1"
}

func newApp(books *notebooks, a *auth, ai *aiService, origins, staticDir, publicURL string) *fiber.App {
	app := fiber.New(fiber.Config{ErrorHandler: errorHandler, BodyLimit: bodyLimit, DisableStartupMessage: true})
	if loopbackOnly && !a.enabled() {
		app.Use(func(c *fiber.Ctx) error {
			if !loopbackHost(c.Hostname()) {
				return fiber.NewError(fiber.StatusMisdirectedRequest, "este servidor só atende 127.0.0.1")
			}
			return c.Next()
		})
	}
	app.Use(recover.New(), compress.New(), func(c *fiber.Ctx) error {
		c.Set("X-Frame-Options", "DENY")
		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("Referrer-Policy", "no-referrer")
		return c.Next()
	})

	api := app.Group("/api", cors.New(cors.Config{
		AllowOrigins: origins,
		AllowHeaders: "Authorization, Content-Type, X-AI-Provider, X-AI-Key, X-AI-Model, X-Anthropic-Key",
		AllowMethods: "GET,POST,PUT,PATCH,DELETE",
	}))
	a.routes(api)
	a.tokenRoutes(api)
	ai.routes(api, a)
	// <img> não envia Authorization: o caderno vem na URL e o id da imagem, com
	// 128 bits aleatórios, funciona como link secreto. Nada é criado por aqui.
	api.Get("/assets/:id", func(c *fiber.Ctx) error {
		owner := localOwner
		if a.enabled() {
			if owner = c.Query("o"); !ownerKey.MatchString(owner) {
				return fiber.ErrNotFound
			}
		}
		nb, err := books.get(owner, false)
		if errors.Is(err, errNoNotebook) {
			return fiber.ErrNotFound
		}
		if err != nil {
			return err
		}
		return nb.serve(c)
	})
	// todo o resto vai para o caderno de quem está na sessão
	api.Use(func(c *fiber.Ctx) error {
		owner, err := a.owner(c)
		if err != nil {
			return err
		}
		nb, err := books.get(owner, true)
		if err != nil {
			return err
		}
		return nb.serve(c)
	})

	// MCP fica fora de /api: tem autenticação própria (token) e não usa CORS
	tickets := &uploadTickets{}
	app.All("/mcp", mcpRoute(a, books, publicURL, tickets))
	// envio de arquivo pelo agente: quem autoriza é o link de uso único
	app.Post("/mcp/imagens/:ticket", uploadRoute(tickets, publicURL))

	if staticDir != "" {
		app.Static("/", staticDir)
		app.Get("*", func(c *fiber.Ctx) error { return c.SendFile(filepath.Join(staticDir, "index.html")) })
	}
	return app
}

// checkAuthConfig faz o servidor se recusar a subir exposto sem login.
func checkAuthConfig(addr string, cfg authConfig) error {
	local := strings.HasPrefix(addr, "127.0.0.1:") || strings.HasPrefix(addr, "localhost:")
	if cfg.managerURL == "" && !local {
		return errors.New("defina AUTH_MANAGER_URL para escutar fora de 127.0.0.1")
	}
	return nil
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "descriptografar" {
		if err := decryptCommand(os.Args[2:]); err != nil {
			log.Fatal(err)
		}
		return
	}
	dataDir := env("CADERNO_DATA", "./data")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		log.Fatal(err)
	}
	addr := env("CADERNO_ADDR", "127.0.0.1:3040")
	cfg := authConfig{
		managerURL: os.Getenv("AUTH_MANAGER_URL"),
		realm:      env("KEYCLOAK_REALM", "seygo-dev"),
	}
	if err := checkAuthConfig(addr, cfg); err != nil {
		log.Fatal(err)
	}

	origins := env("CADERNO_ORIGINS", "tauri://localhost,http://tauri.localhost,http://localhost:5180")
	var authDB *sql.DB
	if cfg.managerURL != "" {
		var err error
		if authDB, err = openAuthDB(filepath.Join(dataDir, "auth.db")); err != nil {
			log.Fatal(err)
		}
		defer authDB.Close()
	}
	a := newAuth(cfg, authDB)
	books := newNotebooks(dataDir, os.Getenv("CADERNO_BACKUP_DIR"))
	remote, err := remoteFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	books.remote = remote
	if books.remote != nil {
		log.Printf("backups externos em %s", books.remote.where)
	}
	ai := newAIService(env("CADERNO_AI_MODEL", "claude-opus-5-5"))
	defer books.close()
	if !a.enabled() {
		// abre (e atualiza) o banco local já na partida, para o erro aparecer aqui
		if _, err := books.get(localOwner, true); err != nil {
			log.Fatal(err)
		}
	}
	if a.enabled() {
		// só avisa: o seygo-auth pode estar fora do ar por um instante na partida
		go func() {
			if err := a.checkRealm(context.Background()); err != nil {
				log.Printf("ATENÇÃO, o login não vai funcionar: %v", err)
			} else {
				log.Printf("login pelo %s, realm %q", cfg.managerURL, cfg.realm)
			}
		}()
	}
	go books.backupLoop(!a.enabled())
	loopbackOnly = true
	app := newApp(books, a, ai, origins, os.Getenv("CADERNO_STATIC"), env("CADERNO_PUBLIC_URL", "http://"+addr))
	log.Printf("caderno em http://%s (dados em %s, %s)", addr, dataDir, time.Now().Format(time.DateOnly))
	log.Fatal(app.Listen(addr))
}
