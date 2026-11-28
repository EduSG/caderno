package main

// DeepSeek pela API compatível com o formato de chat do OpenAI.
// Documentação: https://api-docs.deepseek.com/guides/tool_calls

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

type deepSeekGenerator struct {
	key, model, baseURL string
	client              *http.Client
}

func newDeepSeekGenerator(key, model string) *deepSeekGenerator {
	return &deepSeekGenerator{key: key, model: model, baseURL: "https://api.deepseek.com", client: &http.Client{}}
}

// deepSeekError guarda só o código; a mensagem da API não vai para o log.
type deepSeekError struct {
	status  int
	message string // error.message da resposta, para mostrar a quem pediu
}

func (e *deepSeekError) Error() string { return fmt.Sprintf("DeepSeek respondeu %d", e.status) }

func (g *deepSeekGenerator) generate(ctx context.Context, prompt, pageTitle, pageText string) (string, []DocBlock, error) {
	body, _ := json.Marshal(map[string]any{
		"model": g.model,
		"messages": []map[string]string{
			{"role": "system", "content": aiSystem},
			{"role": "user", "content": userPrompt(prompt, pageTitle, pageText)},
		},
		"tools": []map[string]any{{
			"type":     "function",
			"function": map[string]any{"name": "write_document", "description": docToolDescription, "parameters": docToolSchema},
		}},
		"max_tokens": 32000,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, g.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+g.key)
	res, err := g.client.Do(req)
	if err != nil {
		return "", nil, errors.New("não foi possível falar com a DeepSeek")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		var e struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&e)
		return "", nil, &deepSeekError{status: res.StatusCode, message: e.Error.Message}
	}
	var out struct {
		Choices []struct {
			FinishReason string `json:"finish_reason"`
			Message      struct {
				Content   string `json:"content"`
				ToolCalls []struct {
					Function struct {
						Name      string `json:"name"`
						Arguments string `json:"arguments"`
					} `json:"function"`
				} `json:"tool_calls"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(&out); err != nil {
		return "", nil, fmt.Errorf("resposta inválida da DeepSeek: %w", err)
	}
	if len(out.Choices) == 0 {
		return "", nil, errors.New("a DeepSeek não devolveu resposta")
	}
	choice := out.Choices[0]
	if choice.FinishReason == "length" {
		return "", nil, errors.New("o documento ficou grande demais; peça algo mais focado")
	}
	for _, call := range choice.Message.ToolCalls {
		if call.Function.Name == "write_document" {
			return parseDocument(call.Function.Arguments)
		}
	}
	// sem chamada de ferramenta: aceita o JSON se vier no texto
	if c := strings.TrimSpace(choice.Message.Content); strings.HasPrefix(c, "{") {
		return parseDocument(c)
	}
	return "", nil, errors.New("a DeepSeek não entregou o documento; tente de novo")
}
