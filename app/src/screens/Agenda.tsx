import { CalendarDots, CaretLeft, CaretRight, Columns, ListBullets, Plus, SquaresFour, Warning } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEvents, useSpaces, useTasks } from '../api/queries';
import type { CalEvent, Task } from '../api/types';
import { useNow } from '../lib/actions';
import { addDays, allDayOn, hhmm, layoutDay, occurrences, parseDay, timedOn, todayKey, weekOf, type Occurrence } from '../lib/calendar';
import { inSpace, newEvent, occurrenceOf, runOps, scopeOps, useSpaceFilter, type Scope } from '../lib/planner';
import { dayKey } from '../lib/stats';
import { Header } from '../ui/common';
import { DueChip, SpaceDot, SpaceTabs } from '../ui/planner';
import { toast } from '../ui/toast';
import { EventDialog, ScopeDialog } from './EventDialog';
import { TaskDialog } from './TaskDialog';

type View = 'semana' | 'mes' | 'lista';
const HOUR = 48;
const PX_MIN = HOUR / 60;
const SNAP = 15;
const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

const loadView = (): View => {
  try {
    return (localStorage.getItem('caderno.agenda') as View) || 'semana';
  } catch {
    return 'semana';
  }
};
const fmt = (key: string, opts: Intl.DateTimeFormatOptions) => parseDay(key).toLocaleDateString('pt-BR', opts).replace('.', '');
const minutesOf = (ms: number, day: string) => (ms - parseDay(day).getTime()) / 60_000;
const snap = (min: number) => Math.round(min / SNAP) * SNAP;

type Editing = { initial: CalEvent; occ?: Occurrence } | null;
type Drag =
  | { kind: 'create'; day: string; from: number; to: number }
  | { kind: 'move' | 'resize'; occ: Occurrence; days: number; minutes: number; started: boolean };

export function Agenda() {
  const [view, setViewState] = useState<View>(loadView);
  const [anchor, setAnchor] = useState(todayKey);
  const [editing, setEditing] = useState<Editing>(null);
  const [task, setTask] = useState<Task | null>(null);
  const { data: events = [] } = useEvents();
  const { data: tasks = [] } = useTasks();
  const { data: spaces } = useSpaces();
  const filter = useSpaceFilter();
  const location = useLocation();
  const navigate = useNavigate();

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem('caderno.agenda', v);
    } catch {
      /* preferência opcional */
    }
  };

  // "Agendar" vindo de uma tarefa
  useEffect(() => {
    const id = (location.state as { planTask?: string } | null)?.planTask;
    const t = id && tasks.find((x) => x.id === id);
    if (!t) return;
    const start = new Date();
    start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
    setEditing({ initial: newEvent(start.getTime(), 60, { title: t.title, taskId: t.id, spaceId: t.spaceId }) });
    navigate('.', { replace: true, state: null });
  }, [location.state, tasks]);

  const visible = useMemo(() => events.filter((e) => inSpace(filter, spaces, e.spaceId)), [events, filter, spaces]);
  const due = useMemo(() => tasks.filter((t) => t.dueDate && t.status !== 'feito' && inSpace(filter, spaces, t.spaceId)), [tasks, filter, spaces]);

  const range = view === 'semana' ? [weekOf(anchor), addDays(weekOf(anchor), 6)] : view === 'mes' ? monthGrid(anchor) : [anchor, addDays(anchor, 20)];
  const occ = useMemo(() => occurrences(visible, range[0]!, range[1]!), [visible, range[0], range[1]]);

  const step = (dir: number) =>
    setAnchor((a) => {
      if (view === 'semana') return addDays(a, 7 * dir);
      if (view === 'lista') return addDays(a, 21 * dir);
      const d = parseDay(a);
      d.setDate(1);
      d.setMonth(d.getMonth() + dir);
      return dayKey(d.getTime());
    });

  const title =
    view === 'mes'
      ? fmt(anchor, { month: 'long', year: 'numeric' })
      : `${fmt(range[0]!, { day: 'numeric', month: 'short' })} – ${fmt(range[1]!, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  const open = (o: Occurrence) => {
    const s = o.event;
    setEditing({ occ: o, initial: { ...s, startAt: o.start, endAt: o.end, startDate: o.allDay ? o.startDate : s.startDate, endDate: o.allDay ? o.endDate : s.endDate } });
  };
  const defaultSpace = spaces?.some((s) => s.id === filter) ? filter : null;

  return (
    <>
      <Header title="Agenda" icon={<CalendarDots weight="duotone" />}>
        <SpaceTabs />
        <div className="segmented">
          {(['semana', 'mes', 'lista'] as View[]).map((v) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {{ semana: <Columns />, mes: <SquaresFour />, lista: <ListBullets /> }[v]}
              {{ semana: 'Semana', mes: 'Mês', lista: 'Lista' }[v]}
            </button>
          ))}
        </div>
        <button
          className="btn primary"
          onClick={() => {
            const start = new Date();
            start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
            setEditing({ initial: newEvent(start.getTime(), 60, { spaceId: defaultSpace }) });
          }}
        >
          <Plus /> Compromisso
        </button>
      </Header>
      <div className="cal-bar">
        <button className="btn ghost icon" aria-label="Anterior" onClick={() => step(-1)}>
          <CaretLeft />
        </button>
        <button className="btn ghost icon" aria-label="Próximo" onClick={() => step(1)}>
          <CaretRight />
        </button>
        <button className="btn small" onClick={() => setAnchor(todayKey())}>
          Hoje
        </button>
        <h2 key={title}>{title}</h2>
      </div>
      {view === 'semana' && (
        <Week
          start={range[0]!}
          occ={occ}
          due={due}
          tasks={tasks.filter((t) => t.status !== 'feito' && inSpace(filter, spaces, t.spaceId))}
          events={events}
          onOpen={open}
          onCreate={(initial) => setEditing({ initial: { ...initial, spaceId: initial.spaceId ?? defaultSpace } })}
          onTask={setTask}
        />
      )}
      {view === 'mes' && <Month anchor={anchor} occ={occ} due={due} onOpen={open} onTask={setTask} onDay={(d) => (setAnchor(d), setView('semana'))} />}
      {view === 'lista' && <List from={range[0]!} to={range[1]!} occ={occ} due={due} onOpen={open} onTask={setTask} />}
      {editing && <EventDialog key={editing.occ ? `${editing.occ.event.id}${editing.occ.date}` : 'novo'} initial={editing.initial} occ={editing.occ} onClose={() => setEditing(null)} />}
      {task && <TaskDialog task={task} onClose={() => setTask(null)} />}
    </>
  );
}

function monthGrid(anchor: string): [string, string] {
  const first = parseDay(anchor);
  first.setDate(1);
  const start = weekOf(dayKey(first.getTime()));
  return [start, addDays(start, 41)];
}

function EventChip({ o, onOpen, conflict }: { o: Occurrence; onOpen: (o: Occurrence) => void; conflict?: boolean }) {
  const color = useSpaces().data?.find((s) => s.id === o.event.spaceId)?.color;
  return (
    <button className={`cal-chip ${o.allDay ? 'all-day' : ''}`} style={{ '--ev': color } as React.CSSProperties} onClick={() => onOpen(o)}>
      {!o.allDay && <em>{hhmm(o.start)}</em>}
      <span>{o.event.title}</span>
      {conflict && <Warning weight="fill" className="conflict-icon" />}
    </button>
  );
}

function DueItem({ task, onTask }: { task: Task; onTask: (t: Task) => void }) {
  return (
    <button className="cal-due" onClick={() => onTask(task)} title="Prazo da tarefa">
      <SpaceDot id={task.spaceId} name={false} />
      <span>{task.title}</span>
    </button>
  );
}

// ---------- semana ----------
function Week(props: {
  start: string;
  occ: Occurrence[];
  due: Task[];
  tasks: Task[];
  events: CalEvent[];
  onOpen: (o: Occurrence) => void;
  onCreate: (e: CalEvent) => void;
  onTask: (t: Task) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(props.start, i));
  const today = todayKey();
  const now = useNow(60_000);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<{ occ: Occurrence; draft: CalEvent } | null>(null);
  const [dropDay, setDropDay] = useState('');
  const spaces = useSpaces().data ?? [];
  const colorOf = (id: string | null) => spaces.find((s) => s.id === id)?.color;

  useLayoutEffect(() => {
    // abre já no começo do expediente
    scroller.current?.scrollTo({ top: 7 * HOUR - 8 });
  }, []);

  // posição do ponteiro em (dia, minuto)
  function locate(clientX: number, clientY: number) {
    const box = grid.current!.getBoundingClientRect();
    const col = Math.min(6, Math.max(0, Math.floor(((clientX - box.left) / box.width) * 7)));
    const minute = Math.min(24 * 60, Math.max(0, (clientY - box.top) / PX_MIN));
    return { col, minute };
  }

  function track(e: RPointerEvent, onMove: (x: number, y: number) => void, onUp: () => void) {
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onMove(ev.clientX, ev.clientY);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      onUp();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  function startCreate(e: RPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const { col, minute } = locate(e.clientX, e.clientY);
    const from = Math.floor(minute / SNAP) * SNAP;
    let state: Drag = { kind: 'create', day: days[col]!, from, to: from + 60 };
    let movedFar = false;
    setDrag(state);
    track(
      e,
      (_, y) => {
        const m = locate(e.clientX, y).minute;
        if (Math.abs(m - minute) > 6) movedFar = true;
        if (!movedFar) return;
        const to = Math.max(from + SNAP, snap(m));
        state = { ...state, to } as Drag;
        setDrag(state);
      },
      () => {
        setDrag(null);
        const s = state as Extract<Drag, { kind: 'create' }>;
        const start = parseDay(s.day).getTime() + s.from * 60_000;
        props.onCreate(newEvent(start, s.to - s.from));
      },
    );
  }

  function startEvent(e: RPointerEvent<HTMLElement>, occ: Occurrence, kind: 'move' | 'resize') {
    if (e.button !== 0) return;
    e.stopPropagation();
    const origin = locate(e.clientX, e.clientY);
    let state: Drag = { kind, occ, days: 0, minutes: 0, started: false };
    setDrag(state);
    track(
      e,
      (x, y) => {
        const at = locate(x, y);
        const minutes = snap(at.minute - origin.minute);
        const daysDelta = kind === 'move' ? at.col - origin.col : 0;
        const started = state.kind !== 'create' && (state.started || Math.abs(y - e.clientY) > 4 || Math.abs(x - e.clientX) > 4);
        state = { kind, occ, days: daysDelta, minutes, started };
        setDrag(state);
      },
      () => {
        setDrag(null);
        const s = state as Extract<Drag, { kind: 'move' | 'resize' }>;
        if (!s.started) return props.onOpen(occ);
        if (!s.minutes && !s.days) return;
        const draft: CalEvent = {
          ...occ.event,
          startAt: kind === 'move' ? dayShift(occ.start, s.days) + s.minutes * 60_000 : occ.start,
          endAt: kind === 'move' ? dayShift(occ.end, s.days) + s.minutes * 60_000 : Math.max(occ.start + SNAP * 60_000, occ.end + s.minutes * 60_000),
        };
        if (occ.event.repeat) setPending({ occ, draft });
        else void runOps(scopeOps(occ.event, occurrenceOf(occ.event), draft, 'all'));
      },
    );
  }

  function shown(o: Occurrence): { start: number; end: number } {
    if (!drag || drag.kind === 'create' || drag.occ !== o || !drag.started) return o;
    if (drag.kind === 'move') return { start: dayShift(o.start, drag.days) + drag.minutes * 60_000, end: dayShift(o.end, drag.days) + drag.minutes * 60_000 };
    return { start: o.start, end: Math.max(o.start + SNAP * 60_000, o.end + drag.minutes * 60_000) };
  }

  const planned = new Set(props.events.filter((e) => e.taskId).map((e) => e.taskId));
  const toPlan = [...props.tasks].sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9') || b.priority - a.priority).slice(0, 30);

  return (
    <div className="week-wrap">
      <div className="week">
        <div className="week-head">
          <span />
          {days.map((d) => (
            <div key={d} className={`week-day ${d === today ? 'is-today' : ''}`}>
              <small>{WEEKDAYS[(parseDay(d).getDay() + 6) % 7]}</small>
              <strong>{parseDay(d).getDate()}</strong>
            </div>
          ))}
        </div>
        <div className="week-allday">
          <span className="gutter-label">dia</span>
          {days.map((d) => (
            <div key={d} className="allday-cell">
              {allDayOn(props.occ, d).map((o) => (
                <EventChip key={o.event.id + o.date} o={o} onOpen={props.onOpen} />
              ))}
              {props.due.filter((t) => t.dueDate === d).map((t) => (
                <DueItem key={t.id} task={t} onTask={props.onTask} />
              ))}
            </div>
          ))}
        </div>
        <div className="week-scroll" ref={scroller}>
          <div className="week-body" style={{ height: 24 * HOUR }}>
            <div className="hours">
              {Array.from({ length: 24 }, (_, h) => (
                <span key={h} style={{ top: h * HOUR }}>
                  {h ? `${String(h).padStart(2, '0')}:00` : ''}
                </span>
              ))}
            </div>
            <div className="week-grid" ref={grid}>
              {days.map((d) => {
                const placed = layoutDay(timedOn(props.occ, d));
                return (
                  <div
                    key={d}
                    className={`day-col ${d === today ? 'is-today' : ''} ${dropDay === d ? 'drop' : ''}`}
                    onPointerDown={startCreate}
                    onDragOver={(e) => {
                      if (!e.dataTransfer.types.includes('application/x-tarefa')) return;
                      e.preventDefault();
                      setDropDay(d);
                    }}
                    onDragLeave={() => setDropDay('')}
                    onDrop={(e) => {
                      setDropDay('');
                      const t = props.tasks.find((x) => x.id === e.dataTransfer.getData('application/x-tarefa'));
                      if (!t) return;
                      e.preventDefault();
                      const minute = Math.floor(locate(e.clientX, e.clientY).minute / SNAP) * SNAP;
                      const start = parseDay(d).getTime() + minute * 60_000;
                      void runOps([{ method: 'POST', event: newEvent(start, 60, { title: t.title, taskId: t.id, spaceId: t.spaceId }) }]).then(() =>
                        toast(`Reservado ${hhmm(start)} para “${t.title}”`),
                      );
                    }}
                  >
                    {d === today && <i className="now" style={{ top: minutesOf(now, d) * PX_MIN }} />}
                    {drag?.kind === 'create' && drag.day === d && (
                      <div className="ghost-event" style={{ top: drag.from * PX_MIN, height: (drag.to - drag.from) * PX_MIN }}>
                        {String(Math.floor(drag.from / 60)).padStart(2, '0')}:{String(drag.from % 60).padStart(2, '0')}
                      </div>
                    )}
                    {placed.map((p) => {
                      const s = shown(p.occ);
                      const dragged = drag && drag.kind !== 'create' && drag.occ === p.occ && drag.started;
                      const top = Math.max(0, minutesOf(s.start, d)) * PX_MIN;
                      const height = Math.max(18, (Math.min(24 * 60, minutesOf(s.end, d)) - Math.max(0, minutesOf(s.start, d))) * PX_MIN - 2);
                      const short = height < 36;
                      return (
                        <div
                          key={p.occ.event.id + p.occ.date}
                          className={`cal-event ${p.conflict ? 'conflict' : ''} ${dragged ? 'dragging' : ''} ${p.occ.event.taskId ? 'block' : ''} ${short ? 'short' : ''}`}
                          style={{
                            top,
                            height,
                            left: dragged ? 2 : `calc(${(p.col / p.cols) * 100}% + 2px)`,
                            width: dragged ? 'calc(100% - 4px)' : `calc(${100 / p.cols}% - 4px)`,
                            '--ev': colorOf(p.occ.event.spaceId),
                            transform: dragged && drag.kind === 'move' ? `translateX(${drag.days * 100}%)` : undefined,
                          } as React.CSSProperties}
                          title={p.conflict ? 'Sobrepõe um compromisso de outro espaço' : undefined}
                          onPointerDown={(e) => startEvent(e, p.occ, 'move')}
                        >
                          <strong>
                            {p.conflict && <Warning weight="fill" />}
                            {p.occ.event.title}
                          </strong>
                          {!short && (
                            <small>
                              {hhmm(s.start)}–{hhmm(s.end)}
                            </small>
                          )}
                          <i className="resize-handle" onPointerDown={(e) => startEvent(e, p.occ, 'resize')} />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <aside className="to-plan">
        <h3>Para planejar</h3>
        <p className="muted small">Arraste uma tarefa para um horário.</p>
        {toPlan.map((t) => (
          <div
            key={t.id}
            className="plan-item"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-tarefa', t.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => props.onTask(t)}
          >
            <span className="plan-title">
              <SpaceDot id={t.spaceId} name={false} />
              {t.title}
            </span>
            <span className="plan-meta">
              {planned.has(t.id) && <em>agendada</em>}
              <DueChip task={t} />
            </span>
          </div>
        ))}
        {!toPlan.length && <p className="muted small">Nenhuma tarefa aberta.</p>}
      </aside>
      {pending && (
        <ScopeDialog
          onClose={() => setPending(null)}
          onPick={(scope: Scope) => {
            void runOps(scopeOps(pending.occ.event, pending.occ, pending.draft, scope));
            setPending(null);
          }}
        />
      )}
    </div>
  );
}

/** mesmo horário local, `n` dias depois */
function dayShift(ms: number, n: number) {
  if (!n) return ms;
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

// ---------- mês ----------
function Month({ anchor, occ, due, onOpen, onTask, onDay }: { anchor: string; occ: Occurrence[]; due: Task[]; onOpen: (o: Occurrence) => void; onTask: (t: Task) => void; onDay: (d: string) => void }) {
  const [start] = monthGrid(anchor);
  const month = parseDay(anchor).getMonth();
  const today = todayKey();
  return (
    <div className="scroll">
      <div className="month">
        {WEEKDAYS.map((w) => (
          <div key={w} className="month-head">
            {w}
          </div>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const d = addDays(start!, i);
          const items = [...allDayOn(occ, d), ...timedOn(occ, d)];
          const tasks = due.filter((t) => t.dueDate === d);
          const extra = Math.max(0, items.length + tasks.length - 3);
          return (
            <div key={d} className={`month-cell ${parseDay(d).getMonth() !== month ? 'other' : ''} ${d === today ? 'is-today' : ''}`}>
              <button className="month-day" onClick={() => onDay(d)}>
                {parseDay(d).getDate()}
              </button>
              {items.slice(0, 3).map((o) => (
                <EventChip key={o.event.id + o.date} o={o} onOpen={onOpen} />
              ))}
              {tasks.slice(0, Math.max(0, 3 - items.length)).map((t) => (
                <DueItem key={t.id} task={t} onTask={onTask} />
              ))}
              {extra > 0 && (
                <button className="month-more" onClick={() => onDay(d)}>
                  +{extra}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- lista ----------
function List({ from, to, occ, due, onOpen, onTask }: { from: string; to: string; occ: Occurrence[]; due: Task[]; onOpen: (o: Occurrence) => void; onTask: (t: Task) => void }) {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const rows = days.map((d) => ({ d, items: [...allDayOn(occ, d), ...layoutDay(timedOn(occ, d)).sort((a, b) => a.occ.start - b.occ.start)], tasks: due.filter((t) => t.dueDate === d) })).filter((r) => r.items.length || r.tasks.length);
  return (
    <div className="scroll">
      <div className="agenda-list">
        {!rows.length && <div className="empty">Nada marcado nestes dias.</div>}
        {rows.map((r) => (
          <section key={r.d}>
            <h3 className={r.d === todayKey() ? 'is-today' : ''}>{fmt(r.d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            {r.items.map((x) => {
              const o = 'occ' in x ? x.occ : x;
              return (
                <button key={o.event.id + o.date} className="agenda-row" onClick={() => onOpen(o)}>
                  <span className="mono">{o.allDay ? 'dia todo' : `${hhmm(o.start)}–${hhmm(o.end)}`}</span>
                  <SpaceDot id={o.event.spaceId} name={false} />
                  <span className="grow">{o.event.title}</span>
                  {'conflict' in x && x.conflict && (
                    <span className="clash-tag">
                      <Warning weight="fill" /> conflito
                    </span>
                  )}
                </button>
              );
            })}
            {r.tasks.map((t) => (
              <button key={t.id} className="agenda-row due-row" onClick={() => onTask(t)}>
                <span className="mono">prazo</span>
                <SpaceDot id={t.spaceId} name={false} />
                <span className="grow">{t.title}</span>
                <DueChip task={t} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
