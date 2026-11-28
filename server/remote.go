package main

// Cópia dos backups para fora do servidor, em qualquer armazenamento S3
// (MinIO, Backblaze B2, Cloudflare R2, AWS). O arquivo é criptografado aqui,
// antes de sair: quem tiver acesso ao bucket não lê as notas sem a senha.
//
// Para abrir uma cópia:  CADERNO_BACKUP_KEY=... caderno descriptografar entrada.enc saida.db

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"golang.org/x/crypto/scrypt"
)

const (
	encMagic   = "CADERNOENC1"
	keepRemote = 30
)

func deriveKey(pass string, salt []byte) ([]byte, error) {
	return scrypt.Key([]byte(pass), salt, 1<<15, 8, 1, 32)
}

// encrypt: magic | salt(16) | nonce(12) | AES-256-GCM(dados)
func encrypt(pass string, data []byte) ([]byte, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	key, err := deriveKey(pass, salt)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	out := append([]byte(encMagic), salt...)
	out = append(out, nonce...)
	return gcm.Seal(out, nonce, data, []byte(encMagic)), nil
}

func decrypt(pass string, data []byte) ([]byte, error) {
	if !bytes.HasPrefix(data, []byte(encMagic)) || len(data) < len(encMagic)+16+12 {
		return nil, errors.New("não é um backup criptografado do Caderno")
	}
	rest := data[len(encMagic):]
	key, err := deriveKey(pass, rest[:16])
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	out, err := gcm.Open(nil, rest[16:16+gcm.NonceSize()], rest[16+gcm.NonceSize():], []byte(encMagic))
	if err != nil {
		return nil, errors.New("senha errada ou arquivo corrompido")
	}
	return out, nil
}

// remoteStore é o mínimo de um armazenamento de objetos; nos testes, um mapa.
type remoteStore interface {
	put(ctx context.Context, key string, data []byte) error
	exists(ctx context.Context, key string) (bool, error)
	list(ctx context.Context, prefix string) ([]string, error)
	remove(ctx context.Context, key string) error
}

type s3Store struct {
	client *minio.Client
	bucket string
}

type remoteConfig struct {
	store  remoteStore
	prefix string
	pass   string
	where  string // para mostrar em Ajustes, sem credenciais
}

func remoteFromEnv() (*remoteConfig, error) {
	endpoint := os.Getenv("CADERNO_S3_ENDPOINT")
	if endpoint == "" {
		return nil, nil
	}
	bucket := os.Getenv("CADERNO_S3_BUCKET")
	access, secret := os.Getenv("CADERNO_S3_ACCESS_KEY"), os.Getenv("CADERNO_S3_SECRET_KEY")
	pass := os.Getenv("CADERNO_BACKUP_KEY")
	switch {
	case bucket == "" || access == "" || secret == "":
		return nil, errors.New("CADERNO_S3_ENDPOINT definido: faltam CADERNO_S3_BUCKET, CADERNO_S3_ACCESS_KEY ou CADERNO_S3_SECRET_KEY")
	case len(pass) < 16:
		return nil, errors.New("CADERNO_BACKUP_KEY precisa de pelo menos 16 caracteres (os backups externos são criptografados com ela)")
	}
	endpoint = strings.TrimPrefix(strings.TrimPrefix(endpoint, "https://"), "http://")
	client, err := minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(access, secret, ""),
		Secure: os.Getenv("CADERNO_S3_INSECURE") != "1",
		Region: os.Getenv("CADERNO_S3_REGION"),
	})
	if err != nil {
		return nil, err
	}
	return &remoteConfig{
		store:  &s3Store{client: client, bucket: bucket},
		prefix: strings.Trim(env("CADERNO_S3_PREFIX", "caderno"), "/"),
		pass:   pass,
		where:  bucket + " em " + endpoint,
	}, nil
}

func (s *s3Store) put(ctx context.Context, key string, data []byte) error {
	_, err := s.client.PutObject(ctx, s.bucket, key, bytes.NewReader(data), int64(len(data)), minio.PutObjectOptions{ContentType: "application/octet-stream"})
	return err
}

func (s *s3Store) exists(ctx context.Context, key string) (bool, error) {
	_, err := s.client.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{})
	if err == nil {
		return true, nil
	}
	if minio.ToErrorResponse(err).Code == "NoSuchKey" {
		return false, nil
	}
	return false, err
}

func (s *s3Store) list(ctx context.Context, prefix string) ([]string, error) {
	var out []string
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: prefix + "/", Recursive: true}) {
		if obj.Err != nil {
			return nil, obj.Err
		}
		out = append(out, obj.Key)
	}
	return out, nil
}

func (s *s3Store) remove(ctx context.Context, key string) error {
	return s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{})
}

// pushRemote envia o backup local do dia se ele ainda não estiver no destino e
// apaga as cópias externas além das keepRemote mais recentes deste caderno.
func (b *backups) pushRemote(localPath string) error {
	r := b.remote
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	key := path.Join(r.prefix, b.remoteName, path.Base(localPath)+".enc")
	ok, err := r.store.exists(ctx, key)
	if err != nil {
		return fmt.Errorf("consultar o destino: %w", err)
	}
	if !ok {
		data, err := os.ReadFile(localPath)
		if err != nil {
			return err
		}
		sealed, err := encrypt(r.pass, data)
		if err != nil {
			return err
		}
		if err := r.store.put(ctx, key, sealed); err != nil {
			return fmt.Errorf("enviar: %w", err)
		}
	}
	keys, err := r.store.list(ctx, path.Join(r.prefix, b.remoteName))
	if err != nil {
		return fmt.Errorf("listar o destino: %w", err)
	}
	var mine []string
	for _, k := range keys {
		if dailyName.MatchString(strings.TrimSuffix(path.Base(k), ".enc")) {
			mine = append(mine, k)
		}
	}
	slices.Sort(mine)
	for i := 0; i < len(mine)-keepRemote; i++ {
		if err := r.store.remove(ctx, mine[i]); err != nil {
			return fmt.Errorf("apagar cópia antiga: %w", err)
		}
	}
	return nil
}

func decryptCommand(args []string) error {
	if len(args) != 2 {
		return errors.New("uso: caderno descriptografar <entrada.enc> <saida.db>")
	}
	pass := os.Getenv("CADERNO_BACKUP_KEY")
	if pass == "" {
		return errors.New("defina CADERNO_BACKUP_KEY com a senha usada no servidor")
	}
	data, err := os.ReadFile(args[0])
	if err != nil {
		return err
	}
	out, err := decrypt(pass, data)
	if err != nil {
		return err
	}
	if _, err := os.Stat(args[1]); err == nil {
		return fmt.Errorf("%s já existe; escolha outro nome", args[1])
	}
	return os.WriteFile(args[1], out, 0o600)
}
