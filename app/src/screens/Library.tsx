import { ArrowDown, ArrowUp, FileText, FloppyDisk, Kanban, Plus, Rows, Trash, X } from '@phosphor-icons/react';
import { Fragment, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { usePages, useSources, useTopics, useViews } from '../api/queries';
import type { GroupBy, PageMeta, SortKey, Status, ViewConfig } from '../api/types';
import { mutate, useNewPage } from '../lib/actions';
import { ago, pageLabel, STATUS, STATUS_ORDER, untitled } from '../lib/format';
import { DeletePageDialog } from '../ui/DeletePage';
import { Empty, Header, SourceSelect, StatusSelect, TopicDot, TopicSelect } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';

const DEFAULT: ViewConfig = { mode: 'table', groupBy: 'none', sort: 'updatedAt', desc: true, text: '', topicId: '', sourceId: '', status: '', tag: '' };

function load(): ViewConfig {
  try {
    return { ...DEFAULT, ...JSON.parse(localStorage.getItem('caderno.view') ?? '{}') };
  } catch {
    return DEFAULT;
  }
}

function compare(a: PageMeta, b: PageMeta, key: SortKey) {
  if (key === 'title') return untitled(a.title).localeCompare(untitled(b.title), 'pt-BR', { numeric: true });
  if (key === 'status') return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
  return a[key] - b[key];
}

export function Library() {
  const { data: pages } = usePages();
  const { data: topics = [] } = useTopics();
  const { data: sources = [] } = useSources();
  const { data: views = [] } = useViews();
  const [params] = useSearchParams();
  const [cfg, setCfg] = useState<ViewConfig>(() => {
    const topicId = params.get('area');
    const sourceId = params.get('fonte');
    return topicId || sourceId ? { ...DEFAULT, topicId: topicId ?? '', sourceId: sourceId ?? '' } : load();
  });
  const [naming, setNaming] = useState(false);
  const newPage = useNewPage();

  function set(patch: Partial<ViewConfig>) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    try {
      localStorage.setItem('caderno.view', JSON.stringify(next));
    } catch {
      /* preferência opcional */
    }
  }

  const tags = useMemo(() => [...new Set(pages?.flatMap((p) => p.tags))].sort(), [pages]);
  const rows = useMemo(() => {
    const text = cfg.text.toLowerCase();
    return (pages ?? [])
      .filter(
        (p) =>
          (!text || untitled(p.title).toLowerCase().includes(text)) &&
          (!cfg.topicId || p.topicId === cfg.topicId) &&
          (!cfg.sourceId || p.sourceId === cfg.sourceId) &&
          (!cfg.status || p.status === cfg.status) &&
          (!cfg.tag || p.tags.includes(cfg.tag)),
      )
      .sort((a, b) => compare(a, b, cfg.sort) * (cfg.desc ? -1 : 1));
  }, [pages, cfg]);

  const groups = useMemo(() => {
    if (cfg.groupBy === 'none') return [{ key: '', label: '', rows }];
    const defs: [string, string][] =
      cfg.groupBy === 'status'
        ? STATUS_ORDER.map((s) => [s, STATUS[s]])
        : cfg.groupBy === 'topic'
          ? [...topics.map((t) => [t.id, t.icon ? `${t.icon} ${t.name}` : t.name] as [string, string]), ['', 'Sem área']]
          : [...sources.map((s) => [s.id, s.title] as [string, string]), ['', 'Sem fonte']];
    const of = (p: PageMeta) => (cfg.groupBy === 'status' ? p.status : ((cfg.groupBy === 'topic' ? p.topicId : p.sourceId) ?? ''));
    return defs.map(([key, label]) => ({ key, label, rows: rows.filter((p) => of(p) === key) })).filter((g) => g.rows.length);
  }, [rows, cfg.groupBy, topics, sources]);

  const column = (key: SortKey, label: string, cls = '') => (
    <th className={cls}>
      <button onClick={() => set(cfg.sort === key ? { desc: !cfg.desc } : { sort: key, desc: key !== 'title' && key !== 'status' })}>
        {label}
        {cfg.sort === key && (cfg.desc ? <ArrowDown /> : <ArrowUp />)}
      </button>
    </th>
  );
  const filtered = cfg.text || cfg.topicId || cfg.sourceId || cfg.status || cfg.tag;
  const defaults = { topicId: cfg.topicId || null, sourceId: cfg.sourceId || null };

  return (
    <>
      <Header title="Páginas" icon={<FileText weight="duotone" />}>
        <div className="segmented">
          <button className={cfg.mode === 'table' ? 'on' : ''} onClick={() => set({ mode: 'table' })}>
            <Rows /> Tabela
          </button>
          <button className={cfg.mode === 'board' ? 'on' : ''} onClick={() => set({ mode: 'board' })}>
            <Kanban /> Quadro
          </button>
        </div>
        <button className="btn primary" onClick={() => newPage(defaults)}>
          <Plus /> Nova página
        </button>
      </Header>

      <div className="views">
        <button className="chip" onClick={() => set(DEFAULT)}>
          Tudo
        </button>
        {views.map((v) => (
          <span key={v.id} className="chip">
            <button onClick={() => set({ ...DEFAULT, ...v.config })}>{v.name}</button>
            <ConfirmButton className="chip-x" title="Excluir visão" onConfirm={() => void mutate(api.del(`/views/${v.id}`), 'views')}>
              <X />
            </ConfirmButton>
          </span>
        ))}
        <button className="chip ghost" onClick={() => setNaming(true)}>
          <FloppyDisk /> Salvar visão
        </button>
      </div>

      <div className="filters">
        <input placeholder="Filtrar pelo título" value={cfg.text} onChange={(e) => set({ text: e.target.value })} />
        <TopicSelect empty="Todas as áreas" value={cfg.topicId} onChange={(v) => set({ topicId: v ?? '' })} />
        <SourceSelect empty="Todas as fontes" value={cfg.sourceId} onChange={(v) => set({ sourceId: v ?? '' })} />
        {cfg.mode === 'table' && (
          <select value={cfg.status} onChange={(e) => set({ status: e.target.value as Status | '' })}>
            <option value="">Qualquer status</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS[s]}
              </option>
            ))}
          </select>
        )}
        <select value={cfg.tag} onChange={(e) => set({ tag: e.target.value })}>
          <option value="">Todas as tags</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {cfg.mode === 'table' && (
          <select value={cfg.groupBy} onChange={(e) => set({ groupBy: e.target.value as GroupBy })}>
            <option value="none">Sem agrupamento</option>
            <option value="status">Agrupar por status</option>
            <option value="topic">Agrupar por área</option>
            <option value="source">Agrupar por fonte</option>
          </select>
        )}
        {filtered && (
          <button className="btn ghost small" onClick={() => set({ text: '', topicId: '', sourceId: '', status: '', tag: '' })}>
            Limpar
          </button>
        )}
        <span className="spacer" />
        <span className="muted small">
          {rows.length} de {pages?.length ?? 0}
        </span>
      </div>

      {cfg.mode === 'board' ? (
        <Board rows={rows} onNew={(status) => newPage({ ...defaults, status })} />
      ) : (
        <div className="scroll">
          {pages && rows.length === 0 ? (
            <Empty>{pages.length ? 'Nenhuma página com esses filtros.' : 'Nenhuma página ainda. Crie a primeira com Alt+N.'}</Empty>
          ) : (
            <Table groups={groups} column={column} />
          )}
        </div>
      )}

      {naming && <SaveView config={cfg} onClose={() => setNaming(false)} />}
    </>
  );
}

function Table({ groups, column }: { groups: { key: string; label: string; rows: PageMeta[] }[]; column: (k: SortKey, l: string, c?: string) => React.ReactNode }) {
  const navigate = useNavigate();
  const sources = useSources().data ?? [];
  const [deleting, setDeleting] = useState<PageMeta | null>(null);
  return (
    <>
    {deleting && <DeletePageDialog page={deleting} onClose={() => setDeleting(null)} />}
    <table className="table pages-table">
      <thead>
        <tr>
          {column('title', 'Título')}
          <th>Área</th>
          {column('status', 'Status')}
          <th className="opt">Fonte</th>
          <th className="opt">Tags</th>
          {column('cardCount', 'Cartões', 'num opt')}
          {column('updatedAt', 'Atualizada', 'num')}
          <th />
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <Fragment key={g.key}>
            {g.label && (
              <tr className="group">
                <td colSpan={8}>
                  {g.label} <span>{g.rows.length}</span>
                </td>
              </tr>
            )}
            {g.rows.map((p) => (
              <tr key={p.id} onClick={() => navigate(`/p/${p.id}`)}>
                <td className="title-cell">
                  <a href={`/p/${p.id}`} onClick={(e) => e.preventDefault()}>
                    {pageLabel(p)}
                  </a>
                </td>
                <td>
                  <TopicDot id={p.topicId} />
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <StatusSelect value={p.status} onChange={(status) => void mutate(api.patch(`/pages/${p.id}/status`, { status }), 'pages')} />
                </td>
                <td className="opt muted">{sources.find((s) => s.id === p.sourceId)?.title ?? '—'}</td>
                <td className="opt muted">{p.tags.map((t) => `#${t}`).join(' ')}</td>
                <td className="num opt">{p.cardCount || ''}</td>
                <td className="num muted">{ago(p.updatedAt)}</td>
                <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="btn ghost icon small" title="Excluir página" onClick={() => setDeleting(p)}>
                    <Trash />
                  </button>
                </td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
    </>
  );
}

function Board({ rows, onNew }: { rows: PageMeta[]; onNew: (s: Status) => void }) {
  const navigate = useNavigate();
  const [over, setOver] = useState<Status | null>(null);
  return (
    <div className="board">
      {STATUS_ORDER.map((status) => {
        const list = rows.filter((p) => p.status === status);
        return (
          <section
            key={status}
            className={over === status ? 'over' : ''}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = e.dataTransfer.getData('text/plain');
              if (rows.some((p) => p.id === id && p.status !== status)) void mutate(api.patch(`/pages/${id}/status`, { status }), 'pages');
            }}
          >
            <h3>
              <i className={`status-mark status-${status}`} />
              {STATUS[status]} <span>{list.length}</span>
              <button title="Nova página aqui" onClick={() => onNew(status)}>
                <Plus />
              </button>
            </h3>
            <div className="board-list">
              {list.map((p) => (
                <article key={p.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)} onClick={() => navigate(`/p/${p.id}`)}>
                  <strong>{pageLabel(p)}</strong>
                  <footer>
                    <TopicDot id={p.topicId} />
                    <span>{ago(p.updatedAt)}</span>
                  </footer>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function SaveView({ config, onClose }: { config: ViewConfig; onClose: () => void }) {
  const [name, setName] = useState('');
  return (
    <FormDialog title="Salvar visão" submit="Salvar" onClose={onClose} onSubmit={() => api.post('/views', { name: name.trim(), config }).then(() => mutate(Promise.resolve(), 'views'))}>
      <Field label="Nome">
        <input value={name} autoFocus required placeholder="Ex.: Revisar de Go" onChange={(e) => setName(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
