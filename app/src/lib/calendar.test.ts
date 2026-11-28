import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../api/types';
import { addDays, layoutDay, occurrences, timedOn, weekOf } from './calendar';

const at = (day: string, h: number, m = 0) => {
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y!, mo! - 1, d!, h, m).getTime();
};
const ev = (p: Partial<CalEvent>): CalEvent => ({
  id: 'e', spaceId: null, taskId: null, title: 't', notes: '', allDay: false, startAt: 0, endAt: 0,
  startDate: '', endDate: '', tz: '', repeat: '', repeatUntil: '', exdates: [], ...p,
});

describe('agenda', () => {
  it('semana começa na segunda, inclusive vista do domingo', () => {
    expect(weekOf('2026-11-29')).toBe('2026-11-23');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('dias úteis pulam fim de semana, respeitam exceções e limite', () => {
    const daily = ev({ startAt: at('2026-11-23', 9), endAt: at('2026-11-23', 9, 15), repeat: 'weekdays', exdates: ['2026-11-25'], repeatUntil: '2026-12-01' });
    const days = occurrences([daily], '2026-11-23', '2026-12-06').map((o) => o.date);
    expect(days).toEqual(['2026-11-23', '2026-11-24', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01']);
    expect(occurrences([daily], '2026-11-24', '2026-11-24')[0]!.start).toBe(at('2026-11-24', 9));
  });

  it('semanal e mensal; mês sem o dia é pulado', () => {
    const weekly = ev({ startAt: at('2026-11-02', 14), endAt: at('2026-11-02', 15), repeat: 'weekly' });
    expect(occurrences([weekly], '2026-11-01', '2026-11-30').map((o) => o.date)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    const monthly = ev({ allDay: true, startDate: '2026-01-31', endDate: '2026-01-31', repeat: 'monthly' });
    expect(occurrences([monthly], '2026-01-01', '2026-04-30').map((o) => o.date)).toEqual(['2026-01-31', '2026-03-31']);
  });

  it('evento de vários dias aparece mesmo começando antes do intervalo', () => {
    const trip = ev({ allDay: true, startDate: '2026-11-20', endDate: '2026-11-24' });
    expect(occurrences([trip], '2026-11-23', '2026-11-29')).toHaveLength(1);
    const late = ev({ startAt: at('2026-11-22', 23), endAt: at('2026-11-23', 1) });
    const occ = occurrences([late], '2026-11-23', '2026-11-29');
    expect(timedOn(occ, '2026-11-23')).toHaveLength(1);
  });

  it('sobreposições ficam lado a lado e conflitos são só entre espaços diferentes', () => {
    const list = occurrences(
      [
        ev({ id: 'a', spaceId: 'w1', startAt: at('2026-11-23', 9), endAt: at('2026-11-23', 10) }),
        ev({ id: 'b', spaceId: 'w1', startAt: at('2026-11-23', 9, 30), endAt: at('2026-11-23', 11) }),
        ev({ id: 'c', spaceId: 'w2', startAt: at('2026-11-23', 10, 30), endAt: at('2026-11-23', 12) }),
        ev({ id: 'd', spaceId: 'w2', startAt: at('2026-11-23', 14), endAt: at('2026-11-23', 15) }),
      ],
      '2026-11-23',
      '2026-11-23',
    );
    const placed = Object.fromEntries(layoutDay(list).map((p) => [p.occ.event.id, p]));
    expect([placed.a!.col, placed.b!.col, placed.c!.col]).toEqual([0, 1, 0]);
    expect(placed.a!.cols).toBe(2);
    expect(placed.d!.cols).toBe(1);
    expect([placed.a!.conflict, placed.b!.conflict, placed.c!.conflict, placed.d!.conflict]).toEqual([false, true, true, false]);
  });
});
