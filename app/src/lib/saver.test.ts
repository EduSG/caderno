import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Saver } from './saver';

describe('Saver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('junta edições e envia só a última, com a versão certa', async () => {
    const send = vi.fn(async (_: string, v: number) => v + 1);
    const s = new Saver<string>(1, send, () => false);
    s.push('a');
    s.push('ab');
    await vi.advanceTimersByTimeAsync(1000);
    s.push('abc');
    await vi.advanceTimersByTimeAsync(1000);
    expect(send.mock.calls).toEqual([['ab', 1], ['abc', 2]]);
    expect(s.state).toBe('saved');
  });

  it('flush espera o envio em andamento e manda o que veio depois', async () => {
    let release!: () => void;
    const sent: [string, number][] = [];
    const s = new Saver<string>(1, (d, v) => {
      sent.push([d, v]);
      return new Promise((r) => (release = () => r(v + 1)));
    }, () => false);
    s.push('a');
    const first = s.flush();
    s.push('b');
    const all = s.flush();
    release();
    await first;
    await vi.advanceTimersByTimeAsync(0);
    release();
    await all;
    expect(sent).toEqual([['a', 1], ['b', 2]]);
    expect(s.unsaved).toBe(false);
  });

  it('sem rede tenta de novo sem perder o rascunho', async () => {
    const send = vi.fn<(d: string, v: number) => Promise<number>>().mockRejectedValueOnce(new Error('rede')).mockResolvedValue(2);
    const s = new Saver<string>(1, send, () => false);
    s.push('a');
    await vi.advanceTimersByTimeAsync(700);
    expect(s.state).toBe('offline');
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenLastCalledWith('a', 1);
    expect(s.state).toBe('saved');
  });

  it('conflito pausa até sobrescrever', async () => {
    const send = vi.fn<(d: string, v: number) => Promise<number>>().mockRejectedValueOnce('409').mockResolvedValue(8);
    const s = new Saver<string>(1, send, (e) => e === '409');
    s.push('a');
    await vi.advanceTimersByTimeAsync(700);
    s.push('b');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send).toHaveBeenCalledTimes(1);
    await s.overwrite(7);
    expect(send).toHaveBeenLastCalledWith('b', 7);
    expect(s.state).toBe('saved');
  });
});
