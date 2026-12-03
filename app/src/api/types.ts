export type Status = 'a_estudar' | 'estudando' | 'revisar' | 'dominado';
export type Width = 'narrow' | 'wide' | 'full';

export type BlockType = 'text' | 'drawing' | 'image' | 'anim' | 'wire';

export interface Block {
  id: string;
  type: BlockType;
  /** coluna (0..23) e linha (1 linha = 8px) na grade da página */
  x: number;
  y: number;
  w: number;
  h: number;
  // o conteúdo depende do tipo; ver editor/*Block.tsx
  data: Record<string, any>;
}

export interface PageMeta {
  id: string;
  title: string;
  /** emoji; vazio = sem ícone */
  icon: string;
  parentId: string | null;
  topicId: string | null;
  sourceId: string | null;
  status: Status;
  tags: string[];
  version: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  cardCount: number;
}

export interface Page extends PageMeta {
  width: Width;
  blocks: Block[];
  backlinks: { id: string; title: string }[];
}

export type PageDraft = Pick<Page, 'title' | 'icon' | 'parentId' | 'topicId' | 'sourceId' | 'status' | 'tags' | 'width' | 'blocks'>;

export interface Topic {
  id: string;
  name: string;
  color: string;
  icon: string;
  weeklyGoalMinutes: number;
  archived: boolean;
}

export type SourceKind = 'curso' | 'livro' | 'video' | 'artigo' | 'documentacao' | 'outro';
export type SourceStatus = 'fila' | 'andamento' | 'pausado' | 'concluido';

export interface Source {
  id: string;
  kind: SourceKind;
  title: string;
  author: string;
  url: string;
  unit: string;
  total: number;
  current: number;
  status: SourceStatus;
  topicId: string | null;
  updatedAt: number;
}

export interface Card {
  id: string;
  pageId: string | null;
  pageTitle: string | null;
  topicId: string | null;
  front: string;
  back: string;
  /** ids das imagens de um cartão de ocultação; vazio nos cartões de texto */
  frontImage: string;
  backImage: string;
  suspended: boolean;
  due: number;
  state: number;
  reps: number;
  lapses: number;
  preview?: number[];
}

export interface Session {
  id: string;
  topicId: string | null;
  pageId: string | null;
  sourceId: string | null;
  taskId?: string | null;
  startedAt: number;
  endedAt: number | null;
  note: string;
}

export interface SearchHit {
  id: string;
  title: string;
  snippet: string;
}

export type GroupBy = 'none' | 'status' | 'topic' | 'source';
export type SortKey = 'title' | 'updatedAt' | 'createdAt' | 'status' | 'cardCount';

export interface ViewConfig {
  mode: 'table' | 'board';
  groupBy: GroupBy;
  sort: SortKey;
  desc: boolean;
  text: string;
  topicId: string;
  sourceId: string;
  status: Status | '';
  tag: string;
}

export interface SavedView {
  id: string;
  name: string;
  config: ViewConfig;
}

export interface Template {
  id: string;
  name: string;
  width: Width;
  blocks: Block[];
}

export interface VersionMeta {
  id: string;
  createdAt: number;
  savedAt: number;
  reason: 'auto' | 'protecao' | 'restauracao';
  title: string;
}

export interface Version extends VersionMeta {
  width: Width;
  blocks: Block[];
}

export interface BackupStatus {
  dir: string;
  lastAt: number;
  count: number;
  error: string;
  remote: string;
  remoteLastAt: number;
  remoteError: string;
}

export interface Space {
  id: string;
  name: string;
  color: string;
  position: number;
  /** aviso quando "Fazendo" passa disto; 0 desliga */
  wipLimit: number;
  archived: boolean;
}

export type TaskStatus = 'entrada' | 'a_fazer' | 'fazendo' | 'aguardando' | 'feito';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  spaceId: string | null;
  title: string;
  notes: string;
  status: TaskStatus;
  /** 0 nenhuma, 1 baixa, 2 média, 3 alta */
  priority: number;
  /** AAAA-MM-DD ou vazio */
  dueDate: string;
  waitingFor: string;
  checklist: ChecklistItem[];
  pageId: string | null;
  position: number;
  createdAt: number;
  updatedAt: number;
  doneAt: number | null;
}

export type Repeat = '' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface CalEvent {
  id: string;
  spaceId: string | null;
  taskId: string | null;
  title: string;
  notes: string;
  allDay: boolean;
  startAt: number;
  endAt: number;
  /** dia inteiro: datas locais, fim inclusivo */
  startDate: string;
  endDate: string;
  tz: string;
  repeat: Repeat;
  repeatUntil: string;
  exdates: string[];
}
