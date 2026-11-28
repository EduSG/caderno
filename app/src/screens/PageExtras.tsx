// Diálogos e seções da tela de página: histórico, modelos e cartões.
import { useQuery } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useState } from 'react';
import { api, assetURL } from '../api/client';
import { refresh, useTemplates } from '../api/queries';
import type { Block, Template, Version, VersionMeta, Width } from '../api/types';
import { DrawingPreview } from '../editor/DrawingBlock';
import { textExtensions } from '../editor/extensions';
import { untitled } from '../lib/format';
import { readingOrder } from '../lib/layout';
import { skeleton } from '../lib/templates';
import { ConfirmButton, Dialog, Field, FormDialog } from '../ui/Dialog';
import { toast } from '../ui/toast';

export interface CardDraft {
  front: string;
  back: string;
  images?: { front: Blob; back: Blob };
}

function useObjectURL(blob: Blob | undefined) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

export function CardDialog({ pageId, initial, onClose }: { pageId: string; initial: CardDraft; onClose: () => void }) {
  const [front, setFront] = useState(initial.front);
  const [back, setBack] = useState(initial.back);
  const frontURL = useObjectURL(initial.images?.front);
  const backURL = useObjectURL(initial.images?.back);
  return (
    <FormDialog
      title={initial.images ? 'Cartão de ocultação' : 'Novo cartão'}
      submit="Criar cartão"
      onClose={onClose}
      onSubmit={async () => {
        const images = initial.images;
        const [frontImage, backImage] = images
          ? await Promise.all([images.front, images.back].map((blob) => api.upload(new File([blob], 'cartao.png', { type: 'image/png' }))))
          : ['', ''];
        await api.post('/cards', { pageId, front, back, frontImage, backImage });
        await refresh('cards', 'pages');
        toast('Cartão criado. Ele já está na fila de revisão.');
      }}
    >
      {initial.images && (
        <div className="card-images">
          <figure>
            <img src={frontURL} alt="Diagrama com o trecho coberto" />
            <figcaption>Pergunta</figcaption>
          </figure>
          <figure>
            <img src={backURL} alt="Diagrama com o trecho revelado" />
            <figcaption>Resposta</figcaption>
          </figure>
        </div>
      )}
      <Field label="Pergunta">
        <textarea rows={initial.images ? 2 : 3} value={front} autoFocus={!initial.front} onChange={(e) => setFront(e.target.value)} />
      </Field>
      <Field label="Resposta">
        <textarea rows={initial.images ? 2 : 4} value={back} autoFocus={!!initial.front} onChange={(e) => setBack(e.target.value)} />
      </Field>
      <p className="muted small">
        {initial.images ? 'O cartão guarda uma foto do desenho de agora: mudar o desenho depois não altera o cartão. ' : ''}Ctrl+Enter cria.
      </p>
    </FormDialog>
  );
}

function ReadOnlyText({ doc }: { doc: unknown }) {
  const editor = useEditor({
    editable: false,
    extensions: textExtensions(),
    content: (doc as object | undefined) ?? '',
    editorProps: { attributes: { class: 'prose' } },
  });
  return <EditorContent editor={editor} />;
}

/** Conteúdo de uma versão, em ordem de leitura. */
function ReadOnlyBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {readingOrder(blocks).map((b) => (
        <div key={b.id} className={`history-block history-${b.type}`}>
          {b.type === 'text' && <ReadOnlyText doc={b.data.doc} />}
          {b.type === 'drawing' && <DrawingPreview scene={b.data} />}
          {b.type === 'image' && <img src={assetURL(b.data.assetId)} alt={b.data.caption ?? ''} />}
        </div>
      ))}
    </>
  );
}

const REASON: Record<VersionMeta['reason'], string> = { auto: 'automática', protecao: 'antes de apagar bastante', restauracao: 'antes de restaurar' };
const when = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

export function HistoryDialog({ pageId, onClose, onRestore }: { pageId: string; onClose: () => void; onRestore: (versionId: string) => Promise<void> }) {
  const versions = useQuery({ queryKey: ['versions', pageId], queryFn: () => api.get<VersionMeta[]>(`/pages/${pageId}/versions`), staleTime: 0, gcTime: 0 });
  const [picked, setPicked] = useState('');
  const selected = picked || versions.data?.[0]?.id || '';
  const version = useQuery({ queryKey: ['version', selected], queryFn: () => api.get<Version>(`/pages/${pageId}/versions/${selected}`), enabled: !!selected });
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title="Histórico da página" onClose={onClose} className="history-dialog">
      {versions.data?.length === 0 && (
        <p className="muted">Ainda não há versões anteriores. Elas são guardadas enquanto você edita: no máximo uma a cada 10 minutos, e na hora quando muita coisa é apagada.</p>
      )}
      {versions.error && <p className="error">{(versions.error as Error).message}</p>}
      {!!versions.data?.length && (
        <div className="history">
          <div className="history-list">
            {versions.data.map((v) => (
              <button key={v.id} className={v.id === selected ? 'on' : ''} onClick={() => setPicked(v.id)}>
                <strong>{when(v.savedAt)}</strong>
                <small>{REASON[v.reason]}</small>
              </button>
            ))}
          </div>
          <div className="history-preview">
            {version.data && (
              <>
                <h3>{untitled(version.data.title)}</h3>
                <ReadOnlyBlocks key={version.data.id} blocks={version.data.blocks} />
              </>
            )}
          </div>
        </div>
      )}
      <footer className="history-footer">
        <span className="muted small">Restaurar guarda a versão atual no histórico, então dá para voltar.</span>
        <span className="spacer" />
        <button className="btn ghost" onClick={onClose}>
          Fechar
        </button>
        <button
          className="btn primary"
          disabled={!version.data || busy}
          onClick={() => {
            setBusy(true);
            onRestore(selected).then(onClose, (e: Error) => {
              toast(e.message);
              setBusy(false);
            });
          }}
        >
          Restaurar esta versão
        </button>
      </footer>
    </Dialog>
  );
}

export function SaveTemplateDialog({ suggestion, blocks, width, onClose }: { suggestion: string; blocks: Block[]; width: Width; onClose: () => void }) {
  const [name, setName] = useState(suggestion);
  const [withContent, setWithContent] = useState(false);
  return (
    <FormDialog
      title="Salvar como modelo"
      submit="Salvar modelo"
      onClose={onClose}
      onSubmit={async () => {
        await api.post('/templates', { name: name.trim(), width, blocks: withContent ? blocks : skeleton(blocks) });
        await refresh('templates');
        toast('Modelo salvo.');
      }}
    >
      <Field label="Nome do modelo">
        <input required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={withContent} onChange={(e) => setWithContent(e.target.checked)} /> Incluir o conteúdo
      </label>
      <p className="muted small">Sem o conteúdo, ficam o layout dos blocos e os títulos dos textos.</p>
    </FormDialog>
  );
}

export function TemplatePicker({ onPick }: { onPick: (t: Template) => void }) {
  const { data = [] } = useTemplates();
  if (!data.length) return null;
  return (
    <div className="template-picker">
      <span className="muted small">Começar de um modelo</span>
      {data.map((t) => (
        <button key={t.id} className="chip" onClick={() => onPick(t)}>
          {t.name}
        </button>
      ))}
    </div>
  );
}

export function TemplateList() {
  const { data = [] } = useTemplates();
  if (!data.length) return <p className="muted">Abra uma página arrumada do seu jeito e use o botão “Salvar como modelo”.</p>;
  return (
    <>
      {data.map((t) => (
        <div key={t.id} className="row line">
          <span className="grow">{t.name}</span>
          <span className="muted small">{t.blocks.length === 1 ? '1 bloco' : `${t.blocks.length} blocos`}</span>
          <ConfirmButton className="btn ghost small danger" onConfirm={() => void api.del(`/templates/${t.id}`).then(() => refresh('templates'), (e: Error) => toast(e.message))}>
            Excluir
          </ConfirmButton>
        </div>
      ))}
    </>
  );
}

