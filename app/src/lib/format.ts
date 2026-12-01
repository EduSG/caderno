import type { SourceKind, SourceStatus, Status } from '../api/types';

export const STATUS: Record<Status, string> = { a_estudar: 'A estudar', estudando: 'Estudando', revisar: 'Revisar', dominado: 'Dominado' };
export const STATUS_ORDER = Object.keys(STATUS) as Status[];
export const KIND: Record<SourceKind, string> = { curso: 'Curso', livro: 'Livro', video: 'Vídeo', artigo: 'Artigo', documentacao: 'Documentação', outro: 'Outro' };
export const SOURCE_STATUS: Record<SourceStatus, string> = { andamento: 'Em andamento', fila: 'Na fila', pausado: 'Pausado', concluido: 'Concluído' };
export const TOPIC_COLORS = ['#7f9fc4', '#7fae92', '#c99a62', '#c27b74', '#a58bb5', '#6fadb0', '#a6a86b', '#9c9a94'];

export const untitled = (t: string) => t.trim() || 'Sem título';

/** Título com o ícone na frente, para lugares que só aceitam texto. */
export const pageLabel = (p: { title: string; icon?: string }) => (p.icon ? `${p.icon} ${untitled(p.title)}` : untitled(p.title));

export function hours(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}min`;
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function interval(ms: number): string {
  const min = ms / 60_000;
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 1440) return `${Math.round(min / 60)} h`;
  const d = Math.round(min / 1440);
  if (d < 30) return `${d} d`;
  return d < 365 ? `${Math.round(d / 30)} m` : `${(d / 365).toFixed(1)} a`;
}

export function ago(ms: number, now = Date.now()): string {
  const diff = now - ms;
  if (diff < 60_000) return 'agora';
  if (diff < 3_600_000) return `há ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `há ${Math.floor(diff / 3_600_000)} h`;
  const d = Math.floor(diff / 86_400_000);
  if (d < 30) return `há ${d} d`;
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' });
}
