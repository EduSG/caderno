import { CirclesFour, PencilSimple, Play, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, usePages, useSessions, useTopics } from '../api/queries';
import type { Topic } from '../api/types';
import { mutate, startTimer, useNow } from '../lib/actions';
import { ago, hours, STATUS, STATUS_ORDER, TOPIC_COLORS } from '../lib/format';
import { duration, weekStart } from '../lib/stats';
import { Empty, Header } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';

export function Topics() {
  const now = useNow(60_000);
  const { data: topics } = useTopics();
  const { data: pages = [] } = usePages();
  const { data: sessions = [] } = useSessions();
  const [editing, setEditing] = useState<Topic | null>(null);
  const monday = weekStart(now);
  const sum = (list: typeof sessions) => list.reduce((t, s) => t + duration(s, now), 0);

  return (
    <>
      <Header title="Áreas de estudo" icon={<CirclesFour weight="duotone" />}>
        <button
          className="btn primary"
          onClick={() => setEditing({ id: '', name: '', color: TOPIC_COLORS[(topics?.length ?? 0) % TOPIC_COLORS.length]!, weeklyGoalMinutes: 0, archived: false })}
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
                        <i style={{ background: t.color }} />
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {editing && <TopicForm topic={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function TopicForm({ topic, onClose }: { topic: Topic; onClose: () => void }) {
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
          <ConfirmButton className="btn ghost danger" onConfirm={() => void mutate(api.del(`/topics/${t.id}`), 'topics', 'pages', 'sources', 'sessions').then(onClose)}>
            Excluir
          </ConfirmButton>
        )
      }
    >
      <Field label="Nome">
        <input value={t.name} required autoFocus onChange={(e) => set({ name: e.target.value })} />
      </Field>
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
