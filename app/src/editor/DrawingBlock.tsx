import { ArrowsIn, ArrowsOut, Code, EyeSlash, PencilSimple } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { schemeOf, useAppearance } from '../lib/theme';
import { toast } from '../ui/toast';
import { occlusionImages, type Occlusion } from './occlusion';
import { CodeDialog } from './CodeDialog';
import { renderCodeImage, type CodeData } from './codeimage';

type Lib = typeof import('./excalidraw');
let loading: Promise<Lib> | null = null;
const loadLib = () => (loading ??= import('./excalidraw'));

function useLib() {
  const [lib, setLib] = useState<Lib | null>(null);
  useEffect(() => {
    let live = true;
    void loadLib().then((l) => live && setLib(l));
    return () => void (live = false);
  }, []);
  return lib;
}

interface Scene {
  elements?: readonly any[];
  files?: Record<string, any>;
}

function Preview({ lib, scene }: { lib: Lib; scene: Scene }) {
  const ref = useRef<HTMLDivElement>(null);
  const dark = schemeOf(useAppearance().resolved) === 'dark';
  useEffect(() => {
    let live = true;
    void lib
      .exportToSvg({
        elements: (scene.elements ?? []) as any,
        files: scene.files ?? {},
        appState: { exportBackground: false, exportWithDarkMode: dark },
        exportPadding: 12,
      })
      .then((svg: SVGSVGElement) => {
        if (!live || !ref.current) return;
        // encolhe para caber no bloco, mas nunca amplia além do tamanho real
        const { width, height } = svg.viewBox.baseVal;
        svg.removeAttribute('width');
        svg.removeAttribute('height');
        svg.style.maxWidth = `${width}px`;
        svg.style.maxHeight = `${height}px`;
        ref.current.replaceChildren(svg);
      });
    return () => void (live = false);
  }, [lib, scene.elements, scene.files, dark]);
  return <div ref={ref} className="drawing-preview" />;
}

/** Cria um bloco de código no centro da tela, ou redesenha o que está em `targetId`. */
async function putCode(lib: Lib, excalidraw: any, code: string, lang: string, targetId: string | null) {
  const image = await renderCodeImage(code, lang);
  const fileId = crypto.randomUUID();
  excalidraw.addFiles([{ id: fileId, dataURL: image.dataURL, mimeType: 'image/png', created: Date.now() }]);
  const customData: CodeData = { code, lang, naturalWidth: image.width };
  const elements: any[] = excalidraw.getSceneElementsIncludingDeleted();
  const target = elements.find((e) => e.id === targetId && !e.isDeleted);
  let id: string;
  let next: any[];
  if (target) {
    id = target.id;
    // mantém a posição e o tamanho que a pessoa deu ao bloco
    const zoom = target.width / target.customData.naturalWidth;
    const updated = lib.newElementWith(target, {
      fileId: fileId as any,
      width: image.width * zoom,
      height: image.height * zoom,
      crop: null,
      customData: { ...customData },
    } as any);
    next = elements.map((e) => (e.id === id ? updated : e));
  } else {
    const view = excalidraw.getAppState();
    const [created] = lib.convertToExcalidrawElements([
      {
        type: 'image',
        fileId: fileId as any,
        x: view.width / 2 / view.zoom.value - view.scrollX - image.width / 2,
        y: view.height / 2 / view.zoom.value - view.scrollY - image.height / 2,
        width: image.width,
        height: image.height,
      },
    ]);
    const element = { ...created!, status: 'saved', customData: { ...customData } };
    id = element.id;
    next = [...elements, element];
  }
  excalidraw.updateScene({
    elements: next,
    appState: { selectedElementIds: { [id]: true } },
    captureUpdate: lib.CaptureUpdateAction.IMMEDIATELY,
  });
}

interface Selection {
  codeId: string | null;
  count: number;
}

export function DrawingPreview({ scene }: { scene: Scene }) {
  const lib = useLib();
  return lib ? <Preview lib={lib} scene={scene} /> : <div className="drawing-hint">Carregando…</div>;
}

interface CanvasProps {
  lib: Lib;
  scene: Scene;
  onChange: (s: Scene) => void;
  onReady: (api: any) => void;
  /** codeId só vem preenchido se a seleção for exatamente um bloco de código */
  onSelect: (selection: Selection) => void;
}

function Canvas({ lib, scene, onChange, onReady, onSelect }: CanvasProps) {
  const theme = schemeOf(useAppearance().resolved);
  const initial = useRef(scene).current;
  const version = useRef(lib.getSceneVersion((initial.elements ?? []) as any));
  const pending = useRef<Scene | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useRef(onChange);
  save.current = onChange;

  const flush = useRef(() => {
    clearTimeout(timer.current);
    if (pending.current) save.current(pending.current);
    pending.current = null;
  }).current;
  useEffect(() => flush, [flush]);

  return (
    <lib.Excalidraw
      theme={theme}
      langCode="pt-BR"
      autoFocus
      excalidrawAPI={onReady}
      initialData={{ elements: structuredClone(initial.elements ?? []) as any, files: initial.files, scrollToContent: true }}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
      onChange={(elements, state, files) => {
        const selected = Object.keys(state.selectedElementIds);
        const only = selected.length === 1 ? elements.find((e) => e.id === selected[0] && !e.isDeleted) : undefined;
        onSelect({ codeId: only?.type === 'image' && only.customData?.code !== undefined ? only.id : null, count: selected.length });
        const next = lib.getSceneVersion(elements);
        if (next === version.current) return;
        version.current = next;
        const alive = elements.filter((e) => !e.isDeleted);
        const used = new Set(alive.map((e) => (e as any).fileId).filter(Boolean));
        pending.current = { elements: structuredClone(alive), files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))) };
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, 400);
      }}
    />
  );
}

export function DrawingBlock(props: {
  scene: Scene;
  startEditing: boolean;
  onChange: (s: Scene) => void;
  onEditing: (v: boolean) => void;
  onOcclude: (card: Occlusion) => void;
}) {
  const lib = useLib();
  const [editing, setEditing] = useState(props.startEditing);
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const excalidraw = useRef<any>(null);
  const [selection, setSelection] = useState<Selection>({ codeId: null, count: 0 });
  /** null = fechado; targetId null = bloco novo */
  const [codeDialog, setCodeDialog] = useState<{ targetId: string | null; initial?: CodeData } | null>(null);
  const empty = !props.scene.elements?.length;

  useEffect(() => {
    props.onEditing(editing);
    if (!editing) setSelection({ codeId: null, count: 0 });
  }, [editing]);

  // clicar fora encerra a edição (Esc é do próprio Excalidraw)
  useEffect(() => {
    if (!editing || full) return;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!root.current?.closest('.block')?.contains(t) && !t.closest('.excalidraw, .excalidraw-modal-container, dialog, .toasts')) setEditing(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [editing, full]);

  function openCode(targetId: string | null) {
    const element = excalidraw.current?.getSceneElements().find((e: any) => e.id === targetId);
    setCodeDialog({ targetId, initial: element?.customData });
  }

  function occlude() {
    void occlusionImages(lib!, excalidraw.current).then(props.onOcclude, (e: Error) => toast(`Não foi possível criar o cartão: ${e.message}`));
  }

  const done = () => {
    setSelection({ codeId: null, count: 0 });
    setEditing(false);
    setFull(false);
  };

  return (
    <div ref={root} className={`drawing ${editing ? 'editing' : ''} ${full ? 'fullscreen' : ''}`}>
      {!lib ? (
        <div className="drawing-hint">Carregando…</div>
      ) : editing ? (
        <>
          <div className="drawing-bar">
            <button className="btn small" onClick={() => openCode(null)}>
              <Code /> Inserir código
            </button>
            {selection.codeId && (
              <button className="btn small" onClick={() => openCode(selection.codeId)}>
                <PencilSimple /> Editar código
              </button>
            )}
            {selection.count > 0 && (
              <button className="btn small" title="Cobre o que está selecionado e cria um cartão de revisão" onClick={occlude}>
                <EyeSlash /> Ocultar em cartão
              </button>
            )}
            <span className="spacer" />
            <button className="btn small" onClick={() => setFull((f) => !f)}>
              {full ? <ArrowsIn /> : <ArrowsOut />} {full ? 'Reduzir' : 'Tela cheia'}
            </button>
            <button className="btn small primary" onClick={done}>
              Concluir
            </button>
          </div>
          <div className="drawing-canvas">
            <Canvas
              lib={lib}
              scene={props.scene}
              onChange={props.onChange}
              onReady={(api) => (excalidraw.current = api)}
              onSelect={(next) => setSelection((cur) => (cur.codeId === next.codeId && cur.count === next.count ? cur : next))}
            />
          </div>
          {codeDialog && (
            <CodeDialog
              initial={codeDialog.initial}
              onClose={() => {
                setCodeDialog(null);
                // devolve o foco ao desenho para Esc, Delete e Ctrl+Z funcionarem na hora
                requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.excalidraw-container')?.focus());
              }}
              onSubmit={(code, lang) => putCode(lib, excalidraw.current, code, lang, codeDialog.targetId)}
            />
          )}
        </>
      ) : (
        <button className="drawing-open" onClick={() => setEditing(true)} aria-label="Editar desenho">
          {empty ? (
            <span className="drawing-hint">
              <PencilSimple /> Clique para desenhar
            </span>
          ) : (
            <Preview lib={lib} scene={props.scene} />
          )}
        </button>
      )}
    </div>
  );
}
