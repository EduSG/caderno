import {
  AlignBottom,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignTop,
  AppWindow,
  ArrowsHorizontal,
  ArrowsVertical,
  ArrowsIn,
  ArrowsOut,
  Article,
  ArrowSquareOut,
  BoundingBox,
  Browser,
  CaretCircleDown,
  Cards,
  ChartBar,
  CheckSquare,
  ClipboardText,
  ListChecks,
  FlowArrow,
  GitFork,
  Copy,
  CursorClick,
  DeviceMobile,
  ImageSquare,
  Link,
  ListBullets,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Minus,
  PencilSimple,
  Plus,
  RadioButton,
  Rectangle,
  SidebarSimple,
  Sidebar,
  StackSimple,
  Table,
  Tabs,
  Tag,
  TextAlignLeft,
  Textbox,
  TextH,
  ToggleRight,
  Trash,
  UserCircle,
  Warning,
  X,
  type Icon,
} from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '../ui/toast';
import { newItemId, STARTERS, starterScreen } from './starters';
import {
  defaultSize,
  DEVICES,
  ITEM_KINDS,
  KIND_INFO,
  numberReqs,
  REQ_KINDS,
  reqsMarkdown,
  screenHeight,
  snap,
  SNAP,
  type Device,
  CASE_KINDS,
  type Case,
  type CaseKind,
  type Item,
  type ItemStyle,
  type ItemKind,
  type ReqKind,
  type Screen,
  type Wire,
} from './types';
import { Flow } from './Flow';
import { cleanStyle, ColorField, copyStyle, docColors, pastedStyle, StyleEdit } from './StyleEdit';
import { ReqDoc, ReqList } from './Reqs';
import { itemLook, paperTone, WireItem } from './WireItem';
import '../styles/wire.css';

export const KIND_ICON: Record<ItemKind, Icon> = {
  navbar: Browser,
  sidebar: SidebarSimple,
  tabbar: DeviceMobile,
  heading: TextH,
  text: TextAlignLeft,
  button: CursorClick,
  link: Link,
  input: Textbox,
  textarea: Article,
  select: CaretCircleDown,
  checkbox: CheckSquare,
  radio: RadioButton,
  toggle: ToggleRight,
  search: MagnifyingGlass,
  tabs: Tabs,
  card: Cards,
  list: ListBullets,
  table: Table,
  image: ImageSquare,
  avatar: UserCircle,
  chart: ChartBar,
  alert: Warning,
  badge: Tag,
  modal: AppWindow,
  box: BoundingBox,
  divider: Minus,
  rect: Rectangle,
};

type Handle = 'move' | 'e' | 's' | 'se';
const DRAG_MIME = 'application/x-caderno-wire';

export function WireBlock({ wire, startEditing, onChange }: { wire: Wire; startEditing?: boolean; onChange: (w: Wire) => void }) {
  const [draft, setDraft] = useState(wire);
  const [mode, setMode] = useState<'nav' | 'edit' | 'reqs' | 'flow'>(() => (startEditing || !wire.screens.some((s) => s.items.length) ? 'edit' : 'nav'));
  const [screenId, setScreenId] = useState(wire.screens[0]!.id);
  const [sel, setSel] = useState<string[]>([]);
  const setSelected = (id: string) => setSel(id ? [id] : []);
  /** ferramenta: selecionar (padrão) ou desenhar retângulo arrastando no papel */
  const [tool, setTool] = useState<'select' | 'rect'>('select');
  const [flash, setFlash] = useState('');
  /** componente apontado na lista ou na tela: acende nos dois lugares */
  const [hot, setHot] = useState('');
  /** tela cheia: o bloco sai da página e ocupa a janela */
  const [full, setFull] = useState(false);
  const [side, setSide] = useState(true);
  /** 'fit' ajusta à largura do palco; um número é a escala fixa */
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const history = useRef<{ wire: Wire; key?: string; at: number }[]>([]);
  const dragging = useRef(false);
  const self = useRef<HTMLDivElement>(null);

  // o que vem de fora (outra aba, histórico, Claude) substitui o rascunho, exceto no meio de um arraste
  const incoming = useMemo(() => JSON.stringify(wire), [wire]);
  const mine = useRef(incoming);
  useEffect(() => {
    if (incoming === mine.current || dragging.current) return;
    mine.current = incoming;
    setDraft(wire);
  }, [incoming]);

  const screen = draft.screens.find((s) => s.id === screenId) ?? draft.screens[0]!;
  const selItems = screen.items.filter((i) => sel.includes(i.id));
  const item = selItems.length === 1 ? selItems[0] : undefined;
  const reqs = useMemo(() => numberReqs(draft), [draft]);
  const codeOf = useMemo(() => new Map(reqs.map((r) => [`${r.screen.id}/${r.item.id}`, r.code])), [reqs]);
  const colors = useMemo(() => docColors(draft), [draft]);
  /** muda a aparência de todos os selecionados num passo só do desfazer */
  function restyle(next: (s: ItemStyle | undefined) => ItemStyle | undefined, key?: string) {
    patchMany(new Map(selItems.map((i) => [i.id, { style: next(i.style) }])), key && `${key}:${sel.join()}`);
  }
  const stylePatch = (p: Partial<ItemStyle>, key?: string) => restyle((s) => cleanStyle({ ...s, ...p }), key);

  /** grava; "key" junta digitação seguida no mesmo campo num passo só do desfazer */
  function commit(next: Wire, key?: string) {
    const last = history.current.at(-1);
    const now = Date.now();
    if (!(key && last?.key === key && now - last.at < 1500)) history.current.push({ wire: draft, key, at: now });
    else last.at = now;
    if (history.current.length > 80) history.current.shift();
    setDraft(next);
    const json = JSON.stringify(next);
    mine.current = json;
    onChange(next);
  }
  const setScreen = (fn: (s: Screen) => Screen, key?: string) => commit({ ...draft, screens: draft.screens.map((s) => (s.id === screen.id ? fn(s) : s)) }, key);
  const setItem = (id: string, patch: Partial<Item>, key?: string) => setScreen((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? clean({ ...i, ...patch }) : i)) }), key);

  function undo() {
    const prev = history.current.pop();
    if (!prev) return;
    setDraft(prev.wire);
    mine.current = JSON.stringify(prev.wire);
    onChange(prev.wire);
    if (!prev.wire.screens.some((s) => s.id === screenId)) setScreenId(prev.wire.screens[0]!.id);
  }

  function addItem(kind: ItemKind, at?: { x: number; y: number }) {
    const dev = DEVICES[draft.device];
    const size = defaultSize(kind, draft.device);
    const bottom = Math.max(0, ...screen.items.filter((i) => i.kind !== 'tabbar').map((i) => i.y + i.h));
    const full = size.w >= dev.w;
    let x = full ? 0 : at ? snap(at.x - size.w / 2) : 24;
    let y = kind === 'tabbar' ? dev.h - size.h : at ? snap(at.y - size.h / 2) : bottom + (screen.items.length ? 24 : 24);
    x = Math.max(0, Math.min(x, dev.w - Math.min(size.w, dev.w)));
    y = Math.max(0, y);
    const text = KIND_INFO[kind].text;
    const next: Item = { id: newItemId(), kind, x, y, ...size, ...(text ? { text } : {}) };
    setScreen((s) => ({ ...s, items: [...s.items, next] }));
    setSelected(next.id);
    self.current?.focus({ preventScroll: true });
  }

  function removeItems(ids: string[]) {
    setScreen((s) => ({ ...s, items: s.items.filter((i) => !ids.includes(i.id)) }));
    setSel([]);
  }

  function duplicate(ids: string[]) {
    const copies = screen.items.filter((i) => ids.includes(i.id)).map((src) => ({ ...src, id: newItemId(), x: src.x + 16, y: src.y + 16 }));
    if (!copies.length) return;
    setScreen((s) => ({ ...s, items: [...s.items, ...copies] }));
    setSel(copies.map((c) => c.id));
  }

  /** move vários de uma vez (setas e alinhamento) num passo só do desfazer */
  function patchMany(patches: Map<string, Partial<Item>>, key?: string) {
    setScreen((s) => ({ ...s, items: s.items.map((i) => (patches.has(i.id) ? { ...i, ...patches.get(i.id) } : i)) }), key);
  }

  function align(how: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspace' | 'vspace') {
    const it = selItems;
    if (it.length < 2) return;
    const minX = Math.min(...it.map((i) => i.x));
    const maxX = Math.max(...it.map((i) => i.x + i.w));
    const minY = Math.min(...it.map((i) => i.y));
    const maxY = Math.max(...it.map((i) => i.y + i.h));
    const p = new Map<string, Partial<Item>>();
    if (how === 'hspace' || how === 'vspace') {
      // espaços iguais entre eles, mantendo o primeiro e o último no lugar
      const h = how === 'hspace';
      const sorted = [...it].sort((a, b) => (h ? a.x - b.x : a.y - b.y));
      const total = sorted.reduce((n, i) => n + (h ? i.w : i.h), 0);
      const gap = ((h ? maxX - minX : maxY - minY) - total) / (sorted.length - 1);
      let at = h ? minX : minY;
      for (const i of sorted) {
        p.set(i.id, h ? { x: Math.round(at) } : { y: Math.round(at) });
        at += (h ? i.w : i.h) + gap;
      }
    } else
      for (const i of it)
        p.set(
          i.id,
          how === 'left' ? { x: minX } : how === 'right' ? { x: maxX - i.w } : how === 'hcenter' ? { x: Math.round((minX + maxX - i.w) / 2) } : how === 'top' ? { y: minY } : how === 'bottom' ? { y: maxY - i.h } : { y: Math.round((minY + maxY - i.h) / 2) },
        );
    patchMany(p);
  }

  function drawRect(r: { x: number; y: number; w: number; h: number }) {
    const next: Item = { id: newItemId(), kind: 'rect', x: Math.max(0, r.x), y: Math.max(0, r.y), w: r.w, h: r.h };
    setScreen((s) => ({ ...s, items: [...s.items, next] }));
    setSel([next.id]);
    setTool('select');
  }

  function addScreen(starter: string) {
    const s = starterScreen(starter, draft.device, draft.screens.map((x) => x.id));
    commit({ ...draft, screens: [...draft.screens, s] });
    setScreenId(s.id);
    setSelected('');
  }

  function removeScreen(id: string) {
    if (draft.screens.length === 1) return;
    const name = draft.screens.find((s) => s.id === id)!.name;
    // links para a tela que saiu ficam sem destino
    const screens = draft.screens.filter((s) => s.id !== id).map((s) => ({ ...s, items: s.items.map((i) => (i.to === id ? clean({ ...i, to: undefined }) : i)) }));
    commit({ ...draft, screens });
    if (screenId === id) setScreenId(screens[0]!.id);
    toast(`Tela "${name}" excluída. Ctrl+Z desfaz.`);
  }

  function changeDevice(device: Device) {
    // escala as posições na horizontal; o que ocupava a largura toda continua ocupando
    const from = DEVICES[draft.device].w;
    const to = DEVICES[device].w;
    const k = to / from;
    const screens = draft.screens.map((s) => ({
      ...s,
      items: s.items.map((i) => (i.w >= from ? { ...i, x: 0, w: to } : { ...i, x: snap(i.x * k), w: Math.max(SNAP * 3, snap(i.w * k)) })),
    }));
    commit({ ...draft, device, screens });
  }

  function jumpTo(screenId: string, itemId: string) {
    setScreenId(screenId);
    if (mode === 'reqs') setMode('nav');
    if (mode === 'edit') setSelected(itemId);
    setFlash(itemId);
    setTimeout(() => setFlash((f) => (f === itemId ? '' : f)), 1400);
  }

  function copyReqs() {
    void navigator.clipboard.writeText(reqsMarkdown(draft)).then(
      () => toast('Requisitos copiados em Markdown.'),
      () => toast('Não deu para copiar.'),
    );
  }

  // tela cheia: foco no bloco para os atalhos, e Esc sai
  useEffect(() => {
    if (full) self.current?.focus({ preventScroll: true });
  }, [full]);

  const content = (
    <div
      ref={self}
      className={`wire mode-${mode} ${full ? 'full' : ''} ${side ? '' : 'no-side'}`}
      tabIndex={0}
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest('input, textarea, select, [contenteditable]')) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          e.stopPropagation();
          return undo();
        }
        if (e.key === 'Escape' && tool === 'rect') return setTool('select');
        if (e.key === 'Escape' && !selItems.length && full) return setFull(false);
        if (mode !== 'edit') return;
        if (!mod && e.key.toLowerCase() === 'r') return setTool((t) => (t === 'rect' ? 'select' : 'rect'));
        if (mod && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          return setSel(screen.items.map((i) => i.id));
        }
        if (!selItems.length) return;
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          removeItems(sel);
        } else if (mod && e.altKey && e.code === 'KeyC') {
          e.preventDefault();
          copyStyle(selItems[0]!.style);
        } else if (mod && e.altKey && e.code === 'KeyV') {
          e.preventDefault();
          const st = pastedStyle();
          if (st) restyle(() => st);
        } else if (mod && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          duplicate(sel);
        } else if (e.key === 'Escape') {
          setSel([]);
        } else if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          const step = e.shiftKey ? 1 : SNAP;
          const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (d) patchMany(new Map(selItems.map((i) => [i.id, { x: Math.max(0, i.x + d[0]!), y: Math.max(0, i.y + d[1]!) }])), 'nudge:' + sel.join());
        }
      }}
    >
      <div className="wire-head">
        {mode === 'edit' ? (
          <input
            className="wire-title"
            value={draft.title ?? ''}
            placeholder="Nome do sistema ou da funcionalidade"
            onChange={(e) => commit(clean({ ...draft, title: e.target.value || undefined }), 'title')}
          />
        ) : (
          <strong className="wire-title-text">{draft.title || 'Wireframe'}</strong>
        )}
        <span className="wire-count">
          {draft.screens.length} {draft.screens.length === 1 ? 'tela' : 'telas'} · {reqs.length} {reqs.length === 1 ? 'requisito' : 'requisitos'}
        </span>
        <span className="spacer" />
        {mode === 'edit' && (
          <select className="wire-device" value={draft.device} onChange={(e) => changeDevice(e.target.value as Device)} title="Aparelho">
            {(Object.keys(DEVICES) as Device[]).map((d) => (
              <option key={d} value={d}>
                {DEVICES[d].label}
              </option>
            ))}
          </select>
        )}
        <div className="segmented small" role="group" aria-label="Modo">
          <button type="button" className={mode === 'nav' ? 'on' : ''} onClick={() => (setMode('nav'), setSelected(''))} title="Clicar nos componentes com link troca de tela">
            <ArrowSquareOut /> Navegar
          </button>
          <button type="button" className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
            <PencilSimple /> Editar
          </button>
          <button type="button" className={mode === 'reqs' ? 'on' : ''} onClick={() => (setMode('reqs'), setSel([]))} title="Todos os requisitos, tela por tela">
            <ListChecks /> Requisitos
          </button>
          <button type="button" className={mode === 'flow' ? 'on' : ''} onClick={() => (setMode('flow'), setSel([]))} title="Diagrama das telas e decisões (Mermaid)">
            <FlowArrow /> Fluxo
          </button>
        </div>
        <button type="button" className="wire-btn" onClick={copyReqs} title="Copiar os requisitos em Markdown">
          <ClipboardText />
        </button>
        <button type="button" className={`wire-btn ${side ? 'on' : ''}`} onClick={() => setSide((v) => !v)} title={side ? 'Esconder o painel de requisitos' : 'Mostrar o painel de requisitos'}>
          <Sidebar mirrored />
        </button>
        <button type="button" className="wire-btn" onClick={() => setFull((v) => !v)} title={full ? 'Sair da tela cheia (Esc)' : 'Tela cheia'}>
          {full ? <ArrowsIn /> : <ArrowsOut />}
        </button>
      </div>

      {mode !== 'reqs' && mode !== 'flow' && (
      <div className="wire-screens" role="tablist">
        {draft.screens.map((s) => (
          <ScreenTab
            key={s.id}
            screen={s}
            on={s.id === screen.id}
            editing={mode === 'edit'}
            canRemove={draft.screens.length > 1}
            onSelect={() => (setScreenId(s.id), setSelected(''))}
            onRename={(name) => commit({ ...draft, screens: draft.screens.map((x) => (x.id === s.id ? { ...x, name } : x)) })}
            onRemove={() => removeScreen(s.id)}
          />
        ))}
        {mode === 'edit' && <AddScreen onAdd={addScreen} />}
      </div>
      )}

      {mode === 'edit' && (
        <div className="wire-palette" aria-label="Componentes">
          <button type="button" className={tool === 'rect' ? 'on' : ''} title="Desenhar retângulo (R): arraste no papel" onClick={() => setTool((t) => (t === 'rect' ? 'select' : 'rect'))}>
            <Rectangle weight={tool === 'rect' ? 'fill' : 'regular'} />
          </button>
          <span className="sep" />
          {ITEM_KINDS.filter((k) => k !== 'rect').map((k) => {
            const I = KIND_ICON[k];
            return (
              <button
                key={k}
                type="button"
                title={`${KIND_INFO[k].label} (clique ou arraste para a tela)`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, k);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addItem(k)}
              >
                <I />
              </button>
            );
          })}
        </div>
      )}

      {mode === 'flow' ? (
        <Flow wire={draft} onFlow={(flow) => commit(clean({ ...draft, flow }))} onOpen={(sid) => (setScreenId(sid), setMode('nav'))} />
      ) : mode === 'reqs' ? (
        <ReqDoc wire={draft} reqs={reqs} onOpen={(sid, iid) => (iid ? jumpTo(sid, iid) : (setScreenId(sid), setMode('nav')))} />
      ) : (
      <div className="wire-main">
        <Stage
          device={draft.device}
          screen={screen}
          mode={mode}
          selected={sel}
          hot={hot}
          onHot={setHot}
          tool={tool}
          flash={flash}
          zoom={zoom}
          onZoom={setZoom}
          full={full}
          codeOf={(i) => codeOf.get(`${screen.id}/${i.id}`)}
          onSelect={setSel}
          onDrop={addItem}
          onDraw={drawRect}
          screenName={(id) => draft.screens.find((x) => x.id === id)?.name ?? id}
          onNavigate={(to) => {
            setScreenId(to);
            setSelected('');
          }}
          onLive={(items) => {
            dragging.current = true;
            setDraft((d) => ({ ...d, screens: d.screens.map((s) => (s.id === screen.id ? { ...s, items } : s)) }));
          }}
          onDone={(before, items) => {
            dragging.current = false;
            // o rascunho já mostra a posição nova: grava com o "antes" no desfazer
            history.current.push({ wire: { ...draft, screens: draft.screens.map((s) => (s.id === screen.id ? { ...s, items: before } : s)) }, at: Date.now() });
            const next = { ...draft, screens: draft.screens.map((s) => (s.id === screen.id ? { ...s, items } : s)) };
            mine.current = JSON.stringify(next);
            setDraft(next);
            onChange(next);
          }}
        />
        {(side || (mode === 'edit' && selItems.length > 0)) && (
        <div className="wire-side">
          {mode === 'edit' && selItems.length > 1 ? (
            <div className="wire-multi">
              <div className="wire-insp-head">
                <b>{selItems.length} componentes</b>
                <span className="spacer" />
                <button type="button" className="wire-btn" title="Duplicar (Ctrl+D)" onClick={() => duplicate(sel)}>
                  <Copy />
                </button>
                <button type="button" className="wire-btn" title="Excluir (Delete)" onClick={() => removeItems(sel)}>
                  <Trash />
                </button>
                <button type="button" className="wire-btn" title="Desmarcar (Esc)" onClick={() => setSel([])}>
                  <X />
                </button>
              </div>
              <span className="muted small">Alinhar</span>
              <div className="wire-align">
                {(
                  [
                    ['left', AlignLeft, 'À esquerda'],
                    ['hcenter', AlignCenterHorizontal, 'Centro (horizontal)'],
                    ['right', AlignRight, 'À direita'],
                    ['hspace', ArrowsHorizontal, 'Espaçar igual na horizontal'],
                    ['top', AlignTop, 'Em cima'],
                    ['vcenter', AlignCenterVertical, 'Centro (vertical)'],
                    ['bottom', AlignBottom, 'Embaixo'],
                    ['vspace', ArrowsVertical, 'Espaçar igual na vertical'],
                  ] as const
                ).map(([how, I, label]) => (
                  <button key={how} type="button" className="wire-btn" title={label} disabled={how.endsWith('space') && selItems.length < 3} onClick={() => align(how)}>
                    <I />
                  </button>
                ))}
              </div>
              <p className="muted small">Arraste qualquer um para mover todos. Shift ou Ctrl + clique põe e tira da seleção; arrastar no vazio seleciona uma área; Ctrl+A seleciona tudo.</p>
              <StyleEdit style={selItems[0]!.style} many={selItems.length} colors={colors} onPatch={stylePatch} onSet={(st) => restyle(() => st)} />
            </div>
          ) : mode === 'edit' && item ? (
            <Inspector
              item={item}
              code={codeOf.get(`${screen.id}/${item.id}`)}
              screens={draft.screens}
              current={screen.id}
              onPatch={(patch, key) => setItem(item.id, patch, key)}
              onRemove={() => removeItems([item.id])}
              onDuplicate={() => duplicate([item.id])}
              onOrder={(dir) =>
                setScreen((s) => {
                  const rest = s.items.filter((i) => i.id !== item.id);
                  return { ...s, items: dir === 'front' ? [...rest, item] : [item, ...rest] };
                })
              }
              onClose={() => setSel([])}
              styleEdit={<StyleEdit style={item.style} colors={colors} onPatch={stylePatch} onSet={(st) => restyle(() => st)} />}
            />
          ) : (
            <>
              {mode === 'edit' && (
                <div className="wire-screen-props">
                  <label>
                    <span>Objetivo da tela</span>
                    <textarea
                      rows={3}
                      value={screen.note ?? ''}
                      placeholder="Para que serve, quem usa, de onde vem…"
                      onChange={(e) => setScreen((s) => clean({ ...s, note: e.target.value || undefined }), 'note:' + screen.id)}
                    />
                  </label>
                  <ColorField label="Fundo da tela" value={screen.bg} colors={colors} onChange={(c, key) => setScreen((s) => clean({ ...s, bg: c }), key && `${key}:${screen.id}`)} />
                  <p className="muted small">Arraste componentes da barra acima para a tela, ou desenhe retângulos (R). Selecione um para escrever o requisito dele; arraste no vazio para selecionar vários.</p>
                </div>
              )}
              <ReqList wire={draft} reqs={reqs} screen={screen} hot={hot} onHot={setHot} onJump={jumpTo} onScreen={(id) => (setScreenId(id), setSel([]))} />
            </>
          )}
        </div>
        )}
      </div>
      )}
    </div>
  );

  if (!full) return content;
  return createPortal(
    <div className="wire-full-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setFull(false)}>
      {content}
    </div>,
    document.body,
  );
}

/** tira chaves vazias para o JSON guardado ficar enxuto */
function clean<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as T;
}

function ScreenTab(props: { screen: Screen; on: boolean; editing: boolean; canRemove: boolean; onSelect: () => void; onRename: (n: string) => void; onRemove: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(props.screen.name);
  if (renaming)
    return (
      <input
        className="wire-tab-input"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          setRenaming(false);
          if (name.trim() && name.trim() !== props.screen.name) props.onRename(name.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') (setName(props.screen.name), setRenaming(false));
        }}
      />
    );
  return (
    <span className={`wire-tab ${props.on ? 'on' : ''}`}>
      <button
        type="button"
        role="tab"
        aria-selected={props.on}
        onClick={props.onSelect}
        onDoubleClick={() => props.editing && (setName(props.screen.name), setRenaming(true))}
        title={props.editing ? 'Duplo clique renomeia' : undefined}
      >
        {props.screen.name}
      </button>
      {props.editing && props.on && props.canRemove && (
        <button type="button" className="wire-tab-x" title="Excluir tela" onClick={props.onRemove}>
          <X />
        </button>
      )}
    </span>
  );
}

function AddScreen({ onAdd }: { onAdd: (starter: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="wire-add-screen">
      <button type="button" className="wire-tab-add" onClick={() => setOpen((o) => !o)}>
        <Plus /> Tela
      </button>
      {open && (
        <span className="wire-menu" onMouseLeave={() => setOpen(false)}>
          {STARTERS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setOpen(false);
                onAdd(st.id);
              }}
            >
              {st.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

type Rect = { x: number; y: number; w: number; h: number };
type Drag =
  | { kind: 'move'; x0: number; y0: number; starts: Map<string, Item>; before: Item[]; moved: boolean }
  | { kind: 'resize'; handle: Handle; x0: number; y0: number; start: Item; before: Item[]; moved: boolean }
  | { kind: 'marquee'; px: number; py: number; add: string[]; moved: boolean }
  | { kind: 'draw'; px: number; py: number; add: string[]; moved: boolean };

const touches = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function Stage(props: {
  device: Device;
  screen: Screen;
  mode: 'nav' | 'edit' | 'reqs' | 'flow';
  selected: string[];
  hot: string;
  onHot: (id: string) => void;
  tool: 'select' | 'rect';
  flash: string;
  zoom: 'fit' | number;
  onZoom: (z: 'fit' | number) => void;
  full: boolean;
  codeOf: (i: Item) => string | undefined;
  onSelect: (ids: string[]) => void;
  onDrop: (kind: ItemKind, at: { x: number; y: number }) => void;
  onDraw: (r: Rect) => void;
  onNavigate: (to: string) => void;
  screenName: (id: string) => string;
  onLive: (items: Item[]) => void;
  onDone: (before: Item[], items: Item[]) => void;
}) {
  const { device, screen, mode } = props;
  const dev = DEVICES[device];
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const drag = useRef<Drag | null>(null);
  /** caixa da seleção por arraste, ou do retângulo sendo desenhado (pixels do aparelho) */
  const [band, setBand] = useState<(Rect & { draw: boolean }) | null>(null);

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = 16;
  // Na página, o bloco cresce na altura que a tela pede: a primeira tela do aparelho
  // aparece inteira, o maior possível na largura, até 80% da altura da janela.
  // Em tela cheia, o palco é o que sobra da janela e a tela se ajusta a ele.
  const [winH, setWinH] = useState(window.innerHeight);
  useEffect(() => {
    const r = () => setWinH(window.innerHeight);
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);
  const cap = Math.max(420, Math.round(winH * 0.8));
  const fitW = (size.w - pad * 2) / dev.w;
  const fitH = ((props.full ? size.h : cap) - pad * 2) / dev.h;
  const fit = Math.max(0.1, Math.min(1, fitW, props.full ? Math.max(fitH, 0.5) : fitH));
  const scale = !size.w ? 0 : props.zoom === 'fit' ? fit : props.zoom;
  const zoomBy = (k: number) => props.onZoom(Math.round(Math.max(0.25, Math.min(2, scale * k)) * 100) / 100);
  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;

  // Ctrl + roda aproxima e afasta (precisa de ouvinte não passivo para segurar a rolagem)
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomRef.current(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const height = screenHeight(screen, device);
  const stageH = props.full || !scale ? undefined : Math.round(Math.min(height * scale, cap - pad * 2) + pad * 2);

  /** ponto da tela do aparelho sob o ponteiro */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = paper.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const capture = (e: ReactPointerEvent) => box.current!.setPointerCapture(e.pointerId);

  function startItem(e: ReactPointerEvent, i: Item, handle: Handle) {
    if (mode !== 'edit' || e.button !== 0 || props.tool === 'rect') return;
    e.stopPropagation();
    e.preventDefault();
    self(e);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    let ids = props.selected;
    if (handle !== 'move') ids = [i.id];
    else if (additive) {
      // Shift/Ctrl + clique liga e desliga da seleção; quem sai não é arrastado
      ids = ids.includes(i.id) ? ids.filter((x) => x !== i.id) : [...ids, i.id];
      props.onSelect(ids);
      if (!ids.includes(i.id)) return;
    } else if (!ids.includes(i.id)) ids = [i.id];
    if (!additive) props.onSelect(ids);
    capture(e);
    drag.current =
      handle === 'move'
        ? { kind: 'move', x0: e.clientX, y0: e.clientY, starts: new Map(screen.items.filter((x) => ids.includes(x.id)).map((x) => [x.id, x])), before: screen.items, moved: false }
        : { kind: 'resize', handle, x0: e.clientX, y0: e.clientY, start: i, before: screen.items, moved: false };
  }

  function startEmpty(e: ReactPointerEvent) {
    if (mode !== 'edit' || e.button !== 0 || !paper.current) return;
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('wire-paper') && !(e.target as HTMLElement).classList.contains('wire-paper-wrap')) return;
    e.preventDefault();
    self(e);
    const p = at(e);
    const draw = props.tool === 'rect';
    const add = !draw && (e.shiftKey || e.ctrlKey || e.metaKey) ? props.selected : [];
    if (!draw && !add.length) props.onSelect([]);
    capture(e);
    drag.current = draw ? { kind: 'draw', px: p.x, py: p.y, add, moved: false } : { kind: 'marquee', px: p.x, py: p.y, add, moved: false };
  }

  /** o foco fica no bloco, para os atalhos (Delete, setas, Ctrl+Z) */
  const self = (e: ReactPointerEvent) => (e.currentTarget as HTMLElement).closest<HTMLElement>('.wire')?.focus({ preventScroll: true });

  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const fine = e.altKey; // Alt solta da grade
    const g = (v: number) => (fine ? Math.round(v) : snap(v));
    if (d.kind === 'marquee' || d.kind === 'draw') {
      const p = at(e);
      const r = { x: Math.min(p.x, d.px), y: Math.min(p.y, d.py), w: Math.abs(p.x - d.px), h: Math.abs(p.y - d.py) };
      if (!d.moved && Math.hypot(r.w, r.h) * scale < 4) return;
      d.moved = true;
      if (d.kind === 'draw') {
        const x = g(r.x);
        const y = g(r.y);
        return setBand({ x, y, w: Math.max(SNAP, g(r.x + r.w) - x), h: Math.max(SNAP, g(r.y + r.h) - y), draw: true });
      }
      setBand({ ...r, draw: false });
      const hit = screen.items.filter((i) => touches(r, i)).map((i) => i.id);
      return props.onSelect([...new Set([...d.add, ...hit])]);
    }
    const dx = (e.clientX - d.x0) / scale;
    const dy = (e.clientY - d.y0) / scale;
    if (!d.moved && Math.hypot(dx, dy) * scale < 3) return;
    d.moved = true;
    if (d.kind === 'move') {
      // o grupo anda junto, preso à grade pelo primeiro da seleção
      const lead = [...d.starts.values()][0]!;
      const mx = g(lead.x + dx) - lead.x;
      const my = Math.max(...[...d.starts.values()].map((s) => -s.y), g(lead.y + dy) - lead.y);
      props.onLive(d.before.map((i) => (d.starts.has(i.id) ? { ...i, x: Math.max(-i.w + 16, i.x + mx), y: i.y + my } : i)));
      return;
    }
    const s = d.start;
    const next = {
      ...s,
      w: d.handle === 's' ? s.w : Math.max(SNAP * 2, g(s.w + dx)),
      h: d.handle === 'e' ? s.h : Math.max(SNAP, g(s.h + dy)),
    };
    props.onLive(d.before.map((i) => (i.id === s.id ? next : i)));
  }

  function end(e: ReactPointerEvent) {
    const d = drag.current;
    drag.current = null;
    setBand(null);
    if (!d) return;
    if (d.kind === 'draw') {
      const p = at(e);
      if (band?.draw && d.moved && band.w >= SNAP * 2 && band.h >= SNAP * 2) props.onDraw(band);
      // clique sem arrastar: um retângulo de tamanho padrão ali
      else props.onDraw({ x: snap(p.x - 80), y: snap(p.y - 50), w: 160, h: 104 });
      return;
    }
    if (d.kind === 'marquee') return;
    if (d.moved) props.onDone(d.before, screen.items);
  }

  const single = props.selected.length === 1 ? props.selected[0] : '';
  const wrap = useRef<HTMLDivElement>(null);
  /** Navegar: componente com decisões abre o menu "o que acontece?" */
  const [choice, setChoice] = useState<{ item: Item; left: number; top: number } | null>(null);
  /** a mensagem do caminho simulado ("✗ Mostra 'Senha inválida'") */
  const [banner, setBanner] = useState<Case | null>(null);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 3200);
    return () => clearTimeout(t);
  }, [banner]);
  useEffect(() => setChoice(null), [screen.id, mode]);
  function navClick(e: React.MouseEvent, i: Item) {
    if (mode !== 'nav') return;
    if (i.cases?.length) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const w = wrap.current!.getBoundingClientRect();
      const menuH = 56 + i.cases.length * 50; // estimativa da altura do menu
      const below = r.bottom - w.top + 6;
      const top = below + menuH > w.height && r.top - w.top > menuH ? r.top - w.top - 6 - menuH : below;
      setChoice({ item: i, left: Math.min(r.left - w.left, w.width - 300), top: Math.max(4, top) });
    } else if (i.to) props.onNavigate(i.to);
  }
  function pick(c: Case) {
    setChoice(null);
    if (c.then || !c.to) setBanner(c);
    if (c.to) props.onNavigate(c.to);
  }

  return (
    <div className="wire-stage-wrap" ref={wrap}>
      {choice && (
        <div className="wire-choice" style={{ left: Math.max(8, choice.left), top: choice.top }} onPointerLeave={() => setChoice(null)}>
          <b>{KIND_INFO[choice.item.kind].label}{choice.item.text ? ` "${choice.item.text.split('\n')[0]}"` : ''}: o que acontece?</b>
          {choice.item.cases!.map((c, n) => (
            <button key={n} type="button" className={`c-${c.kind}`} onClick={() => pick(c)}>
              <span className="wire-case-mark">{CASE_KINDS[c.kind].mark}</span>
              <span>
                {c.if || '(sem condição)'}
                {(c.then || c.to) && <small>{[c.then, c.to && `vai para ${props.screenName(c.to)}`].filter(Boolean).join(' · ')}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
      {banner && (
        <div className={`wire-banner c-${banner.kind}`} role="status">
          <span className="wire-case-mark">{CASE_KINDS[banner.kind].mark}</span> {banner.then ?? banner.if}
        </div>
      )}
      <div className="wire-zoom">
        <button type="button" title="Afastar (Ctrl + roda)" onClick={() => zoomBy(1 / 1.25)}>
          <MagnifyingGlassMinus />
        </button>
        <button type="button" className={props.zoom === 'fit' ? 'on' : ''} title="Ajustar à largura" onClick={() => props.onZoom('fit')}>
          {Math.round(scale * 100)}%
        </button>
        <button type="button" title="Aproximar (Ctrl + roda)" onClick={() => zoomBy(1.25)}>
          <MagnifyingGlassPlus />
        </button>
      </div>
      <div
        ref={box}
        className={`wire-stage ${props.tool === 'rect' && mode === 'edit' ? 'drawing' : ''}`}
        style={{ height: stageH }}
        onPointerDown={startEmpty}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onDragOver={(e) => {
          if (mode === 'edit' && e.dataTransfer.types.includes(DRAG_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(e) => {
          const kind = e.dataTransfer.getData(DRAG_MIME) as ItemKind;
          if (!kind || !paper.current) return;
          e.preventDefault();
          props.onDrop(kind, at(e));
        }}
      >
        {scale > 0 && (
          <div className="wire-paper-wrap" style={{ width: dev.w * scale, height: height * scale }}>
            <div ref={paper} className={`wire-paper device-${device} ${paperTone(screen.bg)}`} style={{ width: dev.w, height, transform: `scale(${scale})`, background: screen.bg }}>
              {/* dobra: onde termina a primeira tela visível do aparelho */}
              {height > dev.h && <div className="wire-fold" style={{ top: dev.h }} />}
              {screen.items.map((i) => {
                const code = props.codeOf(i);
                const linked = !!i.to || !!i.cases?.length;
                const on = props.selected.includes(i.id);
                const look = itemLook(i);
                return (
                  <div
                    key={i.id}
                    className={`wire-item k-${i.kind} ${look.cls} ${on ? 'selected' : ''} ${props.flash === i.id ? 'flash' : ''} ${linked ? 'linked' : ''} ${props.hot === i.id ? 'hot' : ''}`}
                    style={{ ...look.vars, left: i.x, top: i.y, width: i.w, height: i.h }}
                    onPointerEnter={() => code && props.onHot(i.id)}
                    onPointerLeave={() => code && props.onHot('')}
                    onPointerDown={(e) => startItem(e, i, 'move')}
                    onClick={(e) => navClick(e, i)}
                  >
                    <WireItem item={i} />
                    {!!i.cases?.length && (
                      <span className="wire-dec" style={{ transform: `scale(${1 / scale})` }} title={`${i.cases.length} decisões`}>
                        ◆ {i.cases.length}
                      </span>
                    )}
                    {code && (
                      <span
                        className={`wire-pin r-${i.req!.kind}`}
                        // no canto de cima à direita, mas sem sair do papel (que corta o que passa)
                        style={{
                          left: Math.min(i.w, dev.w - i.x - 28 / scale),
                          top: Math.max(0, 12 / scale - i.y),
                          transform: `translate(-50%, -50%) scale(${1 / scale})`,
                        }}
                      >
                        {code}
                      </span>
                    )}
                    {mode === 'edit' &&
                      single === i.id &&
                      (['e', 's', 'se'] as const).map((h) => (
                        <i key={h} className={`wire-handle h-${h}`} style={{ '--inv': 1 / scale } as React.CSSProperties} onPointerDown={(e) => startItem(e, i, h)} />
                      ))}
                  </div>
                );
              })}
              {band && <div className={`wire-band ${band.draw ? 'draw' : ''}`} style={{ left: band.x, top: band.y, width: band.w, height: band.h, borderWidth: (band.draw ? 2 : 1) / scale }} />}
              {screen.items.length === 0 && !band && (
                <div className="wire-empty" style={{ transform: `scale(${1 / scale})` }}>
                  {mode === 'edit' ? 'Tela vazia: arraste componentes da barra acima ou desenhe um retângulo (R)' : 'Tela vazia. Use Editar para montar.'}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Inspector(props: {
  item: Item;
  code?: string;
  screens: Screen[];
  current: string;
  onPatch: (p: Partial<Item>, key?: string) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onOrder: (dir: 'front' | 'back') => void;
  onClose: () => void;
  styleEdit: React.ReactNode;
}) {
  const { item } = props;
  const info = KIND_INFO[item.kind];
  const I = KIND_ICON[item.kind];
  const k = (f: string) => `${f}:${item.id}`;
  const longText = item.kind === 'text' || item.kind === 'textarea' || info.hint?.includes('itens') || item.kind === 'list';
  const numField = (key: 'x' | 'y' | 'w' | 'h', label: string) => (
    <label>
      <span>{label}</span>
      <input type="number" step={SNAP} value={item[key]} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && props.onPatch({ [key]: Math.max(key === 'w' || key === 'h' ? 8 : -2000, Math.round(e.target.valueAsNumber)) }, k(key))} />
    </label>
  );
  return (
    <div className="wire-inspector">
      <div className="wire-insp-head">
        <I />
        <b>{info.label}</b>
        <span className="spacer" />
        <button type="button" className="wire-btn" title="Duplicar (Ctrl+D)" onClick={props.onDuplicate}>
          <Copy />
        </button>
        <button type="button" className="wire-btn" title="Trazer para a frente" onClick={() => props.onOrder('front')}>
          <StackSimple />
        </button>
        <button type="button" className="wire-btn" title="Excluir (Delete)" onClick={props.onRemove}>
          <Trash />
        </button>
        <button type="button" className="wire-btn" title="Fechar (Esc)" onClick={props.onClose}>
          <X />
        </button>
      </div>

      {item.kind !== 'divider' && item.kind !== 'avatar' && (
        <label>
          <span>{info.hint ? `Texto: ${info.hint}` : 'Texto'}</span>
          {longText ? (
            <textarea rows={3} value={item.text ?? ''} onChange={(e) => props.onPatch({ text: e.target.value || undefined }, k('text'))} />
          ) : (
            <input value={item.text ?? ''} onChange={(e) => props.onPatch({ text: e.target.value || undefined }, k('text'))} />
          )}
        </label>
      )}
      {info.variants && (
        <label>
          <span>Estilo</span>
          <select value={item.variant ?? info.variants[0]} onChange={(e) => props.onPatch({ variant: e.target.value === info.variants![0] ? undefined : e.target.value })}>
            {info.variants.map((v) => (
              <option key={v} value={v}>
                {VARIANT_LABEL[v] ?? v}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>Ao clicar, leva para</span>
        <select value={item.to ?? ''} onChange={(e) => props.onPatch({ to: e.target.value || undefined })}>
          <option value="">— nenhuma tela —</option>
          {props.screens
            .filter((s) => s.id !== props.current)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>

      {props.styleEdit}

      <CasesEdit cases={item.cases ?? []} screens={props.screens} current={props.current} onChange={(cases, key) => props.onPatch({ cases: cases.length ? cases : undefined }, key)} />

      <fieldset className="wire-req-edit">
        <legend>
          Requisito {props.code && <span className={`wire-code r-${item.req!.kind}`}>{props.code}</span>}
        </legend>
        <select value={item.req?.kind ?? 'func'} onChange={(e) => props.onPatch({ req: { kind: e.target.value as ReqKind, text: item.req?.text ?? '' } })}>
          {(Object.keys(REQ_KINDS) as ReqKind[]).map((r) => (
            <option key={r} value={r}>
              {REQ_KINDS[r].prefix}: {REQ_KINDS[r].label}
            </option>
          ))}
        </select>
        <textarea
          rows={4}
          value={item.req?.text ?? ''}
          placeholder={REQ_PLACEHOLDER[item.kind] ?? 'O que o sistema deve fazer aqui?'}
          onChange={(e) => {
            const text = e.target.value;
            props.onPatch({ req: text.trim() ? { kind: item.req?.kind ?? 'func', text } : undefined }, k('req'));
          }}
        />
      </fieldset>

      <div className="wire-geom">
        {numField('x', 'X')}
        {numField('y', 'Y')}
        {numField('w', 'Larg.')}
        {numField('h', 'Alt.')}
      </div>
      <p className="muted small">Setas movem (Shift: 1 px). Alt ao arrastar solta da grade.</p>
    </div>
  );
}

const VARIANT_LABEL: Record<string, string> = {
  primary: 'Principal',
  secondary: 'Secundário',
  danger: 'Perigo',
  outline: 'Contorno',
  filled: 'Preenchido',
  dashed: 'Tracejado',
  info: 'Informação',
  success: 'Sucesso',
  warning: 'Atenção',
  error: 'Erro',
};

const REQ_PLACEHOLDER: Partial<Record<ItemKind, string>> = {
  button: 'Ex.: ao clicar, valida os campos e salva; mostra erro em cada campo inválido.',
  input: 'Ex.: obrigatório; aceita só e-mail válido; no máximo 120 caracteres.',
  table: 'Ex.: 20 linhas por página, ordena por qualquer coluna, clique na linha abre o detalhe.',
  search: 'Ex.: busca por nome ou e-mail a partir de 3 letras, sem diferenciar acentos.',
  select: 'Ex.: lista os 27 estados; o padrão é o do cadastro da empresa.',
  list: 'Ex.: carrega mais ao rolar; mostra "Nenhum item" quando vazia.',
};

/** decisões do componente: "se … então … vai para …", com sucesso, erro ou alternativa */
function CasesEdit(props: { cases: Case[]; screens: Screen[]; current: string; onChange: (c: Case[], key?: string) => void }) {
  const { cases } = props;
  const set = (n: number, patch: Partial<Case>, key?: string) => props.onChange(cases.map((c, i) => (i === n ? clean({ ...c, ...patch }) : c)), key);
  return (
    <fieldset className="wire-cases">
      <legend>
        <GitFork /> Decisões: o que pode acontecer
      </legend>
      {cases.length === 0 && <p className="muted small">Ex.: ✓ credenciais válidas → Painel; ✗ senha errada → mostra o erro; ✗ sem internet → avisa e tenta de novo.</p>}
      {cases.map((c, n) => (
        <div key={n} className={`wire-case c-${c.kind}`}>
          <div className="wire-case-row">
            <select value={c.kind} onChange={(e) => set(n, { kind: e.target.value as CaseKind })} title="Tipo">
              {(Object.keys(CASE_KINDS) as CaseKind[]).map((k) => (
                <option key={k} value={k}>
                  {CASE_KINDS[k].mark} {CASE_KINDS[k].label}
                </option>
              ))}
            </select>
            <button type="button" className="wire-btn" title="Tirar esta decisão" onClick={() => props.onChange(cases.filter((_, i) => i !== n))}>
              <X />
            </button>
          </div>
          <input value={c.if} placeholder="Se… (ex.: senha errada)" onChange={(e) => set(n, { if: e.target.value }, `case-if:${n}`)} />
          <input value={c.then ?? ''} placeholder="Então… (ex.: mostra “Senha inválida”)" onChange={(e) => set(n, { then: e.target.value || undefined }, `case-then:${n}`)} />
          <select value={c.to ?? ''} onChange={(e) => set(n, { to: e.target.value || undefined })}>
            <option value="">continua nesta tela</option>
            {props.screens
              .filter((s) => s.id !== props.current)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  vai para {s.name}
                </option>
              ))}
          </select>
        </div>
      ))}
      <button type="button" className="wire-add-case" onClick={() => props.onChange([...cases, { kind: cases.length ? 'error' : 'ok', if: '' }])}>
        <Plus /> Decisão
      </button>
    </fieldset>
  );
}
