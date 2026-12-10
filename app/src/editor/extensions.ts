// Esquema dos blocos de texto, usado pelo editor, pelo histórico e pela importação.
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { TableKit } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import 'katex/dist/katex.min.css';
import { lowlight } from '../lib/highlight';
import { Shortcuts } from './formatting';
import { WikiLink } from './wikilink';

/** Clique numa fórmula: quem edita abre o diálogo; no modo leitura, nada. */
export type MathClick = (kind: 'inline' | 'block', node: PMNode, pos: number) => void;

export const textExtensions = (onMathClick?: MathClick) => [
  StarterKit.configure({ codeBlock: false, link: { openOnClick: false, autolink: true } }),
  CodeBlockLowlight.configure({ lowlight }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  WikiLink,
  Highlight,
  // potência e índice não convivem no mesmo trecho
  Superscript.extend({ excludes: 'subscript' }),
  Subscript.extend({ excludes: 'superscript' }),
  InlineMath.configure({
    katexOptions: { throwOnError: false },
    onClick: onMathClick && ((node, pos) => onMathClick('inline', node, pos)),
  }),
  BlockMath.configure({
    katexOptions: { throwOnError: false, displayMode: true },
    onClick: onMathClick && ((node, pos) => onMathClick('block', node, pos)),
  }),
  Shortcuts,
];
