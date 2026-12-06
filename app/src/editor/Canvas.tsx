import { Copy, DotsSixVertical, FilmStrip, Image as ImageIcon, PencilLine, TextAa, Trash, Layout } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimBlock } from '../anim/AnimBlock';
import { AnimDialog } from '../anim/AnimDialog';
import { parseAnim, type Anim } from '../anim/types';
import { parseWire, type Wire } from '../wire/types';
import { WireBlock } from '../wire/WireBlock';
import { WireDialog } from '../wire/WireDialog';
import { api } from '../api/client';
import type { Block, BlockType, Width } from '../api/types';
import { imageFiles, hasOwnText } from '../lib/images';
import { bottom, clampRect, COLS, dropRect, MIN_H, moveBlock, placeBeside, readingOrder, resizeHeight, ROW, settle } from '../lib/layout';
import { toast } from '../ui/toast';
import type { EditorActions } from './context';
import { DrawingBlock } from './DrawingBlock';
import { ImageBlock } from './ImageBlock';
import { TextBlock } from './TextBlock';

const GUTTER = 12;
const NARROW = 700;
const rowsFor = (px: number) => Math.max(MIN_H, Math.ceil((px + GUTTER) / ROW));
// desenhos e animações têm a altura que a pessoa escolher; o resto (wireframes incluídos) cresce com o conteúdo
const autoHeight = (b: Block) => b.type !== 'drawing' && b.type !== 'anim';
const uid = () => crypto.randomUUID();

const newBlock = (type: BlockType, data: Record<string, any> = {}): Block => ({
  id: uid(),
  type,
  x: 0,
  y: 0,
  w: type === 'text' ? 12 : type === 'anim' || type === 'wire' ? COLS : COLS / 2,
  h: type === 'drawing' ? 48 : type === 'image' ? 30 : type === 'anim' ? 58 : type === 'wire' ? 90 : MIN_H,
  data,
});

type Handle = 'move' | 'e' | 'w' | 's' | 'se';

interface Props {
  blocks: Block[];
  width: Width;
  actions: MutableRefObject<Omit<EditorActions, 'addBlock'>>;
  /** persist=false: ajuste de altura causado só pela medição na tela */
  update: (fn: (b: Block[]) => Block[], persist?: boolean) => void;
  insertTarget: HTMLElement | null;
}

export function Canvas({ blocks, width, actions, update, insertTarget }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const [drag, setDrag] = useState<{ id: string; preview: Block[] } | null>(null);
  const [focusId, setFocusId] = useState('');
  /** onde a imagem arrastada vai cair */
  const [dropAt, setDropAt] = useState<{ x: number; y: number; w: number } | null>(null);
  const [drawingId, setDrawingId] = useState('');
  const [newAnim, setNewAnim] = useState(false);
  const [newWire, setNewWire] = useState(false);
  const undo = useRef<(() => void)[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingImage = useRef<(assetId: string) => Block[] | void>(undefined);
  const narrow = size > 0 && size < NARROW;
  const colW = size / COLS;

  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize(e!.contentRect.width));
    ro.observe(root.current!);
    return () => ro.disconnect();
  }, []);

  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const remember = () => {
    const layout = new Map(blocksRef.current.map((b) => [b.id, { x: b.x, y: b.y, w: b.w, h: b.h, minH: b.data.minH }]));
    undo.current.push(() =>
      update((list) =>
        settle(
          list.map((b) => {
            const old = layout.get(b.id);
            if (!old) return b;
            const { minH, ...rect } = old;
            return { ...b, ...rect, data: { ...b.data, minH } };
          }),
        ),
      ),
    );
    if (undo.current.length > 50) undo.current.shift();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && e.target === document.body) {
        e.preventDefault();
        undo.current.pop()?.();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  function insert(block: Block, place: (list: Block[]) => Block[]) {
    update(place);
    setFocusId(block.id);
  }
  const atEnd = (block: Block) => insert(block, (list) => [...list, { ...block, x: 0, w: COLS, y: bottom(list) + (list.length ? 1 : 0) }]);

  function withImage(then: (assetId: string) => void) {
    pendingImage.current = then;
    fileInput.current!.click();
  }

  async function uploadAndAdd(file: File, add: (assetId: string) => void) {
    try {
      add(await api.upload(file));
    } catch (e) {
      toast(`Não foi possível enviar a imagem: ${(e as Error).message}`);
    }
  }

  /** coluna e linha sob o ponteiro, ou null fora da grade (ou em tela estreita) */
  function cellAt(clientX: number, clientY: number) {
    const box = root.current!.getBoundingClientRect();
    if (narrow || clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) return null;
    return { col: Math.floor((clientX - box.left) / colW), row: Math.max(0, Math.floor((clientY - box.top) / ROW) - 2) };
  }

  /** envia as imagens e as coloca em sequência, a partir do ponto, do bloco âncora ou do fim */
  async function addImages(files: File[], at: { cell?: ReturnType<typeof cellAt>; below?: string }) {
    const added: Block[] = [];
    for (const file of files) await uploadAndAdd(file, (assetId) => added.push(newBlock('image', { assetId, caption: '' })));
    if (!added.length) return;
    remember();
    update((list) => {
      let next = list;
      let anchor = list.find((b) => b.id === at.below);
      for (const block of added) {
        let rect;
        if (anchor) rect = dropRect(next, anchor.x + Math.floor(Math.max(anchor.w, 8) / 2), anchor.y + anchor.h, Math.max(anchor.w, 8));
        else if (at.cell) rect = dropRect(next, at.cell.col, at.cell.row, block.w);
        else rect = { x: 0, y: bottom(next) + (next.length ? 1 : 0), w: COLS };
        next = moveBlock([...next, { ...block, x: rect.x, y: rect.y, w: rect.w }], block.id, {});
        anchor = next.find((b) => b.id === block.id);
      }
      return next;
    });
    setFocusId(added.at(-1)!.id);
    requestAnimationFrame(() => root.current?.querySelector(`[data-block="${added.at(-1)!.id}"]`)?.scrollIntoView({ block: 'nearest' }));
  }

  // Colar e soltar são ouvidos na janela: sem nada focado o evento não passa pela
  // página, e na captura chegamos antes do editor de texto e do navegador.
  const handlers = useRef({ cellAt, addImages });
  handlers.current = { cellAt, addImages };
  useEffect(() => {
    const dialogOpen = () => !!document.querySelector('dialog[open]');
    // o Excalidraw em edição trata as próprias imagens
    const inDrawing = (target: EventTarget | null) => target instanceof Element && !!target.closest('.drawing.editing');
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

    const paste = (e: ClipboardEvent) => {
      const files = e.clipboardData ? imageFiles(e.clipboardData) : [];
      if (!files.length || dialogOpen()) return;
      if (inDrawing(e.target) || inDrawing(document.activeElement) || document.querySelector('.drawing.fullscreen, .drawing.editing:hover')) return;
      const target = e.target instanceof Element ? e.target : null;
      const writing = !!target?.closest('input, textarea, [contenteditable="true"]');
      if (writing && hasOwnText(e.clipboardData!.getData('text/plain'), files)) return;
      e.preventDefault();
      e.stopPropagation();
      void handlers.current.addImages(files, { below: target?.closest<HTMLElement>('[data-block]')?.dataset.block });
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e) || inDrawing(e.target)) return setDropAt(null);
      // sem isto o navegador abriria o arquivo no lugar do caderno
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer!.dropEffect = dialogOpen() ? 'none' : 'copy';
      const cell = dialogOpen() ? null : handlers.current.cellAt(e.clientX, e.clientY);
      const rect = cell && dropRect(blocksRef.current, cell.col, cell.row, COLS / 2);
      setDropAt((cur) => (cur && rect && cur.x === rect.x && cur.y === rect.y ? cur : rect));
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropAt(null);
    };
    const drop = (e: DragEvent) => {
      setDropAt(null);
      if (!hasFiles(e) || inDrawing(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (dialogOpen()) return;
      const files = imageFiles(e.dataTransfer!);
      if (!files.length) return toast('Só dá para soltar imagens: PNG, JPEG, GIF ou WebP.');
      void handlers.current.addImages(files, { cell: handlers.current.cellAt(e.clientX, e.clientY) });
    };
    window.addEventListener('paste', paste, true);
    window.addEventListener('dragover', over, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('drop', drop, true);
    return () => {
      window.removeEventListener('paste', paste, true);
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('drop', drop, true);
    };
  }, []);

  function addBlock(type: BlockType, anchorId: string, where: 'beside' | 'below') {
    const create = (data?: Record<string, any>) => {
      const block = newBlock(type, data);
      remember();
      insert(block, (list) => {
        const anchor = list.find((b) => b.id === anchorId)!;
        if (where === 'beside') return placeBeside(list, anchorId, block);
        return moveBlock([...list, block], block.id, { x: anchor.x, y: anchor.y + anchor.h, w: Math.max(anchor.w, 8) });
      });
    };
    if (type === 'image') withImage((assetId) => create({ assetId, caption: '' }));
    else create();
  }

  const editorActions = useRef<EditorActions>(null!);
  editorActions.current = { ...actions.current, addBlock };

  function startDrag(e: ReactPointerEvent<HTMLElement>, id: string, handle: Handle) {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const snapshot = blocksRef.current;
    const start = snapshot.find((b) => b.id === id)!;
    const scroller = root.current!.closest('.scroll')!;
    const origin = { x: e.clientX, y: e.clientY + scroller.scrollTop };
    let pointer = { x: e.clientX, y: e.clientY };
    let rect = { x: start.x, y: start.y, w: start.w, h: start.h };
    let frame = 0;

    const apply = () => {
      const dx = Math.round((pointer.x - origin.x) / colW);
      const dy = Math.round((pointer.y + scroller.scrollTop - origin.y) / ROW);
      rect = { x: start.x, y: start.y, w: start.w, h: start.h };
      if (handle === 'move') Object.assign(rect, { x: start.x + dx, y: start.y + dy });
      if (handle === 'e' || handle === 'se') rect.w = Math.min(start.w + dx, COLS - start.x);
      if (handle === 'w') {
        const x = Math.max(0, Math.min(start.x + dx, start.x + start.w - 4));
        Object.assign(rect, { x, w: start.w + start.x - x });
      }
      if (handle === 's' || handle === 'se') rect.h = start.h + dy;
      rect = clampRect(rect);
      setDrag({ id, preview: moveBlock(snapshot, id, rect) });
    };
    // rola a página quando o ponteiro chega perto das bordas
    const autoScroll = () => {
      const box = scroller.getBoundingClientRect();
      const speed = pointer.y > box.bottom - 48 ? 12 : pointer.y < box.top + 48 ? -12 : 0;
      if (speed) {
        scroller.scrollTop += speed;
        apply();
      }
      frame = requestAnimationFrame(autoScroll);
    };
    frame = requestAnimationFrame(autoScroll);

    const move = (ev: PointerEvent) => {
      pointer = { x: ev.clientX, y: ev.clientY };
      apply();
    };
    const end = (ev: PointerEvent) => {
      cancelAnimationFrame(frame);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      setDrag(null);
      const changed = rect.x !== start.x || rect.y !== start.y || rect.w !== start.w || rect.h !== start.h;
      if (ev.type !== 'pointerup' || !changed) return;
      remember();
      const resizedHeight = handle === 's' || handle === 'se';
      update((list) => {
        const moved = moveBlock(list, id, rect);
        // em blocos de altura automática, puxar a borda define a altura mínima
        if (!resizedHeight) return moved;
        return moved.map((b) => (b.id === id && autoHeight(b) ? { ...b, data: { ...b.data, minH: b.h } } : b));
      });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  function remove(block: Block) {
    update((list) => list.filter((b) => b.id !== block.id));
    const restore = () => update((list) => (list.some((i) => i.id === block.id) ? list : moveBlock([...list, block], block.id, {})));
    toast('Bloco excluído', { label: 'Desfazer', run: restore });
  }

  function duplicate(block: Block) {
    const copy = { ...structuredClone(block), id: uid() };
    remember();
    insert(copy, (list) => moveBlock([...list, copy], copy.id, { y: block.y + block.h }));
  }

  /** duplo clique no vazio cria um texto exatamente ali */
  function createAt(clientX: number, clientY: number) {
    const box = root.current!.getBoundingClientRect();
    const col = Math.floor((clientX - box.left) / colW);
    const row = Math.max(0, Math.floor((clientY - box.top) / ROW) - 2);
    const block = newBlock('text');
    // ocupa o vão livre em torno do clique
    const inRow = blocksRef.current.filter((b) => b.y < row + MIN_H && b.y + b.h > row);
    const left = Math.max(0, ...inRow.filter((b) => b.x + b.w <= col).map((b) => b.x + b.w));
    const right = Math.min(COLS, ...inRow.filter((b) => b.x > col).map((b) => b.x));
    const w = Math.min(right - left, 12);
    const x = Math.max(left, Math.min(col, right - w));
    insert(block, (list) => moveBlock([...list, block], block.id, { x, y: row, w }));
  }

  const shown = drag?.preview ?? blocks;
  const ordered = narrow ? readingOrder(shown) : shown;
  const adders = [
    { label: 'Texto', icon: <TextAa />, add: () => atEnd(newBlock('text')) },
    { label: 'Desenho', icon: <PencilLine />, add: () => atEnd(newBlock('drawing')) },
    { label: 'Imagem', icon: <ImageIcon />, add: () => withImage((assetId) => atEnd(newBlock('image', { assetId, caption: '' }))) },
    { label: 'Animação', icon: <FilmStrip />, add: () => setNewAnim(true) },
    { label: 'Wireframe', icon: <Layout />, add: () => setNewWire(true) },
  ];

  return (
    <div className={`canvas-wrap width-${width}`}>
      <div
        ref={root}
        className={`canvas ${drag ? 'dragging' : ''} ${narrow ? 'stacked' : ''}`}
        style={narrow ? undefined : { height: bottom(shown) * ROW + 160, backgroundSize: `${colW}px ${ROW * 3}px` }}
        onDoubleClick={(e) => !narrow && e.target === e.currentTarget && createAt(e.clientX, e.clientY)}
      >
        {dropAt && <div className="drop-ghost" style={{ left: dropAt.x * colW + GUTTER / 2, top: dropAt.y * ROW, width: dropAt.w * colW - GUTTER }} />}
        {size > 0 &&
          // a ordem no DOM precisa ser estável: reordenar remontaria os editores
          (narrow ? ordered : blocks.map((b) => shown.find((s) => s.id === b.id)!)).map((b) => (
            <BlockFrame
              key={b.id}
              block={b}
              style={narrow ? undefined : { left: b.x * colW + GUTTER / 2, top: b.y * ROW, width: b.w * colW - GUTTER, height: b.h * ROW - GUTTER }}
              dragging={drag?.id === b.id}
              editingDrawing={drawingId === b.id}
              narrow={narrow}
              onDrag={startDrag}
              onRemove={() => remove(b)}
              onDuplicate={() => duplicate(b)}
              onBeside={(type) => addBlock(type, b.id, 'beside')}
              // texto ainda em Markdown (vindo do Claude) não tem a altura final: não mede
              onHeight={(px) => !drag && typeof b.data.markdown !== "string" && update((list) => {
                const current = list.find((i) => i.id === b.id);
                return current ? resizeHeight(list, b.id, Math.max(rowsFor(px), current.data.minH ?? 0)) : list;
              }, false)}
            >
              {b.type === 'text' && (
                <TextBlock
                  blockId={b.id}
                  doc={b.data.doc}
                  actions={editorActions}
                  autoFocus={focusId === b.id}
                  onChange={(doc) => update((list) => list.map((i) => (i.id === b.id ? { ...i, data: { ...i.data, doc } } : i)))}
                />
              )}
              {b.type === 'drawing' && (
                <DrawingBlock
                  scene={b.data}
                  startEditing={focusId === b.id}
                  onOcclude={(card) => editorActions.current.makeCard('O que está coberto?', card.answer, card.images)}
                  onEditing={(on) => setDrawingId((cur) => (on ? b.id : cur === b.id ? '' : cur))}
                  onChange={(scene) => update((list) => list.map((i) => (i.id === b.id ? { ...i, data: { ...i.data, ...scene } } : i)))}
                />
              )}
              {b.type === 'anim' && (
                <SafeAnim data={b.data.anim} onChange={(anim) => update((list) => list.map((i) => (i.id === b.id ? { ...i, data: { ...i.data, anim } } : i)))} />
              )}
              {b.type === 'wire' && (
                <SafeWire data={b.data.wire} startEditing={focusId === b.id} onChange={(wire) => update((list) => list.map((i) => (i.id === b.id ? { ...i, data: { ...i.data, wire } } : i)))} />
              )}
              {b.type === 'image' && (
                <ImageBlock
                  assetId={b.data.assetId}
                  caption={b.data.caption ?? ''}
                  onCaption={(caption) => update((list) => list.map((i) => (i.id === b.id ? { ...i, data: { ...i.data, caption } } : i)))}
                />
              )}
            </BlockFrame>
          ))}
      </div>
      {insertTarget && createPortal(adders.map(({ label, icon, add }) => (
        <button key={label} onClick={() => {
          insertTarget.closest('details')?.removeAttribute('open');
          add();
        }}>{icon} {label}</button>
      )), insertTarget)}
      <div className="adders">
        {adders.map(({ label, icon, add }) => <button key={label} onClick={add}>{icon} {label}</button>)}
        {!narrow && <span>Duplo clique em um espaço vazio cria um texto ali. Imagens podem ser coladas (Ctrl+V) ou arrastadas.</span>}
      </div>
      {newWire && <WireDialog onClose={() => setNewWire(false)} onSubmit={(wire) => atEnd(newBlock('wire', { wire }))} />}
      {newAnim && <AnimDialog onClose={() => setNewAnim(false)} onSubmit={(anim) => atEnd(newBlock('anim', { anim }))} />}
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadAndAdd(file, (id) => void pendingImage.current?.(id));
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** uma cena estragada (editada à mão no banco, por exemplo) não derruba a página */
function SafeAnim({ data, onChange }: { data: unknown; onChange: (a: Anim) => void }) {
  const parsed = useMemo(() => {
    try {
      return { anim: parseAnim(data) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [data]);
  if (parsed.anim) return <AnimBlock anim={parsed.anim} onChange={onChange} />;
  return <p className="anim-broken">Animação inválida: {parsed.error}</p>;
}

function SafeWire({ data, startEditing, onChange }: { data: unknown; startEditing: boolean; onChange: (w: Wire) => void }) {
  const parsed = useMemo(() => {
    try {
      return { wire: parseWire(data) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [data]);
  if (parsed.wire) return <WireBlock wire={parsed.wire} startEditing={startEditing} onChange={onChange} />;
  return <p className="anim-broken">Wireframe inválido: {parsed.error}</p>;
}

function BlockFrame(props: {
  block: Block;
  style?: React.CSSProperties;
  dragging: boolean;
  editingDrawing: boolean;
  narrow: boolean;
  children: ReactNode;
  onDrag: (e: ReactPointerEvent<HTMLElement>, id: string, handle: Handle) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onBeside: (type: BlockType) => void;
  onHeight: (px: number) => void;
}) {
  const { block, narrow } = props;
  const content = useRef<HTMLDivElement>(null);
  const onHeight = useRef(props.onHeight);
  onHeight.current = props.onHeight;
  const measured = autoHeight(block) && !narrow;

  useEffect(() => {
    if (!measured) return;
    const el = content.current!;
    // o aviso pode chegar depois do bloco sair da tela
    const ro = new ResizeObserver(() => {
      // imagem ainda carregando mede só a legenda: encolher agora e crescer depois
      // empurraria os blocos de baixo além do necessário, deixando um vão
      const img = el.querySelector('img');
      if (img && !img.complete) return;
      if (el.isConnected && el.offsetHeight > 0) onHeight.current(el.offsetHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measured, block.data.minH]);

  return (
    <div data-block={block.id} className={`block block-${block.type} ${props.dragging ? 'is-dragging' : ''} ${props.editingDrawing ? 'is-editing' : ''}`} style={props.style}>
      <div className="block-tools">
        {!narrow && (
          <button className="grip" title="Arrastar" onPointerDown={(e) => props.onDrag(e, block.id, 'move')}>
            <DotsSixVertical weight="bold" />
          </button>
        )}
        <button title="Desenho ao lado" onClick={() => props.onBeside('drawing')}>
          <PencilLine />
        </button>
        <button title="Texto ao lado" onClick={() => props.onBeside('text')}>
          <TextAa />
        </button>
        <button title="Duplicar" onClick={props.onDuplicate}>
          <Copy />
        </button>
        <button title="Excluir bloco" onClick={props.onRemove}>
          <Trash />
        </button>
      </div>
      <div ref={content} className="block-content">
        {props.children}
      </div>
      {!narrow &&
        (['e', 'w', 's', 'se'] as const).map((h) => <i key={h} className={`resize resize-${h}`} onPointerDown={(e) => props.onDrag(e, block.id, h)} />)}
    </div>
  );
}
