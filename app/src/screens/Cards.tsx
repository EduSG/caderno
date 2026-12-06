import { CardsThree, Pause, PencilSimple, Play, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, useCards } from '../api/queries';
import type { Card } from '../api/types';
import { mutate } from '../lib/actions';
import { interval, untitled } from '../lib/format';
import { useSelectedItem } from '../lib/selected';
import { Empty, Header } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';
import { StudyTabs } from '../ui/StudyTabs';

export function Cards() {
  const { data: cards } = useCards();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<Card | null>(null);
  const selected = useSelectedItem(cards);
  const open = editing ?? selected.item;
  const q = text.toLowerCase();
  const shown = (cards ?? []).filter((c) => `${c.front} ${c.back} ${c.pageTitle ?? ''}`.toLowerCase().includes(q));
  const next = (c: Card) => (c.suspended ? 'suspenso' : c.due <= Date.now() ? 'agora' : `em ${interval(c.due - Date.now())}`);

  return (
    <>
      <Header title="Cartões" icon={<CardsThree weight="duotone" />}>
        <StudyTabs cards />
        <input placeholder="Filtrar" value={text} onChange={(e) => setText(e.target.value)} />
      </Header>
      <div className="scroll">
        {cards && shown.length === 0 && <Empty icon={<CardsThree weight="duotone" />}>{cards.length ? 'Nada encontrado.' : 'Selecione um trecho em uma página para criar o primeiro cartão.'}</Empty>}
        {shown.length > 0 && (
          <table className="table cards-table">
            <thead>
              <tr>
                <th>Pergunta</th>
                <th>Resposta</th>
                <th className="opt">Página</th>
                <th className="num">Próxima</th>
                <th className="num opt">Revisões</th>
                <th className="num opt">Erros</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} className={c.suspended ? 'archived' : ''}>
                  <td className="clamp">
                    <div>
                      {c.frontImage && <span className="kind">diagrama</span>}
                      {c.front}
                    </div>
                  </td>
                  <td className="clamp muted">
                    <div>{c.back}</div>
                  </td>
                  <td className="opt">{c.pageId && <Link to={`/p/${c.pageId}`}>{untitled(c.pageTitle ?? '')}</Link>}</td>
                  <td className="num mono">{next(c)}</td>
                  <td className="num mono opt">{c.reps}</td>
                  <td className="num mono opt">{c.lapses}</td>
                  <td className="col-actions">
                    <button className="btn ghost icon small" title={c.suspended ? 'Reativar' : 'Suspender'} onClick={() => void mutate(api.put(`/cards/${c.id}`, { ...c, suspended: !c.suspended }), 'cards')}>
                      {c.suspended ? <Play /> : <Pause />}
                    </button>
                    <button className="btn ghost icon small" title="Editar" onClick={() => setEditing(c)}>
                      <PencilSimple />
                    </button>
                    <ConfirmButton className="btn ghost icon small" title="Excluir" onConfirm={() => void mutate(api.del(`/cards/${c.id}`), 'cards', 'pages')}>
                      <Trash />
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {open && <CardEdit key={open.id} card={open} onClose={() => { setEditing(null); selected.clear(); }} />}
    </>
  );
}

function CardEdit({ card, onClose }: { card: Card; onClose: () => void }) {
  const [c, setC] = useState(card);
  return (
    <FormDialog title="Editar cartão" submit="Salvar" onClose={onClose} onSubmit={() => api.put(`/cards/${c.id}`, c).then(() => refresh('cards'))}>
      <Field label="Pergunta">
        <textarea rows={3} autoFocus value={c.front} onChange={(e) => setC({ ...c, front: e.target.value })} />
      </Field>
      <Field label="Resposta">
        <textarea rows={5} value={c.back} onChange={(e) => setC({ ...c, back: e.target.value })} />
      </Field>
    </FormDialog>
  );
}
