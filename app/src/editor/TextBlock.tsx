import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useEffect, useRef, type MutableRefObject } from 'react';
import { queryClient } from '../api/queries';
import type { PageMeta } from '../api/types';
import { untitled } from '../lib/format';
import type { EditorActions } from './context';
import { textExtensions } from './extensions';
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

function slashItems(blockId: string, actions: MutableRefObject<EditorActions>): MenuItem[] {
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
  const editor = useEditor({
    extensions: [
      ...textExtensions(),
      Placeholder.configure({ placeholder: 'Escreva, ou digite / para blocos e [[ para ligar páginas' }),
      suggestionMenu('slash', {
        char: '/',
        allowSpaces: true,
        items: ({ query }) => slashItems(props.blockId, props.actions).filter((i) => fold(`${i.label} ${i.keywords}`).includes(fold(query))),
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

  if (!editor) return null;
  const mark = (label: string, name: string, run: () => void, cls = '') => (
    <button className={`${cls} ${editor.isActive(name) ? 'on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {label}
    </button>
  );
  return (
    <>
      <BubbleMenu editor={editor} className="bubble" shouldShow={({ editor, from, to }) => editor.isEditable && editor.isFocused && from !== to}>
        {mark('B', 'bold', () => editor.chain().focus().toggleBold().run(), 'b')}
        {mark('I', 'italic', () => editor.chain().focus().toggleItalic().run(), 'i')}
        {mark('<>', 'code', () => editor.chain().focus().toggleCode().run(), 'm')}
        <span className="sep" />
        <button title="A seleção vira a resposta; você escreve a pergunta" onMouseDown={(e) => e.preventDefault()} onClick={() => makeCard(editor, props.actions.current, 'question')}>
          Pergunta
        </button>
        <button title="Esconde a seleção dentro do parágrafo (Ctrl+Shift+K)" onMouseDown={(e) => e.preventDefault()} onClick={() => makeCard(editor, props.actions.current, 'cloze')}>
          Lacuna
        </button>
      </BubbleMenu>
      <EditorContent editor={editor} />
    </>
  );
}
