package main

// Imagens que entram no caderno: pelo app (POST /api/assets) e pelo MCP, em
// base64, por endereço público ou por um link de envio de uso único.

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gofiber/fiber/v2"
)

// limite das imagens que chegam pelo MCP
const maxMCPImage = 15 << 20

const mcpImageGuide = "\n- Imagens: {\"kind\":\"image\",\"url\":\"https://...\",\"caption\":\"...\"}. Para um arquivo do seu computador, use a ferramenta adicionar_imagem."

var imageTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/gif": true, "image/webp": true}

func (s *server) storeImage(data []byte) (string, error) {
	// o tipo vem do conteúdo, não do cabeçalho; SVG fica de fora (executa script)
	mime := http.DetectContentType(data)
	if !imageTypes[mime] {
		return "", fiber.NewError(fiber.StatusUnsupportedMediaType, "envie PNG, JPEG, GIF ou WebP")
	}
	id := newID()
	if _, err := s.db.Exec(`INSERT INTO assets (id,mime,data,created_at) VALUES (?,?,?,?)`, id, mime, data, nowMs()); err != nil {
		return "", err
	}
	return id, nil
}

func (s *server) pageExists(id string) error {
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM pages WHERE id=? AND deleted_at IS NULL`, id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return errors.New("página não encontrada")
	}
	return nil
}

func decodeImageData(data string) ([]byte, error) {
	// aceita também "data:image/png;base64,..." e quebras de linha
	if strings.HasPrefix(data, "data:") {
		_, rest, found := strings.Cut(data, ";base64,")
		if !found {
			return nil, errors.New("data precisa estar em base64")
		}
		data = rest
	}
	data = strings.Join(strings.Fields(data), "")
	if base64.StdEncoding.DecodedLen(len(data)) > maxMCPImage+3 {
		return nil, errors.New("imagem grande demais (limite de 15 MB)")
	}
	out, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return nil, errors.New("data não é um base64 válido")
	}
	return out, nil
}

// faixas que o netip considera públicas, mas levam à rede interna
var reservedNets = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), // CGNAT e Tailscale
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("64:ff9b::/96"), // NAT64
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("2002::/16"), // 6to4
}

func publicAddress(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range reservedNets {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

// allowImageAddress existe para os testes poderem usar um servidor local.
var allowImageAddress = publicAddress

// O endereço é conferido na hora de conectar, já resolvido: vale para
// redirecionamentos e para nomes que apontam para a rede interna.
var imageClient = &http.Client{
	Timeout: 20 * time.Second,
	Transport: &http.Transport{
		Proxy: nil,
		DialContext: (&net.Dialer{
			Timeout: 10 * time.Second,
			Control: func(_, address string, _ syscall.RawConn) error {
				addr, err := netip.ParseAddrPort(address)
				if err != nil || !allowImageAddress(addr.Addr()) {
					return errors.New("endereço de rede interna não é permitido")
				}
				return nil
			},
		}).DialContext,
		DisableKeepAlives: true,
	},
}

func fetchImage(ctx context.Context, raw string) ([]byte, error) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("url precisa começar com http:// ou https://")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Caderno")
	res, err := imageClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("não foi possível baixar a imagem: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("não foi possível baixar a imagem: o endereço respondeu %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxMCPImage+1))
	if err != nil {
		return nil, fmt.Errorf("não foi possível baixar a imagem: %w", err)
	}
	if len(data) > maxMCPImage {
		return nil, errors.New("imagem grande demais (limite de 15 MB)")
	}
	return data, nil
}

func (s *server) saveDocImage(b *DocBlock, data []byte) error {
	id, err := s.storeImage(data)
	if err != nil {
		return err
	}
	b.assetID, b.URL, b.Data = id, "", ""
	// WebP não tem leitor na biblioteca padrão: fica com a altura padrão
	if cfg, _, err := image.DecodeConfig(bytes.NewReader(data)); err == nil {
		b.imgW, b.imgH = cfg.Width, cfg.Height
	}
	return nil
}

// resolveImages guarda no caderno as imagens do documento. O documento é
// validado antes, para um erro em outro bloco não deixar imagens soltas.
func (s *server) resolveImages(ctx context.Context, doc []DocBlock) error {
	if err := validateDoc(doc); err != nil {
		return err
	}
	for i := range doc {
		b := &doc[i]
		if b.Kind != "image" {
			continue
		}
		var data []byte
		var err error
		if b.URL != "" {
			data, err = fetchImage(ctx, b.URL)
		} else {
			data, err = decodeImageData(b.Data)
		}
		if err == nil {
			err = s.saveDocImage(b, data)
		}
		if err != nil {
			return fmt.Errorf("bloco %d: %w", i+1, err)
		}
	}
	return nil
}

const (
	ticketTTL  = 10 * time.Minute
	maxTickets = 200
)

type uploadTicket struct {
	s                      *server
	pageID, caption, width string
	expires                time.Time
}

// uploadTickets são os links de envio ainda não usados. Ficam só na memória.
type uploadTickets struct {
	mu   sync.Mutex
	open map[string]uploadTicket
}

func (u *uploadTickets) issue(t uploadTicket) (string, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.open == nil {
		u.open = map[string]uploadTicket{}
	}
	for id, old := range u.open {
		if time.Now().After(old.expires) {
			delete(u.open, id)
		}
	}
	if len(u.open) >= maxTickets {
		return "", errors.New("muitos envios pendentes; espere alguns minutos")
	}
	id := newID()
	t.expires = time.Now().Add(ticketTTL)
	u.open[id] = t
	return id, nil
}

// take retira o link, para dois envios simultâneos não usarem o mesmo.
func (u *uploadTickets) take(id string) (uploadTicket, bool) {
	u.mu.Lock()
	defer u.mu.Unlock()
	t, ok := u.open[id]
	delete(u.open, id)
	return t, ok && time.Now().Before(t.expires)
}

func (u *uploadTickets) giveBack(id string, t uploadTicket) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.open[id] = t
}

func uploadRoute(tickets *uploadTickets, publicURL string) fiber.Handler {
	return func(c *fiber.Ctx) error {
		id := strings.Clone(c.Params("ticket"))
		t, ok := tickets.take(id)
		if !ok {
			return fiber.NewError(fiber.StatusNotFound, "link de envio inválido, usado ou vencido; peça outro com adicionar_imagem")
		}
		done := false
		// um envio que falhou não gasta o link
		defer func() {
			if !done {
				tickets.giveBack(id, t)
			}
		}()
		fh, err := c.FormFile("file")
		if err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "envie o arquivo no campo file: curl -F 'file=@imagem.png' <link>")
		}
		if fh.Size > maxMCPImage {
			return fiber.NewError(fiber.StatusRequestEntityTooLarge, "imagem grande demais (limite de 15 MB)")
		}
		f, err := fh.Open()
		if err != nil {
			return err
		}
		defer f.Close()
		data, err := io.ReadAll(f)
		if err != nil {
			return err
		}
		if err := t.s.pageExists(t.pageID); err != nil {
			return fiber.NewError(fiber.StatusNotFound, err.Error())
		}
		block := DocBlock{Kind: "image", Caption: t.caption, Width: t.width}
		if err := t.s.saveDocImage(&block, data); err != nil {
			return err
		}
		if err := t.s.appendDoc(t.pageID, []DocBlock{block}); err != nil {
			return err
		}
		done = true
		return c.Status(fiber.StatusCreated).JSON(fiber.Map{"pagina": strings.TrimRight(publicURL, "/") + "/p/" + t.pageID})
	}
}
