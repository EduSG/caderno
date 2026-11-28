import { DownloadSimple } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, usePages } from '../api/queries';
import { COLS } from '../lib/layout';
import { planImport, type ImportPlan, type VaultFile } from '../lib/obsidian';
import { Header } from '../ui/common';

function toVault(list: FileList): VaultFile[] {
  return [...list].map((f) => ({
    // o primeiro segmento é a própria pasta escolhida
    path: f.webkitRelativePath.split('/').slice(1).join('/') || f.name,
    modified: f.lastModified,
    text: () => f.text(),
    bytes: async () => new Uint8Array(await f.arrayBuffer()),
  }));
}

/** Quantas colunas uma imagem ocupa em tamanho real numa página larga. */
async function imageColumns(file: Blob) {
  try {
    const bitmap = await createImageBitmap(file);
    const column = 1140 / COLS;
    const n = Math.ceil((bitmap.width + 20) / column);
    bitmap.close();
    return Math.min(COLS, Math.max(6, n));
  } catch {
    return 16;
  }
}

export function ImportScreen() {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ imported: number; safetyCopy: string } | null>(null);
  const existing = usePages().data?.length ?? 0;

  async function read(list: FileList) {
    setError('');
    setPlan(null);
    setResult(null);
    setStatus('Lendo o vault…');
    try {
      const next = await planImport(toVault(list));
      if (!next.pages.length) throw new Error('Não encontrei notas Markdown nessa pasta.');
      setPlan(next);
    } catch (e) {
      setError((e as Error).message);
    }
    setStatus('');
  }

  async function run() {
    if (!plan) return;
    setError('');
    try {
      const assets = new Map<string, string>();
      const columns = new Map<string, number>();
      for (const [path, file] of plan.images) {
        setStatus(`Enviando imagens: ${assets.size + 1} de ${plan.images.size}`);
        const name = path.split('/').pop()!;
        try {
          const data = new File([(await file.bytes()) as BlobPart], name);
          assets.set(path, await api.upload(data));
          columns.set(path, await imageColumns(data));
        } catch (e) {
          throw new Error(`${path}: ${(e as Error).message}`);
        }
      }
      setStatus('Gravando as páginas…');
      const pages = plan.pages.map((p) => ({
        ...p,
        blocks: p.blocks.map((b) =>
          b.type === 'image' ? { ...b, w: columns.get(b.data.assetId) ?? b.w, data: { ...b.data, assetId: assets.get(b.data.assetId) } } : b,
        ),
      }));
      setResult(await api.post<{ imported: number; safetyCopy: string }>('/import', { pages }));
      setPlan(null);
      await refresh('pages');
    } catch (e) {
      setError(`Nenhuma página foi importada. ${(e as Error).message}`);
    }
    setStatus('');
  }

  return (
    <>
      <Header title="Importar do Obsidian" icon={<DownloadSimple weight="duotone" />} />
      <div className="scroll">
        <div className="settings">
          <section>
            <p className="muted">
              Escolha a pasta do vault. Pastas viram páginas com subpáginas. Vêm o texto, os links, as tags, as imagens e os desenhos do plugin Excalidraw. Seus arquivos não são alterados, e nada é gravado antes de você confirmar.
            </p>
            <input type="file" disabled={!!status} {...{ webkitdirectory: '' }} onChange={(e) => e.target.files?.length && void read(e.target.files)} />
          </section>
          {status && <p role="status">{status}</p>}
          {error && <p className="error">{error}</p>}
          {plan && !status && (
            <section>
              <h2>O que será importado</h2>
              <div className="row line">
                <span>Páginas</span>
                <span>
                  {plan.pages.length} ({plan.notes} notas)
                </span>
              </div>
              <div className="row line">
                <span>Imagens</span>
                <span>{plan.images.size}</span>
              </div>
              <div className="row line">
                <span>Desenhos</span>
                <span>{plan.drawings}</span>
              </div>
              {plan.warnings.length > 0 && (
                <details>
                  <summary>{plan.warnings.length} avisos: confira antes de importar</summary>
                  <ul className="warnings">
                    {plan.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </details>
              )}
              {existing > 0 && <p className="muted">Você já tem {existing} páginas. Importar o mesmo vault de novo duplica as notas.</p>}
              <button className="btn primary" onClick={() => void run()}>
                Importar {plan.pages.length} páginas
              </button>
            </section>
          )}
          {result && (
            <section>
              <p>
                {result.imported} páginas importadas. <Link to="/paginas">Ver páginas</Link>
              </p>
              <p className="muted small">O banco de antes da importação ficou em {result.safetyCopy}.</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
