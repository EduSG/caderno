package main

import (
	"strings"
	"testing"
)

func TestPlanner(t *testing.T) {
	do := testApp(t)
	code, b := do("POST", "/api/spaces", "", map[string]any{"name": " Trabalho A ", "color": "#7f9fc4", "wipLimit": 2})
	expect(t, code, 201, b)
	space := decode[Space](t, b)
	if space.Name != "Trabalho A" || space.Position != 1 {
		t.Fatalf("espaço: %+v", space)
	}

	code, b = do("POST", "/api/tasks", "", map[string]any{"title": "Relatório", "spaceId": space.ID, "dueDate": "2026-12-02", "checklist": []any{map[string]any{"id": "1", "text": "dados", "done": false}}})
	expect(t, code, 201, b)
	task := decode[Task](t, b)
	if task.Status != "entrada" || task.DoneAt != nil {
		t.Fatalf("tarefa: %+v", task)
	}
	for _, bad := range []map[string]any{{"title": " "}, {"title": "x", "status": "talvez"}, {"title": "x", "dueDate": "2026-02-30"}, {"title": "x", "priority": 9}} {
		code, b = do("POST", "/api/tasks", "", bad)
		expect(t, code, 400, b)
	}
	// mover para feito marca a data; voltar limpa
	code, b = do("PATCH", "/api/tasks/"+task.ID+"/move", "", map[string]any{"status": "feito", "position": 3})
	expect(t, code, 204, b)
	_, b = do("GET", "/api/tasks", "", nil)
	got := decode[[]Task](t, b)
	if len(got) != 1 || got[0].DoneAt == nil || got[0].Position != 3 || got[0].Checklist[0].Text != "dados" {
		t.Fatalf("feito: %s", b)
	}
	task = got[0]
	task.Status = "fazendo"
	code, b = do("PUT", "/api/tasks/"+task.ID, "", task)
	expect(t, code, 204, b)
	_, b = do("GET", "/api/tasks", "", nil)
	if decode[[]Task](t, b)[0].DoneAt != nil {
		t.Fatal("done_at continuou depois de sair de feito")
	}

	// bloco de agenda para a tarefa some com ela
	code, b = do("POST", "/api/events", "", map[string]any{"title": "Fazer relatório", "taskId": task.ID, "startAt": 1000, "endAt": 2000})
	expect(t, code, 201, b)
	code, b = do("POST", "/api/events", "", map[string]any{"title": "Daily", "spaceId": space.ID, "startAt": 5000, "endAt": 6000, "repeat": "weekdays", "exdates": []string{"2026-12-01"}})
	expect(t, code, 201, b)
	code, b = do("POST", "/api/events", "", map[string]any{"title": "Feriado", "allDay": true, "startDate": "2026-12-25", "endDate": "2026-12-25"})
	expect(t, code, 201, b)
	for _, bad := range []map[string]any{
		{"title": "x", "startAt": 2000, "endAt": 1000},
		{"title": "x", "allDay": true, "startDate": "2026-12-25", "endDate": "2026-12-24"},
		{"title": "x", "startAt": 1, "endAt": 2, "repeat": "yearly"},
		{"title": "x", "startAt": 1, "endAt": 2, "exdates": []string{"ontem"}},
	} {
		code, b = do("POST", "/api/events", "", bad)
		expect(t, code, 400, b)
	}
	code, b = do("DELETE", "/api/tasks/"+task.ID, "", nil)
	expect(t, code, 204, b)
	_, b = do("GET", "/api/events", "", nil)
	events := decode[[]Event](t, b)
	if len(events) != 2 || strings.Contains(string(b), "Fazer relatório") {
		t.Fatalf("eventos: %s", b)
	}

	// apagar o espaço não apaga o compromisso
	code, b = do("DELETE", "/api/spaces/"+space.ID, "", nil)
	expect(t, code, 204, b)
	_, b = do("GET", "/api/events", "", nil)
	if !strings.Contains(string(b), "Daily") {
		t.Fatal("o compromisso sumiu com o espaço")
	}

	// cronômetro numa tarefa
	_, b = do("POST", "/api/tasks", "", map[string]any{"title": "Outra"})
	other := decode[Task](t, b)
	code, b = do("POST", "/api/sessions", "", map[string]any{"taskId": other.ID})
	expect(t, code, 201, b)
	_, b = do("GET", "/api/sessions", "", nil)
	if !strings.Contains(string(b), other.ID) {
		t.Fatalf("sessão sem a tarefa: %s", b)
	}
}
