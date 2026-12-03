// Modelos prontos: cada um executa o algoritmo de verdade sobre a entrada da
// pessoa e grava uma foto por passo. O bloco guarda só o resultado (a cena),
// então mudar um modelo aqui não altera animações já criadas.
import { cacheAside, loadBalancer, pubSub, queueConsumers } from './architecture';
import type { Anim, ArrayMark, ArrayStep, Frame, GraphEdge, GraphNode, GraphStep, NodeMark, StackStep } from './types';

export interface Field {
  key: string;
  label: string;
  initial: string;
  hint?: string;
  /** vira uma lista de escolha */
  options?: { value: string; label: string }[];
}

export interface Template {
  id: string;
  label: string;
  group: string;
  fields: Field[];
  /** aceita 3D */
  can3d: boolean;
  build(input: Record<string, string>): Anim;
}

const py = (source: string) => ({ lang: 'python', source: source.replace(/^\n/, '') });

function numbers(text: string, min = 2, max = 16): number[] {
  const list = text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((t) => {
      const n = Number(t.replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error(`"${t}" não é um número.`);
      return n;
    });
  if (list.length < min || list.length > max) throw new Error(`Use de ${min} a ${max} números.`);
  return list;
}

function int(text: string, lo: number, hi: number, what: string): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}: use um inteiro de ${lo} a ${hi}.`);
  return n;
}

const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);
const markAll = (idx: number[], m: ArrayMark, base: Record<string, ArrayMark> = {}) => {
  const out = { ...base };
  for (const i of idx) out[i] = m;
  return out;
};

// ---------- ordenação ----------

const bubble: Template = {
  id: 'bubble',
  label: 'Bubble sort',
  group: 'Ordenação',
  can3d: true,
  fields: [{ key: 'values', label: 'Valores', initial: '5 2 8 1 9 3 7' }],
  build(input) {
    const v = numbers(input.values!);
    const n = v.length;
    const steps: ArrayStep[] = [];
    const done = new Set<number>();
    const snap = (s: Omit<ArrayStep, 'values'>) => steps.push({ values: [...v], ...s, marks: markAll([...done], 'done', s.marks) });
    snap({ line: 2, note: `Começamos com ${n} valores. A cada volta, o maior que ainda falta "borbulha" até o fim.` });
    for (let i = 0; i < n; i++) {
      let swapped = false;
      for (let j = 0; j < n - 1 - i; j++) {
        snap({ line: 5, marks: { [j]: 'compare', [j + 1]: 'compare' }, pointers: { j }, note: `${v[j]} > ${v[j + 1]}?` });
        if (v[j]! > v[j + 1]!) {
          [v[j], v[j + 1]] = [v[j + 1]!, v[j]!];
          swapped = true;
          snap({ line: 6, marks: { [j]: 'swap', [j + 1]: 'swap' }, pointers: { j }, note: `Sim: troca. ${v[j + 1]} vai para a direita.` });
        }
      }
      done.add(n - 1 - i);
      if (!swapped) {
        range(0, n).forEach((k) => done.add(k));
        snap({ line: 3, note: `Nenhuma troca nesta volta: o vetor já está ordenado.` });
        break;
      }
      snap({ line: 3, note: `Fim da volta ${i + 1}: ${v[n - 1 - i]} está na posição final.` });
    }
    snap({ line: 7, note: 'Ordenado. Pior caso: O(n²) comparações.' });
    return {
      kind: 'array',
      title: 'Bubble sort',
      code: py(`
def bubble_sort(v):
    n = len(v)
    for i in range(n):
        for j in range(n - 1 - i):
            if v[j] > v[j + 1]:
                v[j], v[j + 1] = v[j + 1], v[j]
    return v`),
      steps,
    };
  },
};

const insertion: Template = {
  id: 'insertion',
  label: 'Insertion sort',
  group: 'Ordenação',
  can3d: true,
  fields: [{ key: 'values', label: 'Valores', initial: '6 3 9 1 5 2' }],
  build(input) {
    const v = numbers(input.values!);
    const steps: ArrayStep[] = [];
    const snap = (s: Omit<ArrayStep, 'values'>, sortedUpTo: number) =>
      steps.push({ values: [...v], ...s, marks: markAll(range(0, sortedUpTo + 1), 'done', s.marks) });
    snap({ line: 2, note: 'A parte da esquerda vai ficando ordenada; cada novo valor é inserido no lugar certo dela.' }, 0);
    for (let i = 1; i < v.length; i++) {
      let j = i;
      snap({ line: 3, marks: { [i]: 'active' }, pointers: { i }, note: `Pegamos ${v[i]} para inserir na parte ordenada.` }, i - 1);
      while (j > 0) {
        snap({ line: 4, marks: { [j - 1]: 'compare', [j]: 'compare' }, pointers: { i, j }, note: `${v[j - 1]} > ${v[j]}?` }, i - 1);
        if (!(v[j - 1]! > v[j]!)) break;
        [v[j - 1], v[j]] = [v[j]!, v[j - 1]!];
        snap({ line: 5, marks: { [j - 1]: 'swap', [j]: 'swap' }, pointers: { i, j }, note: `Sim: ${v[j - 1]} anda uma casa para a esquerda.` }, i - 1);
        j--;
      }
      snap({ line: 2, note: `${v[j]} está no lugar. Parte ordenada: ${i + 1} valores.` }, i);
    }
    snap({ line: 7, note: 'Ordenado. Ótimo para vetores quase ordenados: O(n) no melhor caso.' }, v.length - 1);
    return {
      kind: 'array',
      title: 'Insertion sort',
      code: py(`
def insertion_sort(v):
    for i in range(1, len(v)):
        j = i
        while j > 0 and v[j - 1] > v[j]:
            v[j - 1], v[j] = v[j], v[j - 1]
            j -= 1
    return v`),
      steps,
    };
  },
};

const selection: Template = {
  id: 'selection',
  label: 'Selection sort',
  group: 'Ordenação',
  can3d: true,
  fields: [{ key: 'values', label: 'Valores', initial: '7 4 9 2 6 1' }],
  build(input) {
    const v = numbers(input.values!);
    const n = v.length;
    const steps: ArrayStep[] = [];
    const snap = (s: Omit<ArrayStep, 'values'>, doneUpTo: number) => steps.push({ values: [...v], ...s, marks: markAll(range(0, doneUpTo), 'done', s.marks) });
    snap({ line: 2, note: 'A cada volta, procuramos o menor valor do que falta e o trazemos para a frente.' }, 0);
    for (let i = 0; i < n - 1; i++) {
      let min = i;
      snap({ line: 4, marks: { [i]: 'active' }, pointers: { i, menor: min }, note: `Por enquanto, o menor é ${v[min]}.` }, i);
      for (let j = i + 1; j < n; j++) {
        snap({ line: 6, marks: { [min]: 'active', [j]: 'compare' }, pointers: { i, j, menor: min }, note: `${v[j]} < ${v[min]}?` }, i);
        if (v[j]! < v[min]!) {
          min = j;
          snap({ line: 7, marks: { [min]: 'active' }, pointers: { i, j, menor: min }, note: `Sim: o menor agora é ${v[min]}.` }, i);
        }
      }
      [v[i], v[min]] = [v[min]!, v[i]!];
      snap({ line: 8, marks: { [i]: 'swap', [min]: 'swap' }, pointers: { i, menor: min }, note: `${v[i]} vai para a posição ${i}.` }, i);
    }
    snap({ line: 9, note: 'Ordenado. Sempre O(n²) comparações, mas no máximo n − 1 trocas.' }, n);
    return {
      kind: 'array',
      title: 'Selection sort',
      code: py(`
def selection_sort(v):
    n = len(v)
    for i in range(n - 1):
        menor = i
        for j in range(i + 1, n):
            if v[j] < v[menor]:
                menor = j
        v[i], v[menor] = v[menor], v[i]
    return v`),
      steps,
    };
  },
};

const binarySearch: Template = {
  id: 'binary',
  label: 'Busca binária',
  group: 'Busca',
  can3d: true,
  fields: [
    { key: 'values', label: 'Valores (serão ordenados)', initial: '3 8 12 17 23 31 42 55 61 74' },
    { key: 'target', label: 'Procurar', initial: '42' },
  ],
  build(input) {
    const v = numbers(input.values!, 1, 32).sort((a, b) => a - b);
    const target = numbers(input.target!, 1, 1)[0]!;
    const steps: ArrayStep[] = [];
    const outside = (lo: number, hi: number) => markAll(range(0, v.length).filter((k) => k < lo || k > hi), 'muted');
    let lo = 0;
    let hi = v.length - 1;
    steps.push({ values: v, line: 2, pointers: { lo, hi }, note: `Procurando ${target}. O vetor precisa estar ordenado.` });
    let found = -1;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      steps.push({ values: v, line: 4, marks: { ...outside(lo, hi), [mid]: 'active' }, pointers: { lo, mid, hi }, note: `Meio do intervalo: posição ${mid}, valor ${v[mid]}.` });
      if (v[mid] === target) {
        found = mid;
        steps.push({ values: v, line: 6, marks: { ...outside(mid, mid), [mid]: 'done' }, pointers: { mid }, note: `Achou ${target} na posição ${mid}.` });
        break;
      }
      if (v[mid]! < target) {
        lo = mid + 1;
        steps.push({ values: v, line: 8, marks: outside(lo, hi), pointers: { lo, hi }, note: `${v[mid]} < ${target}: descarta a metade da esquerda.` });
      } else {
        hi = mid - 1;
        steps.push({ values: v, line: 10, marks: outside(lo, hi), pointers: { lo, hi }, note: `${v[mid]} > ${target}: descarta a metade da direita.` });
      }
    }
    if (found < 0) steps.push({ values: v, line: 11, marks: outside(1, 0), note: `${target} não está no vetor. Foram ${steps.length - 1} passos: O(log n).` });
    return {
      kind: 'array',
      title: `Busca binária por ${target}`,
      code: py(`
def busca_binaria(v, alvo):
    lo, hi = 0, len(v) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if v[mid] == alvo:
            return mid
        if v[mid] < alvo:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1`),
      steps,
    };
  },
};

// ---------- grafos ----------

function parseGraph(text: string) {
  const adj = new Map<string, string[]>();
  const edges: GraphEdge[] = [];
  const add = (a: string) => adj.has(a) || adj.set(a, []);
  for (const part of text.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean)) {
    const m = part.match(/^([^\s-]+)\s*-\s*([^\s-]+)$/);
    if (!m) {
      if (/^[^\s-]+$/.test(part)) add(part);
      else throw new Error(`"${part}" não é uma aresta. Escreva como A-B, separadas por vírgula.`);
      continue;
    }
    const [, a, b] = m as unknown as [string, string, string];
    add(a);
    add(b);
    if (adj.get(a)!.includes(b)) continue;
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
    edges.push({ from: a, to: b });
  }
  if (adj.size < 2) throw new Error('O grafo precisa de pelo menos 2 nós.');
  if (adj.size > 40) throw new Error('No máximo 40 nós.');
  return { adj, edges };
}

/** camadas pela distância a partir do início: deixa o BFS e o DFS fáceis de ler */
function levelNodes(adj: Map<string, string[]>, start: string): GraphNode[] {
  const level = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const n = queue.shift()!;
    for (const m of adj.get(n)!) if (!level.has(m)) (level.set(m, level.get(n)! + 1), queue.push(m));
  }
  const deepest = Math.max(...level.values());
  for (const n of adj.keys()) if (!level.has(n)) level.set(n, deepest + 1);
  const rows = new Map<number, string[]>();
  for (const [n, l] of level) rows.set(l, [...(rows.get(l) ?? []), n]);
  const widest = Math.max(...[...rows.values()].map((r) => r.length));
  return [...adj.keys()].map((id) => {
    const row = rows.get(level.get(id)!)!;
    return { id, x: ((row.indexOf(id) + 0.5) / row.length) * widest, y: level.get(id)! };
  });
}

const graphFields: Field[] = [
  { key: 'edges', label: 'Arestas', initial: 'A-B, A-C, B-D, B-E, C-F, E-F, D-G', hint: 'A-B, separadas por vírgula' },
  { key: 'start', label: 'Começar em', initial: 'A' },
];

function graphInput(input: Record<string, string>) {
  const { adj, edges } = parseGraph(input.edges!);
  const start = input.start!.trim();
  if (!adj.has(start)) throw new Error(`O nó "${start}" não está no grafo.`);
  return { adj, edges, start, nodes: levelNodes(adj, start) };
}

const bfs: Template = {
  id: 'bfs',
  label: 'Busca em largura (BFS)',
  group: 'Grafos',
  can3d: true,
  fields: graphFields,
  build(input) {
    const { adj, edges, start, nodes } = graphInput(input);
    const steps: GraphStep[] = [];
    const mark: Record<string, NodeMark> = {};
    const used: Record<string, 'used' | 'active'> = {};
    const visited = new Set([start]);
    const queue = [start];
    const snap = (s: Omit<GraphStep, 'nodes' | 'edges' | 'list'>, extra: { node?: Record<string, NodeMark>; edge?: Record<string, 'active'> } = {}) =>
      steps.push({ ...s, nodes: { ...mark, ...extra.node }, edges: { ...used, ...extra.edge }, list: { name: 'fila', items: [...queue] } });
    mark[start] = 'frontier';
    snap({ line: 3, note: `${start} entra na fila. O BFS visita os nós por camadas: primeiro os vizinhos, depois os vizinhos dos vizinhos.` });
    while (queue.length) {
      const n = queue.shift()!;
      mark[n] = 'current';
      snap({ line: 5, note: `Tira ${n} da frente da fila.` });
      for (const m of adj.get(n)!) {
        if (visited.has(m)) {
          snap({ line: 7, note: `${m} já foi visto: ignora.` }, { edge: { [`${n}>${m}`]: 'active' } });
          continue;
        }
        visited.add(m);
        queue.push(m);
        mark[m] = 'frontier';
        used[`${n}>${m}`] = 'used';
        snap({ line: 9, note: `${m} é novo: marca e põe no fim da fila.` });
      }
      mark[n] = 'visited';
    }
    snap({ line: 4, note: 'Fila vazia: todos os nós alcançáveis foram visitados. As arestas destacadas formam a árvore do BFS. O(V + E).' });
    return {
      kind: 'graph',
      title: `BFS a partir de ${start}`,
      nodes,
      edges,
      layout: 'manual',
      code: py(`
def bfs(grafo, inicio):
    visitados = {inicio}
    fila = deque([inicio])
    while fila:
        no = fila.popleft()
        for vizinho in grafo[no]:
            if vizinho not in visitados:
                visitados.add(vizinho)
                fila.append(vizinho)`),
      steps,
    };
  },
};

const dfs: Template = {
  id: 'dfs',
  label: 'Busca em profundidade (DFS)',
  group: 'Grafos',
  can3d: true,
  fields: graphFields,
  build(input) {
    const { adj, edges, start, nodes } = graphInput(input);
    const steps: GraphStep[] = [];
    const mark: Record<string, NodeMark> = {};
    const used: Record<string, 'used'> = {};
    const path: string[] = [];
    const visited = new Set<string>();
    const snap = (s: Omit<GraphStep, 'nodes' | 'edges' | 'list'>, edge?: string) =>
      steps.push({ ...s, nodes: { ...mark }, edges: edge ? { ...used, [edge]: 'active' } : { ...used }, list: { name: 'pilha de chamadas', items: [...path] } });
    const visit = (n: string) => {
      visited.add(n);
      path.push(n);
      if (path.length > 1) mark[path.at(-2)!] = 'frontier';
      mark[n] = 'current';
      snap({ line: 2, note: `dfs(${n}): marca ${n} como visitado.` });
      for (const m of adj.get(n)!) {
        if (visited.has(m)) {
          snap({ line: 4, note: `${m} já foi visitado: ignora.` }, `${n}>${m}`);
          continue;
        }
        used[`${n}>${m}`] = 'used';
        snap({ line: 5, note: `${m} é novo: desce até ele antes de olhar os outros vizinhos de ${n}.` });
        visit(m);
        mark[n] = 'current';
        snap({ line: 3, note: `Voltou para ${n}.` });
      }
      mark[n] = 'visited';
      path.pop();
      if (path.length) mark[path.at(-1)!] = 'current';
      snap({ line: 3, note: `${n} não tem mais vizinhos novos: termina dfs(${n}).` });
    };
    visit(start);
    snap({ note: 'Fim. O DFS vai o mais fundo possível antes de voltar. O(V + E).' });
    return {
      kind: 'graph',
      title: `DFS a partir de ${start}`,
      nodes,
      edges,
      layout: 'manual',
      code: py(`
def dfs(grafo, no, visitados):
    visitados.add(no)
    for vizinho in grafo[no]:
        if vizinho not in visitados:
            dfs(grafo, vizinho, visitados)`),
      steps,
    };
  },
};

const bst: Template = {
  id: 'bst',
  label: 'Árvore binária de busca',
  group: 'Árvores',
  can3d: true,
  fields: [{ key: 'values', label: 'Inserir, em ordem', initial: '50 30 70 20 40 60 80 35' }],
  build(input) {
    const values = numbers(input.values!, 1, 31);
    type N = { id: string; v: number; l?: N; r?: N; depth: number };
    let root: N | undefined;
    const all: N[] = [];
    const steps: GraphStep[] = [];
    const shown: string[] = [];
    const used: Record<string, 'used'> = {};
    const snap = (s: Omit<GraphStep, 'show' | 'edges'>, node: Record<string, NodeMark> = {}) => steps.push({ ...s, nodes: node, show: [...shown], edges: { ...used } });
    values.forEach((v, k) => {
      const created: N = { id: `n${k}`, v, depth: 0 };
      all.push(created);
      if (!root) {
        root = created;
        shown.push(created.id);
        snap({ line: 3, note: `Árvore vazia: ${v} vira a raiz.` }, { [created.id]: 'found' });
        return;
      }
      let cur = root;
      for (;;) {
        const left = v < cur.v;
        snap({ line: left ? 5 : 7, note: `${v} ${left ? '<' : '≥'} ${cur.v}: vai para a ${left ? 'esquerda' : 'direita'}.` }, { [cur.id]: 'current' });
        const next = left ? cur.l : cur.r;
        if (next) {
          cur = next;
          continue;
        }
        created.depth = cur.depth + 1;
        if (left) cur.l = created;
        else cur.r = created;
        shown.push(created.id);
        used[`${cur.id}>${created.id}`] = 'used';
        snap({ line: 3, note: `Lugar vazio: ${v} entra como filho ${left ? 'esquerdo' : 'direito'} de ${cur.v}.` }, { [created.id]: 'found' });
        break;
      }
    });
    // x pela ordem em-ordem (esquerda → direita), y pela profundidade
    const order: N[] = [];
    const walk = (n?: N): void => {
      if (!n) return;
      walk(n.l);
      order.push(n);
      walk(n.r);
    };
    walk(root);
    const nodes: GraphNode[] = all.map((n) => ({ id: n.id, label: String(n.v), x: order.indexOf(n), y: n.depth }));
    const edges: GraphEdge[] = all.flatMap((n) => [n.l, n.r].filter((c): c is N => !!c).map((c) => ({ from: n.id, to: c.id })));
    const height = Math.max(...all.map((n) => n.depth)) + 1;
    snap({ line: 8, note: `Pronto: ${all.length} nós, altura ${height}. Percorrer em ordem dá os valores ordenados: ${order.map((n) => n.v).join(', ')}.` });
    return {
      kind: 'graph',
      title: 'Inserção em árvore binária de busca',
      nodes,
      edges,
      directed: true,
      layout: 'manual',
      code: py(`
def inserir(raiz, valor):
    if raiz is None:
        return No(valor)
    if valor < raiz.valor:
        raiz.esq = inserir(raiz.esq, valor)
    else:
        raiz.dir = inserir(raiz.dir, valor)
    return raiz`),
      steps,
    };
  },
};

// ---------- recursão ----------

const factorial: Template = {
  id: 'factorial',
  label: 'Recursão: fatorial',
  group: 'Recursão',
  can3d: false,
  fields: [{ key: 'n', label: 'n', initial: '5' }],
  build(input) {
    const n = int(input.n!, 0, 12, 'n');
    const steps: StackStep[] = [];
    const frames: Frame[] = [];
    const snap = (line: number, note: string) => steps.push({ line, note, frames: frames.map((f) => ({ ...f, vars: { ...f.vars } })) });
    const call = (k: number): number => {
      frames.push({ name: `fatorial(${k})`, vars: { n: k } });
      snap(2, `Chamou fatorial(${k}): um quadro novo entra no topo da pilha.`);
      let r: number;
      if (k <= 1) {
        r = 1;
        frames.at(-1)!.ret = r;
        snap(3, `Caso base: n = ${k}, devolve 1. Agora a pilha começa a desfazer.`);
      } else {
        snap(4, `Ainda não dá para calcular ${k} × fatorial(${k - 1}): precisa esperar a chamada de baixo.`);
        const sub = call(k - 1);
        r = k * sub;
        frames.at(-1)!.vars!['fatorial(n-1)'] = sub;
        frames.at(-1)!.ret = r;
        snap(4, `fatorial(${k - 1}) voltou ${sub}. Então ${k} × ${sub} = ${r}.`);
      }
      frames.pop();
      return r;
    };
    const result = call(n);
    snap(4, `fatorial(${n}) = ${result}. Foram ${Math.max(n, 1)} quadros empilhados: memória O(n).`);
    return {
      kind: 'stack',
      title: `fatorial(${n})`,
      code: py(`
def fatorial(n):
    if n <= 1:
        return 1
    return n * fatorial(n - 1)`),
      steps,
    };
  },
};

const fibonacci: Template = {
  id: 'fib',
  label: 'Recursão: Fibonacci',
  group: 'Recursão',
  can3d: false,
  fields: [{ key: 'n', label: 'n', initial: '4' }],
  build(input) {
    const n = int(input.n!, 0, 7, 'n');
    const steps: StackStep[] = [];
    const frames: Frame[] = [];
    let calls = 0;
    const snap = (line: number, note: string) => steps.push({ line, note, frames: frames.map((f) => ({ ...f, vars: { ...f.vars } })) });
    const call = (k: number): number => {
      calls++;
      frames.push({ name: `fib(${k})`, vars: { n: k } });
      snap(2, `Chamou fib(${k}).`);
      let r: number;
      if (k < 2) {
        r = k;
        frames.at(-1)!.ret = r;
        snap(3, `Caso base: fib(${k}) = ${k}.`);
      } else {
        const a = call(k - 1);
        frames.at(-1)!.vars!['fib(n-1)'] = a;
        snap(4, `fib(${k - 1}) = ${a}. Agora calcula fib(${k - 2}).`);
        const b = call(k - 2);
        r = a + b;
        frames.at(-1)!.vars!['fib(n-2)'] = b;
        frames.at(-1)!.ret = r;
        snap(4, `${a} + ${b} = ${r}.`);
      }
      frames.pop();
      return r;
    };
    const result = call(n);
    snap(4, `fib(${n}) = ${result}, com ${calls} chamadas. Os mesmos valores são recalculados várias vezes: O(2ⁿ). Memoização resolve.`);
    return {
      kind: 'stack',
      title: `fib(${n})`,
      code: py(`
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)`),
      steps,
    };
  },
};

export const TEMPLATES: Template[] = [bubble, insertion, selection, binarySearch, bfs, dfs, bst, factorial, fibonacci, loadBalancer, queueConsumers, cacheAside, pubSub];

export const defaultAnim = (): Anim => bubble.build({ values: bubble.fields[0]!.initial });
