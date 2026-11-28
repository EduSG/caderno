import { ArrowRight, CalendarDots, CheckSquare, Warning } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEvents, useSpaces, useTasks } from '../api/queries';
import type { Task } from '../api/types';
import { hhmm, layoutDay, occurrences, timedOn, allDayOn, todayKey } from '../lib/calendar';
import { dueState, inSpace, useSpaceFilter } from '../lib/planner';
import { DueChip, PriorityMark, SpaceDot } from '../ui/planner';
import { TaskDialog } from './TaskDialog';

/** Agenda e tarefas do dia, no topo de Hoje. */
export function TodayPlan({ now }: { now: number }) {
  const { data: events = [] } = useEvents();
  const { data: tasks = [] } = useTasks();
  const { data: spaces } = useSpaces();
  const filter = useSpaceFilter();
  const [open, setOpen] = useState<Task | null>(null);
  const today = todayKey();

  const occ = useMemo(() => occurrences(events.filter((e) => inSpace(filter, spaces, e.spaceId)), today, today), [events, filter, spaces, today]);
  const timed = layoutDay(timedOn(occ, today)).sort((a, b) => a.occ.start - b.occ.start);
  const allDay = allDayOn(occ, today);
  const mine = tasks.filter((t) => t.status !== 'feito' && inSpace(filter, spaces, t.spaceId));
  const groups: [string, Task[]][] = [
    ['Atrasadas', mine.filter((t) => dueState(t) === 'atrasada')],
    ['Vencem hoje', mine.filter((t) => dueState(t) === 'hoje')],
    ['Fazendo', mine.filter((t) => t.status === 'fazendo' && !['atrasada', 'hoje'].includes(dueState(t)))],
  ];
  const conflicts = timed.filter((p) => p.conflict).length;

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
          <div key={o.event.id} className="row line">
            <span className="mono muted when">dia todo</span>
            <SpaceDot id={o.event.spaceId} name={false} />
            <span className="grow">{o.event.title}</span>
          </div>
        ))}
        {timed.map((p) => (
          <div key={p.occ.event.id + p.occ.date} className={`row line ${p.occ.end < now ? 'past' : p.occ.start <= now ? 'current' : ''}`}>
            <span className="mono muted when">
              {hhmm(p.occ.start)}–{hhmm(p.occ.end)}
            </span>
            <SpaceDot id={p.occ.event.spaceId} name={false} />
            <span className="grow">{p.occ.event.title}</span>
            {p.conflict && <Warning weight="fill" className="conflict-icon" />}
          </div>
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
                <button key={t.id} className="row line task-row" onClick={() => setOpen(t)}>
                  <PriorityMark value={t.priority} />
                  <SpaceDot id={t.spaceId} name={false} />
                  <span className="grow">{t.title}</span>
                  <DueChip task={t} />
                </button>
              ))}
            </div>
          ) : null,
        )}
        {groups.every(([, l]) => !l.length) && <p className="muted">Nada atrasado nem para hoje. Use Alt+C para anotar algo.</p>}
      </section>
      {open && <TaskDialog task={open} onClose={() => setOpen(null)} />}
    </>
  );
}
