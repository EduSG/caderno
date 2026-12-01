package main

import (
	"encoding/base64"
	"strings"
	"testing"
)

func vaultData(ct string) map[string]any {
	b64 := func(n int) string { return base64.StdEncoding.EncodeToString(make([]byte, n)) }
	return map[string]any{"v": 1, "kdf": map[string]any{"alg": "PBKDF2-SHA256", "iterations": 600000, "salt": b64(16)}, "iv": b64(12), "ct": ct}
}

func TestVault(t *testing.T) {
	do := testApp(t)
	_, b := do("GET", "/api/vault", "", nil)
	if !strings.Contains(string(b), `"exists":false`) {
		t.Fatalf("cofre deveria começar vazio: %s", b)
	}

	ct1 := base64.StdEncoding.EncodeToString([]byte("cifrado-numero-um"))
	code, b := do("PUT", "/api/vault", "", map[string]any{"version": 0, "data": vaultData(ct1)})
	expect(t, code, 200, b)
	// criar de novo por cima é recusado
	code, b = do("PUT", "/api/vault", "", map[string]any{"version": 0, "data": vaultData(ct1)})
	expect(t, code, 409, b)

	ct2 := base64.StdEncoding.EncodeToString([]byte("cifrado-numero-dois"))
	code, b = do("PUT", "/api/vault", "", map[string]any{"version": 1, "data": vaultData(ct2)})
	expect(t, code, 200, b)
	// versão antiga (outra aba) não sobrescreve
	code, b = do("PUT", "/api/vault", "", map[string]any{"version": 1, "data": vaultData(ct1)})
	expect(t, code, 409, b)

	_, b = do("GET", "/api/vault", "", nil)
	got := decode[struct {
		Exists  bool
		Version int
		Data    struct{ CT string }
	}](t, b)
	if !got.Exists || got.Version != 2 || got.Data.CT != ct2 {
		t.Fatalf("cofre lido errado: %s", b)
	}

	for _, bad := range []map[string]any{
		{"version": 2, "data": map[string]any{"v": 1}},
		{"version": 2, "data": vaultData("não é base64")},
		{"version": 2, "data": "texto"},
	} {
		code, b = do("PUT", "/api/vault", "", bad)
		expect(t, code, 400, b)
	}

	code, b = do("DELETE", "/api/vault", "", nil)
	expect(t, code, 204, b)
	_, b = do("GET", "/api/vault", "", nil)
	if !strings.Contains(string(b), `"exists":false`) {
		t.Fatalf("cofre deveria ter sido apagado: %s", b)
	}
}
