package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type fakeManager struct {
	url                   string
	key                   *rsa.PrivateKey
	logins, logouts, jwks atomic.Int32
	claims                func(user string) jwt.MapClaims
	signWith              *rsa.PrivateKey
}

// imita o contrato do seygo-auth
func newFakeManager(t *testing.T) *fakeManager {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeManager{key: key, signWith: key}
	f.claims = func(user string) jwt.MapClaims {
		return jwt.MapClaims{"typ": "Bearer", "sub": "id-" + user, "exp": time.Now().Add(5 * time.Minute).Unix()}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /auth/jwks", func(w http.ResponseWriter, r *http.Request) {
		f.jwks.Add(1)
		// como o seygo-auth: realm desconhecido responde 200 sem chaves
		if r.URL.Query().Get("realm") != "seygo" {
			w.Write([]byte(`{"keys":[]}`))
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"keys": []any{map[string]string{"kid": "k1", "kty": "RSA", "use": "sig",
			"n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}}})
	})
	mux.HandleFunc("POST /auth/login", func(w http.ResponseWriter, r *http.Request) {
		f.logins.Add(1)
		var in map[string]string
		json.NewDecoder(r.Body).Decode(&in)
		if in["password"] != "certa" || in["realm"] != "seygo" {
			w.WriteHeader(401)
			return
		}
		// como no Keycloak: entrando pelo e-mail, a conta é a mesma
		name := in["username"]
		if name == "dono@exemplo.com" {
			name = "12345678909"
		}
		tok := jwt.NewWithClaims(jwt.SigningMethodRS256, f.claims(name))
		tok.Header["kid"] = "k1"
		signed, _ := tok.SignedString(f.signWith)
		json.NewEncoder(w).Encode(map[string]any{"access_token": signed, "refresh_token": "r", "expires_in": 300})
	})
	mux.HandleFunc("POST /auth/logout", func(w http.ResponseWriter, _ *http.Request) { f.logouts.Add(1) })
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	f.url = srv.URL
	return f
}

type session struct {
	Token string `json:"token"`
	Owner string `json:"owner"`
}

func loginSession(do requester, user, password string) (int, session) {
	code, b := do("POST", "/api/auth/login", "", map[string]string{"username": user, "password": password})
	var out session
	json.Unmarshal(b, &out)
	return code, out
}

func login(do requester, _ *testing.T, user, password string) (int, string) {
	code, s := loginSession(do, user, password)
	return code, s.Token
}

func TestKeycloakLogin(t *testing.T) {
	kc := newFakeManager(t)
	do, a := testAppAuth(t, authConfig{managerURL: kc.url + "/", realm: "seygo"})

	for _, path := range []string{"/api/pages", "/api/backup", "/api/cards", "/api/search?q=a", "/api/export/markdown", "/api/templates"} {
		for _, token := range []string{"", "inventado"} {
			code, b := do("GET", path, token, nil)
			expect(t, code, 401, b)
		}
	}
	if code, _ := login(do, t, "dono", "errada"); code != 401 {
		t.Fatalf("senha errada: %d", code)
	}
	code, token := login(do, t, "dono", "certa")
	if code != 200 || token == "" || kc.logouts.Load() != 1 {
		t.Fatalf("login: %d %q logouts=%d", code, token, kc.logouts.Load())
	}
	code, b := do("GET", "/api/pages", token, nil)
	expect(t, code, 200, b)

	var stored string
	a.db.QueryRow(`SELECT token_hash FROM logins LIMIT 1`).Scan(&stored)
	if stored == "" || stored == token {
		t.Fatal("o token não pode ficar em claro no banco")
	}

	code, b = do("POST", "/api/auth/logout", token, nil)
	expect(t, code, 204, b)
	code, b = do("GET", "/api/pages", token, nil)
	expect(t, code, 401, b)
}

func TestSessionExpiry(t *testing.T) {
	kc := newFakeManager(t)
	do, a := testAppAuth(t, authConfig{managerURL: kc.url, realm: "seygo"})
	now := time.Now()
	a.now = func() time.Time { return now }
	token, err := a.openSession(ownerFor("dono"))
	if err != nil {
		t.Fatal(err)
	}
	status := func() int { code, _ := do("GET", "/api/pages", token, nil); return code }
	// em uso, a sessão se renova até a idade máxima
	for range 4 {
		now = now.Add(sessionIdle - time.Hour)
		if status() != 200 {
			t.Fatalf("expirou em uso, aos %v", now.Sub(time.Now()))
		}
	}
	now = now.Add(sessionIdle - time.Hour)
	if status() != 401 {
		t.Fatal("passou da idade máxima")
	}
	token, _ = a.openSession(ownerFor("dono"))
	now = now.Add(sessionIdle + time.Minute)
	if status() != 401 {
		t.Fatal("sessão parada continuou valendo")
	}
}

func TestRejectsBadTokens(t *testing.T) {
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	base := func(change func(jwt.MapClaims)) func(string) jwt.MapClaims {
		return func(u string) jwt.MapClaims {
			c := jwt.MapClaims{"typ": "Bearer", "sub": "id-" + u, "exp": time.Now().Add(time.Minute).Unix()}
			change(c)
			return c
		}
	}
	cases := map[string]func(*fakeManager){
		"assinado por outra chave": func(f *fakeManager) { f.signWith = other },
		"expirado": func(f *fakeManager) {
			f.claims = base(func(c jwt.MapClaims) { c["exp"] = time.Now().Add(-time.Hour).Unix() })
		},
		"sem expiração": func(f *fakeManager) { f.claims = base(func(c jwt.MapClaims) { delete(c, "exp") }) },
		"id token":      func(f *fakeManager) { f.claims = base(func(c jwt.MapClaims) { c["typ"] = "ID" }) },
		"sem sub":       func(f *fakeManager) { f.claims = base(func(c jwt.MapClaims) { delete(c, "sub") }) },
	}
	for name, setup := range cases {
		t.Run(name, func(t *testing.T) {
			kc := newFakeManager(t)
			setup(kc)
			do, _ := testAppAuth(t, authConfig{managerURL: kc.url, realm: "seygo"})
			if code, token := login(do, t, "dono", "certa"); code == 200 || token != "" {
				t.Fatalf("aceitou: %d", code)
			}
		})
	}
}

func TestLoginRateLimitAndConfig(t *testing.T) {
	kc := newFakeManager(t)
	do, _ := testAppAuth(t, authConfig{managerURL: kc.url, realm: "seygo"})
	last := 0
	for range 12 {
		last, _ = login(do, t, "dono", "errada")
	}
	if last != 429 {
		t.Fatalf("sem limite de tentativas: %d", last)
	}

	for _, c := range []struct {
		addr, url string
		ok        bool
	}{
		{"127.0.0.1:3040", "", true},
		{"0.0.0.0:3040", "", false},
		{"0.0.0.0:3040", "https://auth", true},
	} {
		err := checkAuthConfig(c.addr, authConfig{managerURL: c.url})
		if (err == nil) != c.ok {
			t.Errorf("%+v: %v", c, err)
		}
	}
}

func TestCheckRealm(t *testing.T) {
	kc := newFakeManager(t)
	if err := newAuth(authConfig{managerURL: kc.url, realm: "seygo"}, nil).checkRealm(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := newAuth(authConfig{managerURL: kc.url, realm: "nao-existe"}, nil).checkRealm(context.Background()); err == nil {
		t.Fatal("realm sem chaves deveria ser apontado")
	}
}
