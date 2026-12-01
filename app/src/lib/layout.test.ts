import { describe, expect, it } from 'vitest';
import type { Block } from '../api/types';
import { moveBlock, overlaps, placeBeside, resizeHeight, dropRect } from './layout';

const b = (id: string, x: number, y: number, w: number, h: number): Block => ({ id, type: 'text', x, y, w, h, data: {} });
const at = (list: Block[], id: string) => list.find((i) => i.id === id)!;
const noOverlap = (list: Block[]) => list.every((a, i) => list.slice(i + 1).every((c) => !overlaps(a, c)));

describe('grade da página', () => {
  it('não compacta: espaços deixados pela pessoa continuam', () => {
    const out = moveBlock([b('a', 0, 0, 12, 10), b('c', 0, 80, 12, 10)], 'a', { x: 12 });
    expect(at(out, 'c').y).toBe(80);
    expect(at(out, 'a').x).toBe(12);
  });

  it('o bloco arrastado fica onde foi solto e empurra os outros', () => {
    const out = moveBlock([b('a', 0, 0, 24, 10), b('c', 0, 10, 24, 10), b('d', 0, 20, 24, 10)], 'd', { y: 0 });
    expect(at(out, 'd').y).toBe(0);
    expect(noOverlap(out)).toBe(true);
  });

  it('não sai da grade', () => {
    const out = moveBlock([b('a', 0, 0, 12, 10)], 'a', { x: 99, y: -5, w: 1 });
    expect(at(out, 'a')).toMatchObject({ x: 20, y: 0, w: 4 });
  });

  it('crescer empurra só quem está abaixo, mantendo o espaçamento', () => {
    const list = [b('left', 0, 0, 12, 10), b('under', 0, 14, 12, 10), b('side', 12, 0, 12, 40)];
    const out = resizeHeight(list, 'left', 30);
    expect(at(out, 'under').y).toBe(34);
    expect(at(out, 'side').y).toBe(0);
    expect(resizeHeight(out, 'left', 10)).toEqual(list);
  });

  it('encolher uma coluna não joga o bloco largo por cima da outra', () => {
    const out = resizeHeight([b('l', 0, 0, 12, 30), b('r', 12, 0, 12, 30), b('wide', 0, 30, 24, 10)], 'l', 10);
    expect(at(out, 'wide').y).toBe(30);
    expect(noOverlap(out)).toBe(true);
  });

  it('ao lado divide a largura quando não há espaço', () => {
    const out = placeBeside([b('a', 0, 0, 24, 20), b('c', 0, 20, 24, 10)], 'a', b('n', 0, 0, 12, 40));
    expect(at(out, 'a').w).toBe(12);
    expect(at(out, 'n')).toMatchObject({ x: 12, y: 0, w: 12 });
    expect(noOverlap(out)).toBe(true);
  });

  it('ao lado aproveita o espaço livre', () => {
    const out = placeBeside([b('a', 0, 0, 10, 20)], 'a', b('n', 0, 0, 12, 40));
    expect(at(out, 'a').w).toBe(10);
    expect(at(out, 'n')).toMatchObject({ x: 10, w: 14 });
  });
});

describe('dropRect', () => {
  const block = (id: string, x: number, y: number, w: number, h: number) => ({ id, type: 'text' as const, x, y, w, h, data: {} });
  it('cai onde foi solto quando o lugar está livre', () => {
    expect(dropRect([], 12, 20, 12)).toMatchObject({ x: 6, y: 20, w: 12 });
    expect(dropRect([], 23, 0, 12)).toMatchObject({ x: 12, y: 0 });
  });
  it('solto sobre um bloco, vai para baixo dele sem tirá-lo do lugar', () => {
    const list = [block('a', 0, 0, 24, 20), block('b', 0, 20, 24, 10)];
    const rect = dropRect(list, 12, 5, 12);
    expect(rect.y).toBe(30);
  });
  it('não empurra quem começa acima do ponto', () => {
    const list = [block('a', 0, 0, 24, 20), block('b', 0, 40, 24, 10)];
    const rect = dropRect(list, 12, 5, 12);
    const next = moveBlock([...list, block('n', rect.x, rect.y, rect.w, 30)], 'n', {});
    expect(next.map((i) => [i.id, i.y])).toEqual([['a', 0], ['b', 50], ['n', 20]]);
  });
});
