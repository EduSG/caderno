import {
  Archive,
  ArrowCounterClockwise,
  ArrowsSplit,
  Broadcast,
  CaretLeft,
  CaretRight,
  Cube,
  Database,
  Desktop,
  Gear,
  Globe,
  HardDrives,
  Lightning,
  PaperPlaneTilt,
  PencilSimple,
  Pause,
  Play,
  Queue,
  ShieldCheck,
  Square,
  User,
  type Icon,
} from '@phosphor-icons/react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { lowlight } from '../lib/highlight';
import { AnimDialog } from './AnimDialog';
import { edgeMark, itemKeys, layoutFlow, layoutGraph, type Anim, type ArrayStep, type FlowStep, type FlowType, type GraphStep, type StackStep } from './types';

// o three.js só carrega quando alguém abre uma animação em 3D
const Stage3D = lazy(() => import('./Stage3D'));

type ArrayAnim = Extract<Anim, { kind: 'array' }>;
type GraphAnim = Extract<Anim, { kind: 'graph' }>;
type FlowAnim = Extract<Anim, { kind: 'flow' }>;

const SPEEDS = [0.5, 1, 2, 4];
const BASE_MS = 1100;

export function AnimBlock({ anim, onChange }: { anim: Anim; onChange: (a: Anim) => void }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [editing, setEditing] = useState(false);
  const last = anim.steps.length - 1;
  const index = Math.min(at, last);
  const step = anim.steps[index]!;
  const in3d = anim.view === '3d' && anim.kind !== 'stack';

  useEffect(() => {
    if (!playing) return;
    if (index >= last) return setPlaying(false);
    const t = setTimeout(() => setAt(index + 1), BASE_MS / speed);
    return () => clearTimeout(t);
  }, [playing, index, last, speed]);

  // uma cena nova (editada ou vinda do servidor) recomeça do início; trocar 2D/3D não
  const signature = useMemo(() => JSON.stringify([anim.kind, anim.steps]), [anim]);
  useEffect(() => {
    setAt(0);
    setPlaying(false);
  }, [signature]);

  const go = (i: number) => {
    setPlaying(false);
    setAt(Math.max(0, Math.min(last, i)));
  };
  const toggle = () => {
    if (index >= last) setAt(0);
    setPlaying((p) => !p);
  };

  return (
    <div
      className={`anim anim-${anim.kind}`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
        const keys: Record<string, () => void> = { ArrowLeft: () => go(index - 1), ArrowRight: () => go(index + 1), ' ': toggle, Home: () => go(0), End: () => go(last) };
        const run = keys[e.key];
        if (!run) return;
        e.preventDefault();
        run();
      }}
    >
      <header className="anim-head">
        <strong>{anim.title || 'Animação'}</strong>
        <span className="anim-count">
          passo {index + 1} de {last + 1}
        </span>
        <span className="spacer" />
        {anim.kind !== 'stack' && (
          <button className={`anim-btn ${in3d ? 'on' : ''}`} title={in3d ? 'Ver em 2D' : 'Ver em 3D (arraste para girar)'} onClick={() => onChange({ ...anim, view: in3d ? '2d' : '3d' })}>
            <Cube /> 3D
          </button>
        )}
        <button className="anim-btn" title="Editar animação" onClick={() => setEditing(true)}>
          <PencilSimple /> Editar
        </button>
      </header>

      <div className={`anim-main ${anim.code ? 'with-code' : ''}`}>
        <div className="anim-stage">
          {in3d ? (
            <Suspense fallback={<div className="anim-loading">Carregando 3D…</div>}>
              <Stage3D anim={anim as ArrayAnim | GraphAnim | FlowAnim} index={index} stepMs={BASE_MS / speed} />
            </Suspense>
          ) : anim.kind === 'array' ? (
            <ArrayView step={step as ArrayStep} />
          ) : anim.kind === 'graph' ? (
            <GraphView anim={anim} step={step as GraphStep} />
          ) : anim.kind === 'flow' ? (
            <FlowView anim={anim} step={step as FlowStep} index={index} stepMs={BASE_MS / speed} />
          ) : (
            <StackView step={step as StackStep} />
          )}
          {anim.kind === 'graph' && (step as GraphStep).list && <ListView list={(step as GraphStep).list!} />}
        </div>
        {anim.code && <CodeView code={anim.code} line={step.line} />}
      </div>

      <p className="anim-note" aria-live="polite">
        {step.note || ' '}
      </p>

      <div className="anim-controls">
        <button className="anim-btn" title="Início (Home)" onClick={() => go(0)} disabled={index === 0}>
          <ArrowCounterClockwise />
        </button>
        <button className="anim-btn" title="Passo anterior (←)" onClick={() => go(index - 1)} disabled={index === 0}>
          <CaretLeft weight="bold" />
        </button>
        <button className="anim-btn play" title={playing ? 'Pausar (espaço)' : 'Tocar (espaço)'} onClick={toggle}>
          {playing ? <Pause weight="fill" /> : index >= last ? <ArrowCounterClockwise weight="bold" /> : <Play weight="fill" />}
        </button>
        <button className="anim-btn" title="Próximo passo (→)" onClick={() => go(index + 1)} disabled={index >= last}>
          <CaretRight weight="bold" />
        </button>
        <button className="anim-btn" title="Fim (End)" onClick={() => go(last)} disabled={index >= last}>
          <Square />
        </button>
        <input className="anim-scrub" type="range" min={0} max={last} value={index} aria-label="Passo" onChange={(e) => go(Number(e.target.value))} />
        <select className="anim-speed" value={speed} aria-label="Velocidade" onChange={(e) => setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {String(s).replace('.', ',')}×
            </option>
          ))}
        </select>
      </div>

      {editing && <AnimDialog initial={anim} onClose={() => setEditing(false)} onSubmit={onChange} />}
    </div>
  );
}

// ---------- vetor ----------

function ArrayView({ step }: { step: ArrayStep }) {
  const { values } = step;
  const keys = itemKeys(values);
  const numeric = values.every((v) => typeof v === 'number');
  const top = numeric ? Math.max(1e-9, ...values.map((v) => Math.abs(v as number))) : 1;
  const width = 100 / values.length;
  // vários ponteiros no mesmo índice ficam um embaixo do outro
  const stacked = new Map<number, number>();
  const pointers = Object.entries(step.pointers ?? {})
    .filter(([, i]) => i >= 0 && i < values.length)
    .map(([name, i]) => {
      const row = stacked.get(i) ?? 0;
      stacked.set(i, row + 1);
      return { name, i, row };
    });
  return (
    <div className={`arr ${numeric ? 'bars' : 'cells'}`} style={{ ['--rows' as string]: Math.max(1, ...stacked.values()) }}>
      <div className="arr-items">
        {values.map((v, i) => (
          <div key={keys[i]} className={`arr-item m-${step.marks?.[i] ?? 'none'}`} style={{ left: `${i * width}%`, width: `${width}%` }}>
            <div className="arr-box" style={numeric ? { height: `${12 + (88 * Math.abs(v as number)) / top}%` } : undefined}>
              <span>{v}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="arr-index">
        {values.map((_, i) => (
          <span key={i} style={{ left: `${i * width}%`, width: `${width}%` }}>
            {i}
          </span>
        ))}
      </div>
      <div className="arr-pointers">
        {pointers.map((p) => (
          <span key={p.name} style={{ left: `${(p.i + 0.5) * width}%`, top: p.row * 20 }}>
            ↑ {p.name}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- grafo ----------

const R = 20;

/** tamanho real do elemento, para desenhar em pixels de tela (nós sempre do mesmo tamanho) */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function GraphView({ anim, step }: { anim: GraphAnim; step: GraphStep }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const raw = useMemo(() => layoutGraph(anim), [anim]);
  const pos = useMemo(() => {
    const pad = R + 22;
    let [bw, bh] = [Math.max(1, w - 2 * pad), Math.max(1, h - 2 * pad)];
    // círculo fica redondo; em camadas, o espaço entre níveis não passa de 130 px
    if (anim.layout === 'circle') bw = bh = Math.min(bw, bh);
    const levels = new Set([...raw.values()].map((p) => p.y)).size;
    bh = Math.min(bh, Math.max(1, levels - 1) * 130);
    const [ox, oy] = [(w - bw) / 2, (h - bh) / 2];
    return new Map([...raw].map(([id, p]) => [id, { x: ox + p.x * bw, y: oy + p.y * bh }]));
  }, [raw, w, h, anim.layout]);
  const shown = step.show ? new Set(step.show) : null;
  const visible = (id: string) => !shown || shown.has(id);
  const markerId = useMemo(() => `seta-${Math.random().toString(36).slice(2)}`, []);
  return (
    <div ref={box} className="graph">
    {w > 0 && <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {anim.directed && (
        <defs>
          {['none', 'active', 'used', 'muted'].map((m) => (
            <marker key={m} id={`${markerId}-${m}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" className={`arrow e-${m}`} />
            </marker>
          ))}
        </defs>
      )}
      {anim.edges.map((e, k) => {
        const a = pos.get(e.from)!;
        const b = pos.get(e.to)!;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
        const end = anim.directed ? R + 4 : R;
        const mark = edgeMark(step, e, anim.directed) ?? 'none';
        const on = visible(e.from) && visible(e.to);
        return (
          <g key={k} className={`edge e-${mark} ${on ? '' : 'hidden'}`}>
            <line x1={a.x + ux * R} y1={a.y + uy * R} x2={b.x - ux * end} y2={b.y - uy * end} markerEnd={anim.directed ? `url(#${markerId}-${mark})` : undefined} />
            {e.label && (
              <text x={(a.x + b.x) / 2 - uy * 12} y={(a.y + b.y) / 2 + ux * 12} className="edge-label">
                {e.label}
              </text>
            )}
          </g>
        );
      })}
      {anim.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const label = step.labels?.[n.id];
        return (
          <g key={n.id} className={`node m-${step.nodes?.[n.id] ?? 'none'} ${visible(n.id) ? '' : 'hidden'}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
            <g className="node-body">
              <circle r={R} />
              <text className="node-label">{n.label ?? n.id}</text>
            </g>
            {label && (
              <text className="node-sub" y={R + 16}>
                {label}
              </text>
            )}
          </g>
        );
      })}
    </svg>}
    </div>
  );
}

// ---------- fluxo (arquitetura) ----------

const FLOW_ICON: Record<FlowType, Icon> = {
  client: Desktop,
  user: User,
  lb: ArrowsSplit,
  gateway: ShieldCheck,
  service: HardDrives,
  queue: Queue,
  topic: Broadcast,
  db: Database,
  cache: Lightning,
  consumer: Gear,
  producer: PaperPlaneTilt,
  storage: Archive,
  external: Globe,
};
const BW = 136;
const BH = 56;

/** ponto onde a reta entre os centros sai da caixa (metade da largura e da altura) */
function border(from: { x: number; y: number }, to: { x: number; y: number }, hw: number, hh: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity, 1);
  return { x: from.x + dx * t, y: from.y + dy * t };
}

function FlowView({ anim, step, index, stepMs }: { anim: FlowAnim; step: FlowStep; index: number; stepMs: number }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const raw = useMemo(() => layoutFlow(anim), [anim]);
  const { pos, scale } = useMemo(() => {
    const padX = BW / 2 + 14;
    const padY = BH / 2 + 34;
    const bw = Math.max(1, w - 2 * padX);
    const bh = Math.max(1, Math.min(h - 2 * padY, (new Set([...raw.values()].map((p) => p.y)).size - 1) * 150));
    const [ox, oy] = [(w - bw) / 2, (h - bh) / 2];
    const pos = new Map([...raw].map(([id, p]) => [id, { x: ox + p.x * bw, y: oy + p.y * bh }]));
    // encolhe as caixas quando os componentes ficam perto demais
    let scale = 1;
    const list = [...pos.values()];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [dx, dy] = [Math.abs(list[i]!.x - list[j]!.x), Math.abs(list[i]!.y - list[j]!.y)];
        scale = Math.min(scale, Math.max((dx - 14) / BW, (dy - 40) / BH));
      }
    return { pos, scale: Math.max(0.6, scale) };
  }, [raw, w, h]);
  const [hw, hh] = [(BW * scale) / 2, (BH * scale) / 2];
  const hops = Math.max(0, ...(step.packets ?? []).map((p) => p.hop ?? 0)) + 1;
  const hopMs = (stepMs * 0.8) / hops;
  const markerId = useMemo(() => `fluxo-${Math.random().toString(36).slice(2)}`, []);
  return (
    <div ref={box} className="flow" style={{ ['--s' as string]: scale }}>
      {w > 0 && (
        <>
          <svg width={w} height={h}>
            <defs>
              {['none', 'active', 'down', 'muted'].map((m) => (
                <marker key={m} id={`${markerId}-${m}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0L10 5L0 10z" className={`flow-arrow l-${m}`} />
                </marker>
              ))}
            </defs>
            {anim.links.map((l, k) => {
              const a = pos.get(l.from)!;
              const b = pos.get(l.to)!;
              const p1 = border(a, b, hw + 2, hh + 2);
              const p2 = border(b, a, hw + 5, hh + 5);
              const mark = step.links?.[`${l.from}>${l.to}`] ?? 'none';
              return (
                <g key={k} className={`flow-link l-${mark}`}>
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} markerEnd={`url(#${markerId}-${mark})`} />
                  {l.label && (
                    <text x={(p1.x + p2.x) / 2} y={(p1.y + p2.y) / 2 - 7}>
                      {l.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {anim.nodes.map((n) => {
            const p = pos.get(n.id)!;
            const Glyph = FLOW_ICON[n.type ?? 'service'];
            const items = step.items?.[n.id] ?? [];
            const shown = items.slice(0, 6);
            return (
              <div key={n.id} className={`flow-node t-${n.type ?? 'service'} m-${step.nodes?.[n.id] ?? 'none'}`} style={{ left: p.x, top: p.y }}>
                <div className="flow-box">
                  <Glyph weight="duotone" />
                  <span>{n.label ?? n.id}</span>
                </div>
                {(step.labels?.[n.id] || items.length > 0) && (
                  <div className="flow-under">
                    {step.labels?.[n.id] && <span className="flow-sub">{step.labels[n.id]}</span>}
                    {items.length > 0 && (
                      <span className="flow-items">
                        {shown.map((it, i) => (
                          <i key={`${it}-${i}`}>{it}</i>
                        ))}
                        {items.length > shown.length && <i className="more">+{items.length - shown.length}</i>}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {(step.packets ?? []).map((pk, j) => {
            const a = pos.get(pk.from)!;
            const b = pos.get(pk.to)!;
            const p1 = border(a, b, hw, hh);
            const p2 = border(b, a, hw, hh);
            return (
              <div
                // a chave muda a cada passo: a animação recomeça
                key={`${index}-${j}`}
                className={`packet k-${pk.kind ?? 'request'}`}
                style={{
                  ['--x0' as string]: `${p1.x}px`,
                  ['--y0' as string]: `${p1.y}px`,
                  ['--x1' as string]: `${p2.x}px`,
                  ['--y1' as string]: `${p2.y}px`,
                  animationDuration: `${hopMs}ms`,
                  animationDelay: `${(pk.hop ?? 0) * hopMs}ms`,
                }}
              >
                {pk.label ?? ''}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function ListView({ list }: { list: { name: string; items: string[] } }) {
  return (
    <div className="anim-list">
      <span className="anim-list-name">{list.name || 'lista'}</span>
      {list.items.length ? list.items.map((it, i) => <span key={`${it}-${i}`}>{it}</span>) : <em>vazia</em>}
    </div>
  );
}

// ---------- pilha de chamadas ----------

function StackView({ step }: { step: StackStep }) {
  return (
    <div className="stack">
      <div className="stack-frames">
        {step.frames.map((f, i) => (
          <div key={`${i}:${f.name}`} className={`call-frame ${i === step.frames.length - 1 ? 'top' : ''} ${f.ret !== undefined ? 'returning' : ''}`}>
            <code className="call-frame-name">{f.name}</code>
            <span className="call-frame-vars">
              {Object.entries(f.vars ?? {}).map(([k, v]) => (
                <span key={k}>
                  {k} = <b>{v}</b>
                </span>
              ))}
            </span>
            {f.ret !== undefined && <span className="call-frame-ret">devolve {f.ret}</span>}
          </div>
        ))}
        {!step.frames.length && <p className="stack-empty">pilha vazia</p>}
      </div>
      <span className="stack-floor">base da pilha</span>
    </div>
  );
}

// ---------- código ----------

function hastToReact(node: any, key: number): ReactNode {
  if (node.type === 'text') return node.value;
  const kids = (node.children ?? []).map(hastToReact);
  if (node.type !== 'element') return kids;
  return (
    <span key={key} className={(node.properties?.className ?? []).join(' ')}>
      {kids}
    </span>
  );
}

function highlightLine(lang: string, line: string): ReactNode {
  if (!line) return '​';
  try {
    if (lowlight.registered(lang)) return hastToReact(lowlight.highlight(lang, line), 0);
  } catch {
    /* sem realce */
  }
  return line;
}

function CodeView({ code, line }: { code: { lang: string; source: string }; line?: number }) {
  const lines = useMemo(() => code.source.split('\n').map((l) => highlightLine(code.lang, l)), [code]);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    // rola só a caixa do código, nunca a página
    const el = box.current?.querySelector<HTMLElement>('.current');
    const pre = box.current;
    if (!el || !pre) return;
    if (el.offsetTop < pre.scrollTop || el.offsetTop + el.offsetHeight > pre.scrollTop + pre.clientHeight)
      pre.scrollTo({ top: el.offsetTop - pre.clientHeight / 2, behavior: 'smooth' });
  }, [line]);
  return (
    <pre ref={box} className="anim-code hljs">
      {lines.map((l, i) => (
        <div key={i} className={`code-line ${line === i + 1 ? 'current' : ''}`}>
          <span className="ln">{i + 1}</span>
          <span>{l}</span>
        </div>
      ))}
    </pre>
  );
}
