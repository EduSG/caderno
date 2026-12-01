package main

// Cada usuário tem o próprio banco SQLite. O isolamento vem daí: as rotas de um
// caderno só enxergam o banco dele, sem filtro por dono em cada consulta.
//
// Sem login (uso local) existe um caderno só, direto na pasta de dados.

import (
	"errors"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/recover"
	"github.com/valyala/fasthttp"
)

// localOwner é o caderno do modo sem login.
const localOwner = ""

// o dono vira nome de pasta e também chega pela URL das imagens
var ownerKey = regexp.MustCompile(`^[0-9a-f]{32}$`)

var errNoNotebook = errors.New("caderno inexistente")

// ownerFor deriva a chave do caderno do "sub" do Keycloak, que não muda quando a
// pessoa troca de e-mail e é o mesmo entrando por CPF ou e-mail.
func ownerFor(subject string) string { return hashToken("caderno-dono:" + subject)[:32] }

type notebook struct {
	s       *server
	handler fasthttp.RequestHandler
}

type notebooks struct {
	root       string
	backupRoot string // opcional; vazio guarda os backups junto de cada caderno
	remote     *remoteConfig

	mu   sync.Mutex
	open map[string]*notebook
}

func newNotebooks(root, backupRoot string) *notebooks {
	return &notebooks{root: root, backupRoot: backupRoot, open: map[string]*notebook{}}
}

func (n *notebooks) dirs(owner string) (data, backup string) {
	data = n.root
	if owner != localOwner {
		data = filepath.Join(n.root, "users", owner)
	}
	switch {
	case n.backupRoot == "":
		return data, filepath.Join(data, "backups")
	case owner == localOwner:
		return data, n.backupRoot
	}
	return data, filepath.Join(n.backupRoot, owner)
}

// get abre o caderno. Com create=false, um que não existe não é criado.
func (n *notebooks) get(owner string, create bool) (*notebook, error) {
	if owner != localOwner && !ownerKey.MatchString(owner) {
		return nil, errNoNotebook
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	if nb := n.open[owner]; nb != nil {
		return nb, nil
	}
	dataDir, backupDir := n.dirs(owner)
	path := filepath.Join(dataDir, "caderno.db")
	if !create {
		if _, err := os.Stat(path); err != nil {
			return nil, errNoNotebook
		}
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, err
	}
	db, err := openDB(path)
	if err != nil {
		return nil, err
	}
	remoteName := owner
	if owner == localOwner {
		remoteName = "local"
	}
	s := &server{db: db, dataDir: dataDir, backups: &backups{db: db, dir: backupDir, remote: n.remote, remoteName: remoteName}}
	nb := &notebook{s: s, handler: notebookApp(s).Handler()}
	n.open[owner] = nb
	return nb, nil
}

// notebookApp são as rotas de dados de um caderno. Quem chama já decidiu, pela
// sessão, qual caderno atende a requisição.
func notebookApp(s *server) *fiber.App {
	app := fiber.New(fiber.Config{ErrorHandler: errorHandler, BodyLimit: bodyLimit, DisableStartupMessage: true})
	app.Use(recover.New())
	api := app.Group("/api")
	s.publicAssetRoutes(api)
	s.pageRoutes(api)
	s.catalogRoutes(api)
	s.studyRoutes(api)
	s.assetRoutes(api)
	s.versionRoutes(api)
	s.backupRoutes(api)
	s.templateRoutes(api)
	s.importRoutes(api)
	s.exportRoutes(api)
	s.plannerRoutes(api)
	s.vaultRoutes(api)
	api.Use(func(*fiber.Ctx) error { return fiber.ErrNotFound })
	return app
}

func (nb *notebook) serve(c *fiber.Ctx) error {
	nb.handler(c.Context())
	return nil
}

// existing lista os cadernos que já estão no disco.
func (n *notebooks) existing() []string {
	entries, err := os.ReadDir(filepath.Join(n.root, "users"))
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if e.IsDir() && ownerKey.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	return out
}

// backupLoop faz o backup diário de cada caderno, conferindo de hora em hora.
func (n *notebooks) backupLoop(local bool) {
	for {
		owners := n.existing()
		if local {
			owners = []string{localOwner}
		}
		for _, owner := range owners {
			nb, err := n.get(owner, false)
			if err == nil {
				err = nb.s.backups.run(time.Now(), false)
			}
			if err != nil {
				log.Printf("backup automático (%q): %v", owner, err)
			}
		}
		time.Sleep(time.Hour)
	}
}

func (n *notebooks) close() {
	n.mu.Lock()
	defer n.mu.Unlock()
	for _, nb := range n.open {
		nb.s.db.Close()
	}
}
