import type { Session } from '../api/types';

export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Segunda-feira 00:00 (hora local) da semana de `ms`. */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export const duration = (s: Session, now: number) => Math.max(0, (s.endedAt ?? now) - s.startedAt);

/** Tempo por dia local; sessões que passam da meia-noite são divididas. */
export function timeByDay(sessions: Session[], now: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    let from = s.startedAt;
    const end = from + duration(s, now);
    while (from < end) {
      const midnight = new Date(from).setHours(24, 0, 0, 0);
      const to = Math.min(end, midnight);
      out.set(dayKey(from), (out.get(dayKey(from)) ?? 0) + (to - from));
      from = to;
    }
  }
  return out;
}

/** Dias seguidos com estudo; hoje vazio ainda não quebra a sequência. */
export function streak(days: Map<string, number>, now: number): number {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d.getTime()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
