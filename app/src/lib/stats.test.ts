import { describe, expect, it } from 'vitest';
import type { Session } from '../api/types';
import { dayKey, streak, timeByDay, weekStart } from './stats';

const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
const s = (startedAt: number, endedAt: number | null): Session => ({ id: '', topicId: null, pageId: null, sourceId: null, note: '', startedAt, endedAt });

describe('estatísticas', () => {
  it('divide sessão que atravessa a meia-noite', () => {
    const days = timeByDay([s(at(10, 23, 30), at(11, 0, 45))], at(12, 0));
    expect(days.get('2026-11-10')).toBe(30 * 60_000);
    expect(days.get('2026-11-11')).toBe(45 * 60_000);
  });

  it('semana começa na segunda', () => {
    expect(dayKey(weekStart(at(29, 15)))).toBe('2026-11-23'); // domingo
    expect(dayKey(weekStart(at(23, 0)))).toBe('2026-11-23');
  });

  it('sequência tolera o dia de hoje ainda vazio', () => {
    const days = new Map([['2026-11-24', 1], ['2026-11-25', 1]]);
    expect(streak(days, at(26, 9))).toBe(2);
    expect(streak(days, at(27, 9))).toBe(0);
  });
});
