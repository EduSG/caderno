// Como cada componente aparece no wireframe: cinza, sem acabamento, só a estrutura.
// As medidas são pixels do aparelho; a tela inteira é escalada para caber no bloco.
import { CaretDown, MagnifyingGlass, User } from '@phosphor-icons/react';
import type { CSSProperties, ReactNode } from 'react';
import { splitList, type Item } from './types';

const SHADOW = { sm: '0 1px 3px rgb(0 0 0 / .16), 0 1px 2px rgb(0 0 0 / .1)', md: '0 6px 16px rgb(0 0 0 / .16), 0 2px 4px rgb(0 0 0 / .08)', lg: '0 18px 40px rgb(0 0 0 / .22), 0 4px 10px rgb(0 0 0 / .1)' };

/** tela com fundo próprio: o esboço usa a paleta clara ou escura que combina com ele, e não a do tema do app */
export function paperTone(bg?: string): '' | 'paper-light' | 'paper-dark' {
  if (!bg || bg === 'transparent') return '';
  let h = bg.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return lum > 0.5 ? 'paper-light' : 'paper-dark';
}

/** o estilo próprio vira classes s-* e variáveis --s-*, que o wire.css aplica na raiz do componente */
export function itemLook(item: Item): { cls: string; vars: CSSProperties } {
  const st = item.style;
  if (!st) return { cls: '', vars: {} };
  const cls: string[] = [];
  const vars: Record<string, string> = {};
  if (st.fill) (cls.push('s-fill'), (vars['--s-fill'] = st.fill));
  if (st.ink) (cls.push('s-ink'), (vars['--s-ink'] = st.ink));
  if (st.stroke) (cls.push('s-stroke'), (vars['--s-stroke'] = st.stroke));
  if (st.stroke || st.strokeWidth !== undefined || st.dash) {
    cls.push('s-border');
    if (st.strokeWidth !== undefined) vars['--s-bw'] = `${st.strokeWidth}px`;
    if (st.dash) vars['--s-dash'] = st.dash;
  }
  if (st.radius !== undefined) (cls.push('s-radius'), (vars['--s-radius'] = `${st.radius}px`));
  if (st.shadow) (cls.push('s-shadow'), (vars['--s-shadow'] = SHADOW[st.shadow]));
  if (st.opacity !== undefined) (cls.push('s-opacity'), (vars['--s-opacity'] = String(st.opacity)));
  if (st.fontSize) (cls.push('s-font'), (vars['--s-font'] = `${st.fontSize}px`));
  if (st.bold) cls.push('s-bold');
  return { cls: cls.join(' '), vars: vars as CSSProperties };
}

/** linhas cinzas no lugar de texto ainda não escrito */
function Lines({ n, last = 60 }: { n: number; last?: number }) {
  return (
    <span className="wf-lines">
      {Array.from({ length: Math.max(1, n) }, (_, i) => (
        <i key={i} style={i === n - 1 ? { width: `${last}%` } : undefined} />
      ))}
    </span>
  );
}

function Field({ label, children, tall }: { label?: string; children: ReactNode; tall?: boolean }) {
  return (
    <div className="wf-field">
      {label && <span className="wf-label">{label}</span>}
      <div className={`wf-box ${tall ? 'tall' : ''}`}>{children}</div>
    </div>
  );
}

export function WireItem({ item }: { item: Item }) {
  const t = item.text ?? '';
  const list = splitList(t);
  switch (item.kind) {
    case 'navbar': {
      const [brand, ...links] = list;
      return (
        <div className="wf-navbar">
          <b>{brand || 'Marca'}</b>
          <span className="wf-spacer" />
          {links.map((l) => (
            <span key={l}>{l}</span>
          ))}
          <span className="wf-avatar small" />
        </div>
      );
    }
    case 'sidebar':
      return (
        <div className="wf-sidebar">
          {list.map((l, i) => (
            <span key={l + i} className={i === 0 ? 'on' : ''}>
              <i />
              {l}
            </span>
          ))}
        </div>
      );
    case 'tabbar':
      return (
        <div className="wf-tabbar">
          {list.map((l, i) => (
            <span key={l + i} className={i === 0 ? 'on' : ''}>
              <i />
              {l}
            </span>
          ))}
        </div>
      );
    case 'heading':
      return <h3 className="wf-heading">{t || <Lines n={1} last={50} />}</h3>;
    case 'text':
      return t ? <p className="wf-text">{t}</p> : <Lines n={Math.max(1, Math.floor(item.h / 22))} />;
    case 'button':
      return <div className={`wf-button ${item.variant ?? 'primary'}`}>{t}</div>;
    case 'link':
      return <span className="wf-link">{t}</span>;
    case 'input':
      return (
        <Field label={t}>
          <Lines n={1} last={45} />
        </Field>
      );
    case 'textarea':
      return (
        <Field label={t} tall>
          <Lines n={Math.max(1, Math.floor((item.h - 40) / 22))} />
        </Field>
      );
    case 'select':
      return (
        <Field label={t}>
          <Lines n={1} last={40} />
          <CaretDown className="wf-caret" />
        </Field>
      );
    case 'checkbox':
      return (
        <label className="wf-check">
          <i className="wf-square on" />
          {t}
        </label>
      );
    case 'radio':
      return (
        <div className="wf-radio">
          {list.map((l, i) => (
            <label key={l + i} className="wf-check">
              <i className={`wf-dot ${i === 0 ? 'on' : ''}`} />
              {l}
            </label>
          ))}
        </div>
      );
    case 'toggle':
      return (
        <label className="wf-check">
          <i className="wf-toggle" />
          {t}
        </label>
      );
    case 'search':
      return (
        <div className="wf-box wf-search">
          <MagnifyingGlass />
          <span>{t}</span>
        </div>
      );
    case 'tabs':
      return (
        <div className="wf-tabs">
          {list.map((l, i) => (
            <span key={l + i} className={i === 0 ? 'on' : ''}>
              {l}
            </span>
          ))}
        </div>
      );
    case 'card':
      return (
        <div className="wf-card">
          <b>{t || <Lines n={1} last={50} />}</b>
          <Lines n={Math.max(1, Math.min(4, Math.floor((item.h - 50) / 22)))} />
        </div>
      );
    case 'list': {
      const rows = Math.max(1, Math.floor(item.h / 52));
      const names = list.length ? list : [''];
      return (
        <div className="wf-list">
          {Array.from({ length: Math.min(rows, Math.max(names.length, rows)) }, (_, i) => (
            <div key={i} className="wf-row">
              <span className="wf-avatar small" />
              <span className="wf-row-text">{names[i] ? <b>{names[i]}</b> : <Lines n={1} last={70} />}</span>
              <CaretDown className="wf-chev" />
            </div>
          ))}
        </div>
      );
    }
    case 'table': {
      const cols = list.length ? list : ['Coluna', 'Coluna', 'Coluna'];
      const rows = Math.max(1, Math.floor((item.h - 40) / 40));
      return (
        <div className="wf-table" style={{ gridTemplateColumns: `repeat(${cols.length}, 1fr)` }}>
          {cols.map((c, i) => (
            <b key={'h' + i}>{c}</b>
          ))}
          {Array.from({ length: rows * cols.length }, (_, i) => (
            <span key={i}>
              <i style={{ width: `${40 + ((i * 37) % 45)}%` }} />
            </span>
          ))}
        </div>
      );
    }
    case 'image':
      return (
        <div className="wf-image">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <line x1="0" y1="0" x2="100" y2="100" vectorEffect="non-scaling-stroke" />
            <line x1="100" y1="0" x2="0" y2="100" vectorEffect="non-scaling-stroke" />
          </svg>
          {t && <span>{t}</span>}
        </div>
      );
    case 'avatar':
      return (
        <div className="wf-avatar">
          <User />
        </div>
      );
    case 'chart':
      return (
        <div className="wf-chart">
          {t && <b>{t}</b>}
          <div className="wf-bars">
            {[45, 70, 55, 85, 60, 95, 75].map((h, i) => (
              <i key={i} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
      );
    case 'alert':
      return <div className={`wf-alert ${item.variant ?? 'info'}`}>{t || <Lines n={1} />}</div>;
    case 'badge':
      return <span className="wf-badge">{t}</span>;
    case 'modal':
      return (
        <div className="wf-modal">
          <b>{t || 'Janela'}</b>
          <Lines n={Math.max(1, Math.min(3, Math.floor((item.h - 110) / 22)))} />
          <div className="wf-modal-actions">
            <div className="wf-button secondary">Cancelar</div>
            <div className="wf-button primary">Confirmar</div>
          </div>
        </div>
      );
    case 'box':
      return <div className="wf-area">{t && <span>{t}</span>}</div>;
    case 'divider':
      return <hr className="wf-divider" />;
    case 'rect':
      return <div className={`wf-rect ${item.variant ?? 'outline'}`}>{t && <span>{t}</span>}</div>;
  }
}
