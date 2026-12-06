// Modo Fluxo: o diagrama das telas e decisões em Mermaid.
// Sem texto próprio, o diagrama sai das telas (toMermaid) e acompanha cada mudança;
// "Editar Mermaid" copia o gerado para um texto livre, que passa a valer.
import { ArrowCounterClockwise, ClipboardText, PencilSimple } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { toast } from '../ui/toast';
import { toMermaid, type Wire } from './types';

// o mermaid (~1 MB) só carrega quando alguém abre um fluxo
let loader: Promise<typeof import('mermaid').default> | null = null;
function mermaid() {
  loader ??= import('mermaid').then((m) => m.default);
  return loader;
}

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** desenha o texto em SVG; devolve o erro em vez de lançar */
async function render(id: string, source: string): Promise<{ svg: string } | { error: string }> {
  const m = await mermaid();
  const light = document.documentElement.dataset.scheme === 'light';
  m.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: cssVar('--sans', 'sans-serif'),
    flowchart: { curve: 'basis', padding: 12, nodeSpacing: 40, rankSpacing: 60 },
    themeVariables: {
      darkMode: !light,
      background: cssVar('--surface', '#151618'),
      primaryColor: cssVar('--raised', '#1c1e20'),
      primaryTextColor: cssVar('--text', '#dedcd6'),
      primaryBorderColor: cssVar('--line-strong', '#33373b'),
      lineColor: cssVar('--muted', '#8e9093'),
      secondaryColor: cssVar('--raised', '#1c1e20'),
      tertiaryColor: cssVar('--surface', '#151618'),
      edgeLabelBackground: cssVar('--surface', '#151618'),
      fontSize: '14px',
    },
  });
  try {
    await m.parse(source);
    const { svg } = await m.render(id, source);
    return { svg };
  } catch (e) {
    // o mermaid deixa um elemento de erro no body quando falha
    document.getElementById('d' + id)?.remove();
    return { error: (e as Error).message.split('\n').slice(0, 4).join('\n') };
  }
}

export function Flow({ wire, onFlow, onOpen }: { wire: Wire; onFlow: (flow: string | undefined) => void; onOpen: (screenId: string) => void }) {
  const generated = toMermaid(wire);
  const source = wire.flow ?? generated;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(source);
  const [out, setOut] = useState<{ svg: string } | { error: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const shown = editing ? text : source;

  // redesenha com um pequeno atraso enquanto a pessoa digita
  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () => void render(`wf${uid}${Date.now()}`, shown).then((r) => alive && setOut(r)),
      editing ? 350 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [shown, editing, uid]);

  // clique numa tela do diagrama abre a tela (nós S0, S1… na ordem das telas)
  useEffect(() => {
    const el = box.current;
    if (!el || !out || !('svg' in out)) return;
    // o mermaid põe width="100%": aqui o diagrama fica no tamanho natural (e encolhe só se não couber)
    const svg = el.querySelector('svg');
    const vb = svg?.viewBox.baseVal;
    if (svg && vb?.width) {
      svg.setAttribute('width', String(Math.ceil(vb.width)));
      svg.setAttribute('height', String(Math.ceil(vb.height)));
    }
    const nodes = [...el.querySelectorAll<SVGGElement>('g.node')];
    for (const n of nodes) {
      const m = /-S(\d+)-\d+$/.exec(n.id);
      const screen = m ? wire.screens[Number(m[1])] : undefined;
      if (!screen) continue;
      n.classList.add('wire-flow-link');
      n.onclick = () => onOpen(screen.id);
      n.setAttribute('role', 'button');
      n.setAttribute('aria-label', `Abrir a tela ${screen.name}`);
    }
  }, [out]);

  const custom = wire.flow !== undefined;
  return (
    <div className="wire-flow">
      <div className="wire-flow-bar">
        <span className="muted small">
          {custom ? 'Fluxo escrito à mão em Mermaid.' : 'Gerado das telas, dos links e das decisões dos componentes.'} Clique numa tela para abri-la.
        </span>
        <span className="spacer" />
        {editing ? (
          <>
            <button type="button" className="btn small" onClick={() => (setEditing(false), setText(source))}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn small primary"
              disabled={!!out && 'error' in out}
              onClick={() => {
                onFlow(text.trim() === generated ? undefined : text.trim());
                setEditing(false);
              }}
            >
              Salvar
            </button>
          </>
        ) : (
          <>
            {custom && (
              <button type="button" className="wire-btn" title="Voltar ao fluxo gerado das telas" onClick={() => onFlow(undefined)}>
                <ArrowCounterClockwise /> Gerado
              </button>
            )}
            <button type="button" className="wire-btn" title="Copiar o Mermaid" onClick={() => void navigator.clipboard.writeText(source).then(() => toast('Mermaid copiado.'))}>
              <ClipboardText />
            </button>
            <button type="button" className="wire-btn" onClick={() => (setText(source), setEditing(true))}>
              <PencilSimple /> Editar Mermaid
            </button>
          </>
        )}
      </div>
      <div className={`wire-flow-main ${editing ? 'editing' : ''}`}>
        {editing && <textarea className="wire-flow-code code-input" spellCheck={false} wrap="off" value={text} onChange={(e) => setText(e.target.value)} autoFocus />}
        <div className="wire-flow-view">
          {!out ? (
            <p className="muted small">Desenhando…</p>
          ) : 'error' in out ? (
            <pre className="wire-flow-error">{out.error}</pre>
          ) : (
            <div ref={box} className="wire-flow-svg" dangerouslySetInnerHTML={{ __html: out.svg }} />
          )}
        </div>
      </div>
    </div>
  );
}
