import { Trash, Warning } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useEvents, useTasks } from '../api/queries';
import type { CalEvent, Repeat } from '../api/types';
import { addDays, atDay, hhmm, occurrences, overlapping, type Occurrence } from '../lib/calendar';
import { deleteOps, runOps, scopeOps, type Scope } from '../lib/planner';
import { dayKey } from '../lib/stats';
import { ConfirmButton, Dialog, Field, FormDialog } from '../ui/Dialog';
import { SpaceDot, SpaceSelect } from '../ui/planner';

const REPEAT: Record<Repeat, string> = { '': 'Não repete', daily: 'Todo dia', weekdays: 'Dias úteis', weekly: 'Toda semana', monthly: 'Todo mês' };
const SCOPE: Record<Scope, string> = { only: 'Só esta', following: 'Esta e as próximas', all: 'Todas' };

const timeOf = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const withTime = (day: string, time: string) => {
  const [h, m] = time.split(':').map(Number);
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y!, mo! - 1, d!, h, m).getTime();
};

export function ScopeChoice({ value, onChange }: { value: Scope; onChange: (s: Scope) => void }) {
  return (
    <div className="segmented scope">
      {(Object.keys(SCOPE) as Scope[]).map((s) => (
        <button type="button" key={s} className={value === s ? 'on' : ''} onClick={() => onChange(s)}>
          {SCOPE[s]}
        </button>
      ))}
    </div>
  );
}

/** Pergunta o alcance depois de arrastar uma ocorrência de série. */
export function ScopeDialog({ onPick, onClose }: { onPick: (s: Scope) => void; onClose: () => void }) {
  return (
    <Dialog title="Este compromisso se repete" onClose={onClose}>
      <p className="muted">Aplicar a mudança a:</p>
      <div className="scope-buttons">
        {(Object.keys(SCOPE) as Scope[]).map((s) => (
          <button key={s} className={`btn ${s === 'only' ? 'primary' : ''}`} onClick={() => onPick(s)}>
            {SCOPE[s]}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/**
 * `initial` é o rascunho com os horários desta ocorrência; `occ` vem quando se
 * edita algo que já existe.
 */
export function EventDialog({ initial, occ, onClose }: { initial: CalEvent; occ?: Occurrence; onClose: () => void }) {
  const [e, setE] = useState(initial);
  const [scope, setScope] = useState<Scope>('only');
  const { data: events = [] } = useEvents();
  const task = useTasks().data?.find((t) => t.id === e.taskId);
  const series = occ?.event;
  const set = (patch: Partial<CalEvent>) => setE((cur) => ({ ...cur, ...patch }));
  const day = e.allDay ? e.startDate : dayKey(e.startAt);

  const clashes = useMemo(() => {
    if (e.allDay) return [];
    return overlapping(occurrences(events, day, day), e.startAt, e.endAt, series?.id);
  }, [events, day, e.allDay, e.startAt, e.endAt, series?.id]);

  function setDay(next: string) {
    if (!next) return;
    if (e.allDay) set({ startDate: next, endDate: addDays(next, Math.max(0, Math.round((new Date(e.endDate).getTime() - new Date(e.startDate).getTime()) / 86_400_000))) });
    else set({ startAt: atDay(e.startAt, next), endAt: atDay(e.startAt, next) + (e.endAt - e.startAt) });
  }
  function setTimes(start: string, end: string) {
    const s = withTime(day, start);
    let en = withTime(day, end);
    if (en <= s) en = s + 30 * 60_000;
    set({ startAt: s, endAt: en });
  }
  function toggleAllDay(on: boolean) {
    if (on) set({ allDay: true, startDate: day, endDate: day });
    else {
      const start = withTime(day, '09:00');
      set({ allDay: false, startAt: start, endAt: start + 3_600_000 });
    }
  }

  return (
    <FormDialog
      className="event-dialog"
      title={series ? 'Compromisso' : e.taskId ? 'Reservar horário' : 'Novo compromisso'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={() => runOps(series && occ ? scopeOps(series, occ, { ...e, id: series.id }, series.repeat ? scope : 'all') : [{ method: 'POST', event: e }])}
      danger={
        series && (
          <ConfirmButton className="btn ghost danger icon" title={series.repeat ? `Excluir (${SCOPE[scope].toLowerCase()})` : 'Excluir'} onConfirm={() => void runOps(deleteOps(series, occ ?? null, scope)).then(onClose)}>
            <Trash />
          </ConfirmButton>
        )
      }
    >
      <input className="task-title" required autoFocus placeholder="Título" value={e.title} onChange={(ev) => set({ title: ev.target.value })} />
      {series?.repeat && (
        <Field label="Alterar">
          <ScopeChoice value={scope} onChange={setScope} />
        </Field>
      )}
      <div className="cols">
        <Field label="Espaço">
          <SpaceSelect value={e.spaceId} onChange={(spaceId) => set({ spaceId })} />
        </Field>
        <Field label="Repetição">
          <select value={e.repeat} disabled={!!series?.repeat && scope === 'only'} onChange={(ev) => set({ repeat: ev.target.value as Repeat })}>
            {(Object.keys(REPEAT) as Repeat[]).map((r) => (
              <option key={r} value={r}>
                {REPEAT[r]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" checked={e.allDay} onChange={(ev) => toggleAllDay(ev.target.checked)} /> Dia inteiro
      </label>
      {e.allDay ? (
        <div className="cols">
          <Field label="De">
            <input type="date" required value={e.startDate} onChange={(ev) => setDay(ev.target.value)} />
          </Field>
          <Field label="Até">
            <input type="date" required min={e.startDate} value={e.endDate} onChange={(ev) => set({ endDate: ev.target.value })} />
          </Field>
        </div>
      ) : (
        <div className="cols three">
          <Field label="Dia">
            <input type="date" required value={day} onChange={(ev) => setDay(ev.target.value)} />
          </Field>
          <Field label="Início">
            <input type="time" required step={300} value={timeOf(e.startAt)} onChange={(ev) => ev.target.value && setTimes(ev.target.value, timeOf(e.endAt))} />
          </Field>
          <Field label="Fim">
            <input type="time" required step={300} value={timeOf(e.endAt)} onChange={(ev) => ev.target.value && setTimes(timeOf(e.startAt), ev.target.value)} />
          </Field>
        </div>
      )}
      {e.repeat && !(series?.repeat && scope === 'only') && (
        <Field label="Repetir até (opcional)">
          <input type="date" min={day} value={e.repeatUntil} onChange={(ev) => set({ repeatUntil: ev.target.value })} />
        </Field>
      )}
      {clashes.length > 0 && (
        <div className="clash" role="status">
          <Warning weight="fill" />
          <div>
            Sobrepõe:
            {clashes.slice(0, 3).map((c) => (
              <span key={`${c.event.id}${c.date}`}>
                <SpaceDot id={c.event.spaceId} name={false} /> {c.event.title} ({hhmm(c.start)}–{hhmm(c.end)})
              </span>
            ))}
          </div>
        </div>
      )}
      {task && <p className="muted small">Horário reservado para “{task.title}”. O prazo da tarefa continua o mesmo.</p>}
      <Field label="Notas">
        <textarea rows={2} value={e.notes} onChange={(ev) => set({ notes: ev.target.value })} />
      </Field>
    </FormDialog>
  );
}
