package main

// Login com o Keycloak da Seygo, pelo seygo-auth (como os outros sistemas).
//
// O seygo-auth confere a senha e devolve um JWT, que é validado aqui pelo JWKS.
// A partir daí vale uma sessão do próprio Caderno: o refresh do seygo-auth não
// devolve um refresh token novo, então usar os tokens do Keycloak derrubaria o
// login assim que o primeiro expirasse.
//
// Qualquer conta do realm entra, e cada uma tem o próprio caderno (tenants.go).

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/limiter"
	"github.com/golang-jwt/jwt/v5"
)

const (
	sessionIdle = 7 * 24 * time.Hour  // sem uso por esse tempo, pede login de novo
	sessionMax  = 30 * 24 * time.Hour // idade máxima, mesmo em uso
	jwksTTL     = 10 * time.Minute
	jwksRetry   = 30 * time.Second // intervalo mínimo entre buscas por chave desconhecida
)

type authConfig struct {
	managerURL string // vazio: sem login (permitido apenas em loopback)
	realm      string
}

type auth struct {
	cfg    authConfig
	db     *sql.DB
	client *http.Client
	now    func() time.Time

	mu      sync.Mutex
	keys    map[string]*rsa.PublicKey
	fetched time.Time
}

func newAuth(cfg authConfig, db *sql.DB) *auth {
	cfg.managerURL = strings.TrimRight(cfg.managerURL, "/")
	return &auth{cfg: cfg, db: db, client: &http.Client{Timeout: 10 * time.Second}, now: time.Now}
}

func (a *auth) enabled() bool { return a.cfg.managerURL != "" }

var formattedCPF = regexp.MustCompile(`^\d{3}\.\d{3}\.\d{3}-\d{2}$`)

// normalizeUser aceita CPF com pontuação, já que os usuários da Seygo são o CPF
// sem ela. O que for e-mail ou outro nome segue como o Keycloak entende.
func normalizeUser(u string) string {
	u = strings.ToLower(strings.TrimSpace(u))
	if formattedCPF.MatchString(u) {
		u = strings.NewReplacer(".", "", "-", "").Replace(u)
	}
	return u
}

// ---------- seygo-auth ----------

type managerError struct{ status int }

func (e managerError) Error() string { return fmt.Sprintf("seygo-auth respondeu %d", e.status) }

type tokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
}

func (a *auth) call(ctx context.Context, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.cfg.managerURL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return managerError{res.StatusCode}
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out)
}

func (a *auth) fetchKeys(ctx context.Context) (map[string]*rsa.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.cfg.managerURL+"/auth/jwks?realm="+url.QueryEscape(a.cfg.realm), nil)
	if err != nil {
		return nil, err
	}
	res, err := a.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, managerError{res.StatusCode}
	}
	var set struct {
		Keys []struct{ Kid, Kty, Use, N, E string } `json:"keys"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&set); err != nil {
		return nil, err
	}
	out := map[string]*rsa.PublicKey{}
	for _, k := range set.Keys {
		if k.Kty != "RSA" || (k.Use != "" && k.Use != "sig") {
			continue
		}
		n, errN := base64.RawURLEncoding.DecodeString(k.N)
		e, errE := base64.RawURLEncoding.DecodeString(k.E)
		if errN != nil || errE != nil {
			continue
		}
		out[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
	}
	return out, nil
}

// checkRealm confere se há chaves para o realm configurado. O seygo-auth responde
// 200 com a lista vazia para um realm que não existe.
func (a *auth) checkRealm(ctx context.Context) error {
	keys, err := a.fetchKeys(ctx)
	if err != nil {
		return fmt.Errorf("buscar as chaves do realm %q: %w", a.cfg.realm, err)
	}
	if len(keys) == 0 {
		return fmt.Errorf("o realm %q não tem chaves; confira KEYCLOAK_REALM", a.cfg.realm)
	}
	return nil
}

func (a *auth) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	age := a.now().Sub(a.fetched)
	if k := a.keys[kid]; k != nil && age < jwksTTL {
		return k, nil
	}
	if a.keys == nil || age >= jwksRetry {
		keys, err := a.fetchKeys(ctx)
		if err != nil {
			return nil, err
		}
		a.keys, a.fetched = keys, a.now()
	}
	if k := a.keys[kid]; k != nil {
		return k, nil
	}
	return nil, errors.New("chave de assinatura desconhecida")
}

type claims struct {
	Typ string `json:"typ"`
	jwt.RegisteredClaims
}

// verify valida o access token e devolve o "sub", o id da conta no Keycloak.
func (a *auth) verify(ctx context.Context, token string) (string, error) {
	var c claims
	_, err := jwt.ParseWithClaims(token, &c, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		return a.key(ctx, kid)
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithExpirationRequired(), jwt.WithTimeFunc(a.now), jwt.WithLeeway(30*time.Second))
	if err != nil {
		return "", err
	}
	// um ID token também é assinado pelo realm, mas não vale como acesso
	if c.Typ != "Bearer" {
		return "", errors.New("o token não é um access token")
	}
	// sem o id não há como saber de quem é o caderno
	if c.Subject == "" {
		return "", errors.New("token sem sub (confira o client scope \"basic\" no Keycloak)")
	}
	return c.Subject, nil
}

// ---------- sessões do Caderno ----------

// no banco fica só o hash: um backup vazado não entrega sessões válidas
func hashToken(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

func (a *auth) openSession(owner string) (string, error) {
	token, now := newID()+newID(), a.now().UnixMilli()
	if _, err := a.db.Exec(`DELETE FROM logins WHERE last_used_at < ? OR created_at < ?`,
		now-sessionIdle.Milliseconds(), now-sessionMax.Milliseconds()); err != nil {
		return "", err
	}
	_, err := a.db.Exec(`INSERT INTO logins (token_hash,owner,created_at,last_used_at) VALUES (?,?,?,?)`, hashToken(token), owner, now, now)
	return token, err
}

// session devolve o dono de uma sessão válida.
func (a *auth) session(token string) (string, error) {
	var owner string
	var created, used int64
	hash := hashToken(token)
	if err := a.db.QueryRow(`SELECT owner, created_at, last_used_at FROM logins WHERE token_hash=?`, hash).Scan(&owner, &created, &used); err != nil {
		return "", err
	}
	now := a.now().UnixMilli()
	if now-used > sessionIdle.Milliseconds() || now-created > sessionMax.Milliseconds() {
		return "", sql.ErrNoRows
	}
	// grava o uso no máximo uma vez por minuto
	if now-used > time.Minute.Milliseconds() {
		if _, err := a.db.Exec(`UPDATE logins SET last_used_at=? WHERE token_hash=?`, now, hash); err != nil {
			return "", err
		}
	}
	return owner, nil
}

func bearer(c *fiber.Ctx) string { return strings.TrimPrefix(c.Get("Authorization"), "Bearer ") }

// owner diz qual caderno atende a requisição.
func (a *auth) owner(c *fiber.Ctx) (string, error) {
	if !a.enabled() {
		return localOwner, nil
	}
	owner, err := a.session(bearer(c))
	if isNotFound(err) || (err == nil && !ownerKey.MatchString(owner)) {
		return "", fiber.NewError(fiber.StatusUnauthorized, "não autenticado")
	}
	return owner, err
}

func (a *auth) routes(r fiber.Router) {
	r.Get("/auth/status", func(c *fiber.Ctx) error {
		return c.JSON(fiber.Map{"app": "caderno", "authRequired": a.enabled()})
	})

	limit := limiter.New(limiter.Config{
		// Conta toda tentativa. SkipSuccessfulRequests não serve aqui: o limitador lê o
		// status antes do ErrorHandler, então uma falha pareceria sucesso.
		Max: 8, Expiration: time.Minute,
		LimitReached: func(*fiber.Ctx) error {
			return fiber.NewError(fiber.StatusTooManyRequests, "muitas tentativas neste aparelho; espere um minuto")
		},
		// atrás do túnel da Cloudflare o IP de quem chama vem neste cabeçalho
		KeyGenerator: func(c *fiber.Ctx) string { return c.Get("CF-Connecting-IP", c.IP()) },
	})

	r.Post("/auth/login", limit, func(c *fiber.Ctx) error {
		if !a.enabled() {
			return fiber.NewError(fiber.StatusNotFound, "este servidor não usa login")
		}
		var in struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := c.BodyParser(&in); err != nil || in.Username == "" || in.Password == "" {
			return fiber.NewError(fiber.StatusBadRequest, "informe usuário e senha")
		}
		user := normalizeUser(in.Username)
		var t tokens
		err := a.call(c.UserContext(), "/auth/login", map[string]string{"username": user, "password": in.Password, "realm": a.cfg.realm}, &t)
		var me managerError
		if errors.As(err, &me) {
			// sem o nome do usuário no log: nos sistemas Seygo ele é o CPF
			log.Printf("login recusado: %v (realm %q)", me, a.cfg.realm)
			switch me.status {
			case http.StatusUnauthorized, http.StatusBadRequest:
				return fiber.NewError(fiber.StatusUnauthorized, "usuário ou senha inválidos")
			case http.StatusForbidden:
				return fiber.NewError(fiber.StatusForbidden, "usuário desabilitado ou sem permissão no Keycloak")
			case http.StatusTooManyRequests:
				return fiber.NewError(fiber.StatusTooManyRequests, "o serviço de login da Seygo bloqueou as tentativas; pode levar mais que alguns minutos")
			}
		}
		if err != nil {
			log.Printf("login: %v", err)
			return fiber.NewError(fiber.StatusBadGateway, "o serviço de login está indisponível")
		}
		// a sessão no Keycloak não é usada depois disto, então é encerrada
		defer func() {
			if t.RefreshToken == "" {
				return
			}
			if err := a.call(c.UserContext(), "/auth/logout", map[string]string{"refresh_token": t.RefreshToken, "realm": a.cfg.realm}, nil); err != nil {
				log.Printf("login: encerrar sessão no Keycloak: %v", err)
			}
		}()
		subject, err := a.verify(c.UserContext(), t.AccessToken)
		if err != nil {
			log.Printf("login: token recusado: %v", err)
			return fiber.NewError(fiber.StatusBadGateway, "o serviço de login devolveu um token que não pôde ser validado")
		}
		owner := ownerFor(subject)
		token, err := a.openSession(owner)
		if err != nil {
			return err
		}
		return c.JSON(fiber.Map{"token": token, "owner": owner})
	})

	r.Post("/auth/logout", func(c *fiber.Ctx) error {
		if _, err := a.db.Exec(`DELETE FROM logins WHERE token_hash=?`, hashToken(bearer(c))); err != nil {
			return err
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
}
