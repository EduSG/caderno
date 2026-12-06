import { ArrowRight, CalendarDots, CalendarPlus, Check, CheckSquare, Warning } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEvents, useSpaces, useTasks } from '../api/queries';
import type { CalEvent, Task } from '../api/types';
import { hhmm, layoutDay, occurrences, timedOn, allDayOn, todayKey, type Occurrence } from '../lib/calendar';
import { changeTaskStatus, dueState, editOccurrence, inSpace, taskReservation, useSpaceFilter } from '../lib/planner';
import { DueChip, PriorityMark, SpaceDot } from '../ui/planner';
import { TaskDialog } from './TaskDialog';
import { EventDialog } from './EventDialog';

/** Agenda e tarefas do dia, no topo de Hoje. */
export function TodayPlan({ now }: { now: number }) {
  const { data: events = [] } = useEvents();
  const { data: tasks = [] } = useTasks();
  const { data: spaces } = useSpaces();
  const filter = useSpaceFilter();
  const [open, setOpen] = useState<Task | null>(null);
  const [editing, setEditing] = useState<{ initial: CalEvent; occ?: Occurrence } | null>(null);
  const today = todayKey();

  const occ = useMemo(() => occurrences(events.filter((e) => inSpace(filter, spaces, e.spaceId)), today, today), [events, filter, spaces, today]);
  const timed = layoutDay(timedOn(occ, today)).sort((a, b) => Number(a.occ.end < now) - Number(b.occ.end < now) || a.occ.start - b.occ.start);
  const allDay = allDayOn(occ, today);
  const mine = tasks.filter((t) => t.status !== 'feito' && inSpace(filter, spaces, t.spaceId)).sort((a, b) => b.priority - a.priority || a.dueDate.localeCompare(b.dueDate));
  const groups: [string, Task[]][] = [
    ['Atrasadas', mine.filter((t) => dueState(t) === 'atrasada')],
    ['Vencem hoje', mine.filter((t) => dueState(t) === 'hoje')],
    ['Fazendo', mine.filter((t) => t.status === 'fazendo' && !['atrasada', 'hoje'].includes(dueState(t)))],
  ];
  const conflicts = timed.filter((p) => p.conflict).length;
  const openEvent = (o: Occurrence) => setEditing({ initial: editOccurrence(o), occ: o });

  return (
    <>
      <section className="panel">
        <h2 className="section-title">
          <span className="section-icon">
            <CalendarDots />
          </span>
          Agenda de hoje
          <Link to="/agenda" className="panel-link">
            Abrir <ArrowRight />
          </Link>
        </h2>
        {conflicts > 0 && (
          <p className="clash">
            <Warning weight="fill" /> Há {conflicts === 2 ? 'dois compromissos' : `${conflicts} compromissos`} de espaços diferentes no mesmo horário.
          </p>
        )}
        {allDay.map((o) => (
          <button key={o.event.id} className="row line task-row" onClick={() => openEvent(o)}>
            <span className="mono muted when">dia todo</span>
            <SpaceDot id={o.event.spaceId} name={false} />
            <span className="grow">{o.event.title}</span>
          </button>
        ))}
        {timed.map((p) => (
          <button key={p.occ.event.id + p.occ.date} className={`row line task-row ${p.occ.end < now ? 'past' : p.occ.start <= now ? 'current' : ''}`} onClick={() => openEvent(p.occ)}>
            <span className="mono muted when">
              {hhmm(p.occ.start)}–{hhmm(p.occ.end)}
            </span>
            <SpaceDot id={p.occ.event.spaceId} name={false} />
            <span className="grow">{p.occ.event.title}</span>
            {p.conflict && <Warning weight="fill" className="conflict-icon" />}
          </button>
        ))}
        {!timed.length && !allDay.length && <p className="muted">Nada marcado para hoje.</p>}
      </section>

      <section className="panel">
        <h2 className="section-title">
          <span className="section-icon">
            <CheckSquare />
          </span>
          Tarefas
          <Link to="/tarefas" className="panel-link">
            Quadro <ArrowRight />
          </Link>
        </h2>
        {groups.map(([label, list]) =>
          list.length ? (
            <div key={label} className={`task-group ${label === 'Atrasadas' ? 'late' : ''}`}>
              <h4>
                {label} <span>{list.length}</span>
              </h4>
              {list.slice(0, 6).map((t) => (
                <div key={t.id} className="today-task-row">
                  <button className="row line task-row" onClick={() => setOpen(t)}>
                    <PriorityMark value={t.priority} />
                    <SpaceDot id={t.spaceId} name={false} />
                    <span className="grow">{t.title}</span>
                    <DueChip task={t} />
                  </button>
                  <button className="btn ghost icon" title="Agendar" aria-label={`Agendar ${t.title}`} onClick={() => setEditing({ initial: taskReservation(t) })}><CalendarPlus /></button>
                  <button className="btn ghost icon" title="Concluir" aria-label={`Concluir ${t.title}`} onClick={() => void changeTaskStatus(t, 'feito', tasks)}><Check /></button>
                </div>
              ))}
            </div>
          ) : null,
        )}
        {groups.every(([, l]) => !l.length) && <p className="muted">Nada atrasado nem para hoje. Use Alt+C para anotar algo.</p>}
      </section>
      {open && <TaskDialog task={open} onClose={() => setOpen(null)} />}
      {editing && <EventDialog {...editing} onClose={() => setEditing(null)} />}
    </>
  );
}
