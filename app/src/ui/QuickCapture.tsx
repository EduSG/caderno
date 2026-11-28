import { useState } from 'react';
import { useSpaces } from '../api/queries';
import { saveTask, useSpaceFilter } from '../lib/planner';
import { Dialog } from './Dialog';
import { SpaceSelect } from './planner';
import { toast } from './toast';

/** Alt+C: anota a tarefa na caixa de entrada sem sair do que está fazendo. */
export function QuickCapture({ onClose }: { onClose: () => void }) {
  const filter = useSpaceFilter();
  const spaces = useSpaces().data;
  const [title, setTitle] = useState('');
  const [spaceId, setSpaceId] = useState<string | null>(spaces?.some((s) => s.id === filter) ? filter : null);
  return (
    <Dialog onClose={onClose} className="capture">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void saveTask({ title, spaceId, status: 'entrada' }).then(() => toast('Na caixa de entrada.'), (err: Error) => toast(err.message));
          onClose();
        }}
      >
        <input autoFocus value={title} placeholder="O que você precisa lembrar?" onChange={(e) => setTitle(e.target.value)} />
        <footer>
          <SpaceSelect value={spaceId} onChange={setSpaceId} />
          <span className="muted small">Enter salva na caixa de entrada · Esc fecha</span>
        </footer>
      </form>
    </Dialog>
  );
}
