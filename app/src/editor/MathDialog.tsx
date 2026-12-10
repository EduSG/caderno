// Edição de uma fórmula (LaTeX) com prévia ao vivo e botões para o que mais se usa.
import katex from 'katex';
import { useMemo, useRef, useState } from 'react';
import { ConfirmButton, Dialog } from '../ui/Dialog';

/** "▮" marca onde o cursor fica depois de inserir; o que estava selecionado entra no lugar dele. */
const GROUPS: { name: string; items: [label: string, tex: string, title: string][] }[] = [
  {
    name: 'Estrutura',
    items: [
      ['xⁿ', '^{▮}', 'Potência (x^n)'],
      ['xₙ', '_{▮}', 'Índice (x_n)'],
      ['a⁄b', '\\frac{▮}{}', 'Fração'],
      ['√', '\\sqrt{▮}', 'Raiz quadrada'],
      ['ⁿ√', '\\sqrt[n]{▮}', 'Raiz enésima'],
      ['( )', '\\left(▮\\right)', 'Parênteses que crescem com o conteúdo'],
      ['|x|', '\\lvert ▮ \\rvert', 'Módulo'],
      ['⌊x⌋', '\\lfloor ▮ \\rfloor', 'Piso'],
      ['⌈x⌉', '\\lceil ▮ \\rceil', 'Teto'],
      ['x̄', '\\overline{▮}', 'Barra em cima'],
      ['vec', '\\vec{▮}', 'Vetor'],
    ],
  },
  {
    name: 'Funções',
    items: [
      ['log_b', '\\log_{▮}', 'Logaritmo na base b'],
      ['log₂', '\\log_2 ▮', 'Logaritmo na base 2'],
      ['ln', '\\ln ▮', 'Logaritmo natural'],
      ['eˣ', 'e^{▮}', 'Exponencial'],
      ['sin', '\\sin ▮', 'Seno'],
      ['cos', '\\cos ▮', 'Cosseno'],
      ['tan', '\\tan ▮', 'Tangente'],
      ['lim', '\\lim_{x \\to ▮}', 'Limite'],
      ['Σ', '\\sum_{i=1}^{n} ▮', 'Somatório'],
      ['Π', '\\prod_{i=1}^{n} ▮', 'Produtório'],
      ['∫', '\\int_{a}^{b} ▮ \\, dx', 'Integral'],
      ['d/dx', '\\frac{d}{dx} ▮', 'Derivada'],
      ['n!', '▮!', 'Fatorial'],
      ['(n k)', '\\binom{n}{▮}', 'Combinação'],
      ['O(n)', 'O(▮)', 'Notação O grande'],
    ],
  },
  {
    name: 'Símbolos',
    items: [
      ['×', '\\times ', 'Vezes'],
      ['·', '\\cdot ', 'Ponto (multiplicação)'],
      ['÷', '\\div ', 'Dividido'],
      ['±', '\\pm ', 'Mais ou menos'],
      ['≠', '\\neq ', 'Diferente'],
      ['≈', '\\approx ', 'Aproximadamente'],
      ['≤', '\\leq ', 'Menor ou igual'],
      ['≥', '\\geq ', 'Maior ou igual'],
      ['≡', '\\equiv ', 'Equivalente / congruente'],
      ['→', '\\to ', 'Tende a / seta'],
      ['⇒', '\\Rightarrow ', 'Implica'],
      ['⇔', '\\iff ', 'Se e somente se'],
      ['∞', '\\infty', 'Infinito'],
      ['∈', '\\in ', 'Pertence'],
      ['∉', '\\notin ', 'Não pertence'],
      ['⊂', '\\subset ', 'Contido'],
      ['∪', '\\cup ', 'União'],
      ['∩', '\\cap ', 'Interseção'],
      ['∅', '\\emptyset', 'Conjunto vazio'],
      ['∀', '\\forall ', 'Para todo'],
      ['∃', '\\exists ', 'Existe'],
      ['¬', '\\neg ', 'Negação'],
      ['∧', '\\land ', 'E lógico'],
      ['∨', '\\lor ', 'Ou lógico'],
      ['ℝ', '\\mathbb{R}', 'Reais'],
      ['ℕ', '\\mathbb{N}', 'Naturais'],
      ['ℤ', '\\mathbb{Z}', 'Inteiros'],
    ],
  },
  {
    name: 'Gregas',
    items: [
      ['α', '\\alpha', 'alfa'],
      ['β', '\\beta', 'beta'],
      ['γ', '\\gamma', 'gama'],
      ['δ', '\\delta', 'delta'],
      ['Δ', '\\Delta', 'Delta'],
      ['ε', '\\varepsilon', 'épsilon'],
      ['θ', '\\theta', 'teta'],
      ['λ', '\\lambda', 'lambda'],
      ['μ', '\\mu', 'mi'],
      ['π', '\\pi', 'pi'],
      ['σ', '\\sigma', 'sigma'],
      ['φ', '\\varphi', 'fi'],
      ['ω', '\\omega', 'ômega'],
      ['Ω', '\\Omega', 'Ômega'],
    ],
  },
];

export function renderTex(tex: string, displayMode: boolean): { html: string; error: string } {
  try {
    return { html: katex.renderToString(tex, { displayMode, throwOnError: true }), error: '' };
  } catch (e) {
    return { html: '', error: (e as Error).message.replace(/^KaTeX parse error:\s*/, '') };
  }
}

export function MathDialog(props: {
  initial: string;
  block: boolean;
  editing: boolean;
  onClose: () => void;
  onSave: (latex: string, block: boolean) => void;
  onDelete?: () => void;
}) {
  const [tex, setTex] = useState(props.initial);
  const [block, setBlock] = useState(props.block);
  const input = useRef<HTMLTextAreaElement>(null);
  const preview = useMemo(() => renderTex(tex, block), [tex, block]);

  function insert(snippet: string) {
    const el = input.current!;
    const { selectionStart: s, selectionEnd: e } = el;
    const [before, after = ''] = snippet.split('▮');
    el.focus();
    el.setSelectionRange(s, e);
    // insertText preserva o Ctrl+Z do campo
    const selected = tex.slice(s, e);
    document.execCommand('insertText', false, before + selected + after);
    const caret = s + before!.length + selected.length;
    el.setSelectionRange(caret, caret);
  }

  const save = () => {
    if (!tex.trim()) return props.onDelete ? props.onDelete() : props.onClose();
    props.onSave(tex.trim(), block);
  };

  return (
    <Dialog title={props.editing ? 'Editar fórmula' : 'Fórmula'} onClose={props.onClose} className="math-dialog">
      <div className="math-palette">
        {GROUPS.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <h5>{g.name}</h5>
            {g.items.map(([label, snippet, title]) => (
              <button key={title} type="button" title={`${title}: ${snippet.replace('▮', '…')}`} onClick={() => insert(snippet)}>
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
      <textarea
        ref={input}
        className="code-input math-input"
        rows={3}
        autoFocus
        spellCheck={false}
        placeholder="\log_2 n = \frac{\ln n}{\ln 2}"
        value={tex}
        onChange={(e) => setTex(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
            e.preventDefault();
            save();
          }
        }}
      />
      <div className={`math-preview ${preview.error ? 'bad' : ''}`} aria-live="polite">
        {!tex.trim() ? <span className="muted">A prévia aparece aqui</span> : preview.error ? preview.error : <span dangerouslySetInnerHTML={{ __html: preview.html }} />}
      </div>
      <p className="muted small">
        LaTeX: <code>x^2</code> potência, <code>a_n</code> índice, <code>\log_b x</code>, <code>\frac{'{a}{b}'}</code>, <code>\sqrt{'{x}'}</code>. Enter salva, Shift+Enter quebra linha. No texto, <code>$x^2$</code> também vira fórmula.
      </p>
      <footer>
        {props.editing && props.onDelete && <ConfirmButton onConfirm={props.onDelete}>Remover</ConfirmButton>}
        <label className="check">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} /> Em destaque (linha própria)
        </label>
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={props.onClose}>
          Cancelar
        </button>
        <button type="button" className="btn primary" onClick={save} disabled={!!preview.error && !!tex.trim()}>
          {props.editing ? 'Atualizar' : 'Inserir'}
        </button>
      </footer>
    </Dialog>
  );
}
