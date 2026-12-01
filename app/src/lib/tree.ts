import type { PageMeta } from '../api/types';
import { untitled } from './format';

export interface TreeNode {
  page: PageMeta;
  children: TreeNode[];
}

const byTitle = (a: TreeNode, b: TreeNode) => untitled(a.page.title).localeCompare(untitled(b.page.title), 'pt-BR', { numeric: true });

/** Monta a árvore. Quem tem o pai excluído (ou na lixeira) aparece na raiz. */
export function buildTree(pages: PageMeta[]): TreeNode[] {
  const nodes = new Map(pages.map((p) => [p.id, { page: p, children: [] as TreeNode[] }]));
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.page.parentId ? nodes.get(node.page.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  for (const node of nodes.values()) node.children.sort(byTitle);
  return roots.sort(byTitle);
}

/** Do avô mais distante até o pai direto. */
export function ancestors(pages: PageMeta[], parentId: string | null): PageMeta[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out: PageMeta[] = [];
  const seen = new Set<string>();
  for (let id = parentId; id && !seen.has(id); ) {
    seen.add(id);
    const page = byId.get(id);
    if (!page) break;
    out.unshift(page);
    id = page.parentId;
  }
  return out;
}

/** Todas as páginas dentro de `id`, em qualquer nível. */
export function descendants(pages: PageMeta[], id: string): PageMeta[] {
  const seen = new Set([id]);
  const out: PageMeta[] = [];
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    for (const p of pages) {
      if (p.parentId !== queue[i] || seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
      queue.push(p.id);
    }
  }
  return out;
}

/** Onde `id` pode ser colocada: todas menos ela e as que estão dentro dela. */
export function possibleParents(pages: PageMeta[], id: string): PageMeta[] {
  return pages.filter((p) => p.id !== id && !ancestors(pages, p.parentId).some((a) => a.id === id));
}
