import { CaretDown, CaretRight, Plus, Trash, TreeStructure } from '@phosphor-icons/react';
import { useTopics } from '../api/queries';
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import type { PageMeta } from '../api/types';
import { useNewPage } from '../lib/actions';
import { untitled } from '../lib/format';
import { ancestors, buildTree, type TreeNode } from '../lib/tree';
import { AreaBadge } from './common';
import { DeletePageDialog } from './DeletePage';

const KEY = 'caderno.tree';
// áreas começam abertas: no conjunto guardado fica quem o usuário fechou
const closedKey = (topicId: string) => `area-closed:${topicId}`;

function load(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}

export function PageTree({ pages }: { pages: PageMeta[] }) {
  const [open, setOpen] = useState(load);
  const current = useLocation().pathname.match(/^\/p\/(.+)$/)?.[1];
  const newPage = useNewPage();
  const [deleting, setDeleting] = useState<PageMeta | null>(null);

  function save(next: Set<string>) {
    setOpen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]));
    } catch {
      /* preferência opcional */
    }
  }

  const topics = useTopics().data ?? [];

  // abre o caminho até a página atual, e a área dela
  const here = pages.find((p) => p.id === current);
  const chain = ancestors(pages, here?.parentId ?? null);
  const area = (chain[0] ?? here)?.topicId;
  const path = chain.map((p) => p.id).join(',');
  useEffect(() => {
    const missing = path.split(',').filter((id) => id && !open.has(id));
    const closed = area && open.has(closedKey(area));
    if (!missing.length && !closed) return;
    const next = new Set([...open, ...missing]);
    if (area) next.delete(closedKey(area));
    save(next);
  }, [path, area]);

  const row = ({ page, children }: TreeNode, depth: number) => {
    const expanded = open.has(page.id);
    return (
      <div key={page.id}>
        <div className="tree-row" style={{ paddingLeft: depth * 12 }}>
          {children.length ? (
            <button
              className="tree-caret"
              aria-label={expanded ? 'Recolher' : 'Expandir'}
              aria-expanded={expanded}
              onClick={() => {
                const next = new Set(open);
                if (!next.delete(page.id)) next.add(page.id);
                save(next);
              }}
            >
              {expanded ? <CaretDown /> : <CaretRight />}
            </button>
          ) : (
            <span className="tree-caret" />
          )}
          <NavLink to={`/p/${page.id}`}>
            {page.icon && <b className="emoji">{page.icon}</b>}
            <span>{untitled(page.title)}</span>
          </NavLink>
          <button
            className="tree-add"
            title="Nova subpágina"
            onClick={() => {
              save(new Set([...open, page.id]));
              void newPage({ parentId: page.id, topicId: page.topicId, sourceId: page.sourceId });
            }}
          >
            <Plus />
          </button>
          <button className="tree-add" title="Excluir página" onClick={() => setDeleting(page)}>
            <Trash />
          </button>
        </div>
        {expanded && children.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  if (!pages.length) return null;
  // as páginas da raiz se agrupam pela área; as subpáginas seguem a mãe
  const roots = buildTree(pages);
  const groups = topics
    .filter((t) => !t.archived || roots.some((n) => n.page.topicId === t.id))
    .map((t) => ({ topic: t, nodes: roots.filter((n) => n.page.topicId === t.id) }))
    .filter((g) => g.nodes.length);
  const known = new Set(groups.map((g) => g.topic.id));
  const loose = roots.filter((n) => !n.page.topicId || !known.has(n.page.topicId));
  const count = (n: TreeNode): number => 1 + n.children.reduce((a, c) => a + count(c), 0);

  return (
    <details className="page-tree" open>
      <summary>
        <TreeStructure /> Páginas por área
      </summary>
      {groups.map(({ topic, nodes }) => {
        const expanded = !open.has(closedKey(topic.id));
        return (
          <div key={topic.id} className="tree-area">
            <button
              className="tree-area-head"
              aria-expanded={expanded}
              title={expanded ? 'Recolher área' : 'Expandir área'}
              onClick={() => {
                const next = new Set(open);
                if (!next.delete(closedKey(topic.id))) next.add(closedKey(topic.id));
                save(next);
              }}
            >
              <AreaBadge topic={topic} />
              <span>{topic.name}</span>
              <small>{nodes.reduce((a, n) => a + count(n), 0)}</small>
              {expanded ? <CaretDown /> : <CaretRight />}
            </button>
            {expanded && nodes.map((n) => row(n, 0))}
          </div>
        );
      })}
      {loose.length > 0 && (
        <div className="tree-area">
          {groups.length > 0 && <h5 className="tree-loose">Sem área</h5>}
          {loose.map((n) => row(n, 0))}
        </div>
      )}
      {deleting && <DeletePageDialog page={deleting} onClose={() => setDeleting(null)} />}
    </details>
  );
}
