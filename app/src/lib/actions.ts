import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { refresh } from '../api/queries';
import type { Page, PageDraft, Session } from '../api/types';
import { toast } from '../ui/toast';

export const createPage = async (draft: Partial<PageDraft> = {}) => {
  const page = await api.post<Page>('/pages', draft);
  await refresh('pages');
  return page;
};

export function useNewPage() {
  const navigate = useNavigate();
  return useCallback(
    (draft?: Partial<PageDraft>) =>
      createPage(draft).then(
        (p) => navigate(`/p/${p.id}`, { state: { isNew: true } }),
        (e: Error) => toast(e.message),
      ),
    [navigate],
  );
}

export const startTimer = (target: Partial<Pick<Session, 'topicId' | 'pageId' | 'sourceId' | 'taskId'>> = {}) =>
  api.post('/sessions', target).then(() => refresh('sessions'), (e: Error) => toast(e.message));

export const stopTimer = (id: string) => api.post(`/sessions/${id}/stop`).then(() => refresh('sessions'), (e: Error) => toast(e.message));

/** Executa uma alteração, atualiza as listas e mostra o erro se falhar. */
export const mutate = (action: Promise<unknown>, ...keys: string[]) => action.then(() => refresh(...keys), (e: Error) => void toast(e.message));

export function useNow(ms: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
