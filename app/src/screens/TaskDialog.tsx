import { CalendarPlus, Play, Plus, Trash, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { usePages } from '../api/queries';
import type { Task, TaskStatus } from '../api/types';
import { startTimer } from '../lib/actions';
import { untitled } from '../lib/format';
import { deleteTask, PRIORITY, saveTask, TASK_ORDER, TASK_STATUS, taskReservation } from '../lib/planner';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';
import { SpaceSelect } from '../ui/planner';
import { EventDialog } from './EventDialog';

export const blankTask = (patch: Partial<Task> = {}): Task => ({
  id: '', spaceId: null, title: '', notes: '', status: 'entrada', priority: 0, dueDate: '', waitingFor: '',
  checklist: [], pageId: null, position: 0, createdAt: 0, updatedAt: 0, doneAt: null, ...patch,
});

export function TaskDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const [t, setT] = useState(task);
  const [item, setItem] = useState('');
  const [planning, setPlanning] = useState(false);
  const pages = usePages().data ?? [];
  const set = (patch: Partial<Task>) => setT((cur) => ({ ...cur, ...patch }));
  const addItem = () => {
    if (!item.trim()) return;
    set({ checklist: [...t.checklist, { id: crypto.randomUUID(), text: item.trim(), done: false }] });
    setItem('');
  };
  const done = t.checklist.filter((c) => c.done).length;

  if (planning) return <EventDialog initial={taskReservation(task)} onClose={() => setPlanning(false)} />;

  return (
    <FormDialog
      className="task-dialog"
      title={t.id ? 'Tarefa' : 'Nova tarefa'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={() => saveTask(t)}
      danger={
        t.id && (
          <div className="dialog-actions">
            <ConfirmButton className="btn ghost danger icon" title="Excluir tarefa" onConfirm={() => void deleteTask(task).then(onClose)}>
              <Trash />
            </ConfirmButton>
            <button type="button" className="btn ghost" title="Cronometrar esta tarefa" onClick={() => void startTimer({ taskId: t.id, pageId: t.pageId }).then(onClose)}>
              <Play /> Cronometrar
            </button>
            <button type="button" className="btn ghost" title="Reservar um horário na agenda" onClick={() => setPlanning(true)}>
              <CalendarPlus /> Agendar
            </button>
          </div>
        )
      }
    >
      <input className="task-title" required autoFocus={!t.id} placeholder="O que precisa ser feito?" value={t.title} onChange={(e) => set({ title: e.target.value })} />
      <div className="cols three">
        <Field label="Espaço">
          <SpaceSelect value={t.spaceId} onChange={(spaceId) => set({ spaceId })} />
        </Field>
        <Field label="Coluna">
          <select value={t.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
            {TASK_ORDER.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prazo">
          <input type="date" value={t.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        </Field>
      </div>
      <div className="cols">
        <Field label="Prioridade">
          <div className="segmented prio-pick">
            {PRIORITY.map((label, i) => (
              <button type="button" key={label} className={t.priority === i ? 'on' : ''} title={label} onClick={() => set({ priority: i })}>
                {i === 0 ? 'Nenhuma' : label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Página ligada">
          <select value={t.pageId ?? ''} onChange={(e) => set({ pageId: e.target.value || null })}>
            <option value="">Nenhuma</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {untitled(p.title)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {t.status === 'aguardando' && (
        <Field label="Esperando quem ou o quê">
          <input value={t.waitingFor} placeholder="Ex.: aprovação do cliente" onChange={(e) => set({ waitingFor: e.target.value })} />
        </Field>
      )}
      <Field label="Notas">
        <textarea rows={3} value={t.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>
      <div className="field">
        <span>
          Checklist {t.checklist.length > 0 && <em className="muted">{done}/{t.checklist.length}</em>}
        </span>
        <div className="checklist">
          {t.checklist.map((c) => (
            <label key={c.id} className={c.done ? 'done' : ''}>
              <input type="checkbox" checked={c.done} onChange={(e) => set({ checklist: t.checklist.map((i) => (i.id === c.id ? { ...i, done: e.target.checked } : i)) })} />
              <span>{c.text}</span>
              <button type="button" aria-label="Remover item" onClick={() => set({ checklist: t.checklist.filter((i) => i.id !== c.id) })}>
                <X />
              </button>
            </label>
          ))}
          <div className="checklist-add">
            <Plus />
            <input
              value={item}
              placeholder="Adicionar item"
              onChange={(e) => setItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.ctrlKey) {
                  e.preventDefault();
                  addItem();
                }
              }}
              onBlur={addItem}
            />
          </div>
        </div>
      </div>
    </FormDialog>
  );
}
