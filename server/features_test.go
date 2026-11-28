package main

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func textBlock(id, text string) map[string]any {
	return map[string]any{"id": id, "type": "text", "x": 0, "y": 0, "w": 24, "h": 6, "data": map[string]any{"doc": map[string]any{
		"type": "doc", "content": []any{map[string]any{"type": "paragraph", "content": []any{map[string]any{"type": "text", "text": text}}}}}}}
}

func TestMigrationFromV1KeepsData(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "caderno.db")
	v1, err := os.ReadFile("testdata/schema_v1.sql")
	if err != nil {
		t.Fatal(err)
	}
	old, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{string(v1),
		`INSERT INTO pages (id,title,blocks,created_at,updated_at) VALUES ('p1','Minha nota','[]',1,1)`,
		`INSERT INTO cards (id,page_id,front,back,due,fsrs,created_at) VALUES ('c1','p1','f','b',0,'{}',1)`} {
		if _, err := old.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	old.Close()

	for range 2 { // a segunda abertura não pode migrar de novo
		db, err := openDB(path)
		if err != nil {
			t.Fatal(err)
		}
		var title, front, image string
		var parent *string
		if err := db.QueryRow(`SELECT p.title, p.parent_id, c.front, c.front_image FROM pages p JOIN cards c ON c.page_id=p.id`).Scan(&title, &parent, &front, &image); err != nil {
			t.Fatal(err)
		}
		if title != "Minha nota" || front != "f" || parent != nil || image != "" {
			t.Fatal("dados mudaram na migração")
		}
		db.Close()
	}
	copies, _ := filepath.Glob(filepath.Join(dir, "caderno.antes-da-migracao-*.db"))
	if len(copies) != 1 {
		t.Fatalf("esperava uma cópia de segurança, há %d", len(copies))
	}
}

func TestVersionsAndRestore(t *testing.T) {
	do := testApp(t)
	long := strings.Repeat("conteúdo importante ", 30)
	_, b := do("POST", "/api/pages", "", map[string]any{"title": "N", "blocks": []any{textBlock("a", "primeira")}})
	p := decode[Page](t, b)
	version := 1
	put := func(text string) {
		t.Helper()
		code, b := do("PUT", "/api/pages/"+p.ID, "", map[string]any{"title": "N", "blocks": []any{textBlock("a", text)}, "version": version})
		expect(t, code, 200, b)
		version++
	}
	versions := func() []VersionMeta {
		_, b := do("GET", "/api/pages/"+p.ID+"/versions", "", nil)
		return decode[[]VersionMeta](t, b)
	}
	put("segunda")
	put("terceira")
	put(long)
	if got := len(versions()); got != 1 {
		t.Fatalf("dentro do intervalo deveria haver 1 cópia, há %d", got)
	}
	put("x") // apagou quase tudo: cópia na hora
	list := versions()
	if len(list) != 2 {
		t.Fatalf("perda grande não gerou cópia: %v", list)
	}
	var protected string
	for _, v := range list {
		if v.Reason == "protecao" {
			protected = v.ID
		}
	}
	code, b := do("POST", "/api/pages/"+p.ID+"/versions/"+protected+"/restore", "", map[string]any{"version": 1})
	expect(t, code, 409, b)
	code, b = do("POST", "/api/pages/"+p.ID+"/versions/"+protected+"/restore", "", map[string]any{"version": version})
	expect(t, code, 200, b)
	if !strings.Contains(string(decode[Page](t, b).Blocks), "conteúdo importante") {
		t.Fatalf("não restaurou: %s", b)
	}
	if len(versions()) != 3 {
		t.Fatal("o estado anterior à restauração não foi guardado")
	}
	_, b = do("GET", "/api/search?q=importante", "", nil)
	if !bytes.Contains(b, []byte(p.ID)) {
		t.Fatal("busca não foi reindexada")
	}
}

func TestRetention(t *testing.T) {
	now := time.Date(2026, 11, 26, 12, 0, 0, 0, time.Local)
	at := func(id string, age time.Duration) stamp { return stamp{id, now.Add(-age).UnixMilli()} }
	day := 24 * time.Hour
	got := expired([]stamp{
		at("recente1", time.Hour), at("recente2", time.Hour+time.Minute),
		at("dia-nova", 5*day), at("dia-velha", 5*day+time.Hour),
		at("semana-nova", 100*day), at("semana-velha", 100*day+time.Hour),
		at("muito-velha", 400*day),
	}, now.UnixMilli())
	if strings.Join(got, ",") != "dia-velha,semana-velha,muito-velha" {
		t.Fatalf("apagadas: %v", got)
	}
}

func TestBackupRotationAndRestore(t *testing.T) {
	dir := t.TempDir()
	db, err := openDB(filepath.Join(dir, "caderno.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO pages (id,title,created_at,updated_at) VALUES ('p','guardada',1,1)`); err != nil {
		t.Fatal(err)
	}
	b := &backups{db: db, dir: filepath.Join(dir, "copias")}
	os.MkdirAll(b.dir, 0o700)
	other := filepath.Join(b.dir, "meu-arquivo.db")
	os.WriteFile(other, []byte("não mexer"), 0o600)
	start := time.Date(2026, 1, 1, 8, 0, 0, 0, time.Local)
	for i := range keepBackups + 3 {
		if err := b.run(start.AddDate(0, 0, i), false); err != nil {
			t.Fatal(err)
		}
	}
	files := b.files()
	if len(files) != keepBackups || files[0] != "caderno-2026-01-04.db" {
		t.Fatalf("rotação: %v", files)
	}
	if _, err := os.Stat(other); err != nil {
		t.Fatal("a rotação apagou arquivo de outra pessoa")
	}
	// restaurar de verdade: abrir a cópia como banco do app
	restored := filepath.Join(t.TempDir(), "caderno.db")
	data, _ := os.ReadFile(filepath.Join(b.dir, files[len(files)-1]))
	os.WriteFile(restored, data, 0o600)
	copyDB, err := openDB(restored)
	if err != nil {
		t.Fatal(err)
	}
	defer copyDB.Close()
	var title string
	if err := copyDB.QueryRow(`SELECT title FROM pages WHERE id='p'`).Scan(&title); err != nil || title != "guardada" {
		t.Fatal(title, err)
	}
	// falha não apaga o que existe e fica registrada
	db.Close()
	if err := b.run(start.AddDate(1, 0, 0), false); err == nil {
		t.Fatal("deveria falhar com o banco fechado")
	}
	if st := b.status(); st.Error == "" || st.Count != keepBackups {
		t.Fatalf("status: %+v", st)
	}
}

func TestSubpagesRejectCycles(t *testing.T) {
	do := testApp(t)
	mk := func(title string, parent any) Page {
		code, b := do("POST", "/api/pages", "", map[string]any{"title": title, "parentId": parent})
		expect(t, code, 201, b)
		return decode[Page](t, b)
	}
	a := mk("A", nil)
	b := mk("B", a.ID)
	if b.ParentID == nil || *b.ParentID != a.ID {
		t.Fatal("pai não salvo")
	}
	code, body := do("PUT", "/api/pages/"+a.ID, "", map[string]any{"title": "A", "parentId": b.ID, "version": 1})
	expect(t, code, 400, body)
	code, body = do("PUT", "/api/pages/"+a.ID, "", map[string]any{"title": "A", "parentId": a.ID, "version": 1})
	expect(t, code, 400, body)
	// pai apagado de vez: o filho continua salvando
	do("DELETE", "/api/pages/"+a.ID, "", nil)
	do("DELETE", "/api/pages/"+a.ID+"?forever=1", "", nil)
	code, body = do("PUT", "/api/pages/"+b.ID, "", map[string]any{"title": "B", "parentId": a.ID, "version": 1})
	expect(t, code, 200, body)
}

func TestImportIsAtomicAndExportMarkdown(t *testing.T) {
	do := testApp(t)
	parent, child := strings.Repeat("a", 32), strings.Repeat("b", 32)
	doc := map[string]any{"type": "doc", "content": []any{
		map[string]any{"type": "heading", "attrs": map[string]any{"level": 2}, "content": []any{map[string]any{"type": "text", "text": "Título"}}},
		map[string]any{"type": "paragraph", "content": []any{
			map[string]any{"type": "text", "text": "- não é lista, "},
			map[string]any{"type": "text", "text": "negrito ", "marks": []any{map[string]any{"type": "bold"}}},
			map[string]any{"type": "wikilink", "attrs": map[string]any{"id": parent, "title": "velho", "label": "o pai"}},
		}},
		map[string]any{"type": "taskList", "content": []any{map[string]any{"type": "taskItem", "attrs": map[string]any{"checked": true}, "content": []any{
			map[string]any{"type": "paragraph", "content": []any{map[string]any{"type": "text", "text": "feito"}}}}}}},
	}}
	pages := []any{
		map[string]any{"id": parent, "title": "Go: ../base", "blocks": []any{}},
		map[string]any{"id": child, "title": "go ..   base", "parentId": parent, "tags": []string{"x"}, "blocks": []any{
			map[string]any{"id": "t", "type": "text", "x": 0, "y": 10, "w": 24, "h": 6, "data": map[string]any{"doc": doc}},
			map[string]any{"id": "d", "type": "drawing", "x": 0, "y": 40, "w": 24, "h": 6, "data": map[string]any{"elements": []any{map[string]any{"customData": map[string]any{"code": "x := 1", "lang": "go"}}}}},
		}},
	}
	bad := append(append([]any{}, pages...), map[string]any{"id": "curto", "title": "ruim"})
	code, b := do("POST", "/api/import", "", map[string]any{"pages": bad})
	expect(t, code, 400, b)
	_, b = do("GET", "/api/pages", "", nil)
	if len(decode[[]PageMeta](t, b)) != 0 {
		t.Fatal("importação pela metade")
	}
	code, b = do("POST", "/api/import", "", map[string]any{"pages": pages})
	expect(t, code, 200, b)

	code, b = do("GET", "/api/export/markdown", "", nil)
	if code != 200 {
		t.Fatal(code)
	}
	zr, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, f := range zr.File {
		if slices.Contains(strings.Split(f.Name, "/"), "..") || strings.HasPrefix(f.Name, "/") {
			t.Fatal("caminho perigoso", f.Name)
		}
		r, _ := f.Open()
		data, _ := io.ReadAll(r)
		files[f.Name] = string(data)
	}
	note := files["Go .. base/go .. base 2.md"]
	for _, want := range []string{"## Título", `\- não é lista, **negrito** [[Go .. base|o pai]]`, "- [x] feito", "![[go .. base 2 desenho 1.excalidraw]]", "```go\nx := 1\n```", `tags: ["x"]`} {
		if !strings.Contains(note, want) {
			t.Errorf("faltou %q em:\n%s", want, note)
		}
	}
	if !json.Valid([]byte(files["_anexos/go .. base 2 desenho 1.excalidraw"])) {
		t.Fatalf("desenho não exportado: %v", files)
	}
}
