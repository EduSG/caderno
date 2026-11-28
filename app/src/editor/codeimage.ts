// Bloco de código dentro do Excalidraw: o código vira uma imagem com realce e o
// texto original vai junto no elemento (customData), para poder editar depois.
// É PNG, não SVG: no tema escuro o Excalidraw inverte as cores de imagens SVG.
import { common, createLowlight } from 'lowlight';

const lowlight = createLowlight(common);

export const LANGUAGES = ['plaintext', ...lowlight.listLanguages().filter((l) => l !== 'plaintext').sort()];
export const MAX_LINES = 200;
const MAX_COLUMNS = 160;

export interface CodeData {
  code: string;
  lang: string;
  /** largura da imagem em escala 1, para manter o zoom que a pessoa deu ao bloco */
  naturalWidth: number;
}

export interface Token {
  text: string;
  kind: string;
}

// mesmas cores do realce nos blocos de texto (styles/editor.css)
const COLORS: Record<string, string> = {
  comment: '#7c8085', quote: '#7c8085',
  keyword: '#d9a05b', 'selector-tag': '#d9a05b', literal: '#d9a05b',
  string: '#98b682', regexp: '#98b682', addition: '#98b682',
  number: '#cf8e80', symbol: '#cf8e80', bullet: '#cf8e80', deletion: '#d9746a',
  title: '#8fb0d3', section: '#8fb0d3', name: '#8fb0d3',
  type: '#7fbab5', built_in: '#7fbab5', attr: '#7fbab5', attribute: '#7fbab5',
};

/** Divide o código em linhas de trechos coloridos. */
export function tokenize(code: string, lang: string): Token[][] {
  const source = code.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  const tree = lowlight.registered(lang) ? lowlight.highlight(lang, source) : null;
  const lines: Token[][] = [[]];
  const push = (text: string, kind: string) =>
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, kind });
    });
  const walk = (node: any, kind: string) => {
    if (node.type === 'text') return push(node.value, kind);
    // "hljs-title function_" → "title"; sem classe conhecida, herda a do pai
    const own = String(node.properties?.className?.[0] ?? '').replace('hljs-', '');
    for (const child of node.children ?? []) walk(child, own in COLORS ? own : kind);
  };
  if (tree) walk(tree, '');
  else push(source, '');
  return lines;
}

/** Tira linhas vazias das pontas sem mexer na indentação. */
export const trimCode = (code: string) => code.replace(/^(\s*\n)+/, '').replace(/\s+$/, '');

const FONT = '"IBM Plex Mono", ui-monospace, monospace';
const SIZE = 14;
const LINE = 22;
const PAD = 16;
const HEAD = 26;
const SCALE = 3;

export async function renderCodeImage(code: string, lang: string) {
  await document.fonts.load(`400 ${SIZE}px ${FONT}`, code);
  const lines = tokenize(code, lang);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${SIZE}px ${FONT}`;
  const longest = Math.max(0, ...lines.map((l) => ctx.measureText(l.map((t) => t.text).join('')).width));
  const gutter = ctx.measureText(String(lines.length)).width + 14;
  const width = Math.ceil(Math.max(240, longest + gutter + PAD * 2));
  const height = HEAD + lines.length * LINE + PAD;
  // linhas enormes não podem estourar o limite de área do canvas
  const scale = Math.min(SCALE, Math.sqrt(16_000_000 / (width * height)));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, width - 1, height - 1, 6);
  ctx.fillStyle = '#090a0b';
  ctx.fill();
  ctx.strokeStyle = '#34383c';
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.font = `11px ${FONT}`;
  ctx.fillStyle = '#7c8085';
  ctx.fillText(lang === 'plaintext' ? 'texto' : lang, PAD, HEAD / 2 + 2);

  ctx.font = `${SIZE}px ${FONT}`;
  lines.forEach((tokens, i) => {
    const y = HEAD + i * LINE + LINE / 2;
    ctx.fillStyle = '#54585d';
    ctx.textAlign = 'right';
    ctx.fillText(String(i + 1), PAD + gutter - 14, y);
    ctx.textAlign = 'left';
    let x = PAD + gutter;
    for (const token of tokens) {
      ctx.fillStyle = COLORS[token.kind] ?? '#dedcd6';
      ctx.fillText(token.text, x, y);
      x += ctx.measureText(token.text).width;
    }
  });
  return { dataURL: canvas.toDataURL('image/png'), width, height };
}

export function codeProblem(code: string): string {
  const lines = trimCode(code).split('\n');
  if (!lines.join('').trim()) return 'Cole ou escreva algum código.';
  if (lines.length > MAX_LINES) return `Use no máximo ${MAX_LINES} linhas por bloco.`;
  if (lines.some((l) => l.length > MAX_COLUMNS)) return `Há uma linha com mais de ${MAX_COLUMNS} caracteres. Quebre a linha.`;
  return '';
}
