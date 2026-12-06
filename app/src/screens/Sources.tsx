import { ArrowSquareOut, Books, Minus, NotePencil, PencilSimple, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, usePages, useSources } from '../api/queries';
import type { Source, SourceKind, SourceStatus } from '../api/types';
import { mutate, useNewPage } from '../lib/actions';
import { KIND, SOURCE_STATUS } from '../lib/format';
import { useSelectedItem } from '../lib/selected';
import { Empty, Header, Progress, TopicDot, TopicSelect } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';
import { bumpSource } from './Today';

const blank: Source = { id: '', kind: 'curso', title: '', author: '', url: '', unit: 'aulas', total: 0, current: 0, status: 'andamento', topicId: null, updatedAt: 0 };
const UNIT: Record<SourceKind, string> = { curso: 'aulas', livro: 'páginas', video: 'minutos', artigo: 'seções', documentacao: 'seções', outro: 'itens' };
const safeURL = (u: string) => (/^https?:\/\//i.test(u) ? u : '');

export function Sources() {
  const { data: sources } = useSources();
  const { data: pages = [] } = usePages();
  const [editing, setEditing] = useState<Source | null>(null);
  const selected = useSelectedItem(sources);
  const open = editing ?? selected.item;
  const [kind, setKind] = useState('');
  const newPage = useNewPage();
  const shown = (sources ?? []).filter((s) => !kind || s.kind === kind);

  return (
    <>
      <Header title="Fontes" icon={<Books weight="duotone" />}>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Todos os tipos</option>
          {Object.entries(KIND).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className="btn primary" onClick={() => setEditing(blank)}>
          <Plus /> Nova fonte
        </button>
      </Header>
      <div className="scroll">
        {sources && shown.length === 0 && <Empty icon={<Books weight="duotone" />}>Cadastre cursos, livros, vídeos e artigos para acompanhar o progresso e ligar suas notas a eles.</Empty>}
        {(Object.keys(SOURCE_STATUS) as SourceStatus[]).map((status) => {
          const list = shown.filter((s) => s.status === status);
          if (!list.length) return null;
          return (
            <table key={status} className="table sources-table">
              <colgroup>
                {['', 'col-topic opt', 'col-progress', 'col-count', 'col-notes opt', 'col-actions'].map((c, i) => (
                  <col key={i} className={c || 'col-title'} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th colSpan={6}>
                    {SOURCE_STATUS[status]} <span>{list.length}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => {
                  const count = pages.filter((p) => p.sourceId === s.id).length;
                  return (
                    <tr key={s.id}>
                      <td className="title-cell">
                        <strong>{s.title}</strong>
                        <small>
                          {KIND[s.kind]}
                          {s.author && ` · ${s.author}`}
                        </small>
                      </td>
                      <td className="col-topic opt">
                        <TopicDot id={s.topicId} />
                      </td>
                      <td className="col-progress">
                        <Progress value={s.current} max={s.total} />
                      </td>
                      <td className="col-count mono">
                        {s.current}
                        {s.total ? ` / ${s.total}` : ''} {s.unit}
                      </td>
                      <td className="col-notes opt">{count > 0 && <Link to={`/paginas?fonte=${s.id}`}>{count === 1 ? '1 nota' : `${count} notas`}</Link>}</td>
                      <td className="col-actions">
                        <button className="btn ghost icon small" title="Menos 1" onClick={() => void bumpSource(s, -1)}>
                          <Minus />
                        </button>
                        <button className="btn ghost icon small" title="Mais 1" onClick={() => void bumpSource(s, 1)}>
                          <Plus />
                        </button>
                        <button className="btn ghost icon small" title="Nova nota desta fonte" onClick={() => newPage({ sourceId: s.id, topicId: s.topicId })}>
                          <NotePencil />
                        </button>
                        {safeURL(s.url) && (
                          <a className="btn ghost icon small" title="Abrir link" href={safeURL(s.url)} target="_blank" rel="noreferrer">
                            <ArrowSquareOut />
                          </a>
                        )}
                        <button className="btn ghost icon small" title="Editar" onClick={() => setEditing(s)}>
                          <PencilSimple />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        })}
      </div>
      {open && <SourceForm key={open.id || 'nova'} source={open} onClose={() => { setEditing(null); selected.clear(); }} />}
    </>
  );
}

function SourceForm({ source, onClose }: { source: Source; onClose: () => void }) {
  const [s, setS] = useState(source);
  const set = (patch: Partial<Source>) => setS((cur) => ({ ...cur, ...patch }));
  return (
    <FormDialog
      title={s.id ? 'Editar fonte' : 'Nova fonte'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={async () => {
        await (s.id ? api.put(`/sources/${s.id}`, s) : api.post('/sources', s));
        await refresh('sources');
      }}
      danger={
        s.id && (
          <ConfirmButton className="btn ghost danger" onConfirm={() => void mutate(api.del(`/sources/${s.id}`), 'sources', 'pages').then(onClose)}>
            Excluir
          </ConfirmButton>
        )
      }
    >
      <Field label="Título">
        <input value={s.title} required autoFocus onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="cols">
        <Field label="Tipo">
          <select value={s.kind} onChange={(e) => set({ kind: e.target.value as SourceKind, unit: UNIT[e.target.value as SourceKind] })}>
            {Object.entries(KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select value={s.status} onChange={(e) => set({ status: e.target.value as SourceStatus })}>
            {Object.entries(SOURCE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="cols three">
        <Field label="Feito">
          <input type="number" min={0} value={s.current} onChange={(e) => set({ current: Number(e.target.value) })} />
        </Field>
        <Field label="Total (0 = aberto)">
          <input type="number" min={0} value={s.total} onChange={(e) => set({ total: Number(e.target.value) })} />
        </Field>
        <Field label="Unidade">
          <input value={s.unit} onChange={(e) => set({ unit: e.target.value })} />
        </Field>
      </div>
      <div className="cols">
        <Field label="Autor ou plataforma">
          <input value={s.author} onChange={(e) => set({ author: e.target.value })} />
        </Field>
        <Field label="Área">
          <TopicSelect value={s.topicId} onChange={(topicId) => set({ topicId })} />
        </Field>
      </div>
      <Field label="Link">
        <input type="url" value={s.url} placeholder="https://" onChange={(e) => set({ url: e.target.value })} />
      </Field>
    </FormDialog>
  );
}
