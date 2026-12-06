import type { ReactNode } from 'react';
import { useSources, useTopics } from '../api/queries';
import type { Status } from '../api/types';
import { STATUS, STATUS_ORDER } from '../lib/format';

export function Header({ title, icon, children }: { title: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  return (
    <header className="topbar">
      {icon && <span className="title-icon">{icon}</span>}
      <h1>{title}</h1>
      <span className="spacer" />
      {children}
    </header>
  );
}

/** O ícone da área ou, sem ícone, o quadradinho da cor dela. */
export const TopicMark = ({ topic }: { topic: { color: string; icon: string } }) =>
  topic.icon ? <b className="emoji">{topic.icon}</b> : <i style={{ background: topic.color }} />;

/** Selo maior da área, para cabeçalhos e listas de navegação: o ícone ou a inicial, sobre a cor dela. */
export const AreaBadge = ({ topic }: { topic: { color: string; icon: string; name: string } }) => (
  <span className="area-badge" style={{ ['--area' as string]: topic.color }} aria-hidden>
    {topic.icon || (topic.name.trim()[0] ?? '?').toUpperCase()}
  </span>
);

/** Marca de uma página nas listas: o ícone dela ou o da área. */
export const PageMark = ({ page }: { page: { icon: string; topicId: string | null } }) =>
  page.icon ? <b className="emoji">{page.icon}</b> : <TopicDot id={page.topicId} name={false} />;

export function TopicDot({ id, name = true }: { id: string | null; name?: boolean }) {
  const topic = useTopics().data?.find((t) => t.id === id);
  if (!topic) return <span className="muted">—</span>;
  return (
    <span className="topic">
      <TopicMark topic={topic} />
      {name && topic.name}
    </span>
  );
}

export function TopicSelect({ value, onChange, empty = 'Sem área' }: { value: string | null; onChange: (v: string | null) => void; empty?: string }) {
  const { data = [] } = useTopics();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.filter((t) => !t.archived || t.id === value).map((t) => (
        <option key={t.id} value={t.id}>
          {t.icon && `${t.icon} `}
          {t.name}
        </option>
      ))}
    </select>
  );
}

export function SourceSelect({ value, onChange, empty = 'Sem fonte' }: { value: string | null; onChange: (v: string | null) => void; empty?: string }) {
  const { data = [] } = useSources();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.map((s) => (
        <option key={s.id} value={s.id}>
          {s.title}
        </option>
      ))}
    </select>
  );
}

export function StatusSelect({ value, onChange }: { value: Status; onChange: (v: Status) => void }) {
  return (
    <select className={`status status-${value}`} value={value} onChange={(e) => onChange(e.target.value as Status)}>
      {STATUS_ORDER.map((s) => (
        <option key={s} value={s}>
          {STATUS[s]}
        </option>
      ))}
    </select>
  );
}

export function Progress({ value, max, color }: { value: number; max: number; color?: string }) {
  return (
    <span className="progress">
      <span style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`, background: color }} />
    </span>
  );
}

export const Empty = ({ children, icon }: { children: ReactNode; icon?: ReactNode }) => (
  <div className="empty">
    {icon && <span className="empty-icon">{icon}</span>}
    {children}
  </div>
);

/** Título de seção com ícone discreto. */
export const SectionTitle = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <h2 className="section-title">
    <span className="section-icon">{icon}</span>
    {children}
  </h2>
);
