// Importação de um vault do Obsidian. Esta parte é pura: lê os arquivos e monta
// as páginas; quem envia imagens e grava é a tela de importação.
import LZString from 'lz-string';
import { Marked, type Token, type Tokens } from 'marked';
import { parse as parseYaml } from 'yaml';
import type { Block, Status } from '../api/types';
import { COLS, MIN_H } from './layout';

export interface VaultFile {
  /** caminho relativo à raiz do vault, com "/" */
  path: string;
  modified: number;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array>;
}

export interface ImportPage {
  id: string;
  parentId: string | null;
  title: string;
  tags: string[];
  status: Status;
  width: 'wide';
  blocks: Block[];
  createdAt: number;
  updatedAt: number;
}

export interface ImportPlan {
  pages: ImportPage[];
  /** blocos de imagem guardam em data.assetId o caminho do arquivo até o envio */
  images: Map<string, VaultFile>;
  drawings: number;
  notes: number;
  warnings: string[];
}

export const MAX_IMAGE = 20 * 1024 * 1024;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const isDrawing = (path: string) => /\.excalidraw(\.md)?$/i.test(path);
const isNote = (path: string) => /\.md$/i.test(path) && !isDrawing(path);
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const dirName = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const stem = (path: string) => baseName(path).replace(/\.md$/i, '');
const key = (s: string) => s.normalize('NFC').toLowerCase();
const newId = () => crypto.randomUUID().replace(/-/g, '');

/** Acha arquivos como o Obsidian: pelo caminho, ou só pelo nome (o mais próximo). */
function resolver(files: VaultFile[]) {
  const byPath = new Map<string, VaultFile>();
  const byName = new Map<string, VaultFile[]>();
  for (const f of files) {
    const full = key(f.path);
    // notas e desenhos podem ser citados sem a extensão
    for (const path of new Set([full, full.replace(/\.md$/, ''), full.replace(/\.excalidraw(\.md)?$/, '.excalidraw')])) {
      byPath.set(path, f);
      const name = baseName(path);
      const list = byName.get(name) ?? [];
      if (!list.includes(f)) byName.set(name, [...list, f]);
    }
  }
  return (target: string, from: string): VaultFile | undefined => {
    const t = key(target.trim().replace(/^\.?\//, ''));
    if (!t) return undefined;
    const direct = byPath.get(t) ?? byPath.get(key(`${dirName(from)}/${t}`.replace(/^\//, '')));
    if (direct) return direct;
    const named = byName.get(baseName(t))?.filter((f) => !t.includes('/') || key(f.path).includes(t));
    return named?.sort((a, b) => Number(dirName(b.path) === dirName(from)) - Number(dirName(a.path) === dirName(from)) || a.path.length - b.path.length)[0];
  };
}

// ---------- markdown → documento do editor ----------

type Node = Record<string, any>;
interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}
/** o que não cabe dentro de um parágrafo vira bloco próprio na página */
type Hoisted = { kind: 'image'; path: string; caption: string } | { kind: 'drawing'; path: string };

interface Context {
  from: string;
  find: ReturnType<typeof resolver>;
  pageIds: Map<VaultFile, { id: string; title: string }>;
  hoisted: Hoisted[];
  tags: Set<string>;
  warn: (message: string) => void;
}

const markdown = new Marked({ gfm: true, breaks: true });
markdown.use({
  extensions: [
    {
      name: 'obsidian',
      level: 'inline',
      start: (src) => src.match(/!?\[\[/)?.index,
      tokenizer(src) {
        const m = /^(!?)\[\[([^\]\n]+?)\]\]/.exec(src);
        return m ? { type: 'obsidian', raw: m[0], embed: m[1] === '!', inner: m[2] } : undefined;
      },
    },
    {
      // $$ em linhas próprias: fórmula em destaque
      name: 'blockMath',
      level: 'block',
      start: (src) => src.match(/^ {0,3}\$\$/m)?.index,
      tokenizer(src) {
        const m = /^ {0,3}\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n+|$)/.exec(src);
        return m && m[1]!.trim() ? { type: 'blockMath', raw: m[0], latex: m[1]!.trim() } : undefined;
      },
    },
    {
      // $x^2$ como no LaTeX (sem espaço colado aos cifrões, para "R$ 10" ficar como texto) ou $$x^2$$ no meio da linha
      name: 'inlineMath',
      level: 'inline',
      start: (src) => src.match(/\$/)?.index,
      tokenizer(src) {
        const m = /^\$\$([^$\n]+?)\$\$/.exec(src) ?? /^\$([^\s$](?:[^$\n]*?[^\s$\\])?)\$(?!\p{N})/u.exec(src);
        return m ? { type: 'inlineMath', raw: m[0], latex: m[1]!.trim() } : undefined;
      },
    },
    {
      // ==marca-texto==
      name: 'highlight',
      level: 'inline',
      start: (src) => src.match(/==/)?.index,
      tokenizer(src) {
        const m = /^==(?=\S)([\s\S]*?\S)==/.exec(src);
        return m ? { type: 'highlight', raw: m[0], tokens: this.lexer.inlineTokens(m[1]!) } : undefined;
      },
    },
  ],
});

/** Tags HTML que o editor entende como marcas: <sup>2</sup>, <sub>n</sub>, <u>…</u>, <mark>…</mark>. */
const HTML_MARKS: Record<string, string> = { sup: 'superscript', sub: 'subscript', u: 'underline', ins: 'underline', mark: 'highlight' };

const textNode = (text: string, marks: Mark[]): Node[] => (text ? [{ type: 'text', text, ...(marks.length ? { marks } : {}) }] : []);

const TAG = /(^|\s)#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu;

function obsidianLink(token: { embed: boolean; inner: string; raw: string }, marks: Mark[], ctx: Context): Node[] {
  const [rawTarget = '', ...rest] = token.inner.replace(/\\\|/g, '|').split('|');
  const alias = rest.join('|').trim();
  const [target = '', anchor] = rawTarget.split('#');
  const file = ctx.find(target, ctx.from);

  if (token.embed && file && isDrawing(file.path)) {
    ctx.hoisted.push({ kind: 'drawing', path: file.path });
    return [];
  }
  if (token.embed && file && IMAGE.test(file.path)) {
    // "|300" é só a largura no Obsidian, não uma legenda
    ctx.hoisted.push({ kind: 'image', path: file.path, caption: /^\d+(x\d+)?$/.test(alias) ? '' : alias });
    return [];
  }
  const page = file ? ctx.pageIds.get(file) : undefined;
  if (page) {
    const label = alias || (anchor ? `${page.title} › ${anchor}` : '');
    return [{ type: 'wikilink', attrs: { id: page.id, title: page.title, label } }];
  }
  ctx.warn(`${ctx.from}: não encontrei “${rawTarget}”; ficou como texto`);
  return textNode(token.raw, marks);
}

function inline(tokens: Token[] | undefined, marks: Mark[], ctx: Context): Node[] {
  // marcas abertas por tags HTML soltas (<sup>…</sup>) valem até a tag que fecha
  let open: Mark[] = [];
  const out: Node[] = [];
  for (const raw of tokens ?? []) {
    const html = raw.type === 'html' ? /^<(\/?)(sup|sub|u|ins|mark)\s*>$/i.exec(raw.raw.trim()) : null;
    const type = html ? HTML_MARKS[html[2]!.toLowerCase()]! : '';
    if (html) open = html[1] ? open.filter((m) => m.type !== type) : [...open.filter((m) => m.type !== type), { type }];
    else out.push(...inlineToken(raw, [...marks, ...open.filter((m) => !marks.some((n) => n.type === m.type))], ctx));
  }
  return out;
}

function inlineToken(raw: Token, marks: Mark[], ctx: Context): Node[] {
  const add = (mark: Mark) => (marks.some((m) => m.type === mark.type) ? marks : [...marks, mark]);
  const t = raw as any;
  switch (t.type) {
    case 'inlineMath':
      return [{ type: 'inlineMath', attrs: { latex: t.latex } }];
    case 'highlight':
      return inline(t.tokens, add({ type: 'highlight' }), ctx);
    case 'obsidian':
      return obsidianLink(t, marks, ctx);
    case 'strong':
      return inline(t.tokens, add({ type: 'bold' }), ctx);
    case 'em':
      return inline(t.tokens, add({ type: 'italic' }), ctx);
    case 'del':
      return inline(t.tokens, add({ type: 'strike' }), ctx);
    case 'codespan':
      // no editor, código não combina com outras marcas
      return textNode(t.text, [{ type: 'code' }]);
    case 'br':
      return [{ type: 'hardBreak' }];
    case 'link': {
      if (/^(https?:|mailto:)/i.test(t.href)) return inline(t.tokens, add({ type: 'link', attrs: { href: t.href } }), ctx);
      const file = ctx.find(safeDecode(t.href.split('#')[0]), ctx.from);
      const page = file ? ctx.pageIds.get(file) : undefined;
      return page ? [{ type: 'wikilink', attrs: { id: page.id, title: page.title, label: t.text === page.title ? '' : t.text } }] : textNode(t.raw, marks);
    }
    case 'image': {
      const file = ctx.find(safeDecode(t.href), ctx.from);
      if (file && IMAGE.test(file.path)) {
        ctx.hoisted.push({ kind: 'image', path: file.path, caption: t.text });
        return [];
      }
      if (/^https?:/i.test(t.href)) return textNode(t.text || t.href, add({ type: 'link', attrs: { href: t.href } }));
      ctx.warn(`${ctx.from}: imagem “${t.href}” não importada`);
      return textNode(t.raw, marks);
    }
    case 'text':
      if (t.tokens) return inline(t.tokens, marks, ctx);
      for (const m of String(t.text).matchAll(TAG)) ctx.tags.add(m[2]!.toLowerCase());
      return textNode(t.text, marks);
    case 'checkbox':
      return [];
    default:
      return textNode(t.type === 'escape' ? t.text : (t.raw ?? t.text ?? ''), marks);
  }
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Parágrafo sem quebras sobrando nas pontas; vazio some. */
function paragraph(content: Node[]): Node[] {
  const blank = (n: Node) => n.type === 'hardBreak' || (n.type === 'text' && !n.text.trim());
  let from = 0;
  let to = content.length;
  while (from < to && blank(content[from]!)) from++;
  while (to > from && blank(content[to - 1]!)) to--;
  return to > from ? [{ type: 'paragraph', content: content.slice(from, to) }] : [];
}

const codeBlock = (code: string, language: string): Node => ({
  type: 'codeBlock',
  attrs: { language: language || null },
  ...(code ? { content: [{ type: 'text', text: code }] } : {}),
});

const orEmpty = (nodes: Node[]) => (nodes.length ? nodes : [{ type: 'paragraph' }]);

function list(token: Tokens.List, ctx: Context): Node[] {
  // o editor não mistura tarefas e itens comuns: divide em listas seguidas
  const groups: { task: boolean; items: Tokens.ListItem[] }[] = [];
  for (const item of token.items) {
    const last = groups[groups.length - 1];
    if (last && last.task === item.task) last.items.push(item);
    else groups.push({ task: item.task, items: [item] });
  }
  let number = Number(token.start || 1);
  return groups.map((g) => {
    const items = g.items.map((item) => {
      let content = blocks(item.tokens, ctx);
      // um item precisa começar com um parágrafo
      if (content[0]?.type !== 'paragraph') content = [{ type: 'paragraph' }, ...content];
      return g.task ? { type: 'taskItem', attrs: { checked: !!item.checked }, content } : { type: 'listItem', content };
    });
    if (g.task) return { type: 'taskList', content: items };
    if (!token.ordered) return { type: 'bulletList', content: items };
    const start = number;
    number += items.length;
    return { type: 'orderedList', attrs: { start }, content: items };
  });
}

function blocks(tokens: Token[], ctx: Context): Node[] {
  return tokens.flatMap((raw): Node[] => {
    const t = raw as any;
    switch (t.type) {
      case 'space':
      case 'checkbox':
      case 'def':
        return [];
      case 'heading':
        return [{ type: 'heading', attrs: { level: t.depth }, content: inline(t.tokens, [], ctx) }];
      case 'paragraph':
        return paragraph(inline(t.tokens, [], ctx));
      case 'text':
        return paragraph(inline(t.tokens ?? [t], [], ctx));
      case 'code':
        return [codeBlock(t.text, (t.lang ?? '').split(/\s/)[0])];
      case 'hr':
        return [{ type: 'horizontalRule' }];
      case 'blockMath':
        return [{ type: 'blockMath', attrs: { latex: t.latex } }];
      case 'blockquote': {
        const content = blocks(t.tokens, ctx);
        // callout: "> [!nota] Título" vira o título em negrito
        const first = content[0]?.content?.[0];
        const callout = first?.type === 'text' ? /^\[!([\w-]+)\][+-]?[ \t]*/.exec(first.text) : null;
        if (callout) {
          const rest = first.text.slice(callout[0].length);
          const label = callout[1]![0]!.toUpperCase() + callout[1]!.slice(1) + (rest ? ': ' : '');
          content[0]!.content.splice(0, 1, ...textNode(label, [{ type: 'bold' }]), ...textNode(rest, []));
        }
        return [{ type: 'blockquote', content: orEmpty(content) }];
      }
      case 'list':
        return list(t, ctx);
      case 'table': {
        const row = (cells: any[], type: string) => ({
          type: 'tableRow',
          content: cells.map((c) => ({ type, content: orEmpty(paragraph(inline(c.tokens, [], ctx))) })),
        });
        return [{ type: 'table', content: [row(t.header, 'tableHeader'), ...t.rows.map((r: any[]) => row(r, 'tableCell'))] }];
      }
      default:
        // HTML e o que não for reconhecido entra como texto, para nada sumir
        return t.raw?.trim() ? paragraph(textNode(t.raw.trim(), [])) : [];
    }
  });
}

/** Remove %%comentários%% do Obsidian, sem tocar em blocos de código. */
export function stripComments(source: string): string {
  return source
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|`[^`\n]*`)/m)
    .map((part, i) => (i % 2 ? part : part.replace(/%%[\s\S]*?%%/g, '')))
    .join('');
}

export function frontmatter(source: string): { data: Record<string, unknown>; body: string; invalid?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(source);
  if (!m) return { data: {}, body: source };
  const body = source.slice(m[0].length);
  try {
    const data = parseYaml(m[1]!);
    return { data: data && typeof data === 'object' && !Array.isArray(data) ? data : {}, body };
  } catch {
    return { data: {}, body, invalid: m[1] };
  }
}

type Segment = { kind: 'text'; nodes: Node[] } | Hoisted;

function convert(source: string, ctx: Context): Segment[] {
  const out: Segment[] = [];
  let nodes: Node[] = [];
  const flush = () => {
    if (nodes.length) out.push({ kind: 'text', nodes });
    nodes = [];
  };
  for (const token of markdown.lexer(stripComments(source.replace(/\r\n/g, '\n')))) {
    ctx.hoisted = [];
    nodes.push(...blocks([token], ctx));
    if (ctx.hoisted.length) {
      flush();
      out.push(...ctx.hoisted);
    }
  }
  flush();
  return out;
}

// ---------- desenhos ----------

/** Lê um .excalidraw puro ou o formato .excalidraw.md do plugin do Obsidian. */
export function parseScene(source: string): { elements: any[]; files: Record<string, any>; embedded: Map<string, string> } {
  let json = source;
  const embedded = new Map<string, string>();
  if (!source.trimStart().startsWith('{')) {
    const m = /```(compressed-json|json)\n([\s\S]*?)\n```/.exec(source.replace(/\r\n/g, '\n'));
    if (!m) throw new Error('formato de desenho não reconhecido');
    json = m[1] === 'json' ? m[2]! : (LZString.decompressFromBase64(m[2]!.replace(/\s/g, '')) ?? '');
    for (const e of source.matchAll(/^([\w-]{8,}):\s*!?\[\[([^\]|]+)/gm)) embedded.set(e[1]!, e[2]!);
  }
  const scene = JSON.parse(json);
  if (!Array.isArray(scene.elements)) throw new Error('desenho sem elementos');
  return { elements: scene.elements.filter((e: any) => !e.isDeleted), files: scene.files ?? {}, embedded };
}

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------- montagem ----------

const STATUSES: Status[] = ['a_estudar', 'estudando', 'revisar', 'dominado'];

/** Propriedades que viram campos da página; o resto é preservado como texto. */
const HANDLED = new Set(['tags', 'tag', 'status', 'criado', 'atualizado', 'created', 'updated']);

const date = (value: unknown, fallback: number) => {
  const ms = typeof value === 'string' || value instanceof Date ? new Date(value).getTime() : NaN;
  return ms > 0 ? ms : fallback;
};

function stack(parts: { type: Block['type']; data: Block['data'] }[]): Block[] {
  // alturas provisórias: o editor mede e empurra os de baixo ao abrir
  let y = 0;
  return parts.map(({ type, data }) => {
    const h = type === 'drawing' ? 56 : type === 'image' ? 30 : MIN_H;
    const block = { id: crypto.randomUUID(), type, x: 0, y, w: type === 'image' ? 16 : COLS, h, data };
    y += h;
    return block;
  });
}

export async function planImport(input: VaultFile[]): Promise<ImportPlan> {
  // pastas ocultas: .obsidian, .trash, .git
  const files = input.filter((f) => !f.path.split('/').some((s) => s.startsWith('.'))).sort((a, b) => a.path.localeCompare(b.path));
  const find = resolver(files);
  const warnings: string[] = [];
  const warn = (m: string) => void (warnings.includes(m) || warnings.push(m));
  const images = new Map<string, VaultFile>();
  const notes = files.filter((f) => isNote(f.path));
  const pageIds = new Map<VaultFile, { id: string; title: string }>();
  for (const f of notes) pageIds.set(f, { id: newId(), title: stem(f.path) });

  // cada pasta com notas vira uma página; "Pasta/Pasta.md" é a nota da própria pasta
  const folders = new Set<string>();
  for (const f of files.filter((f) => isNote(f.path))) {
    for (let d = dirName(f.path); d; d = dirName(d)) folders.add(d);
  }
  const folderPage = new Map<string, { id: string; note?: VaultFile }>();
  for (const d of folders) {
    const note = notes.find((n) => key(n.path) === key(`${d}/${baseName(d)}.md`));
    folderPage.set(d, { id: note ? pageIds.get(note)!.id : newId(), note });
  }
  const parentOf = (path: string, ownId: string) => {
    let d = dirName(path);
    if (d && folderPage.get(d)?.id === ownId) d = dirName(d);
    return d ? folderPage.get(d)!.id : null;
  };

  const pages: ImportPage[] = [];
  const usedDrawings = new Set<string>();
  let drawings = 0;

  async function drawingData(file: VaultFile) {
    const scene = parseScene(await file.text());
    for (const [fileId, target] of scene.embedded) {
      const image = find(target, file.path);
      const mime = image && MIME[image.path.split('.').pop()!.toLowerCase()];
      if (!image || !mime) {
        warn(`${file.path}: a imagem “${target}” de dentro do desenho não foi encontrada`);
        continue;
      }
      scene.files[fileId] = { id: fileId, mimeType: mime, dataURL: `data:${mime};base64,${toBase64(await image.bytes())}`, created: image.modified };
    }
    return { elements: scene.elements, files: scene.files };
  }

  async function segmentsToBlocks(segments: Segment[]) {
    const parts: { type: Block['type']; data: Block['data'] }[] = [];
    for (const s of segments) {
      if (s.kind === 'text') parts.push({ type: 'text', data: { doc: { type: 'doc', content: s.nodes } } });
      else if (s.kind === 'image') {
        const file = find(s.path, '')!;
        if ((await file.bytes()).length > MAX_IMAGE) warn(`${file.path}: imagem maior que 20 MB, não importada`);
        else {
          images.set(file.path, file);
          parts.push({ type: 'image', data: { assetId: file.path, caption: s.caption } });
        }
      } else {
        const file = find(s.path, '')!;
        try {
          parts.push({ type: 'drawing', data: await drawingData(file) });
          usedDrawings.add(file.path);
          drawings++;
        } catch (e) {
          warn(`${file.path}: ${(e as Error).message}`);
        }
      }
    }
    return stack(parts);
  }

  for (const [dir, folder] of folderPage) {
    if (folder.note) continue;
    const modified = Math.max(...notes.filter((n) => n.path.startsWith(`${dir}/`)).map((n) => n.modified));
    pages.push({ id: folder.id, parentId: parentOf(`${dir}`, folder.id), title: baseName(dir), tags: [], status: 'estudando', width: 'wide', blocks: [], createdAt: modified, updatedAt: modified });
  }

  for (const file of notes) {
    const { id, title } = pageIds.get(file)!;
    const { data, body, invalid } = frontmatter(await file.text());
    const ctx: Context = { from: file.path, find, pageIds, hoisted: [], tags: new Set(), warn };
    const segments = convert(body, ctx);
    for (const raw of [data.tags, data.tag].flat()) {
      for (const t of String(raw ?? '').split(/[,\s]+/)) {
        const tag = t.replace(/^#/, '').toLowerCase();
        if (tag) ctx.tags.add(tag);
      }
    }
    const status = STATUSES.includes(data.status as Status) ? (data.status as Status) : 'estudando';
    const extra = Object.entries(data).filter(([k, v]) => !HANDLED.has(k) || (k === 'status' && v !== status));
    const properties = invalid ?? extra.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n');
    if (properties) segments.unshift({ kind: 'text', nodes: [codeBlock(properties, 'yaml')] });
    if (invalid) warn(`${file.path}: propriedades com YAML inválido foram mantidas como texto`);
    pages.push({
      id,
      parentId: parentOf(file.path, id),
      title,
      tags: [...ctx.tags],
      status,
      width: 'wide',
      blocks: await segmentsToBlocks(segments),
      createdAt: date(data.criado ?? data.created, file.modified),
      updatedAt: date(data.atualizado ?? data.updated, file.modified),
    });
  }

  // desenhos que nenhuma nota incorpora viram páginas, para não ficarem para trás
  for (const file of files.filter((f) => isDrawing(f.path) && !usedDrawings.has(f.path))) {
    const blocks = await segmentsToBlocks([{ kind: 'drawing', path: file.path }]);
    if (!blocks.length) continue;
    const id = newId();
    pages.push({
      id,
      parentId: dirName(file.path) ? (folderPage.get(dirName(file.path))?.id ?? null) : null,
      title: baseName(file.path).replace(/\.excalidraw(\.md)?$/i, ''),
      tags: [],
      status: 'estudando',
      width: 'wide',
      blocks,
      createdAt: file.modified,
      updatedAt: file.modified,
    });
  }

  const canvases = files.filter((f) => f.path.endsWith('.canvas')).length;
  if (canvases) warn(`${canvases} arquivo(s) .canvas não são importados`);
  const unused = files.filter((f) => !isNote(f.path) && !isDrawing(f.path) && !f.path.endsWith('.canvas') && !images.has(f.path)).length;
  if (unused) warn(`${unused} anexo(s) não usados como imagem em nenhuma nota ficam de fora (PDFs, áudios etc.)`);

  return { pages: parentsFirst(pages), images, drawings, notes: notes.length, warnings };
}

/** O servidor exige que o pai exista antes do filho. */
function parentsFirst(pages: ImportPage[]) {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out: ImportPage[] = [];
  const done = new Set<string>();
  const visit = (p: ImportPage) => {
    if (done.has(p.id)) return;
    done.add(p.id);
    if (p.parentId) visit(byId.get(p.parentId)!);
    out.push(p);
  };
  pages.forEach(visit);
  return out;
}

/** Markdown comum (escrito pelo Claude, por exemplo) para o documento do editor. */
export function markdownToDoc(source: string, pages: { id: string; title: string }[] = []) {
  // [[Título]] (ou [[id]]) vira link para a página do caderno com esse título
  const byTitle = new Map<string, VaultFile>();
  const pageIds = new Map<VaultFile, { id: string; title: string }>();
  for (const p of pages) {
    const file: VaultFile = { path: p.id, modified: 0, text: async () => '', bytes: async () => new Uint8Array() };
    pageIds.set(file, { id: p.id, title: p.title });
    byTitle.set(p.id, file);
    // o primeiro com o mesmo título fica (a lista vem da mais recente)
    if (p.title.trim() && !byTitle.has(key(p.title.trim()))) byTitle.set(key(p.title.trim()), file);
  }
  const find = (target: string) => byTitle.get(key(target.trim()));
  const ctx: Context = { from: '', find, pageIds, hoisted: [], tags: new Set(), warn: () => {} };
  const nodes = convert(source, ctx).flatMap((s) => (s.kind === 'text' ? s.nodes : []));
  return { type: 'doc', content: nodes.length ? nodes : [{ type: 'paragraph' }] };
}
