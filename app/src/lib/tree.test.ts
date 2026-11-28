import { describe, expect, it } from 'vitest';
import type { Block, PageMeta } from '../api/types';
import { isBlank, skeleton } from './templates';
import { ancestors, buildTree, possibleParents } from './tree';

const p = (id: string, parentId: string | null = null) => ({ id, parentId, title: id }) as PageMeta;

describe('subpáginas', () => {
  const pages = [p('c', 'b'), p('a'), p('b', 'a'), p('orfa', 'sumiu')];
  it('monta a árvore e leva órfãs para a raiz', () => {
    const tree = buildTree(pages);
    expect(tree.map((n) => n.page.id)).toEqual(['a', 'orfa']);
    expect(tree[0]!.children[0]!.children[0]!.page.id).toBe('c');
  });
  it('lista os ancestrais sem entrar em ciclo', () => {
    expect(ancestors(pages, 'b').map((a) => a.id)).toEqual(['a', 'b']);
    expect(ancestors([p('x', 'y'), p('y', 'x')], 'x')).toHaveLength(2);
  });
  it('não oferece a própria página nem descendentes como pai', () => {
    expect(possibleParents(pages, 'b').map((a) => a.id)).toEqual(['a', 'orfa']);
  });
});

describe('modelos', () => {
  const text = (content: unknown[]): Block => ({ id: 't', type: 'text', x: 0, y: 0, w: 12, h: 9, data: { doc: { type: 'doc', content } } });
  const heading = { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Dúvidas' }] };
  const body = { type: 'paragraph', content: [{ type: 'text', text: 'segredo' }] };
  it('estrutura mantém layout e títulos, sem o conteúdo', () => {
    const out = skeleton([text([heading, body]), { id: 'i', type: 'image', x: 12, y: 0, w: 12, h: 20, data: { assetId: 'z', caption: 'c' } }]);
    expect(JSON.stringify(out)).toContain('Dúvidas');
    expect(JSON.stringify(out)).not.toMatch(/segredo|assetId/);
    expect(out[1]).toMatchObject({ type: 'text', x: 12, w: 12, h: 20 });
  });
  it('reconhece página em branco', () => {
    expect(isBlank([text([{ type: 'paragraph' }])])).toBe(true);
    expect(isBlank([text([body])])).toBe(false);
  });
});
