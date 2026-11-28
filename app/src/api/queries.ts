import { QueryClient, useQuery } from '@tanstack/react-query';
import { api } from './client';
import type { BackupStatus, CalEvent, Card, Space, Task, PageMeta, SavedView, Session, Source, Template, Topic } from './types';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1 } },
});

const DAY = 86_400_000;
/** janela do histórico: 53 semanas */
const historySince = () => new Date().setHours(0, 0, 0, 0) - 371 * DAY;

export const usePages = () => useQuery({ queryKey: ['pages'], queryFn: () => api.get<PageMeta[]>('/pages') });
export const useTrash = () => useQuery({ queryKey: ['pages', 'trash'], queryFn: () => api.get<PageMeta[]>('/pages?trash=1') });
export const useTopics = () => useQuery({ queryKey: ['topics'], queryFn: () => api.get<Topic[]>('/topics') });
export const useSources = () => useQuery({ queryKey: ['sources'], queryFn: () => api.get<Source[]>('/sources') });
export const useViews = () => useQuery({ queryKey: ['views'], queryFn: () => api.get<SavedView[]>('/views') });
export const useTemplates = () => useQuery({ queryKey: ['templates'], queryFn: () => api.get<Template[]>('/templates') });
export const useBackupStatus = () =>
  useQuery({ queryKey: ['backup'], queryFn: () => api.get<BackupStatus>('/backup/status'), refetchInterval: 600_000 });
export const useCards = () => useQuery({ queryKey: ['cards'], queryFn: () => api.get<Card[]>('/cards') });
export const useDueCards = () =>
  useQuery({ queryKey: ['cards', 'due'], queryFn: () => api.get<Card[]>('/cards/due'), refetchInterval: 60_000 });
export const useSessions = () =>
  useQuery({ queryKey: ['sessions'], queryFn: () => api.get<Session[]>(`/sessions?since=${historySince()}`), refetchInterval: 60_000 });

export const refresh = (...keys: string[]) => Promise.all(keys.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

export const useSpaces = () => useQuery({ queryKey: ['spaces'], queryFn: () => api.get<Space[]>('/spaces') });
export const useTasks = () => useQuery({ queryKey: ['tasks'], queryFn: () => api.get<Task[]>('/tasks') });
export const useEvents = () => useQuery({ queryKey: ['events'], queryFn: () => api.get<CalEvent[]>('/events'), refetchInterval: 120_000 });
