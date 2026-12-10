import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { NodeSelection } from '@tiptap/pm/state';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { queryClient } from '../api/queries';
import type { PageMeta } from '../api/types';
import { untitled } from '../lib/format';
import type { EditorActions } from './context';
import { textExtensions } from './extensions';
import { FormatBar } from './FormatBar';
import { MathDialog } from './MathDialog';
import { suggestionMenu, type MenuItem } from './suggest';

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function makeCard(editor: Editor, actions: EditorActions, mode: 'question' | 'cloze') {
  const { from, to, $from, $to } = editor.state.selection;
  const selected = editor.state.doc.textBetween(from, to, '\n', ' ').trim();
  if (!selected) return;
  if (mode === 'cloze' && $from.sameParent($to)) {
    const block = $from.parent;
    const before = block.textBetween(0, $from.parentOffset, '', ' ');
    const after = block.textBetween($to.parentOffset, block.content.size, '', ' ');
    actions.makeCard(`${before}[ … ]${after}`, selected);
  } else {
    actions.makeCard('', selected);
  }
}

/** Fórmula aberta no diálogo: pos aponta para a fórmula existente; sem pos, entra no lugar de from..to. */
interface MathEdit {
  latex: string;
  block: boolean;
  pos?: number;
  from: number;
  to: number;
}

/** O que o diálogo de fórmula vai editar, a partir da seleção atual. */
function mathTarget(editor: Editor, block = false): MathEdit {
  const sel = editor.state.selection;
  const { from, to } = sel;
  if (sel instanceof NodeSelection && (sel.node.type.name === 'inlineMath' || sel.node.type.name === 'blockMath')) {
    return { latex: sel.node.attrs.latex, block: sel.node.type.name === 'blockMath', pos: from, from, to };
  }
  // texto selecionado vira o ponto de partida da fórmula
  return { latex: editor.state.doc.textBetween(from, to, ' ', ' ').trim(), block, from, to };
}

function saveMath(editor: Editor, edit: MathEdit, latex: string, block: boolean) {
  const node = { type: block ? 'blockMath' : 'inlineMath', attrs: { latex } };
  const current = edit.pos !== undefined ? editor.state.doc.nodeAt(edit.pos) : null;
  if (current && current.type.name === node.type) {
    editor.chain().focus().setNodeSelection(edit.pos!).updateAttributes(node.type, { latex }).run();
  } else if (current) {
    editor.chain().focus().insertContentAt({ from: edit.pos!, to: edit.pos! + current.nodeSize }, node).run();
  } else {
    editor.chain().focus().insertContentAt({ from: edit.from, to: edit.to }, node).run();
  }
}

function slashItems(blockId: string, actions: MutableRefObject<EditorActions>, openMath: (e: Editor, block: boolean) => void): MenuItem[] {
  const cmd = (label: string, keywords: string, hint: string, apply: (e: Editor) => void): MenuItem => ({
    label,
    keywords,
    hint,
    run: ({ editor, range }) => {
      editor.chain().focus().deleteRange(range).run();
      apply(editor);
    },
  });
  return [
    cmd('Desenho ao lado', 'excalidraw diagrama', '', () => actions.current.addBlock('drawing', blockId, 'beside')),
    cmd('Desenho abaixo', 'excalidraw diagrama', '', () => actions.current.addBlock('drawing', blockId, 'below')),
    cmd('Texto ao lado', 'coluna', '', () => actions.current.addBlock('text', blockId, 'beside')),
    cmd('Imagem ao lado', 'foto print', '', () => actions.current.addBlock('image', blockId, 'beside')),
    cmd('Título', 'h1 heading', '#', (e) => e.chain().toggleHeading({ level: 1 }).run()),
    cmd('Subtítulo', 'h2 heading', '##', (e) => e.chain().toggleHeading({ level: 2 }).run()),
    cmd('Seção', 'h3 heading', '###', (e) => e.chain().toggleHeading({ level: 3 }).run()),
    cmd('Lista', 'bullet', '-', (e) => e.chain().toggleBulletList().run()),
    cmd('Lista numerada', 'ordered', '1.', (e) => e.chain().toggleOrderedList().run()),
    cmd('Tarefas', 'todo checklist', '[ ]', (e) => e.chain().toggleTaskList().run()),
    cmd('Código', 'code snippet', '```', (e) => e.chain().toggleCodeBlock().run()),
    cmd('Citação', 'quote', '>', (e) => e.chain().toggleBlockquote().run()),
    cmd('Fórmula', 'matematica math latex equacao log potencia raiz fracao', '$x$', (e) => openMath(e, false)),
    cmd('Fórmula em destaque', 'matematica math latex equacao bloco', '$$', (e) => openMath(e, true)),
    cmd('Tabela', 'table', '', (e) => e.chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
    cmd('Divisor', 'linha hr', '---', (e) => e.chain().setHorizontalRule().run()),
  ];
}

function linkItems(query: string, actions: MutableRefObject<EditorActions>): MenuItem[] {
  const pages = queryClient.getQueryData<PageMeta[]>(['pages']) ?? [];
  const title = query.replace(/\]+$/, '').trim();
  const q = fold(title);
  const insert = (target: { id: string; title: string }): MenuItem['run'] => ({ editor, range }) => {
    editor.chain().focus().insertContentAt(range, [{ type: 'wikilink', attrs: { id: target.id, title: target.title } }, { type: 'text', text: ' ' }]).run();
  };
  const found: MenuItem[] = pages
    .filter((p) => p.id !== actions.current.pageId && fold(untitled(p.title)).includes(q))
    .slice(0, 8)
    .map((p) => ({ label: untitled(p.title), run: insert(p) }));
  if (title && !pages.some((p) => fold(p.title) === q)) {
    found.push({
      label: title,
      hint: 'criar página',
      run: ({ editor, range }) => {
        // apaga já o texto digitado; o link entra quando a página existir
        editor.chain().focus().deleteRange(range).run();
        void actions.current.createPage(title).then((p) =>
          editor.chain().focus().insertContent([{ type: 'wikilink', attrs: { id: p.id, title: p.title } }, { type: 'text', text: ' ' }]).run(),
        );
      },
    });
  }
  return found;
}

export function TextBlock(props: { blockId: string; doc: unknown; actions: MutableRefObject<EditorActions>; autoFocus: boolean; onChange: (doc: unknown) => void }) {
  const onChange = useRef(props.onChange);
  onChange.current = props.onChange;
  const [math, setMath] = useState<MathEdit | null>(null);
  const openMath = (e: Editor, block = false) => setMath(mathTarget(e, block));
  const editor = useEditor({
    extensions: [
      ...textExtensions((kind, node, pos) => {
        if (!editorRef.current?.isEditable) return;
        setMath({ latex: node.attrs.latex, block: kind === 'block', pos, from: pos, to: pos + node.nodeSize });
      }),
      Placeholder.configure({ placeholder: 'Escreva, ou digite / para blocos, [[ para ligar páginas e $x^2$ para fórmulas' }),
      suggestionMenu('slash', {
        char: '/',
        allowSpaces: true,
        items: ({ query }) => slashItems(props.blockId, props.actions, openMath).filter((i) => fold(`${i.label} ${i.keywords}`).includes(fold(query))),
      }),
      suggestionMenu('pagelink', {
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        items: ({ query }) => linkItems(query, props.actions),
      }),
    ],
    content: (props.doc as object | undefined) ?? '',
    autofocus: props.autoFocus ? 'end' : false,
    editorProps: {
      attributes: { class: 'prose', spellcheck: 'true' },
      handleKeyDown: (_, e) => {
        // Ctrl+Shift+K: cartão com lacuna a partir da seleção
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k' && editorRef.current) {
          e.preventDefault();
          makeCard(editorRef.current, props.actions.current, 'cloze');
          return true;
        }
        // Ctrl+M: fórmula (a seleção vira o ponto de partida)
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'm' && editorRef.current) {
          e.preventDefault();
          openMath(editorRef.current);
          return true;
        }
        return false;
      },
      handleClick: (_, __, e) => {
        const href = (e.target as HTMLElement).closest('a[href]')?.getAttribute('href');
        if (href && (e.ctrlKey || e.metaKey)) {
          window.open(href, '_blank', 'noopener');
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => onChange.current(editor.getJSON()),
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;

  useEffect(() => {
    if (props.autoFocus) editor?.commands.focus('end');
  }, [editor, props.autoFocus]);

  // a barra de formatação fica no alto da página enquanto este bloco está com o cursor
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!editor) return;
    const on = () => setFocused(true);
    const off = () => setFocused(false);
    if (editor.isFocused) on();
    editor.on('focus', on);
    editor.on('blur', off);
    return () => {
      editor.off('focus', on);
      editor.off('blur', off);
    };
  }, [editor]);
  const formatBar = props.actions.current.formatBar;

  if (!editor) return null;
  const mark = (label: string, name: string, title: string, run: () => void, cls = '') => (
    <button className={`${cls} ${editor.isActive(name) ? 'on' : ''}`} title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {label}
    </button>
  );
  const chain = () => editor.chain().focus();
  return (
    <>
      <BubbleMenu editor={editor} className="bubble" shouldShow={({ editor, from, to }) => editor.isEditable && editor.isFocused && from !== to}>
        {mark('B', 'bold', 'Negrito (Ctrl+B ou **texto**)', () => chain().toggleBold().run(), 'b')}
        {mark('I', 'italic', 'Itálico (Ctrl+I ou *texto*)', () => chain().toggleItalic().run(), 'i')}
        {mark('U', 'underline', 'Sublinhado (Ctrl+U)', () => chain().toggleUnderline().run(), 'u')}
        {mark('S', 'strike', 'Riscado (Ctrl+Shift+S ou ~~texto~~)', () => chain().toggleStrike().run(), 's')}
        {mark('M', 'highlight', 'Marca-texto (Ctrl+Shift+H ou ==texto==)', () => chain().toggleHighlight().run(), 'hl')}
        {mark('<>', 'code', 'Código (Ctrl+E ou `texto`)', () => chain().toggleCode().run(), 'm')}
        <span className="sep" />
        {mark('x²', 'superscript', 'Potência / sobrescrito (Ctrl+. ou x^2 e espaço)', () => chain().toggleSuperscript().run())}
        {mark('x₂', 'subscript', 'Índice / subscrito (Ctrl+,)', () => chain().toggleSubscript().run())}
        <button title="Transformar em fórmula (Ctrl+M)" aria-label="Fórmula" onMouseDown={(e) => e.preventDefault()} onClick={() => openMath(editor)}>
          ∑
        </button>
        <span className="sep" />
        <button title="A seleção vira a resposta; você escreve a pergunta" onMouseDown={(e) => e.preventDefault()} onClick={() => makeCard(editor, props.actions.current, 'question')}>
          Pergunta
        </button>
        <button title="Esconde a seleção dentro do parágrafo (Ctrl+Shift+K)" onMouseDown={(e) => e.preventDefault()} onClick={() => makeCard(editor, props.actions.current, 'cloze')}>
          Lacuna
        </button>
      </BubbleMenu>
      {focused && editor.isEditable && formatBar && createPortal(<FormatBar editor={editor} onMath={(block) => openMath(editor, block)} />, formatBar)}
      <EditorContent editor={editor} />
      {math &&
        createPortal(
          <MathDialog
            initial={math.latex}
            block={math.block}
            editing={math.pos !== undefined}
            onClose={() => {
              setMath(null);
              editor.commands.focus();
            }}
            onSave={(latex, block) => {
              saveMath(editor, math, latex, block);
              setMath(null);
            }}
            onDelete={
              math.pos !== undefined
                ? () => {
                    editor.chain().focus().deleteRange({ from: math.from, to: math.to }).run();
                    setMath(null);
                  }
                : undefined
            }
          />,
          document.body,
        )}
    </>
  );
}
