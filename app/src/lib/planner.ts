import { useSyncExternalStore } from 'react';
import { api } from '../api/client';
import { queryClient, refresh } from '../api/queries';
import type { CalEvent, Space, Task, TaskStatus } from '../api/types';
import { toast } from '../ui/toast';
import { addDays, atDay, daysBetween, todayKey, type Occurrence } from './calendar';

export const TASK_STATUS: Record<TaskStatus, string> = {
  entrada: 'Caixa de entrada',
  a_fazer: 'A fazer',
  fazendo: 'Fazendo',
  aguardando: 'Aguardando',
  feito: 'Feito',
};
export const TASK_ORDER = Object.keys(TASK_STATUS) as TaskStatus[];
export const PRIORITY = ['Sem prioridade', 'Baixa', 'Média', 'Alta'];

// ---------- filtro de espaço, compartilhado entre Tarefas, Agenda e Hoje ----------
const KEY = 'caderno.space';
let space = (() => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
})();
const listeners = new Set<() => void>();
export function setSpaceFilter(id: string) {
  space = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* preferência opcional */
  }
  listeners.forEach((l) => l());
}
export const useSpaceFilter = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => space,
  );
/** '' = todos; um id que deixou de existir também vale como todos */
export const inSpace = (filter: string, spaces: Space[] | undefined, id: string | null) =>
  !filter || !spaces?.some((s) => s.id === filter) || id === filter;

// ---------- prazos ----------
export type DueState = 'atrasada' | 'hoje' | 'amanha' | 'futuro' | '';
export function dueState(t: Pick<Task, 'dueDate' | 'status'>, today = todayKey()): DueState {
  if (!t.dueDate || t.status === 'feito') return '';
  if (t.dueDate < today) return 'atrasada';
  if (t.dueDate === today) return 'hoje';
  return t.dueDate === addDays(today, 1) ? 'amanha' : 'futuro';
}
export function dueLabel(date: string, today = todayKey()): string {
  const n = daysBetween(today, date);
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  if (n === -1) return 'ontem';
  if (n < 0) return `há ${-n} d`;
  if (n < 7) return new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
}

/** posição entre dois vizinhos já ordenados */
export function between(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return 0;
  if (prev === undefined) return next! - 1;
  if (next === undefined) return prev + 1;
  return (prev + next) / 2;
}

// ---------- alterações com resposta imediata na tela ----------
function patchTasks(fn: (list: Task[]) => Task[]) {
  queryClient.setQueryData<Task[]>(['tasks'], (list) => (list ? fn(list) : list));
}

export async function moveTask(id: string, status: TaskStatus, position: number) {
  patchTasks((list) => list.map((t) => (t.id === id ? { ...t, status, position, doneAt: status === 'feito' ? (t.doneAt ?? Date.now()) : null } : t)));
  try {
    await api.patch(`/tasks/${id}/move`, { status, position });
  } catch (e) {
    toast((e as Error).message);
  }
  void refresh('tasks');
}

export function changeTaskStatus(task: Task, status: TaskStatus, tasks: Task[]) {
  if (task.status === status) return;
  const last = tasks.filter((t) => t.status === status).sort((a, b) => a.position - b.position).at(-1);
  return moveTask(task.id, status, between(last?.position, undefined));
}

export async function saveTask(task: Partial<Task> & { title: string }) {
  if (task.id) {
    patchTasks((list) => list.map((t) => (t.id === task.id ? { ...t, ...task } : t)));
    await api.put(`/tasks/${task.id}`, task);
  } else {
    await api.post('/tasks', task);
  }
  await refresh('tasks');
}

export async function deleteTask(task: Task) {
  patchTasks((list) => list.filter((t) => t.id !== task.id));
  await api.del(`/tasks/${task.id}`);
  void refresh('tasks', 'events');
  toast('Tarefa excluída', {
    label: 'Desfazer',
    run: () => void saveTask({ ...task, id: undefined }).then(() => toast('Tarefa restaurada. Blocos na agenda não voltam.')),
  });
}

// ---------- compromissos que se repetem ----------
export type Scope = 'only' | 'following' | 'all';

export interface EventOp {
  method: 'POST' | 'PUT' | 'DELETE';
  event: CalEvent;
}

/**
 * Transforma "mudar esta ocorrência para `draft`" nas gravações da série.
 * `draft` tem os horários/datas desta ocorrência já alterados.
 */
export function scopeOps(series: CalEvent, occ: Occurrence, draft: CalEvent, scope: Scope): EventOp[] {
  const isFirst = occ.date === (series.allDay ? series.startDate : occurrenceFirst(series));
  if (!series.repeat || scope === 'all' || (scope === 'following' && isFirst)) {
    // move a série inteira pelo mesmo deslocamento
    const shifted: CalEvent = series.allDay && draft.allDay
      ? { ...draft, id: series.id, startDate: addDays(series.startDate, daysBetween(occ.startDate, draft.startDate)), endDate: addDays(series.startDate, daysBetween(occ.startDate, draft.startDate) + daysBetween(draft.startDate, draft.endDate)) }
      : !series.allDay && !draft.allDay
        ? { ...draft, id: series.id, startAt: series.startAt + (draft.startAt - occ.start), endAt: series.startAt + (draft.startAt - occ.start) + (draft.endAt - draft.startAt), exdates: series.exdates }
        : { ...draft, id: series.id, exdates: series.exdates };
    if (series.allDay && draft.allDay) shifted.exdates = series.exdates;
    return [{ method: 'PUT', event: shifted }];
  }
  if (scope === 'only') {
    return [
      { method: 'PUT', event: { ...series, exdates: [...series.exdates, occ.date] } },
      { method: 'POST', event: { ...draft, id: '', repeat: '', repeatUntil: '', exdates: [] } },
    ];
  }
  return [
    { method: 'PUT', event: { ...series, repeatUntil: addDays(occ.date, -1) } },
    { method: 'POST', event: { ...draft, id: '', repeatUntil: series.repeatUntil, exdates: series.exdates.filter((d) => d >= occ.date) } },
  ];
}

const occurrenceFirst = (e: CalEvent) => {
  const d = new Date(e.startAt);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function deleteOps(series: CalEvent, occ: Occurrence | null, scope: Scope): EventOp[] {
  if (!series.repeat || !occ || scope === 'all') return [{ method: 'DELETE', event: series }];
  if (scope === 'only') return [{ method: 'PUT', event: { ...series, exdates: [...series.exdates, occ.date] } }];
  const first = series.allDay ? series.startDate : occurrenceFirst(series);
  if (occ.date <= first) return [{ method: 'DELETE', event: series }];
  return [{ method: 'PUT', event: { ...series, repeatUntil: addDays(occ.date, -1) } }];
}

export async function runOps(ops: EventOp[]) {
  // resposta imediata: aplica no cache antes de ir ao servidor
  queryClient.setQueryData<CalEvent[]>(['events'], (list) => {
    if (!list) return list;
    let next = [...list];
    for (const op of ops) {
      if (op.method === 'DELETE') next = next.filter((e) => e.id !== op.event.id);
      if (op.method === 'PUT') next = next.map((e) => (e.id === op.event.id ? op.event : e));
      if (op.method === 'POST') next.push({ ...op.event, id: `tmp-${Math.random()}` });
    }
    return next;
  });
  try {
    for (const op of ops) {
      if (op.method === 'DELETE') await api.del(`/events/${op.event.id}`);
      if (op.method === 'PUT') await api.put(`/events/${op.event.id}`, op.event);
      if (op.method === 'POST') await api.post('/events', op.event);
    }
  } catch (e) {
    toast((e as Error).message);
  }
  await refresh('events');
}

/** um compromisso novo, de uma hora, no dia e hora dados */
export function newEvent(start: number, minutes = 60, patch: Partial<CalEvent> = {}): CalEvent {
  return {
    id: '', spaceId: null, taskId: null, title: '', notes: '', allDay: false,
    startAt: start, endAt: start + minutes * 60_000, startDate: '', endDate: '',
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, repeat: '', repeatUntil: '', exdates: [], ...patch,
  };
}

export function taskReservation(task: Task) {
  const start = new Date();
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
  return newEvent(start.getTime(), 60, { title: task.title, taskId: task.id, spaceId: task.spaceId });
}

export function editOccurrence(occ: Occurrence): CalEvent {
  const event = occ.event;
  return {
    ...event,
    startAt: occ.start,
    endAt: occ.end,
    startDate: occ.allDay ? occ.startDate : event.startDate,
    endDate: occ.allDay ? occ.endDate : event.endDate,
  };
}

export const occurrenceOf = (e: CalEvent): Occurrence => ({
  event: e, date: e.allDay ? e.startDate : occurrenceFirst(e), allDay: e.allDay,
  start: e.startAt, end: e.endAt, startDate: e.startDate, endDate: e.endDate,
});

export { atDay };
