<div align="center">

<img src="app/public/icon.svg" width="88" alt="">

# Caderno

**Um caderno de estudos em que a página aceita qualquer arrumação.**<br>
Texto, código, desenhos do Excalidraw, animações de algoritmos e wireframes de requisitos lado a lado,<br>com revisão espaçada, agenda e quadro de tarefas no mesmo app.

[![Baixar](https://img.shields.io/github/v/release/EduSG/caderno?style=flat-square&label=baixar&color=e0a43b)](https://github.com/EduSG/caderno/releases/latest)
[![Ubuntu](https://img.shields.io/badge/Ubuntu-E95420?style=flat-square&logo=ubuntu&logoColor=white)](#ubuntu-e-debian)
[![Windows](https://img.shields.io/badge/Windows-0078D4?style=flat-square&logo=windows&logoColor=white)](#windows)
[![Arch Linux](https://img.shields.io/badge/Arch_Linux-1793D1?style=flat-square&logo=archlinux&logoColor=white)](#arch-linux)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![Excalidraw](https://img.shields.io/badge/Excalidraw-0.18-6965DB?style=flat-square)](https://excalidraw.com)

<br>

<a href="https://github.com/EduSG/caderno/releases/latest"><b>Baixar para Windows, Ubuntu ou Linux →</b></a>

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/pagina.webp">
  <img src="docs/telas/pagina-claro.webp" alt="Página 'Escalonador do Go': texto, lista e código à esquerda, diagrama do Excalidraw à direita e tabela embaixo.">
</picture>

<br>

> [!TIP]
> **Seus dados ficam com você.** Como no Obsidian, o Caderno guarda tudo numa pasta da sua máquina.
> Não tem conta, não precisa de internet e não manda nada para lugar nenhum.

## O que dá para fazer

| | |
|---|---|
| [**Páginas livres**](#páginas) | texto, código, desenho do Excalidraw e imagem arrastados numa grade, com subpáginas, modelos e histórico |
| [**Animações**](#animações) | algoritmos e arquiteturas passo a passo, em 2D ou 3D, com o código acendendo a linha que roda |
| [**Wireframes de requisitos**](#wireframes-de-requisitos) | telas clicáveis com requisitos numerados (RF, RN, RNF), caminhos de erro, cores e fluxo em Mermaid |
| [**Revisão espaçada**](#revisão-espaçada) | cartões tirados da própria página, com o FSRS escolhendo o dia de revisar |
| [**Tarefas e agenda**](#tarefas-e-agenda) | quadro por espaço de trabalho, semana, mês e compromissos que se repetem |
| [**Hoje**](#hoje) | cronômetro de estudo, metas semanais e mapa do último ano |
| [**Cofre de senhas**](#cofre-de-senhas) | senhas cifradas no aparelho com uma senha mestra |
| [**Agentes e IA**](#agentes-e-ia-opcional) | MCP para o Claude Code ou o Codex lerem e escreverem no caderno |

## Páginas

Cada bloco (texto, desenho ou imagem) é arrastado e redimensionado numa grade. O desenho é Excalidraw de verdade, editável dentro da página, e aceita bloco de código formatado.

- Duplo clique no vazio cria um texto naquele ponto
- Subpáginas, modelos e histórico de versões com restauração
- Busca (<kbd>Ctrl</kbd> <kbd>K</kbd>) que encontra até o texto escrito nos desenhos
- Importa o vault do Obsidian e exporta tudo em Markdown

## Animações

Para estudar o que **muda com o tempo**: ordenação, busca, percurso em grafo, recursão, filas e microsserviços.
Cada passo tem uma frase explicando o que acontece, e o código ao lado acende a linha que está rodando.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/animacao.webp">
  <img src="docs/telas/animacao-claro.webp" alt="Animação do bubble sort: barras com 5 e 2 em vermelho sendo trocados, código Python ao lado com a linha da troca destacada e a nota “sim: troca 5 e 2”.">
</picture>

- **Play, pausa e passo a passo** (<kbd>←</kbd> <kbd>→</kbd>, <kbd>Espaço</kbd>), linha do tempo para pular e velocidade de 0,5× a 4×
- **Quatro tipos de cena**: vetor (barras ou células com ponteiros `i` e `j`), grafo e árvore (com fila ou pilha auxiliar), pilha de chamadas para recursão e **arquitetura** (load balancer, API, fila, cache, banco, pub/sub) com mensagens viajando entre os componentes
- **Modelos prontos**, gerados a partir dos seus dados: bubble, insertion e selection sort, busca binária, BFS, DFS, árvore binária de busca, fatorial e Fibonacci recursivos; e as arquiteturas load balancer, fila com consumers, cache-aside e pub/sub, com servidor que cai no meio para ver o que acontece
- **Visão 3D**: a mesma animação sobre uma mesa que dá para girar, com sombras e componentes em relevo

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/animacao-3d.webp">
  <img src="docs/telas/animacao-3d-claro.webp" alt="Animação de arquitetura em 3D: app, load balancer, API e fila de pedidos ligados a dois workers laranja ocupados e a um Postgres.">
</picture>

## Wireframes de requisitos

Para levantar requisitos de um sistema **desenhando as telas**. Cada componente pode levar um requisito, que ganha número
sozinho (RF01, RN01, RNF01) e marcador na tela. No modo **Navegar**, os botões com link trocam de tela, como um protótipo clicável.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/wireframe.webp">
  <img src="docs/telas/wireframe-claro.webp" alt="Wireframe da tela Agenda de uma clínica: barra azul-escura, cartões Hoje, Confirmadas e Faltas, busca e tabela de consultas, com os marcadores RF02, RF03 e RNF01 e a lista de requisitos ao lado.">
</picture>

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/wireframe-decisoes.webp">
        <img src="docs/telas/wireframe-decisoes-claro.webp" alt="Menu “Botão Entrar: o que acontece?” com credenciais válidas, senha errada, 5 tentativas erradas e sem internet.">
      </picture>
      <p><b>Decisões</b>: o que acontece quando dá certo, quando dá <b>erro</b> e nos caminhos alternativos ("senha errada → mostra o aviso", "sem internet → tenta de novo"). No modo Navegar, clicar no botão deixa simular cada caminho.</p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/wireframe-aparencia.webp">
        <img src="docs/telas/wireframe-aparencia-claro.webp" alt="Modo Editar com o botão Agendar selecionado e o seletor de cor aberto na seção Aparência.">
      </picture>
      <p><b>Aparência</b>, como no Figma: preenchimento, cor do texto, borda, cantos, sombra, opacidade e fonte, com paleta e cores já usadas na página. Vale para vários componentes de uma vez, e o estilo copia e cola (<kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>C</kbd> / <kbd>V</kbd>).</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/wireframe-requisitos.webp">
        <img src="docs/telas/wireframe-requisitos-claro.webp" alt="Modo Requisitos: cada tela numerada com a miniatura e a tabela de código, componente e descrição, incluindo as decisões.">
      </picture>
      <p><b>Documento de requisitos</b>: tela por tela, com a miniatura marcada e a tabela de código, componente, descrição e decisões. Filtra por RF, RN ou RNF e copia tudo em Markdown.</p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/wireframe-fluxo.webp">
        <img src="docs/telas/wireframe-fluxo-claro.webp" alt="Modo Fluxo: diagrama Mermaid com as telas Login, Agenda e Nova consulta, losangos de decisão e caixas vermelhas de erro.">
      </picture>
      <p><b>Fluxo em Mermaid</b>, gerado das telas, dos links e das decisões: cada decisão vira um losango e os erros aparecem em vermelho. Clique numa tela para abri-la, ou edite o Mermaid à mão com prévia ao vivo.</p>
    </td>
  </tr>
</table>

- **27 componentes**: barra do topo, menu lateral, abas, campos, seleção, tabela, lista, cartões, gráfico, modal, alerta, retângulo livre e outros, para computador, tablet ou celular
- **Edição na grade**: arrastar da paleta, mover e redimensionar, seleção múltipla (<kbd>Shift</kbd> + clique ou caixa), alinhar e distribuir, desenhar retângulos (<kbd>R</kbd>) e desfazer (<kbd>Ctrl</kbd> <kbd>Z</kbd>)
- **Telas de partida**: login, listagem, formulário e painel, que já se ajustam ao aparelho
- **Pelo MCP**, o Claude monta as telas, os requisitos e os caminhos de erro sozinho: os componentes sem posição são arrumados automaticamente

## Revisão espaçada

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/revisar.webp">
  <img src="docs/telas/revisar-claro.webp" alt="Cartão revelado com as respostas Errei, Difícil, Bom e Fácil e os próximos intervalos.">
</picture>

Os cartões saem da própria página: selecione um trecho e use <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>K</kbd>, ou tape partes de uma imagem. O [FSRS](https://github.com/open-spaced-repetition) escolhe o dia de cada revisão. Na revisão, <kbd>Espaço</kbd> mostra a resposta e <kbd>1</kbd> a <kbd>4</kbd> respondem.

## Tarefas e agenda

Feito para quem divide a semana entre mais de um trabalho: cada trabalho vira um espaço com cor própria.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/tarefas.webp">
        <img src="docs/telas/tarefas-claro.webp" alt="Quadro de tarefas com as colunas Caixa de entrada, A fazer, Fazendo, Aguardando e Feito.">
      </picture>
      <p><b>Quadro</b>: caixa de entrada, a fazer, fazendo, aguardando e feito, com prioridade, prazo e lista de verificação. <kbd>Alt</kbd> <kbd>C</kbd> anota uma ideia na caixa de entrada.</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/telas/agenda.webp">
        <img src="docs/telas/agenda-claro.webp" alt="Agenda semanal com compromissos coloridos por espaço e a coluna Para planejar.">
      </picture>
      <p><b>Agenda</b>: semana, mês ou lista, com compromissos que se repetem. Arraste uma tarefa para um horário e ela vira compromisso.</p>
    </td>
  </tr>
</table>

## Hoje

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/telas/hoje.webp">
  <img src="docs/telas/hoje-claro.webp" alt="Tela Hoje com tempo estudado, agenda e tarefas do dia, mapa do último ano e metas semanais por área.">
</picture>

Cronômetro de estudo ligado a área, página, livro ou tarefa. Metas da semana, dias seguidos, mapa do último ano, livros e cursos em andamento e o que ficou parado há mais de 14 dias.

## Cofre de senhas

Guarde suas senhas protegidas por uma senha mestra. Tudo é cifrado no próprio app (AES-256-GCM, chave
derivada por PBKDF2-SHA256 com 600 mil iterações) antes de ir para o banco: o arquivo `caderno.db` e os
backups têm só o texto cifrado. Tranca ao sair da tela ou após 5 minutos parado, copia a senha e a
tira da área de transferência em 30 s, e tem gerador de senhas. O cofre fica fora da busca, do MCP e da
exportação. **A senha mestra não pode ser recuperada:** se esquecer, só dá para apagar o cofre.

## Agentes e IA (opcional)

- **MCP:** conecte o Claude Code ou o Codex ao seu caderno. O agente lista, busca, lê e cria páginas com texto, diagramas do Excalidraw, animações e wireframes com requisitos, e organiza as páginas em áreas.
- **Botão Gerar:** escreve no fim da página com a sua chave do Claude ou da DeepSeek. A chave fica guardada só no aparelho.

## Seus dados

| Sistema | Pasta |
|---|---|
| Linux | `~/.local/share/com.seygo.caderno/local` |
| Windows | `%APPDATA%\com.seygo.caderno\local` |

Tudo fica num banco SQLite (`caderno.db`) nessa pasta, com uma cópia automática por dia em `backups/`.
Para levar para outra máquina, copie a pasta; ou use **Ajustes → Backup → Baixar uma cópia** e
**Ajustes → Importar e exportar → Exportar Markdown**.

Por dentro, o app inicia um pequeno servidor (`caderno-server`) que escuta só em `127.0.0.1:3041`,
recusa pedidos de qualquer outro endereço e fecha junto com o app. O log fica em `servidor.log`.

Agentes locais (Claude Code, Codex) conectam em `http://127.0.0.1:3041/mcp`, sem token, enquanto o app estiver aberto:

```sh
claude mcp add --scope user --transport http caderno http://127.0.0.1:3041/mcp
```

## Aparência

Temas claro, escuro e creme, seis cores de destaque, alto contraste e opção de reduzir animações. No desktop, a janela tem barra de título própria com os botões à direita.

## Baixar e instalar

Os instaladores ficam na [página de releases](https://github.com/EduSG/caderno/releases/latest).

| Sistema | Arquivo | Como instalar |
|---|---|---|
| Windows 10 e 11 | `Caderno_<versão>_x64-setup.exe` | dê dois cliques; instala só para o seu usuário, sem pedir administrador |
| Windows (empresas) | `Caderno_<versão>_x64_en-US.msi` | dois cliques, ou implantação por GPO/Intune |
| Ubuntu 22.04+, Debian 12+, Mint | `Caderno_<versão>_amd64.deb` | `sudo apt install ./Caderno_*_amd64.deb` |
| Outras distros | `Caderno_<versão>_amd64.AppImage` | `chmod +x Caderno_*.AppImage` e abra |
| Arch Linux | código-fonte | veja abaixo |

### Windows

Baixe o **`.exe`** se estiver em dúvida: é o instalador comum, em português, e não pede senha de
administrador. O **`.msi`** serve para instalar em vários computadores de uma vez (GPO, Intune, SCCM).

O app usa o WebView2, que já vem no Windows 11. No Windows 10, o instalador `.exe` baixa o WebView2 se faltar.

> [!NOTE]
> Os instaladores ainda não são assinados. Na primeira vez, o Windows pode mostrar **"O Windows protegeu o computador"**:
> clique em **Mais informações → Executar assim mesmo**.

### Ubuntu e Debian

```sh
sudo apt install ./Caderno_*_amd64.deb
```

O `apt` instala junto as dependências (`libwebkit2gtk-4.1-0` e `libgtk-3-0`). O Caderno aparece no menu de aplicativos.
Para remover: `sudo apt remove caderno`.

O **AppImage** roda sem instalar, em praticamente qualquer distro recente: `chmod +x` e dois cliques.

### Arch Linux

```sh
git clone https://github.com/EduSG/caderno.git
cd caderno/packaging/arch
makepkg -si
```

Precisa de `cargo`, Go 1.26, Node 22 e pnpm no PATH.

### Gerar os instaladores

Cada tag `v*` roda o workflow [`instaladores`](.github/workflows/release.yml), que gera o `.deb`, o
`.AppImage`, o `.exe` e o `.msi` e publica a release. Para gerar à mão:

```sh
cd app
pnpm install
pnpm tauri build --bundles deb,appimage   # Linux
pnpm tauri build --bundles nsis,msi       # Windows (Node, pnpm, Go, Rust e Build Tools da Microsoft)
```

## Desenvolver

```sh
cd app
pnpm install
pnpm dev          # interface em http://localhost:5180 (encaminha /api para 127.0.0.1:3040)
pnpm desktop      # janela do Tauri apontando para o Vite (compila o servidor antes)
pnpm test         # testes unitários (vitest)
```

Para rodar o servidor à parte e usar a interface no navegador: `cd server && GOWORK=off go run .`
(escuta em `127.0.0.1:3040`) e, em outro terminal, `cd app && pnpm dev`.

O Tauri está travado em versões que compilam com Rust 1.89 (`app/src-tauri/Cargo.lock`). Os pacotes `@tauri-apps/*` precisam da mesma versão menor das crates.

| Pasta | Conteúdo |
|---|---|
| `app/src/` | interface (React 19, TipTap, Excalidraw, TanStack Query) |
| `app/src-tauri/` | app desktop (Tauri 2, Rust), inicia o servidor local |
| `server/` | servidor local (Go, SQLite), embutido no app |
| `packaging/arch/` | PKGBUILD |
| `.github/workflows/` | instaladores e releases |
| `docs/telas/` | capturas deste README |

## Licença

[MIT](LICENSE).
