// Barra de formatação fixa no alto da página: aparece enquanto um bloco de texto está sendo editado,
// para não depender de lembrar atalhos.
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CheckSquare,
  Code,
  CodeBlock,
  Eraser,
  Highlighter,
  ListBullets,
  ListNumbers,
  Minus,
  Quotes,
  Sigma,
  Table,
  TextB,
  TextHOne,
  TextHThree,
  TextHTwo,
  TextItalic,
  TextStrikethrough,
  TextSubscript,
  TextSuperscript,
  TextT,
  TextUnderline,
  type Icon,
} from '@phosphor-icons/react';
import { useEditorState, type Editor } from '@tiptap/react';

type Chain = ReturnType<Editor['chain']>;

interface Item {
  icon: Icon | string;
  title: string;
  run: (c: Chain) => Chain;
  /** marca ou nó (com atributos) que deixa o botão aceso */
  active?: [name: string, attrs?: Record<string, unknown>];
}

const SEP = 'sep' as const;

const ITEMS: (Item | typeof SEP)[] = [
  { icon: ArrowCounterClockwise, title: 'Desfazer (Ctrl+Z)', run: (c) => c.undo() },
  { icon: ArrowClockwise, title: 'Refazer (Ctrl+Shift+Z)', run: (c) => c.redo() },
  { icon: Eraser, title: 'Limpar formatação', run: (c) => c.unsetAllMarks().clearNodes() },
  SEP,
  { icon: TextT, title: 'Texto normal (Ctrl+Alt+0)', run: (c) => c.setParagraph(), active: ['paragraph'] },
  { icon: TextHOne, title: 'Título 1 (# e espaço)', run: (c) => c.toggleHeading({ level: 1 }), active: ['heading', { level: 1 }] },
  { icon: TextHTwo, title: 'Título 2 (## e espaço)', run: (c) => c.toggleHeading({ level: 2 }), active: ['heading', { level: 2 }] },
  { icon: TextHThree, title: 'Título 3 (### e espaço)', run: (c) => c.toggleHeading({ level: 3 }), active: ['heading', { level: 3 }] },
  SEP,
  { icon: TextB, title: 'Negrito (Ctrl+B ou **texto**)', run: (c) => c.toggleBold(), active: ['bold'] },
  { icon: TextItalic, title: 'Itálico (Ctrl+I ou *texto*)', run: (c) => c.toggleItalic(), active: ['italic'] },
  { icon: TextStrikethrough, title: 'Riscado (Ctrl+Shift+S ou ~~texto~~)', run: (c) => c.toggleStrike(), active: ['strike'] },
  { icon: TextUnderline, title: 'Sublinhado (Ctrl+U)', run: (c) => c.toggleUnderline(), active: ['underline'] },
  { icon: Highlighter, title: 'Marca-texto (Ctrl+Shift+H ou ==texto==)', run: (c) => c.toggleHighlight(), active: ['highlight'] },
  { icon: Code, title: 'Código no texto (Ctrl+E ou `texto`)', run: (c) => c.toggleCode(), active: ['code'] },
  SEP,
  { icon: TextSuperscript, title: 'Potência / sobrescrito (Ctrl+. ou x^2 e espaço)', run: (c) => c.toggleSuperscript(), active: ['superscript'] },
  { icon: TextSubscript, title: 'Índice / subscrito (Ctrl+,)', run: (c) => c.toggleSubscript(), active: ['subscript'] },
  SEP,
  { icon: ListBullets, title: 'Lista (- e espaço)', run: (c) => c.toggleBulletList(), active: ['bulletList'] },
  { icon: ListNumbers, title: 'Lista numerada (1. e espaço)', run: (c) => c.toggleOrderedList(), active: ['orderedList'] },
  { icon: CheckSquare, title: 'Lista de tarefas ([] e espaço)', run: (c) => c.toggleTaskList(), active: ['taskList'] },
  { icon: Quotes, title: 'Citação (> e espaço)', run: (c) => c.toggleBlockquote(), active: ['blockquote'] },
  { icon: CodeBlock, title: 'Bloco de código (``` e espaço)', run: (c) => c.toggleCodeBlock(), active: ['codeBlock'] },
  { icon: Table, title: 'Tabela', run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { icon: Minus, title: 'Linha divisória (---)', run: (c) => c.setHorizontalRule() },
];

export function FormatBar({ editor, onMath }: { editor: Editor; onMath: (block: boolean) => void }) {
  // relê o estado a cada mudança de seleção, para acender os botões certos
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      active: ITEMS.map((i) => (i !== SEP && i.active ? editor.isActive(...i.active) : false)),
      undo: editor.can().undo(),
      redo: editor.can().redo(),
    }),
  });
  const keep = (e: React.MouseEvent) => e.preventDefault(); // o cursor fica no texto
  return (
    <div className="format-bar" role="toolbar" aria-label="Formatação do texto">
      {ITEMS.map((item, n) => {
        if (item === SEP) return <span key={n} className="sep" />;
        const Glyph = item.icon;
        const disabled = (n === 0 && !state.undo) || (n === 1 && !state.redo);
        return (
          <button
            key={n}
            className={state.active[n] ? 'on' : ''}
            title={item.title}
            aria-label={item.title}
            aria-pressed={item.active ? state.active[n] : undefined}
            disabled={disabled}
            onMouseDown={keep}
            onClick={() => item.run(editor.chain().focus()).run()}
          >
            {typeof Glyph === 'string' ? Glyph : <Glyph size={17} />}
          </button>
        );
      })}
      <span className="sep" />
      <button className="label" title="Fórmula no texto (Ctrl+M ou $x^2$)" onMouseDown={keep} onClick={() => onMath(false)}>
        <Sigma size={17} /> Fórmula
      </button>
      <button className="label" title="Fórmula em destaque, centralizada" onMouseDown={keep} onClick={() => onMath(true)}>
        <Sigma size={17} weight="bold" /> Em destaque
      </button>
    </div>
  );
}
