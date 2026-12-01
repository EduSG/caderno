import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, usePages } from '../api/queries';
import type { PageMeta } from '../api/types';
import { mutate } from '../lib/actions';
import { untitled } from '../lib/format';
import { flushPages } from '../lib/savers';
import { descendants } from '../lib/tree';
import { Dialog } from './Dialog';
import { toast } from './toast';

/** Confirma a exclusão de uma página e pergunta o que fazer com as subpáginas. */
export function DeletePageDialog({ page, onClose }: { page: Pick<PageMeta, 'id' | 'title'>; onClose: () => void }) {
  const { data: pages = [] } = usePages();
  const navigate = useNavigate();
  const location = useLocation();
  const inside = descendants(pages, page.id);
  const count = inside.length === 1 ? '1 subpágina' : `${inside.length} subpáginas`;

  async function remove(subpages: boolean) {
    onClose();
    const ids = [page.id, ...(subpages ? inside.map((p) => p.id) : [])];
    try {
      // o que estiver pendente precisa chegar ao servidor antes
      await flushPages(ids);
      await api.del(`/pages/${page.id}${subpages ? '?subpages=1' : ''}`);
    } catch (e) {
      toast((e as Error).message);
      return;
    }
    if (ids.some((id) => location.pathname === `/p/${id}`)) navigate('/paginas');
    await refresh('pages', 'cards');
    toast(subpages ? 'Página e subpáginas movidas para a lixeira' : 'Página movida para a lixeira', {
      label: 'Desfazer',
      run: () => void mutate(api.post(`/pages/${page.id}/restore`), 'pages', 'cards'),
    });
  }

  return (
    <Dialog title={`Excluir “${untitled(page.title)}”?`} onClose={onClose} className="delete-dialog">
      <p>A página vai para a lixeira, e dá para restaurar depois.</p>
      {inside.length > 0 && (
        <p>
          Ela tem {count}. Se excluir só esta, {inside.length === 1 ? 'a subpágina continua' : 'as subpáginas continuam'} no caderno.
        </p>
      )}
      <footer>
        <span className="spacer" />
        <button className="btn ghost" autoFocus onClick={onClose}>
          Cancelar
        </button>
        {inside.length > 0 ? (
          <>
            <button className="btn" onClick={() => void remove(false)}>
              Só esta página
            </button>
            <button className="btn danger" onClick={() => void remove(true)}>
              Excluir com {count}
            </button>
          </>
        ) : (
          <button className="btn danger" onClick={() => void remove(false)}>
            Excluir
          </button>
        )}
      </footer>
    </Dialog>
  );
}
