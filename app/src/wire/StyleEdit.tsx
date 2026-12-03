// Aparência do componente, como no painel Design do Figma: preenchimento, texto,
// borda, cantos, sombra e opacidade. Vale para um componente ou para vários de uma vez.
import { ArrowCounterClockwise, ClipboardText, Copy, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '../ui/toast';
import { isColor, type ItemStyle, type Wire } from './types';

/** cores comuns de interface (neutros, marca, estados) */
const PALETTE = [
  '#ffffff', '#f4f4f5', '#e4e4e7', '#a1a1aa', '#52525b', '#27272a', '#18181b', '#000000',
  '#2563eb', '#0ea5e9', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#f59e0b', '#16a34a',
  '#dbeafe', '#e0f2fe', '#ede9fe', '#fce7f3', '#fee2e2', '#ffedd5', '#fef3c7', '#dcfce7',
];

/** a "área de transferência" de estilo vale entre blocos (Ctrl+Alt+C / Ctrl+Alt+V) */
let copied: ItemStyle | undefined;
export const copyStyle = (s: ItemStyle | undefined) => {
  copied = s ? { ...s } : undefined;
  toast(s ? 'Estilo copiado.' : 'Este componente não tem estilo próprio.');
};
export const pastedStyle = () => (copied ? { ...copied } : undefined);

/** tira os campos vazios; sem nada, o componente volta ao tema */
export function cleanStyle(s: ItemStyle): ItemStyle | undefined {
  const out = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '' && v !== false)) as ItemStyle;
  return Object.keys(out).length ? out : undefined;
}

/** as cores que a página já usa, para repetir com um clique */
export function docColors(w: Wire): string[] {
  const all = new Set<string>();
  for (const s of w.screens) {
    if (s.bg) all.add(s.bg);
    for (const i of s.items) for (const c of [i.style?.fill, i.style?.ink, i.style?.stroke]) if (c && c !== 'transparent') all.add(c);
  }
  return [...all].slice(0, 16);
}

const swatchBg = (c?: string) => (!c || c === 'transparent' ? undefined : c);

export function ColorField(props: { label: string; value?: string; colors: string[]; onChange: (c: string | undefined, key?: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(props.value ?? '');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setText(props.value ?? ''), [props.value]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const pick = (c: string | undefined) => {
    props.onChange(c);
    setOpen(false);
  };
  return (
    <div className="wire-color" ref={box}>
      <span className="wire-color-label">{props.label}</span>
      <button type="button" className={`wire-swatch ${!props.value ? 'none' : props.value === 'transparent' ? 'clear' : ''}`} style={{ background: swatchBg(props.value) }} title="Escolher cor" aria-label={`${props.label}: escolher cor`} onClick={() => setOpen((o) => !o)} />
      <input
        className="wire-hex"
        value={text}
        placeholder={props.placeholder ?? 'tema'}
        spellCheck={false}
        aria-label={`${props.label} (hex)`}
        onChange={(e) => {
          let v = e.target.value.trim().toLowerCase();
          if (/^[0-9a-f]{3,8}$/.test(v)) v = '#' + v;
          setText(e.target.value);
          if (isColor(v)) props.onChange(v, 'color:' + props.label);
          else if (!v) props.onChange(undefined, 'color:' + props.label);
        }}
        onBlur={() => setText(props.value ?? '')}
      />
      {props.value && (
        <button type="button" className="wire-btn" title="Voltar à cor do tema" onClick={() => pick(undefined)}>
          <X />
        </button>
      )}
      {open && (
        <div className="wire-pop">
          <div className="wire-pop-grid">
            {PALETTE.map((c) => (
              <button key={c} type="button" className={`wire-swatch ${props.value === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => pick(c)} />
            ))}
          </div>
          {props.colors.length > 0 && (
            <>
              <small className="muted">Nesta página</small>
              <div className="wire-pop-grid">
                {props.colors.map((c) => (
                  <button key={c} type="button" className={`wire-swatch ${props.value === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => pick(c)} />
                ))}
              </div>
            </>
          )}
          <div className="wire-pop-row">
            <button type="button" className="wire-swatch clear" title="Transparente" onClick={() => pick('transparent')} />
            <label className="wire-pop-other">
              <input type="color" value={props.value && /^#[0-9a-f]{6}/.test(props.value) ? props.value.slice(0, 7) : '#2563eb'} onChange={(e) => props.onChange(e.target.value, 'color:' + props.label)} />
              Outra cor…
            </label>
            <button type="button" className="wire-pop-theme" onClick={() => pick(undefined)}>
              Tema
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** campo numérico curto com rótulo à esquerda, como os do Figma */
function Num(props: { label: string; title: string; value?: number; min: number; max: number; step?: number; onChange: (v: number | undefined) => void; placeholder?: string }) {
  return (
    <label className="wire-num" title={props.title}>
      <span>{props.label}</span>
      <input
        type="number"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value ?? ''}
        placeholder={props.placeholder ?? '–'}
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          props.onChange(Number.isFinite(v) ? Math.min(props.max, Math.max(props.min, v)) : undefined);
        }}
      />
    </label>
  );
}

export function StyleEdit(props: {
  style?: ItemStyle;
  /** vários componentes: mostra o do primeiro e aplica em todos */
  many?: number;
  colors: string[];
  onPatch: (p: Partial<ItemStyle>, key?: string) => void;
  onSet: (s: ItemStyle | undefined) => void;
}) {
  const st = props.style ?? {};
  const set = (p: Partial<ItemStyle>, key?: string) => props.onPatch(p, key);
  const opacity = Math.round((st.opacity ?? 1) * 100);
  return (
    <fieldset className="wire-style">
      <legend>Aparência{props.many ? ` (${props.many})` : ''}</legend>
      <div className="wire-style-tools">
        <button type="button" className="wire-btn" title="Copiar estilo (Ctrl+Alt+C)" onClick={() => copyStyle(props.style)}>
          <Copy />
        </button>
        <button
          type="button"
          className="wire-btn"
          title="Colar estilo (Ctrl+Alt+V)"
          onClick={() => {
            const s = pastedStyle();
            if (s) props.onSet(s);
            else toast('Copie o estilo de um componente primeiro.');
          }}
        >
          <ClipboardText />
        </button>
        <button type="button" className="wire-btn" title="Voltar ao estilo do tema" disabled={!props.style} onClick={() => props.onSet(undefined)}>
          <ArrowCounterClockwise />
        </button>
      </div>

      <ColorField label="Preenchimento" value={st.fill} colors={props.colors} onChange={(c, k) => set({ fill: c }, k)} />

      <ColorField label="Texto" value={st.ink} colors={props.colors} onChange={(c, k) => set({ ink: c }, k)} />
      <div className="wire-style-row">
        <Num label="Aa" title="Tamanho da fonte (px)" value={st.fontSize} min={8} max={96} onChange={(v) => set({ fontSize: v }, 'font')} placeholder="auto" />
        <button type="button" className={`wire-toggle-b ${st.bold ? 'on' : ''}`} title="Negrito" aria-pressed={!!st.bold} onClick={() => set({ bold: !st.bold || undefined })}>
          B
        </button>
      </div>

      <ColorField label="Borda" value={st.stroke} colors={props.colors} onChange={(c, k) => set({ stroke: c }, k)} />
      <div className="wire-style-row">
        <Num label="┃" title="Espessura da borda (px); 0 tira a borda" value={st.strokeWidth} min={0} max={16} step={0.5} onChange={(v) => set({ strokeWidth: v }, 'bw')} placeholder="auto" />
        <select value={st.dash ?? ''} title="Estilo da borda" onChange={(e) => set({ dash: (e.target.value || undefined) as ItemStyle['dash'] })}>
          <option value="">Traço do tema</option>
          <option value="solid">Contínua</option>
          <option value="dashed">Tracejada</option>
          <option value="dotted">Pontilhada</option>
        </select>
      </div>

      <div className="wire-style-row">
        <Num label="◜" title="Raio dos cantos (px)" value={st.radius} min={0} max={400} onChange={(v) => set({ radius: v }, 'radius')} placeholder="auto" />
        <div className="wire-seg" role="group" aria-label="Sombra" title="Sombra">
          {([undefined, 'sm', 'md', 'lg'] as const).map((s) => (
            <button key={s ?? 'none'} type="button" className={st.shadow === s ? 'on' : ''} onClick={() => set({ shadow: s })}>
              {s ? { sm: 'P', md: 'M', lg: 'G' }[s] : '∅'}
            </button>
          ))}
        </div>
      </div>

      <label className="wire-opacity" title="Opacidade">
        <span>Opacidade</span>
        <input type="range" min={5} max={100} value={opacity} onChange={(e) => set({ opacity: Number(e.target.value) === 100 ? undefined : Number(e.target.value) / 100 }, 'opacity')} />
        <span className="wire-opacity-n">{opacity}%</span>
      </label>
    </fieldset>
  );
}
