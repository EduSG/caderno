// Animações de programação: um bloco guarda a cena como dados (nunca código),
// e cada passo é uma foto do estado. O player anima a passagem de uma foto
// para a seguinte. O mesmo formato vem do Claude pelo MCP (ver
// server/animation.go), por isso tudo que chega passa por parseAnim.

export type ArrayMark = 'compare' | 'swap' | 'done' | 'active' | 'muted';
export type NodeMark = 'current' | 'visited' | 'frontier' | 'done' | 'muted' | 'found';
export type EdgeMark = 'active' | 'used' | 'muted';

export interface Code {
  lang: string;
  source: string;
}

interface Common {
  title?: string;
  code?: Code;
  view?: '2d' | '3d';
}

/** nota explicando o passo e a linha do código que está "executando" */
interface StepBase {
  note?: string;
  line?: number;
}

export interface ArrayStep extends StepBase {
  values: (number | string)[];
  /** índice → destaque */
  marks?: Record<string, ArrayMark>;
  /** nome → índice, desenhados como setas embaixo (i, j, lo, hi, mid…) */
  pointers?: Record<string, number>;
}

export interface GraphNode {
  id: string;
  label?: string;
  x?: number;
  y?: number;
}
export interface GraphEdge {
  from: string;
  to: string;
  label?: string;
}
export interface GraphStep extends StepBase {
  nodes?: Record<string, NodeMark>;
  /** chave "a>b" (a aresta de a para b; em grafo sem direção vale nos dois sentidos) */
  edges?: Record<string, EdgeMark>;
  /** texto pequeno sob o nó: distâncias, contadores */
  labels?: Record<string, string>;
  /** só estes nós (e as arestas entre eles) aparecem; ausente = todos */
  show?: string[];
  /** estrutura auxiliar, como a fila do BFS ou a pilha do DFS */
  list?: { name: string; items: string[] };
}

export interface Frame {
  name: string;
  vars?: Record<string, string | number>;
  /** valor devolvido, mostrado quando o quadro está para sair */
  ret?: string | number;
}
export interface StackStep extends StepBase {
  /** da base para o topo */
  frames: Frame[];
}

// ---------- fluxo (arquitetura: load balancer, filas, cache…) ----------

export const FLOW_TYPES = ['client', 'user', 'lb', 'gateway', 'service', 'queue', 'topic', 'db', 'cache', 'consumer', 'producer', 'storage', 'external'] as const;
export type FlowType = (typeof FLOW_TYPES)[number];
export type FlowMark = 'active' | 'busy' | 'down' | 'ok' | 'muted';
export type PacketKind = 'request' | 'response' | 'error' | 'event';
export interface FlowNode {
  id: string;
  label?: string;
  type?: FlowType;
  /** coluna e linha; sem elas, colunas saem das ligações (da esquerda para a direita) */
  x?: number;
  y?: number;
}
export interface Packet {
  from: string;
  to: string;
  label?: string;
  kind?: PacketKind;
  /** ordem dentro do passo: hop 1 sai quando o hop 0 chega (cliente → LB → servidor) */
  hop?: number;
}
export interface FlowStep extends StepBase {
  /** mensagens viajando NESTE passo, de um componente a outro */
  packets?: Packet[];
  nodes?: Record<string, FlowMark>;
  /** chave "a>b" */
  links?: Record<string, 'active' | 'down' | 'muted'>;
  /** texto pequeno sob o componente: "3 conexões", "CPU 90%" */
  labels?: Record<string, string>;
  /** o que está dentro do componente (mensagens na fila, chaves no cache) */
  items?: Record<string, string[]>;
}

export type Anim =
  | (Common & { kind: 'flow'; nodes: FlowNode[]; links: GraphEdge[]; steps: FlowStep[] })
  | (Common & { kind: 'array'; steps: ArrayStep[] })
  | (Common & { kind: 'graph'; nodes: GraphNode[]; edges: GraphEdge[]; directed?: boolean; layout?: 'tree' | 'circle' | 'manual'; steps: GraphStep[] })
  | (Common & { kind: 'stack'; steps: StackStep[] });

export const KINDS = ['array', 'graph', 'stack', 'flow'] as const;
const ARRAY_MARKS = new Set<string>(['compare', 'swap', 'done', 'active', 'muted']);
const NODE_MARKS = new Set<string>(['current', 'visited', 'frontier', 'done', 'muted', 'found']);
const EDGE_MARKS = new Set<string>(['active', 'used', 'muted']);
const FLOW_MARKS = new Set<string>(['active', 'busy', 'down', 'ok', 'muted']);
const LINK_MARKS = new Set<string>(['active', 'down', 'muted']);
const PACKET_KINDS = new Set<string>(['request', 'response', 'error', 'event']);
export const MAX_STEPS = 500;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const scalar = (v: unknown) => typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string';

/** Confere uma cena vinda de fora e devolve uma cópia limpa, ou lança um erro em português. */
export function parseAnim(input: unknown): Anim {
  if (!isObj(input)) throw new Error('A animação precisa ser um objeto JSON.');
  const { kind, steps } = input;
  if (!KINDS.includes(kind)) throw new Error('kind deve ser "array", "graph", "stack" ou "flow".');
  if (!Array.isArray(steps) || steps.length === 0) throw new Error('steps precisa ter pelo menos um passo.');
  if (steps.length > MAX_STEPS) throw new Error(`No máximo ${MAX_STEPS} passos.`);

  const common: Common = {};
  if (typeof input.title === 'string' && input.title.trim()) common.title = input.title.trim();
  if (input.view === '3d' && kind !== 'stack') common.view = '3d';
  if (input.code !== undefined) {
    if (!isObj(input.code) || typeof input.code.source !== 'string') throw new Error('code precisa ser {"lang": "...", "source": "..."}.');
    if (input.code.source.trim()) common.code = { lang: typeof input.code.lang === 'string' ? input.code.lang : 'plaintext', source: input.code.source.replace(/\s+$/, '') };
  }

  const base = (s: Record<string, any>, i: number): StepBase => {
    const out: StepBase = {};
    if (s.note !== undefined) {
      if (typeof s.note !== 'string') throw new Error(`Passo ${i + 1}: note precisa ser texto.`);
      out.note = s.note;
    }
    if (s.line !== undefined) {
      if (!Number.isInteger(s.line) || s.line < 1) throw new Error(`Passo ${i + 1}: line é o número da linha, a partir de 1.`);
      out.line = s.line;
    }
    return out;
  };
  const marks = (m: unknown, allowed: Set<string>, what: string, i: number) => {
    if (m === undefined) return undefined;
    if (!isObj(m)) throw new Error(`Passo ${i + 1}: ${what} precisa ser um objeto.`);
    for (const [k, v] of Object.entries(m)) if (!allowed.has(v)) throw new Error(`Passo ${i + 1}: destaque "${v}" em ${what}.${k} não existe (use ${[...allowed].join(', ')}).`);
    return { ...m } as Record<string, any>;
  };
  const step = (s: unknown, i: number) => {
    if (!isObj(s)) throw new Error(`Passo ${i + 1}: precisa ser um objeto.`);
    return s;
  };

  if (kind === 'array') {
    return {
      ...common,
      kind,
      steps: steps.map((raw, i) => {
        const s = step(raw, i);
        if (!Array.isArray(s.values) || !s.values.every(scalar)) throw new Error(`Passo ${i + 1}: values precisa ser uma lista de números ou textos.`);
        if (s.values.length > 64) throw new Error(`Passo ${i + 1}: no máximo 64 valores.`);
        const out: ArrayStep = { ...base(s, i), values: [...s.values] };
        const m = marks(s.marks, ARRAY_MARKS, 'marks', i);
        if (m) out.marks = m;
        if (s.pointers !== undefined) {
          if (!isObj(s.pointers) || !Object.values(s.pointers).every((v) => Number.isInteger(v))) throw new Error(`Passo ${i + 1}: pointers é {"nome": índice}.`);
          out.pointers = { ...s.pointers };
        }
        return out;
      }),
    };
  }

  if (kind === 'flow') {
    const { nodes, links } = input;
    if (!Array.isArray(nodes) || nodes.length === 0) throw new Error('nodes precisa ter pelo menos um componente.');
    if (nodes.length > 40) throw new Error('No máximo 40 componentes.');
    const ids = new Set<string>();
    const cleanNodes = nodes.map((n: unknown, i: number) => {
      if (!isObj(n) || typeof n.id !== 'string' || !n.id) throw new Error(`Componente ${i + 1}: precisa de "id".`);
      if (ids.has(n.id)) throw new Error(`Componente "${n.id}" repetido.`);
      ids.add(n.id);
      const out: FlowNode = { id: n.id };
      if (typeof n.label === 'string') out.label = n.label;
      if (n.type !== undefined) {
        if (!FLOW_TYPES.includes(n.type)) throw new Error(`Componente "${n.id}": type "${n.type}" não existe (use ${FLOW_TYPES.join(', ')}).`);
        out.type = n.type;
      }
      if (Number.isFinite(n.x) && Number.isFinite(n.y)) Object.assign(out, { x: n.x, y: n.y });
      return out;
    });
    if (!Array.isArray(links ?? [])) throw new Error('links precisa ser uma lista.');
    const cleanLinks = (links ?? []).map((e: unknown, i: number) => {
      if (!isObj(e) || !ids.has(e.from) || !ids.has(e.to)) throw new Error(`Ligação ${i + 1}: "from" e "to" precisam ser ids de componentes.`);
      const out: GraphEdge = { from: e.from, to: e.to };
      if (typeof e.label === 'string') out.label = e.label;
      return out;
    });
    const texts = (v: unknown, what: string, i: number) => {
      if (v === undefined) return undefined;
      if (!isObj(v) || !Object.keys(v).every((k) => ids.has(k)) || !Object.values(v).every(scalar)) throw new Error(`Passo ${i + 1}: ${what} é {"componente": texto}.`);
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)]));
    };
    return {
      ...common,
      kind,
      nodes: cleanNodes,
      links: cleanLinks,
      steps: steps.map((raw, i) => {
        const s = step(raw, i);
        const out: FlowStep = base(s, i);
        if (s.packets !== undefined) {
          if (!Array.isArray(s.packets) || s.packets.length > 30) throw new Error(`Passo ${i + 1}: packets é uma lista de até 30 mensagens.`);
          out.packets = s.packets.map((p: unknown, j: number) => {
            if (!isObj(p) || !ids.has(p.from) || !ids.has(p.to)) throw new Error(`Passo ${i + 1}, mensagem ${j + 1}: "from" e "to" precisam ser ids de componentes.`);
            const pk: Packet = { from: p.from, to: p.to };
            if (scalar(p.label)) pk.label = String(p.label);
            if (p.kind !== undefined) {
              if (!PACKET_KINDS.has(p.kind)) throw new Error(`Passo ${i + 1}, mensagem ${j + 1}: kind "${p.kind}" não existe (use ${[...PACKET_KINDS].join(', ')}).`);
              pk.kind = p.kind;
            }
            if (p.hop !== undefined) {
              if (!Number.isInteger(p.hop) || p.hop < 0 || p.hop > 5) throw new Error(`Passo ${i + 1}, mensagem ${j + 1}: hop é um inteiro de 0 a 5.`);
              if (p.hop) pk.hop = p.hop;
            }
            return pk;
          });
        }
        const n = marks(s.nodes, FLOW_MARKS, 'nodes', i);
        if (n) out.nodes = n;
        const l = marks(s.links, LINK_MARKS, 'links', i);
        if (l) out.links = l;
        const labels = texts(s.labels, 'labels', i);
        if (labels) out.labels = labels;
        if (s.items !== undefined) {
          if (!isObj(s.items) || !Object.entries(s.items).every(([k, v]) => ids.has(k) && Array.isArray(v) && v.length <= 20 && v.every(scalar)))
            throw new Error(`Passo ${i + 1}: items é {"componente": [até 20 itens]}.`);
          out.items = Object.fromEntries(Object.entries(s.items).map(([k, v]) => [k, (v as unknown[]).map(String)]));
        }
        return out;
      }),
    };
  }

  if (kind === 'stack') {
    return {
      ...common,
      kind,
      steps: steps.map((raw, i) => {
        const s = step(raw, i);
        if (!Array.isArray(s.frames)) throw new Error(`Passo ${i + 1}: frames precisa ser uma lista.`);
        if (s.frames.length > 40) throw new Error(`Passo ${i + 1}: no máximo 40 quadros na pilha.`);
        const frames = s.frames.map((f: unknown, j: number) => {
          if (!isObj(f) || typeof f.name !== 'string') throw new Error(`Passo ${i + 1}, quadro ${j + 1}: precisa de "name".`);
          const frame: Frame = { name: f.name };
          if (f.vars !== undefined) {
            if (!isObj(f.vars) || !Object.values(f.vars).every(scalar)) throw new Error(`Passo ${i + 1}, quadro ${j + 1}: vars é {"nome": valor}.`);
            frame.vars = { ...f.vars };
          }
          if (f.ret !== undefined) {
            if (!scalar(f.ret)) throw new Error(`Passo ${i + 1}, quadro ${j + 1}: ret precisa ser número ou texto.`);
            frame.ret = f.ret;
          }
          return frame;
        });
        return { ...base(s, i), frames };
      }),
    };
  }

  const { nodes, edges } = input;
  if (!Array.isArray(nodes) || nodes.length === 0) throw new Error('nodes precisa ter pelo menos um nó.');
  if (nodes.length > 80) throw new Error('No máximo 80 nós.');
  const ids = new Set<string>();
  const cleanNodes = nodes.map((n: unknown, i: number) => {
    if (!isObj(n) || typeof n.id !== 'string' || !n.id) throw new Error(`Nó ${i + 1}: precisa de "id".`);
    if (ids.has(n.id)) throw new Error(`Nó "${n.id}" repetido.`);
    ids.add(n.id);
    const out: GraphNode = { id: n.id };
    if (typeof n.label === 'string') out.label = n.label;
    if (typeof n.x === 'number' && typeof n.y === 'number' && Number.isFinite(n.x) && Number.isFinite(n.y)) Object.assign(out, { x: n.x, y: n.y });
    return out;
  });
  if (!Array.isArray(edges ?? [])) throw new Error('edges precisa ser uma lista.');
  const cleanEdges = (edges ?? []).map((e: unknown, i: number) => {
    if (!isObj(e) || !ids.has(e.from) || !ids.has(e.to)) throw new Error(`Aresta ${i + 1}: "from" e "to" precisam ser ids de nós.`);
    const out: GraphEdge = { from: e.from, to: e.to };
    if (typeof e.label === 'string' || typeof e.label === 'number') out.label = String(e.label);
    return out;
  });
  const layout = ['tree', 'circle', 'manual'].includes(input.layout) ? input.layout : cleanNodes.every((n) => n.x !== undefined) ? 'manual' : 'circle';
  return {
    ...common,
    kind,
    nodes: cleanNodes,
    edges: cleanEdges,
    ...(input.directed ? { directed: true } : {}),
    layout,
    steps: steps.map((raw, i) => {
      const s = step(raw, i);
      const out: GraphStep = base(s, i);
      const n = marks(s.nodes, NODE_MARKS, 'nodes', i);
      if (n) out.nodes = n;
      const e = marks(s.edges, EDGE_MARKS, 'edges', i);
      if (e) out.edges = e;
      if (s.labels !== undefined) {
        if (!isObj(s.labels) || !Object.values(s.labels).every(scalar)) throw new Error(`Passo ${i + 1}: labels é {"nó": texto}.`);
        out.labels = Object.fromEntries(Object.entries(s.labels).map(([k, v]) => [k, String(v)]));
      }
      if (s.show !== undefined) {
        if (!Array.isArray(s.show) || !s.show.every((id: unknown) => typeof id === 'string' && ids.has(id))) throw new Error(`Passo ${i + 1}: show é uma lista de ids de nós.`);
        out.show = [...s.show];
      }
      if (s.list !== undefined) {
        if (!isObj(s.list) || !Array.isArray(s.list.items) || !s.list.items.every(scalar)) throw new Error(`Passo ${i + 1}: list é {"name": "fila", "items": [...]}.`);
        out.list = { name: typeof s.list.name === 'string' ? s.list.name : '', items: s.list.items.map(String) };
      }
      return out;
    }),
  };
}

/**
 * Identidade estável dos itens de um vetor entre passos: o k-ésimo valor igual a v
 * num passo é o mesmo item que o k-ésimo valor igual a v no passo anterior. Assim,
 * numa ordenação, cada número desliza para a sua nova posição.
 */
export function itemKeys(values: (number | string)[]): string[] {
  const seen = new Map<string, number>();
  return values.map((v) => {
    const k = `${typeof v}:${v}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return `${k}#${n}`;
  });
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Posição de cada nó, normalizada em 0..1. Árvore: em camadas a partir do
 * primeiro nó, com folhas espaçadas igualmente; círculo: em volta do centro.
 */
export function layoutGraph(anim: Extract<Anim, { kind: 'graph' }>): Map<string, Point> {
  const out = new Map<string, Point>();
  const { nodes } = anim;
  if (anim.layout === 'manual') {
    const xs = nodes.map((n) => n.x ?? 0);
    const ys = nodes.map((n) => n.y ?? 0);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    for (const n of nodes) out.set(n.id, { x: x1 > x0 ? ((n.x ?? 0) - x0) / (x1 - x0) : 0.5, y: y1 > y0 ? ((n.y ?? 0) - y0) / (y1 - y0) : 0.5 });
    return out;
  }
  if (anim.layout === 'tree') {
    const children = new Map<string, string[]>();
    for (const e of anim.edges) children.set(e.from, [...(children.get(e.from) ?? []), e.to]);
    const placed = new Set<string>();
    let leaf = 0;
    let depthMax = 0;
    const depth = new Map<string, number>();
    const xRaw = new Map<string, number>();
    const visit = (id: string, d: number) => {
      placed.add(id);
      depth.set(id, d);
      depthMax = Math.max(depthMax, d);
      const kids = (children.get(id) ?? []).filter((k) => !placed.has(k));
      kids.forEach((k) => placed.add(k));
      if (!kids.length) xRaw.set(id, leaf++);
      else {
        kids.forEach((k) => visit(k, d + 1));
        xRaw.set(id, (xRaw.get(kids[0]!)! + xRaw.get(kids.at(-1)!)!) / 2);
      }
    };
    // nós soltos viram raízes de árvores próprias, lado a lado
    for (const n of nodes) if (!placed.has(n.id)) visit(n.id, 0);
    const span = Math.max(1, leaf - 1);
    for (const n of nodes) out.set(n.id, { x: leaf > 1 ? xRaw.get(n.id)! / span : 0.5, y: depthMax ? depth.get(n.id)! / depthMax : 0.5 });
    return out;
  }
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
    out.set(n.id, { x: 0.5 + 0.5 * Math.cos(a), y: 0.5 + 0.5 * Math.sin(a) });
  });
  return out;
}

/**
 * Posição dos componentes em 0..1. Com x/y de todos, usa a grade dada; sem,
 * a coluna é a distância desde as origens (quem não recebe ligação) e as
 * linhas se distribuem por coluna, na ordem em que os componentes aparecem.
 */
export function layoutFlow(anim: Extract<Anim, { kind: 'flow' }>): Map<string, Point> {
  const { nodes, links } = anim;
  const col = new Map<string, number>();
  const row = new Map<string, number>();
  if (nodes.every((n) => n.x !== undefined)) {
    for (const n of nodes) col.set(n.id, n.x!), row.set(n.id, n.y!);
  } else {
    const incoming = new Set(links.map((l) => l.to));
    for (const n of nodes) col.set(n.id, incoming.has(n.id) ? -1 : 0);
    // caminho mais longo, com limite de voltas (ciclos não travam)
    for (let k = 0; k < nodes.length; k++)
      for (const l of links) {
        const c = col.get(l.from)!;
        if (c >= 0 && col.get(l.to)! < c + 1 && c + 1 < nodes.length) col.set(l.to, c + 1);
      }
    for (const n of nodes) if (col.get(n.id)! < 0) col.set(n.id, 0);
    const perCol = new Map<number, string[]>();
    for (const n of nodes) perCol.set(col.get(n.id)!, [...(perCol.get(col.get(n.id)!) ?? []), n.id]);
    const tallest = Math.max(...[...perCol.values()].map((c) => c.length));
    for (const ids of perCol.values()) ids.forEach((id, i) => row.set(id, (tallest - ids.length) / 2 + i));
  }
  const xs = [...col.values()];
  const ys = [...row.values()];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return new Map(nodes.map((n) => [n.id, { x: x1 > x0 ? (col.get(n.id)! - x0) / (x1 - x0) : 0.5, y: y1 > y0 ? (row.get(n.id)! - y0) / (y1 - y0) : 0.5 }]));
}

/** a marca de uma aresta no passo, aceitando "a>b" e, sem direção, também "b>a" */
export function edgeMark(step: GraphStep, e: GraphEdge, directed?: boolean): EdgeMark | undefined {
  const there = step.edges?.[`${e.from}>${e.to}`];
  const back = directed ? undefined : step.edges?.[`${e.to}>${e.from}`];
  // o destaque do momento ganha do que ficou marcado antes
  return there === 'active' || back === 'active' ? 'active' : there ?? back;
}

/** Texto pesquisável da animação (título, notas e código). */
export function animText(a: Anim): string {
  return [a.title, a.code?.source, ...(Array.isArray(a.steps) ? a.steps : []).map((s) => s?.note)].filter(Boolean).join('\n');
}
