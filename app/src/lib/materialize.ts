// Blocos escritos pelo Claude chegam como Markdown e esqueleto do Excalidraw
// (ver server/document.go). Aqui viram conteúdo editável de verdade; a página
// salva o resultado como qualquer outra edição.
import { animText } from '../anim/types';
import { parseWire, wireText } from '../wire/types';
import type { Block } from '../api/types';

export const needsMaterialize = (blocks: Block[]) =>
  blocks.some((b) => typeof b.data.markdown === 'string' || Array.isArray(b.data.skeleton));

export async function materialize(blocks: Block[], pages: { id: string; title: string }[] = []): Promise<Map<string, Block['data']>> {
  const out = new Map<string, Block['data']>();
  const texts = blocks.filter((b) => typeof b.data.markdown === 'string');
  const drawings = blocks.filter((b) => Array.isArray(b.data.skeleton));
  if (texts.length) {
    const { markdownToDoc } = await import('./obsidian');
    for (const b of texts) {
      const { markdown, ...rest } = b.data;
      out.set(b.id, { ...rest, doc: markdownToDoc(markdown, pages) });
    }
  }
  if (drawings.length) {
    const lib = await import('../editor/excalidraw');
    for (const b of drawings) {
      const { skeleton, ...rest } = b.data;
      let elements: unknown[] = [];
      try {
        // mantém os ids do esqueleto: as setas se ligam às formas por eles
        elements = structuredClone(lib.convertToExcalidrawElements(skeleton, { regenerateIds: false }));
      } catch (e) {
        console.warn('desenho do Claude inválido', e);
      }
      out.set(b.id, { ...rest, elements, files: {} });
    }
  }
  return out;
}

/** Texto simples da página, para dar contexto ao Claude. */
export function pageText(blocks: Block[]): string {
  const parts: string[] = [];
  const walk = (n: any): string => (n?.type === 'text' ? n.text : n?.type === 'wikilink' ? n.attrs?.title ?? '' : (n?.content ?? []).map(walk).join(n?.type === 'doc' ? '\n' : ''));
  for (const b of [...blocks].sort((a, c) => a.y - c.y || a.x - c.x)) {
    if (b.type === 'text') parts.push(typeof b.data.markdown === 'string' ? b.data.markdown : walk(b.data.doc));
    if (b.type === 'drawing') {
      const labels = (b.data.elements ?? b.data.skeleton ?? []).map((e: any) => e.text || e.label?.text || '').filter(Boolean);
      if (labels.length) parts.push(`[desenho: ${labels.join(' · ')}]`);
    }
    if (b.type === 'anim' && b.data.anim) parts.push(`[animação: ${animText(b.data.anim)}]`);
    if (b.type === 'wire' && b.data.wire) {
      try {
        parts.push(`[wireframe: ${wireText(parseWire(b.data.wire))}]`);
      } catch {
        // wireframe estragado não entra no texto
      }
    }
  }
  return parts.join('\n\n').trim();
}
