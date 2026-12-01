import { ArrowRight, FilePlus, FileText, Layout, Lightning } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { usePages, useTemplates } from '../api/queries';
import type { SearchHit } from '../api/types';
import { useNewPage } from '../lib/actions';
import { untitled } from '../lib/format';
import { instantiate } from '../lib/templates';
import { Dialog } from './Dialog';

/** O servidor marca o trecho encontrado com \x02 e \x03. */
function Snippet({ text }: { text: string }) {
  return (
    <small>
      {text.split('\x02').map((part, i) => {
        if (i === 0) return part;
        const [hit, rest] = part.split('\x03');
        return (
          <span key={i}>
            <mark>{hit}</mark>
            {rest}
          </span>
        );
      })}
    </small>
  );
}

const NAV: [string, string][] = [['Ir para Hoje', '/'], ['Ir para Agenda', '/agenda'], ['Ir para Tarefas', '/tarefas'], ['Ir para Revisar', '/revisar'], ['Ir para Páginas', '/paginas'], ['Ir para Fontes', '/fontes'], ['Ir para Áreas', '/areas'], ['Ir para Cartões', '/cartoes'], ['Ir para o Cofre', '/cofre']];

export function Palette({ onClose, onCapture }: { onClose: () => void; onCapture: () => void }) {
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const newPage = useNewPage();
  const { data: pages = [] } = usePages();
  const { data: templates = [] } = useTemplates();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 120);
    return () => clearTimeout(t);
  }, [text]);
  const search = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api.get<SearchHit[]>(`/search?q=${encodeURIComponent(debounced)}`),
    enabled: !!debounced,
    placeholderData: (prev) => prev,
    staleTime: 0,
  });

  const go = (path: string) => () => navigate(path);
  const mark = (id: string) => {
    const icon = pages.find((p) => p.id === id)?.icon;
    return icon ? <b className="emoji">{icon}</b> : <FileText />;
  };
  const found = debounced
    ? (search.data ?? []).map((h) => ({ key: h.id, icon: mark(h.id), label: untitled(h.title), snippet: h.snippet, run: go(`/p/${h.id}`) }))
    : pages.slice(0, 7).map((p) => ({ key: p.id, icon: mark(p.id), label: untitled(p.title), snippet: '', run: go(`/p/${p.id}`) }));
  const q = text.trim().toLowerCase();
  const items = [
    ...found,
    ...(q ? [{ key: 'create', icon: <FilePlus />, label: `Criar página “${text.trim()}”`, snippet: '', run: () => void newPage({ title: text.trim() }) }] : []),
    ...templates
      .map((t) => ({ key: `modelo-${t.id}`, icon: <Layout />, label: `Nova página do modelo “${t.name}”`, snippet: '', run: () => void newPage({ width: t.width, blocks: instantiate(t.blocks) }) }))
      .filter((i) => q && i.label.toLowerCase().includes(q)),
    ...(!q || 'nova tarefa anotar'.includes(q) ? [{ key: 'tarefa', icon: <Lightning />, label: 'Nova tarefa (Alt+C)', snippet: '', run: onCapture }] : []),
    ...NAV.filter(([label]) => label.toLowerCase().includes(q)).map(([label, path]) => ({ key: path, icon: <ArrowRight />, label, snippet: '', run: go(path) })),
  ];
  const index = Math.min(active, items.length - 1);

  function run(i: number) {
    onClose();
    items[i]?.run();
  }

  useEffect(() => {
    document.querySelector('.palette [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  return (
    <Dialog onClose={onClose} className="palette">
      <input
        autoFocus
        placeholder="Buscar em tudo, inclusive dentro dos desenhos"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((index + 1) % items.length);
          else if (e.key === 'ArrowUp') setActive((index + items.length - 1) % items.length);
          else if (e.key === 'Enter') run(index);
          else return;
          e.preventDefault();
        }}
      />
      <div className="palette-list" role="listbox">
        {items.map((item, i) => (
          <button key={item.key} role="option" aria-selected={i === index} onMouseMove={() => setActive(i)} onClick={() => run(i)}>
            <span className="palette-label">
              {item.icon}
              {item.label}
            </span>
            {item.snippet && <Snippet text={item.snippet} />}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
