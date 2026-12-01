import type { PageDraft } from '../api/types';
import type { Saver } from './saver';

/** Salvadores com alterações pendentes, mesmo depois de sair da página. */
export const savers = new Map<string, Saver<PageDraft>>();

export const flushPages = (ids: string[]) => Promise.all(ids.map((id) => savers.get(id)?.flush()));
