// Peças pequenas usadas no quadro, na agenda e em Hoje.
import { CalendarBlank, Flag, Warning } from '@phosphor-icons/react';
import { useSpaces } from '../api/queries';
import type { Task } from '../api/types';
import { dueLabel, dueState, setSpaceFilter, useSpaceFilter } from '../lib/planner';

export function SpaceDot({ id, name = true }: { id: string | null; name?: boolean }) {
  const space = useSpaces().data?.find((s) => s.id === id);
  if (!space) return name ? <span className="muted small">Sem espaço</span> : null;
  return (
    <span className="topic">
      <i style={{ background: space.color }} />
      {name && space.name}
    </span>
  );
}

export function SpaceSelect({ value, onChange, empty = 'Sem espaço' }: { value: string | null; onChange: (v: string | null) => void; empty?: string }) {
  const { data = [] } = useSpaces();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {data.filter((s) => !s.archived || s.id === value).map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

/** Abas de espaço; a escolha vale para Tarefas, Agenda e Hoje. */
export function SpaceTabs() {
  const { data = [] } = useSpaces();
  const current = useSpaceFilter();
  const active = data.filter((s) => !s.archived);
  if (!active.length) return null;
  const selected = active.some((s) => s.id === current) ? current : '';
  return (
    <div className="space-tabs" role="tablist" aria-label="Espaço">
      <button role="tab" aria-selected={!selected} className={!selected ? 'on' : ''} onClick={() => setSpaceFilter('')}>
        Todos
      </button>
      {active.map((s) => (
        <button key={s.id} role="tab" aria-selected={selected === s.id} className={selected === s.id ? 'on' : ''} onClick={() => setSpaceFilter(s.id)}>
          <i style={{ background: s.color }} />
          {s.name}
        </button>
      ))}
    </div>
  );
}

export function DueChip({ task }: { task: Pick<Task, 'dueDate' | 'status'> }) {
  if (!task.dueDate) return null;
  const state = dueState(task);
  return (
    <span className={`due due-${state || 'feito'}`}>
      {state === 'atrasada' ? <Warning weight="bold" /> : <CalendarBlank weight="bold" />}
      {dueLabel(task.dueDate)}
    </span>
  );
}

export function PriorityMark({ value }: { value: number }) {
  if (!value) return null;
  return (
    <span className={`prio prio-${value}`} title={['', 'Prioridade baixa', 'Prioridade média', 'Prioridade alta'][value]}>
      <Flag weight={value === 3 ? 'fill' : 'bold'} />
    </span>
  );
}
