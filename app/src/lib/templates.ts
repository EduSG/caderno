import type { Block } from '../api/types';

/** Cópia dos blocos de um modelo, com ids novos. */
export const instantiate = (blocks: Block[]): Block[] => blocks.map((b) => ({ ...structuredClone(b), id: crypto.randomUUID() }));

/**
 * Só a estrutura: posições e tamanhos ficam, o conteúdo sai. Os títulos dos
 * textos são mantidos como roteiro; imagens viram um bloco de texto vazio.
 */
export function skeleton(blocks: Block[]): Block[] {
  return blocks.map((b) => {
    const data: Block['data'] = b.data.minH ? { minH: b.data.minH } : {};
    if (b.type === 'text') {
      const headings = (b.data.doc?.content ?? []).filter((n: any) => n.type === 'heading');
      if (headings.length) data.doc = { type: 'doc', content: [...structuredClone(headings), { type: 'paragraph' }] };
    }
    return { ...b, type: b.type === 'image' ? 'text' : b.type, data };
  });
}

const hasContent = (node: any): boolean => !!node && (node.type === 'text' || node.type === 'wikilink' || node.type === 'horizontalRule' || !!node.content?.some(hasContent));

/** Página em que ainda não se escreveu nem desenhou nada. */
export const isBlank = (blocks: Block[]) =>
  blocks.every((b) => (b.type === 'text' ? !hasContent(b.data.doc) : b.type === 'drawing' ? !b.data.elements?.length : false));
