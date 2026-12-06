import {
  closestCorners,
  pointerWithin,
  type CollisionDetection,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CalendarPlus, CheckCircle, CircleDashed, CircleHalf, HourglassMedium, Kanban, ListBullets, ListChecks, Plus, Tray, Warning } from '@phosphor-icons/react';
import { useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { refresh, useSpaces, useTasks } from '../api/queries';
import type { CalEvent, Task, TaskStatus } from '../api/types';
import { TOPIC_COLORS } from '../lib/format';
import { between, changeTaskStatus, inSpace, moveTask, saveTask, TASK_ORDER, TASK_STATUS, taskReservation, useSpaceFilter } from '../lib/planner';
import { useSelectedItem } from '../lib/selected';
import { Header } from '../ui/common';
import { DueChip, PriorityMark, SpaceDot, SpaceTabs } from '../ui/planner';
import { toast } from '../ui/toast';
import { blankTask, TaskDialog } from './TaskDialog';
import { EventDialog } from './EventDialog';

type Columns = Record<TaskStatus, string[]>;
type TaskView = 'list' | 'board';
const taskViewKey = 'caderno.tasks.view';

function defaultView(): TaskView {
  try {
    const saved = localStorage.getItem(taskViewKey);
    if (saved === 'board' || saved === 'list') return saved;
  } catch {
    /* preferência opcional */
  }
  return matchMedia('(max-width: 900px)').matches ? 'list' : 'board';
}

// Primeiro o que está sob o ponteiro (cartão antes da coluna). Só pelos cantos,
// uma coluna vazia e alta perdia para o próprio cartão de origem.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  if (hits.length) return [...hits].sort((a, b) => Number(String(a.id).startsWith('col:')) - Number(String(b.id).startsWith('col:')));
  return closestCorners(args);
};

const COL_ICON: Record<TaskStatus, React.ReactNode> = {
  entrada: <Tray weight="duotone" />,
  a_fazer: <CircleDashed weight="bold" />,
  fazendo: <CircleHalf weight="fill" />,
  aguardando: <HourglassMedium weight="duotone" />,
  feito: <CheckCircle weight="fill" />,
};

function TaskCard({ task, showSpace, overlay = false }: { task: Task; showSpace: boolean; overlay?: boolean }) {
  const done = task.checklist.filter((c) => c.done).length;
  return (
    <div className={`kanban-card ${overlay ? 'overlay' : ''} ${task.status === 'feito' ? 'is-done' : ''}`}>
      <div className="kanban-card-title">
        <PriorityMark value={task.priority} />
        <span>{task.title}</span>
      </div>
      {task.status === 'aguardando' && task.waitingFor && (
        <div className="waiting">
          <HourglassMedium /> {task.waitingFor}
        </div>
      )}
      <footer>
        {showSpace && <SpaceDot id={task.spaceId} />}
        {task.checklist.length > 0 && (
          <span className={`check-count ${done === task.checklist.length ? 'all' : ''}`}>
            <ListChecks /> {done}/{task.checklist.length}
          </span>
        )}
        <span className="spacer" />
        <DueChip task={task} />
      </footer>
    </div>
  );
}

function SortableCard({ task, showSpace, onOpen }: { task: Task; showSpace: boolean; onOpen: (t: Task) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`sortable ${isDragging ? 'placeholder' : ''}`}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(task)}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === 'Enter' && !e.defaultPrevented) onOpen(task);
      }}
    >
      <TaskCard task={task} showSpace={showSpace} />
    </div>
  );
}

function Column({ status, ids, tasks, showSpace, warning, onOpen, children }: {
  status: TaskStatus; ids: string[]; tasks: Map<string, Task>; showSpace: boolean; warning?: string; onOpen: (t: Task) => void; children?: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}` });
  return (
    <section className={`kanban-col col-${status} ${isOver ? 'over' : ''}`}>
      <h3>
        <span className={`col-icon col-icon-${status}`}>{COL_ICON[status]}</span>
        {TASK_STATUS[status]}
        <span className="count">{ids.length}</span>
        {warning && (
          <span className="wip" title={warning}>
            <Warning weight="fill" /> {warning}
          </span>
        )}
      </h3>
      {children}
      <SortableContext id={status} items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="kanban-list">
          {ids.map((id) => tasks.get(id) && <SortableCard key={id} task={tasks.get(id)!} showSpace={showSpace} onOpen={onOpen} />)}
          {!ids.length && (
            <div className="kanban-empty">
              {COL_ICON[status]}
              {status === 'entrada' ? 'Anote aqui o que aparecer.' : 'Solte uma tarefa aqui.'}
            </div>
          )}
        </div>
      </SortableContext>
    </section>
  );
}

function QuickAdd({ spaceId }: { spaceId: string | null }) {
  const [title, setTitle] = useState('');
  return (
    <form
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        void saveTask({ title, spaceId, status: 'entrada' }).catch((err: Error) => toast(err.message));
        setTitle('');
      }}
    >
      <Plus />
      <input value={title} placeholder="Nova tarefa" onChange={(e) => setTitle(e.target.value)} />
    </form>
  );
}

function FirstSpaces() {
  return (
    <div className="empty onboarding">
      <p>Crie um espaço para cada trabalho. Tarefas e compromissos ficam separados por cor, e a visão “Todos” mostra os dois juntos.</p>
      <button
        className="btn primary"
        onClick={() =>
          void Promise.all([
            api.post('/spaces', { name: 'Trabalho 1', color: TOPIC_COLORS[0] }),
            api.post('/spaces', { name: 'Trabalho 2', color: TOPIC_COLORS[2] }),
          ]).then(() => refresh('spaces'), (e: Error) => toast(e.message))
        }
      >
        Criar “Trabalho 1” e “Trabalho 2”
      </button>
      <p className="muted small">Renomeie e mude as cores em Ajustes.</p>
    </div>
  );
}

export function Tasks() {
  const { data: tasks } = useTasks();
  const { data: spaces } = useSpaces();
  const filter = useSpaceFilter();
  const [open, setOpen] = useState<Task | null>(null);
  const selected = useSelectedItem(tasks);
  const [view, setView] = useState<TaskView>(defaultView);
  const [reservation, setReservation] = useState<CalEvent | null>(null);
  const [dragging, setDragging] = useState<Columns | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const moved = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const byId = useMemo(() => new Map((tasks ?? []).map((t) => [t.id, t])), [tasks]);
  const columns = useMemo(() => {
    const out = Object.fromEntries(TASK_ORDER.map((s) => [s, [] as string[]])) as Columns;
    for (const t of [...(tasks ?? [])].sort((a, b) => a.position - b.position)) {
      if (inSpace(filter, spaces, t.spaceId)) out[t.status].push(t.id);
    }
    return out;
  }, [tasks, filter, spaces]);
  const cols = dragging ?? columns;
  const activeSpace = spaces?.find((s) => s.id === filter && !s.archived);

  // limite de "Fazendo" por espaço
  const wip = (spaces ?? [])
    .filter((s) => s.wipLimit > 0 && (!activeSpace || s.id === activeSpace.id))
    .map((s) => ({ s, n: cols.fazendo.filter((id) => byId.get(id)?.spaceId === s.id).length }))
    .filter(({ s, n }) => n > s.wipLimit)
    .map(({ s, n }) => `${activeSpace ? '' : `${s.name}: `}${n} de ${s.wipLimit}`)
    .join(' · ');

  const containerOf = (id: string, c: Columns) => (id.startsWith('col:') ? (id.slice(4) as TaskStatus) : TASK_ORDER.find((s) => c[s].includes(id)));

  function onStart(e: DragStartEvent) {
    moved.current = true;
    setActiveId(String(e.active.id));
    setDragging(columns);
  }

  function onOver({ active, over }: DragOverEvent) {
    if (!over || !dragging) return;
    const from = containerOf(String(active.id), dragging);
    const to = containerOf(String(over.id), dragging);
    if (!from || !to || from === to) return;
    setDragging((c) => {
      if (!c) return c;
      const target = c[to].filter((id) => id !== active.id);
      const at = String(over.id).startsWith('col:') ? target.length : Math.max(0, target.indexOf(String(over.id)));
      target.splice(at, 0, String(active.id));
      return { ...c, [from]: c[from].filter((id) => id !== active.id), [to]: target };
    });
  }

  function onEnd({ active, over }: DragEndEvent) {
    const c = dragging;
    setActiveId(null);
    setDragging(null);
    setTimeout(() => (moved.current = false));
    if (!c || !over) return;
    const id = String(active.id);
    const status = containerOf(id, c)!;
    let list = c[status];
    const overIndex = String(over.id).startsWith('col:') ? list.length - 1 : list.indexOf(String(over.id));
    const from = list.indexOf(id);
    if (overIndex >= 0 && overIndex !== from) list = arrayMove(list, from, overIndex);
    const i = list.indexOf(id);
    const position = between(byId.get(list[i - 1]!)?.position, byId.get(list[i + 1]!)?.position);
    const task = byId.get(id)!;
    if (task.status !== status || task.position !== position) void moveTask(id, status, position);
  }

  const open_ = (t: Task) => !moved.current && setOpen(t);
  const editing = open ?? selected.item;

  function chooseView(next: TaskView) {
    setView(next);
    try { localStorage.setItem(taskViewKey, next); } catch { /* preferência opcional */ }
  }

  return (
    <>
      <Header title="Tarefas" icon={<Kanban weight="duotone" />}>
        <SpaceTabs />
        <div className="segmented" role="group" aria-label="Visualização de tarefas">
          <button className={view === 'board' ? 'on' : ''} aria-pressed={view === 'board'} onClick={() => chooseView('board')}><Kanban /> Quadro</button>
          <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => chooseView('list')}><ListBullets /> Lista</button>
        </div>
        <button className="btn primary" onClick={() => setOpen(blankTask({ spaceId: activeSpace?.id ?? null }))}>
          <Plus /> Nova tarefa
        </button>
      </Header>
      {spaces && !spaces.length && <FirstSpaces />}
      {view === 'board' ? <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => (setDragging(null), setActiveId(null))}>
        <div className="kanban">
          {TASK_ORDER.map((status) => (
            <Column key={status} status={status} ids={cols[status]} tasks={byId} showSpace={!activeSpace} warning={status === 'fazendo' ? wip : undefined} onOpen={open_}>
              {status === 'entrada' && <QuickAdd spaceId={activeSpace?.id ?? null} />}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
          {activeId && byId.get(activeId) && <TaskCard task={byId.get(activeId)!} showSpace={!activeSpace} overlay />}
        </DragOverlay>
      </DndContext> : (
        <div className="scroll task-list">
          {TASK_ORDER.map((status) => (
            <section key={status}>
              <h2>{TASK_STATUS[status]} <small>{columns[status].length}</small></h2>
              {status === 'fazendo' && wip && <p className="clash"><Warning /> Limite de tarefas em andamento: {wip}</p>}
              {columns[status].map((id) => {
                const task = byId.get(id)!;
                return (
                  <div className="task-list-row" key={id}>
                    <button className="row line task-row" onClick={() => setOpen(task)}>
                      <PriorityMark value={task.priority} />
                      {!activeSpace && <SpaceDot id={task.spaceId} name={false} />}
                      <span className="grow">{task.title}</span>
                      <DueChip task={task} />
                    </button>
                    <select aria-label={`Status de ${task.title}`} value={status} onChange={(e) => void changeTaskStatus(task, e.target.value as TaskStatus, tasks ?? [])}>
                      {TASK_ORDER.map((option) => <option key={option} value={option}>{TASK_STATUS[option]}</option>)}
                    </select>
                    {status !== 'feito' && (
                      <button className="btn ghost task-schedule" aria-label={`Agendar ${task.title}`} title="Agendar" onClick={() => setReservation(taskReservation(task))}><CalendarPlus /></button>
                    )}
                  </div>
                );
              })}
              {status === 'entrada' && <QuickAdd spaceId={activeSpace?.id ?? null} />}
            </section>
          ))}
        </div>
      )}
      {editing && <TaskDialog key={editing.id || 'nova'} task={editing} onClose={() => { setOpen(null); selected.clear(); }} />}
      {reservation && <EventDialog initial={reservation} onClose={() => setReservation(null)} />}
    </>
  );
}
