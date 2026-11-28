import { mergeAttributes, Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useNavigate } from 'react-router-dom';
import { usePages } from '../api/queries';
import { untitled } from '../lib/format';

// O link guarda o id; o título exibido é sempre o atual, então renomear não quebra.
function WikiLinkView({ node }: NodeViewProps) {
  const navigate = useNavigate();
  const { data } = usePages();
  const target = data?.find((p) => p.id === node.attrs.id);
  const missing = data && !target;
  return (
    <NodeViewWrapper as="span" className={`wikilink ${missing ? 'missing' : ''}`}>
      <a
        title={missing ? 'Página excluída' : 'Abrir página'}
        onClick={() => !missing && navigate(`/p/${node.attrs.id}`)}
      >
        {node.attrs.label || untitled(target?.title ?? node.attrs.title)}
      </a>
    </NodeViewWrapper>
  );
}

export const WikiLink = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    id: { default: '', parseHTML: (el) => el.getAttribute('data-page'), renderHTML: (a) => ({ 'data-page': a.id }) },
    title: { default: '', parseHTML: (el) => el.textContent, renderHTML: () => ({}) },
    // texto alternativo, como em [[Nota|assim]]; sem ele aparece o título atual
    label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '', renderHTML: (a) => (a.label ? { 'data-label': a.label } : {}) },
  }),
  parseHTML: () => [{ tag: 'span[data-page]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes), node.attrs.label || node.attrs.title],
  renderText: ({ node }) => `[[${node.attrs.title}]]`,
  addNodeView: () => ReactNodeViewRenderer(WikiLinkView),
});
