import { CaretDown, CaretRight, Plus, Trash, TreeStructure } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import type { PageMeta } from '../api/types';
import { useNewPage } from '../lib/actions';
import { untitled } from '../lib/format';
import { ancestors, buildTree, type TreeNode } from '../lib/tree';
import { DeletePageDialog } from './DeletePage';

const KEY = 'caderno.tree';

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

  // abre o caminho até a página atual
  const path = ancestors(pages, pages.find((p) => p.id === current)?.parentId ?? null)
    .map((p) => p.id)
    .join(',');
  useEffect(() => {
    const missing = path.split(',').filter((id) => id && !open.has(id));
    if (missing.length) save(new Set([...open, ...missing]));
  }, [path]);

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
  return (
    <>
      <h4>
        <TreeStructure /> Todas as páginas
      </h4>
      {buildTree(pages).map((n) => row(n, 0))}
      {deleting && <DeletePageDialog page={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}
