# Caderno — app desktop

App de estudos com páginas de layout livre: texto, código e desenhos do Excalidraw lado a lado.
Tem revisão espaçada (FSRS), agenda, quadro de tarefas, acompanhamento do tempo de estudo e
conexão com agentes (Claude Code, Codex) por MCP.

Este repositório tem a interface (React 19, TipTap, Excalidraw) e o app desktop (Tauri 2) para
**Arch Linux** e **Windows**.

> O app é um **cliente**: precisa de um servidor do Caderno para entrar e guardar as páginas.
> Na primeira abertura ele pede o endereço do servidor (padrão: `https://caderno.seygo.dev.br`),
> o usuário e a senha. Não funciona offline.

## Recursos

- **Páginas:** blocos arrastáveis numa grade, Excalidraw editável dentro da página (com código
  formatado), subpáginas, modelos, histórico de versões, importação do Obsidian e exportação em Markdown.
- **Revisão:** cartões a partir da seleção (`Ctrl+Shift+K`), lacunas e imagens tapadas; o FSRS escolhe o dia.
- **Rotina:** espaços com cor própria (um por trabalho), quadro de tarefas e agenda semanal/mensal.
- **Acompanhamento:** cronômetro, metas semanais por área, mapa do último ano, livros e cursos.
- **IA opcional:** botão *Gerar* com a sua chave do Claude ou da DeepSeek (guardada só no aparelho).
- **Visual:** tema claro e escuro, seis cores de destaque, alto contraste, barra de título própria.

## Instalar

### Arch Linux

```sh
git clone https://github.com/EduSG/caderno.git
cd caderno/packaging/arch
makepkg -si
```

Precisa de `cargo`, Node 22 e pnpm no PATH.

### Windows

Baixe o instalador em **Actions → instalador windows** (ou nas releases, quando houver), ou gere
numa máquina Windows com Node 22, pnpm, Rust e as Build Tools da Microsoft:

```sh
cd app
pnpm install
pnpm tauri build --bundles nsis
```

O instalador fica em `app/src-tauri/target/release/bundle/nsis/`.

## Desenvolver

```sh
cd app
pnpm install
pnpm dev          # interface em http://localhost:5180 (encaminha /api para 127.0.0.1:3040)
pnpm desktop      # janela do Tauri apontando para o Vite
pnpm test         # testes unitários (vitest)
```

O Tauri está travado em versões que compilam com Rust 1.89 (`src-tauri/Cargo.lock`); os pacotes
`@tauri-apps/*` precisam da mesma versão menor das crates.

## Estrutura

```
app/src/            interface (React)
app/src-tauri/      app desktop (Tauri 2, Rust)
packaging/arch/     PKGBUILD
.github/workflows/  instalador do Windows
```
