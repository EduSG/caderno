import { ArrowRight, Books, CardsThree, FilePlus, FileText, Kanban, Layout, Lightning, NotePencil } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useCards, usePages, useSources, useTasks, useTemplates, useTopics } from '../api/queries';
import type { SearchHit } from '../api/types';
import { useNewPage } from '../lib/actions';
import { untitled } from '../lib/format';
import { instantiate } from '../lib/templates';
import { Dialog } from './Dialog';
import type { CaptureKind } from './QuickCapture';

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

const NAV: [string, string][] = [['Ir para Hoje', '/'], ['Ir para Agenda', '/agenda'], ['Ir para Tarefas', '/tarefas'], ['Ir para Revisar', '/revisar'], ['Ir para Páginas', '/paginas'], ['Ir para Fontes', '/fontes'], ['Ir para Áreas', '/areas'], ['Ir para Cartões', '/revisar/cartoes'], ['Ir para o Cofre', '/cofre']];
const TYPES = { all: 'Todos os tipos', page: 'Páginas', task: 'Tarefas', source: 'Fontes', card: 'Cartões' };
type SearchType = keyof typeof TYPES;
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Palette({ onClose, onCapture }: { onClose: () => void; onCapture: (kind: CaptureKind) => void }) {
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  const [type, setType] = useState<SearchType>('all');
  const [topic, setTopic] = useState('');
  const navigate = useNavigate();
  const newPage = useNewPage();
  const { data: pages = [] } = usePages();
  const { data: templates = [] } = useTemplates();
  const { data: topics = [] } = useTopics();
  const tasks = useTasks();
  const sources = useSources();
  const cards = useCards();
  const includes = (kind: SearchType) => type === 'all' || type === kind;

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 120);
    return () => clearTimeout(t);
  }, [text]);
  const search = useQuery({
    queryKey: ['search', debounced, topic],
    queryFn: () => api.get<SearchHit[]>(`/search?${new URLSearchParams({ q: debounced, topic })}`),
    enabled: !!debounced && includes('page'),
    staleTime: 0,
  });

  const go = (path: string) => () => navigate(path);
  const mark = (id: string) => {
    const icon = pages.find((p) => p.id === id)?.icon;
    return icon ? <b className="emoji">{icon}</b> : <FileText />;
  };
  const q = normalize(text.trim());
  const matches = (...values: string[]) => normalize(values.join(' ')).includes(q);
  const inTopic = (id?: string | null) => !topic || id === topic;
  const pageTopics = new Map(pages.map((p) => [p.id, p.topicId]));
  const waitingForPages = includes('page') && !!q && (text.trim() !== debounced || search.isFetching);
  const pageItems = text.trim()
    ? (text.trim() === debounced ? search.data ?? [] : [])
    : pages.filter((p) => inTopic(p.topicId)).slice(0, 7).map((p) => ({ id: p.id, title: p.title, snippet: '' }));
  const details = (path: string, id: string) => go(`${path}?${new URLSearchParams({ item: id })}`);
  const showItems = !!q || type !== 'all' || !!topic;
  const collections = [
    { kind: 'task', query: tasks, label: 'tarefas' },
    { kind: 'source', query: sources, label: 'fontes' },
    { kind: 'card', query: cards, label: 'cartões' },
  ] as const;
  const pending = waitingForPages || collections.some(({ kind, query }) => includes(kind) && query.isPending);
  const errors: string[] = collections.filter(({ kind, query }) => includes(kind) && query.isError).map(({ label }) => label);
  if (includes('page') && q && search.isError) errors.unshift('páginas');

  const results = [
    ...(includes('page') ? pageItems.map((p) => ({ key: `page-${p.id}`, icon: mark(p.id), label: untitled(p.title), snippet: p.snippet, run: go(`/p/${p.id}`), kind: 'Página' })) : []),
    ...(showItems && includes('task') ? (tasks.data ?? []).filter((t) =>
      inTopic(pageTopics.get(t.pageId ?? '')) && matches(t.title, t.notes, t.waitingFor, ...t.checklist.map((i) => i.text)),
    ).slice(0, 12).map((t) => ({ key: `task-${t.id}`, icon: <Kanban />, label: t.title, snippet: t.notes, run: details('/tarefas', t.id), kind: 'Tarefa' })) : []),
    ...(showItems && includes('source') ? (sources.data ?? []).filter((s) =>
      inTopic(s.topicId) && matches(s.title, s.author, s.url),
    ).slice(0, 12).map((s) => ({ key: `source-${s.id}`, icon: <Books />, label: s.title, snippet: s.author, run: details('/fontes', s.id), kind: 'Fonte' })) : []),
    ...(showItems && includes('card') ? (cards.data ?? []).filter((c) =>
      inTopic(c.topicId) && matches(c.front, c.back, c.pageTitle ?? ''),
    ).slice(0, 12).map((c) => ({ key: `card-${c.id}`, icon: <CardsThree />, label: c.front || c.pageTitle || 'Cartão', snippet: c.back, run: details('/revisar/cartoes', c.id), kind: 'Cartão' })) : []),
  ];
  const commands = type === 'all' && !topic ? [
    ...(q && !waitingForPages ? [{ key: 'create', icon: <FilePlus />, label: `Criar página “${text.trim()}”`, snippet: '', run: () => void newPage({ title: text.trim() }) }] : []),
    ...templates
      .map((t) => ({ key: `modelo-${t.id}`, icon: <Layout />, label: `Nova página do modelo “${t.name}”`, snippet: '', run: () => void newPage({ width: t.width, blocks: instantiate(t.blocks) }) }))
      .filter((i) => q && matches(i.label)),
    ...(matches('nova tarefa anotar') ? [{ key: 'tarefa', icon: <Lightning />, label: 'Nova tarefa (Alt+C)', snippet: '', run: () => onCapture('task') }] : []),
    ...(matches('nota rápida') ? [{ key: 'nota', icon: <NotePencil />, label: 'Nota rápida', snippet: '', run: () => onCapture('note') }] : []),
    ...NAV.filter(([label]) => matches(label)).map(([label, path]) => ({ key: path, icon: <ArrowRight />, label, snippet: '', run: go(path) })),
  ].map((command) => ({ ...command, kind: '' })) : [];
  const items = [...results, ...commands];
  const index = Math.min(active, items.length - 1);

  function run(i: number) {
    if (!items[i]) return;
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
        aria-label="Buscar no Caderno"
        role="combobox"
        aria-expanded={true}
        aria-controls="palette-results"
        aria-activedescendant={index >= 0 ? `palette-option-${index}` : undefined}
        placeholder="Buscar páginas, tarefas, fontes e cartões"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!items.length) return;
          if (e.key === 'ArrowDown') setActive((index + 1) % items.length);
          else if (e.key === 'ArrowUp') setActive((index + items.length - 1) % items.length);
          else if (e.key === 'Enter') run(index);
          else return;
          e.preventDefault();
        }}
      />
      <div className="palette-filters">
        <select aria-label="Tipo de conteúdo" value={type} onChange={(e) => { setType(e.target.value as SearchType); setActive(0); }}>
          {Object.entries(TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="Área da busca" value={topic} onChange={(e) => { setTopic(e.target.value); setActive(0); }}>
          <option value="">Todas as áreas</option>
          {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {showItems && errors.length > 0 && <p className="palette-status" role="status">Falha ao buscar {errors.join(', ')}.</p>}
      {showItems && !results.length && (!errors.length || pending) && <p className="palette-status" role="status">{pending ? 'Buscando…' : 'Nenhum resultado.'}</p>}
      <div className="palette-list" id="palette-results" role="listbox" aria-label="Resultados da busca">
        {items.map((item, i) => (
          <button key={item.key} id={`palette-option-${i}`} role="option" aria-selected={i === index} onMouseMove={() => setActive(i)} onClick={() => run(i)}>
            <span className="palette-label">
              {item.icon}
              {item.label}
              {item.kind && <small className="palette-kind">{item.kind}</small>}
            </span>
            {item.snippet && <Snippet text={item.snippet} />}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
