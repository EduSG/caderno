import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../api/types';
import { occurrences } from './calendar';
import { between, deleteOps, dueState, scopeOps } from './planner';

const at = (day: string, h: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!, h).getTime();
};
const series: CalEvent = {
  id: 's', spaceId: 'w', taskId: null, title: 'Daily', notes: '', allDay: false,
  startAt: at('2026-11-23', 9), endAt: at('2026-11-23', 10), startDate: '', endDate: '', tz: '',
  repeat: 'daily', repeatUntil: '2026-12-31', exdates: ['2026-11-30', '2026-11-24'],
};
const occ = occurrences([series], '2026-11-26', '2026-11-26')[0]!;
const moved = { ...series, startAt: at('2026-11-26', 11), endAt: at('2026-11-26', 12) };

describe('edição de séries', () => {
  it('só esta: exceção na série e um avulso novo', () => {
    const ops = scopeOps(series, occ, moved, 'only');
    expect(ops[0]!.event.exdates).toContain('2026-11-26');
    expect(ops[1]).toMatchObject({ method: 'POST', event: { repeat: '', startAt: at('2026-11-26', 11) } });
  });
  it('esta e as próximas: corta a série e começa outra', () => {
    const ops = scopeOps(series, occ, moved, 'following');
    expect(ops[0]!.event.repeatUntil).toBe('2026-11-25');
    expect(ops[1]!.event).toMatchObject({ repeat: 'daily', repeatUntil: '2026-12-31', exdates: ['2026-11-30'] });
    const after = occurrences(ops.map((o) => ({ ...o.event, id: o.method })), '2026-11-23', '2026-11-28');
    expect(after.map((o) => [o.date, new Date(o.start).getHours()])).toEqual([[ '2026-11-23', 9], ['2026-11-25', 9], ['2026-11-26', 11], ['2026-11-27', 11], ['2026-11-28', 11]]);
  });
  it('todas: desloca a série inteira', () => {
    const [op] = scopeOps(series, occ, moved, 'all');
    expect(op!.event.startAt).toBe(at('2026-11-23', 11));
    expect(op!.event.endAt - op!.event.startAt).toBe(3_600_000);
  });
  it('excluir', () => {
    expect(deleteOps(series, occ, 'only')[0]!.event.exdates).toContain('2026-11-26');
    expect(deleteOps(series, occ, 'following')[0]!.event.repeatUntil).toBe('2026-11-25');
    expect(deleteOps(series, occ, 'all')[0]!.method).toBe('DELETE');
  });
});

describe('tarefas', () => {
  it('prazo e posição', () => {
    expect(dueState({ dueDate: '2026-11-26', status: 'a_fazer' }, '2026-11-27')).toBe('atrasada');
    expect(dueState({ dueDate: '2026-11-26', status: 'feito' }, '2026-11-27')).toBe('');
    expect(dueState({ dueDate: '2026-11-28', status: 'a_fazer' }, '2026-11-27')).toBe('amanha');
    expect([between(undefined, undefined), between(undefined, 5), between(5, undefined), between(1, 2)]).toEqual([0, 4, 6, 1.5]);
  });
});
