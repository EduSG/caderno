import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePages, useSpaces } from '../api/queries';
import { createPage } from '../lib/actions';
import { untitled } from '../lib/format';
import { saveTask, useSpaceFilter } from '../lib/planner';
import { Field, FormDialog } from './Dialog';
import { SpaceSelect } from './planner';
import { toast } from './toast';

export type CaptureKind = 'task' | 'note';

export function QuickCapture({ kind, currentPageId, onClose }: { kind: CaptureKind; currentPageId?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const filter = useSpaceFilter();
  const spaces = useSpaces().data;
  const { data: pages = [] } = usePages();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pageId, setPageId] = useState(currentPageId ?? '');
  const [spaceId, setSpaceId] = useState<string | null>(spaces?.some((s) => s.id === filter) ? filter : null);
  const note = kind === 'note';

  async function save() {
    if (!title.trim()) throw new Error('Digite um título.');
    const linked = pages.find((p) => p.id === pageId);
    if (!note) {
      await saveTask({ title: title.trim(), spaceId, status: 'entrada', pageId: linked?.id ?? null });
      toast('Tarefa na caixa de entrada.');
      return;
    }
    const content = body.trim().split('\n').map((line) =>
      line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
    );
    const page = await createPage({
      title: title.trim(),
      parentId: linked?.id ?? null,
      topicId: linked?.topicId ?? null,
      sourceId: linked?.sourceId ?? null,
      blocks: body.trim() ? [{ id: crypto.randomUUID(), type: 'text', x: 0, y: 0, w: 24, h: 6, data: { doc: { type: 'doc', content } } }] : [],
    });
    toast('Nota salva em Páginas.', { label: 'Abrir', run: () => navigate(`/p/${page.id}`) });
  }

  return (
    <FormDialog title={note ? 'Nota rápida' : 'Capturar tarefa'} onClose={onClose} onSubmit={save} submit="Salvar">
      <Field label="Título">
        <input autoFocus required value={title} placeholder={note ? 'Título da nota' : 'O que você precisa lembrar?'} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {note ? (
        <Field label="Nota"><textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      ) : (
        <Field label="Espaço"><SpaceSelect value={spaceId} onChange={setSpaceId} /></Field>
      )}
      <Field label={note ? 'Dentro de' : 'Página ligada'}>
        <select value={pageId} onChange={(e) => setPageId(e.target.value)}>
          <option value="">{note ? 'Na raiz' : 'Nenhuma'}</option>
          {pages.map((p) => <option key={p.id} value={p.id}>{untitled(p.title)}</option>)}
        </select>
      </Field>
    </FormDialog>
  );
}
