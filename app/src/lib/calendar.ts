// Datas e ocorrências da agenda. Datas sem hora são strings AAAA-MM-DD em hora
// local; instantes são ms. Nada aqui depende de fuso além do do aparelho.
import type { CalEvent } from '../api/types';
import { dayKey } from './stats';

export const DAY = 86_400_000;

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export const addDays = (key: string, n: number) => {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d.getTime());
};

export const todayKey = () => dayKey(Date.now());

/** segunda-feira da semana de `key` */
export function weekOf(key: string): string {
  const d = parseDay(key);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d.getTime());
}

/** dias entre duas datas (b - a) */
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);

/** o mesmo horário local num outro dia */
export function atDay(ms: number, key: string): number {
  const src = new Date(ms);
  const d = parseDay(key);
  d.setHours(src.getHours(), src.getMinutes(), src.getSeconds(), src.getMilliseconds());
  return d.getTime();
}

export interface Occurrence {
  event: CalEvent;
  /** data local do início desta ocorrência */
  date: string;
  allDay: boolean;
  start: number;
  end: number;
  /** dia inteiro: datas (fim inclusivo) */
  startDate: string;
  endDate: string;
}

const firstDay = (e: CalEvent) => (e.allDay ? e.startDate : dayKey(e.startAt));

/** A série cai neste dia? (sem olhar exceções e limite) */
function matches(e: CalEvent, first: string, day: string): boolean {
  const n = daysBetween(first, day);
  if (n < 0) return false;
  switch (e.repeat) {
    case '':
      return n === 0;
    case 'daily':
      return true;
    case 'weekdays': {
      const w = parseDay(day).getDay();
      return w !== 0 && w !== 6;
    }
    case 'weekly':
      return n % 7 === 0;
    case 'monthly': {
      // num mês sem esse dia (31 em abril), a ocorrência não acontece
      return parseDay(day).getDate() === parseDay(first).getDate();
    }
  }
}

/** Ocorrências que tocam o intervalo [from, to] de datas locais. */
export function occurrences(events: CalEvent[], from: string, to: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (const e of events) {
    const first = firstDay(e);
    // eventos de vários dias também precisam aparecer se começaram antes de `from`
    const span = e.allDay ? daysBetween(e.startDate, e.endDate) : Math.max(0, daysBetween(dayKey(e.startAt), dayKey(e.endAt - 1)));
    const ex = new Set(e.exdates);
    for (let day = first > addDays(from, -span) ? first : addDays(from, -span); day <= to; day = addDays(day, 1)) {
      if (e.repeatUntil && day > e.repeatUntil) break;
      if (!matches(e, first, day) || ex.has(day)) continue;
      if (e.allDay) {
        out.push({ event: e, date: day, allDay: true, start: 0, end: 0, startDate: day, endDate: addDays(day, span) });
      } else {
        const start = atDay(e.startAt, day);
        out.push({ event: e, date: day, allDay: false, start, end: start + (e.endAt - e.startAt), startDate: '', endDate: '' });
      }
      if (!e.repeat) break;
    }
  }
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.startDate.localeCompare(b.startDate));
}

/** ocorrências com horário que tocam o dia `key` */
export function timedOn(list: Occurrence[], key: string): Occurrence[] {
  const start = parseDay(key).getTime();
  const end = parseDay(addDays(key, 1)).getTime();
  return list.filter((o) => !o.allDay && o.start < end && o.end > start);
}

export const allDayOn = (list: Occurrence[], key: string) => list.filter((o) => o.allDay && o.startDate <= key && o.endDate >= key);

export interface Placed {
  occ: Occurrence;
  /** coluna e total de colunas do grupo de sobreposição */
  col: number;
  cols: number;
  /** sobrepõe algo de outro espaço (ou sem espaço) */
  conflict: boolean;
}

/** Distribui eventos sobrepostos lado a lado, como nas agendas comuns. */
export function layoutDay(list: Occurrence[]): Placed[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed[] = [];
  let group: Placed[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    const cols = Math.max(0, ...group.map((p) => p.col)) + 1;
    group.forEach((p) => (p.cols = cols));
    out.push(...group);
    group = [];
  };
  for (const occ of sorted) {
    if (occ.start >= groupEnd) flush();
    const used = new Set(group.filter((p) => p.occ.end > occ.start).map((p) => p.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ occ, col, cols: 1, conflict: false });
    groupEnd = Math.max(groupEnd, occ.end);
  }
  flush();
  for (const p of out) {
    p.conflict = out.some((q) => q !== p && q.occ.start < p.occ.end && p.occ.start < q.occ.end && q.occ.event.spaceId !== p.occ.event.spaceId);
  }
  return out;
}

/** Compromissos com horário que se sobrepõem a [start, end), menos o próprio. */
export function overlapping(list: Occurrence[], start: number, end: number, ignoreId?: string) {
  return list.filter((o) => !o.allDay && o.event.id !== ignoreId && o.start < end && start < o.end);
}

export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
