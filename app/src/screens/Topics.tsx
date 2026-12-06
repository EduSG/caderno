import { CirclesFour, PencilSimple, Play, Plus, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, usePages, useSessions, useTopics } from '../api/queries';
import type { Topic } from '../api/types';
import { startTimer, useNow } from '../lib/actions';
import { ago, hours, STATUS, STATUS_ORDER, TOPIC_COLORS } from '../lib/format';
import { duration, weekStart } from '../lib/stats';
import { AreaBadge, Empty, Header } from '../ui/common';
import { IconGrid } from '../ui/Icons';
import { toast } from '../ui/toast';
import { Dialog, Field, FormDialog } from '../ui/Dialog';

export function Topics() {
  const now = useNow(60_000);
  const { data: topics } = useTopics();
  const { data: pages = [] } = usePages();
  const { data: sessions = [] } = useSessions();
  const [editing, setEditing] = useState<Topic | null>(null);
  const [deleting, setDeleting] = useState<Topic | null>(null);
  const monday = weekStart(now);
  const sum = (list: typeof sessions) => list.reduce((t, s) => t + duration(s, now), 0);

  return (
    <>
      <Header title="Áreas de estudo" icon={<CirclesFour weight="duotone" />}>
        <button
          className="btn primary"
          onClick={() => setEditing({ id: '', name: '', color: TOPIC_COLORS[(topics?.length ?? 0) % TOPIC_COLORS.length]!, icon: '', weeklyGoalMinutes: 0, archived: false })}
        >
          <Plus /> Nova área
        </button>
      </Header>
      <div className="scroll">
        {topics?.length === 0 && <Empty icon={<CirclesFour weight="duotone" />}>Áreas são os grandes assuntos: Go, inglês, redes. Cada uma pode ter uma meta semanal.</Empty>}
        {!!topics?.length && (
          <table className="table">
            <thead>
              <tr>
                <th>Área</th>
                <th>Páginas por status</th>
                <th className="num">Semana</th>
                <th className="num opt">Último ano</th>
                <th className="num opt">Último estudo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...topics].sort((a, b) => Number(a.archived) - Number(b.archived)).map((t) => {
                const mine = sessions.filter((s) => s.topicId === t.id);
                const own = pages.filter((p) => p.topicId === t.id);
                return (
                  <tr key={t.id} className={t.archived ? 'archived' : ''}>
                    <td className="title-cell">
                      <Link to={`/paginas?area=${t.id}`} className="topic">
                        <AreaBadge topic={t} />
                        {t.name}
                      </Link>
                    </td>
                    <td>
                      <div className="stack-bar" title={STATUS_ORDER.map((s) => `${STATUS[s]}: ${own.filter((p) => p.status === s).length}`).join('\n')}>
                        {STATUS_ORDER.map((s) => {
                          const n = own.filter((p) => p.status === s).length;
                          return n ? <i key={s} className={`status-${s}`} style={{ flex: n }} /> : null;
                        })}
                      </div>
                      <span className="muted small">{own.length}</span>
                    </td>
                    <td className="num mono">
                      {hours(sum(mine.filter((s) => s.startedAt >= monday)))}
                      {t.weeklyGoalMinutes > 0 && <span className="muted"> / {hours(t.weeklyGoalMinutes * 60_000)}</span>}
                    </td>
                    <td className="num mono opt">{hours(sum(mine))}</td>
                    <td className="num muted opt">{mine[0] ? ago(mine[0].startedAt, now) : 'nunca'}</td>
                    <td className="col-actions">
                      <button className="btn ghost icon small" title="Cronometrar" onClick={() => startTimer({ topicId: t.id })}>
                        <Play />
                      </button>
                      <button className="btn ghost icon small" title="Editar" onClick={() => setEditing(t)}>
                        <PencilSimple />
                      </button>
                      <button className="btn ghost icon small" title="Excluir área" onClick={() => setDeleting(t)}>
                        <Trash />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {editing && (
        <TopicForm
          topic={editing}
          onClose={() => setEditing(null)}
          onDelete={() => {
            setDeleting(editing);
            setEditing(null);
          }}
        />
      )}
      {deleting && <DeleteTopicDialog topic={deleting} pages={pages.filter((p) => p.topicId === deleting.id).length} onClose={() => setDeleting(null)} />}
    </>
  );
}

function DeleteTopicDialog({ topic, pages, onClose }: { topic: Topic; pages: number; onClose: () => void }) {
  async function remove() {
    onClose();
    try {
      await api.del(`/topics/${topic.id}`);
    } catch (e) {
      toast((e as Error).message);
      return;
    }
    await refresh('topics', 'pages', 'sources', 'sessions', 'cards');
    toast('Área excluída.');
  }
  return (
    <Dialog title={`Excluir a área “${topic.name}”?`} onClose={onClose} className="delete-dialog">
      <p>
        {pages === 0 ? 'Nenhuma página usa esta área.' : pages === 1 ? '1 página fica sem área, mas não é excluída.' : `${pages} páginas ficam sem área, mas não são excluídas.`} Fontes e tempo
        de estudo também são mantidos. A área e a meta semanal não podem ser recuperadas.
      </p>
      <footer>
        <span className="spacer" />
        <button className="btn ghost" autoFocus onClick={onClose}>
          Cancelar
        </button>
        <button className="btn danger" onClick={() => void remove()}>
          Excluir área
        </button>
      </footer>
    </Dialog>
  );
}

function TopicForm({ topic, onClose, onDelete }: { topic: Topic; onClose: () => void; onDelete: () => void }) {
  const [t, setT] = useState(topic);
  const set = (patch: Partial<Topic>) => setT((cur) => ({ ...cur, ...patch }));
  return (
    <FormDialog
      title={t.id ? 'Editar área' : 'Nova área'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={async () => {
        await (t.id ? api.put(`/topics/${t.id}`, t) : api.post('/topics', t));
        await refresh('topics');
      }}
      danger={
        t.id && (
          <button type="button" className="btn ghost danger" onClick={onDelete}>
            Excluir
          </button>
        )
      }
    >
      <Field label="Nome">
        <input value={t.name} required autoFocus onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="field">
        <span>Ícone {t.icon || '(opcional)'}</span>
        <IconGrid value={t.icon} onChange={(icon) => set({ icon })} />
      </div>
      <Field label="Meta semanal em horas (0 = sem meta)">
        <input type="number" min={0} max={100} step={0.5} value={t.weeklyGoalMinutes / 60} onChange={(e) => set({ weeklyGoalMinutes: Math.round(Number(e.target.value) * 60) })} />
      </Field>
      <div className="swatches">
        {TOPIC_COLORS.map((c) => (
          <button type="button" key={c} aria-label={c} className={t.color === c ? 'on' : ''} style={{ background: c }} onClick={() => set({ color: c })} />
        ))}
      </div>
      {t.id && (
        <label className="check">
          <input type="checkbox" checked={t.archived} onChange={(e) => set({ archived: e.target.checked })} /> Arquivada
        </label>
      )}
    </FormDialog>
  );
}
