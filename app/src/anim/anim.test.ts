import { describe, expect, it } from 'vitest';
import { layout3d } from './layout3d';
import { TEMPLATES } from './templates';
import { edgeMark, itemKeys, layoutFlow, layoutGraph, parseAnim, type Anim } from './types';

const defaults = (t: (typeof TEMPLATES)[number]) => Object.fromEntries(t.fields.map((f) => [f.key, f.initial]));

describe('modelos', () => {
  for (const t of TEMPLATES) {
    it(`${t.label} gera uma cena válida`, () => {
      const a = t.build(defaults(t));
      // o que o modelo gera passa pelo mesmo filtro que o JSON do Claude
      expect(parseAnim(JSON.parse(JSON.stringify(a)))).toEqual(a);
      expect(a.steps.length).toBeGreaterThan(2);
      const lines = a.code!.source.split('\n').length;
      for (const s of a.steps) if (s.line) expect(s.line).toBeLessThanOrEqual(lines);
    });
  }

  it('as ordenações terminam ordenadas', () => {
    for (const id of ['bubble', 'insertion', 'selection']) {
      const a = TEMPLATES.find((t) => t.id === id)!.build({ values: '9 3 7 3 1 8' }) as Extract<Anim, { kind: 'array' }>;
      expect(a.steps.at(-1)!.values).toEqual([1, 3, 3, 7, 8, 9]);
    }
  });

  it('busca binária acha o alvo ou diz que não está', () => {
    const t = TEMPLATES.find((x) => x.id === 'binary')!;
    expect(t.build({ values: '1 3 5 7 9', target: '7' }).steps.at(-1)!.note).toMatch(/Achou 7 na posição 3/);
    expect(t.build({ values: '1 3 5 7 9', target: '4' }).steps.at(-1)!.note).toMatch(/não está/);
  });

  it('BFS visita por camadas', () => {
    const a = TEMPLATES.find((x) => x.id === 'bfs')!.build({ edges: 'A-B, A-C, B-D', start: 'A' });
    const order = a.steps.filter((s) => s.note?.startsWith('Tira')).map((s) => s.note!.split(' ')[1]);
    expect(order).toEqual(['A', 'B', 'C', 'D']);
  });

  it('árvore de busca põe em ordem da esquerda para a direita', () => {
    const a = TEMPLATES.find((x) => x.id === 'bst')!.build({ values: '5 2 8 1' }) as Extract<Anim, { kind: 'graph' }>;
    const byX = [...a.nodes].sort((p, q) => p.x! - q.x!).map((n) => n.label);
    expect(byX).toEqual(['1', '2', '5', '8']);
    expect(a.steps[0]!.show).toEqual(['n0']);
  });

  it('fatorial empilha n quadros e desempilha tudo', () => {
    const a = TEMPLATES.find((x) => x.id === 'factorial')!.build({ n: '4' }) as Extract<Anim, { kind: 'stack' }>;
    expect(Math.max(...a.steps.map((s) => s.frames.length))).toBe(4);
    expect(a.steps.at(-1)!.frames).toEqual([]);
    expect(a.steps.at(-1)!.note).toMatch(/= 24/);
  });

  it('entrada ruim vira mensagem em português', () => {
    expect(() => TEMPLATES[0]!.build({ values: '1 x 3' })).toThrow('"x" não é um número');
    expect(() => TEMPLATES.find((x) => x.id === 'bfs')!.build({ edges: 'A-B', start: 'Z' })).toThrow('"Z" não está');
  });
});

describe('parseAnim', () => {
  it('recusa formatos errados', () => {
    expect(() => parseAnim({ kind: 'video', steps: [{}] })).toThrow('kind');
    expect(() => parseAnim({ kind: 'array', steps: [] })).toThrow('pelo menos um passo');
    expect(() => parseAnim({ kind: 'array', steps: [{ values: [1], marks: { 0: 'pisca' } }] })).toThrow('"pisca"');
    expect(() => parseAnim({ kind: 'graph', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'b' }], steps: [{}] })).toThrow('Aresta 1');
    expect(() => parseAnim({ kind: 'array', steps: [{ values: [1], line: 0 }] })).toThrow('line');
  });

  it('descarta campos desconhecidos', () => {
    const a = parseAnim({ kind: 'stack', view: '3d', onclick: 'x', steps: [{ frames: [{ name: 'f', evil: 1 }] }] });
    expect(a).toEqual({ kind: 'stack', steps: [{ frames: [{ name: 'f' }] }] });
  });

  it('grafo sem posições cai no círculo', () => {
    const a = parseAnim({ kind: 'graph', nodes: [{ id: 'a' }, { id: 'b' }], edges: [], steps: [{}] });
    expect(a.kind === 'graph' && a.layout).toBe('circle');
  });
});

describe('auxiliares', () => {
  it('itemKeys mantém a identidade de valores repetidos', () => {
    expect(itemKeys([3, 1, 3])).toEqual(['number:3#0', 'number:1#0', 'number:3#1']);
  });

  it('edgeMark aceita os dois sentidos sem direção, e o destaque atual ganha', () => {
    const e = { from: 'a', to: 'b' };
    expect(edgeMark({ edges: { 'b>a': 'used' } }, e)).toBe('used');
    expect(edgeMark({ edges: { 'b>a': 'used' } }, e, true)).toBeUndefined();
    expect(edgeMark({ edges: { 'a>b': 'used', 'b>a': 'active' } }, e)).toBe('active');
  });

  it('layout de árvore e 3D são estáveis e finitos', () => {
    const a = parseAnim({
      kind: 'graph',
      layout: 'tree',
      nodes: ['r', 'a', 'b', 'c'].map((id) => ({ id })),
      edges: [
        { from: 'r', to: 'a' },
        { from: 'r', to: 'b' },
        { from: 'a', to: 'c' },
      ],
      steps: [{}],
    }) as Extract<Anim, { kind: 'graph' }>;
    const flat = layoutGraph(a);
    expect(flat.get('r')!.y).toBe(0);
    expect(flat.get('c')!.y).toBe(1);
    const p1 = layout3d(a);
    const p2 = layout3d(a);
    for (const [id, p] of p1) {
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(p.equals(p2.get(id)!)).toBe(true);
    }
    // camadas continuam de cima para baixo
    expect(p1.get('r')!.y).toBeGreaterThan(p1.get('c')!.y);
  });
});

describe('arquitetura', () => {
  type Flow = Extract<Anim, { kind: 'flow' }>;
  const build = (id: string, input: Record<string, string> = {}) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    return t.build({ ...defaults(t), ...input }) as Flow;
  };
  const sentTo = (a: Flow) => a.steps.flatMap((s) => (s.packets ?? []).filter((p) => p.from === 'lb' && p.kind === 'request').map((p) => p.to));

  it('round robin alterna e pula o servidor que caiu', () => {
    const a = build('lb', { algo: 'rr', servers: '3', requests: '8', fail: '2' });
    const order = sentTo(a);
    expect(order.slice(0, 3)).toEqual(['s1', 's2', 's3']);
    const fell = a.steps.findIndex((s) => s.nodes?.s2 === 'down');
    expect(fell).toBeGreaterThan(0);
    const after = a.steps.slice(fell).flatMap((s) => (s.packets ?? []).filter((p) => p.from === 'lb' && p.to === 's2' && p.kind === 'request'));
    expect(after).toEqual([]);
    expect(order).toHaveLength(8);
  });

  it('least_conn evita o servidor ocupado', () => {
    const a = build('lb', { algo: 'least', servers: '2', requests: '4', fail: '0' });
    // a #1 é pesada (4 tiques) e fica em s1: as seguintes vão para s2 enquanto ela roda
    expect(sentTo(a).slice(0, 3)).toEqual(['s1', 's2', 's2']);
    expect(a.code!.source).toContain('least_conn');
  });

  it('hop encadeia cliente → LB → servidor no mesmo passo', () => {
    const a = build('lb');
    const s = a.steps.find((x) => x.packets?.some((p) => p.from === 'c'))!;
    expect(s.packets!.find((p) => p.from === 'c')!.hop).toBeUndefined();
    expect(s.packets!.find((p) => p.from === 'lb' && p.kind === 'request')!.hop).toBe(1);
  });

  it('fila: consumer que cai devolve a mensagem e tudo é processado', () => {
    const a = build('queue', { messages: '8', consumers: '2', crash: 'sim' });
    expect(a.steps.some((s) => s.packets?.some((p) => p.kind === 'error' && p.label?.endsWith('volta')))).toBe(true);
    const acks = a.steps.flatMap((s) => s.packets ?? []).filter((p) => p.label?.startsWith('ack ')).map((p) => p.label);
    expect(new Set(acks).size).toBe(8);
    expect(a.steps.at(-1)!.items!.q).toEqual([]);
  });

  it('cache: só a primeira leitura de cada chave vai ao banco', () => {
    const a = build('cache', { keys: 'a b a a b' });
    const selects = a.steps.flatMap((s) => s.packets ?? []).filter((p) => p.label === 'SELECT');
    expect(selects).toHaveLength(2);
    expect(a.steps.at(-1)!.labels!.cache).toBe('3 acertos');
  });

  it('pub/sub entrega a todos, inclusive ao que estava fora', () => {
    const a = build('pubsub', { events: '3', subs: 'A, B' });
    expect(a.steps.at(-1)!.labels).toEqual({ sub0: '3 recebidos', sub1: '3 recebidos' });
  });

  it('layoutFlow põe colunas pelas ligações', () => {
    const pos = layoutFlow(build('lb', { servers: '2' }));
    expect(pos.get('c')!.x).toBe(0);
    expect(pos.get('lb')!.x).toBe(0.5);
    expect(pos.get('s1')!.x).toBe(1);
    expect(pos.get('s1')!.y).not.toBe(pos.get('s2')!.y);
  });
});
