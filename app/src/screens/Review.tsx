import { CheckCircle, Repeat } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, assetURL } from '../api/client';
import { refresh, useTopics } from '../api/queries';
import type { Card } from '../api/types';
import { interval, untitled } from '../lib/format';
import { Empty, Header, TopicDot, TopicSelect } from '../ui/common';
import { toast } from '../ui/toast';
import { StudyTabs } from '../ui/StudyTabs';

const GRADES = ['Errei', 'Difícil', 'Bom', 'Fácil'];

export function Review() {
  const [topic, setTopic] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [shown, setShown] = useState(false);
  const busy = useRef(false);
  useTopics();
  // fila própria: não pode mudar sozinha no meio de uma resposta
  const queue = useQuery({ queryKey: ['review-queue'], queryFn: () => api.get<Card[]>('/cards/due'), gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false });
  const cards = (queue.data ?? []).filter((c) => !topic || c.topicId === topic);
  const card = cards[0];

  async function grade(rating: number) {
    if (!card || !shown || busy.current) return;
    busy.current = true;
    try {
      await api.post(`/cards/${card.id}/review`, { rating });
      setDone((n) => n + 1);
      await queue.refetch();
      setShown(false);
      void refresh('cards');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog, button') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!shown && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setShown(true);
      } else if (shown && ['1', '2', '3', '4'].includes(e.key)) void grade(Number(e.key));
      else if (shown && e.key === ' ') {
        e.preventDefault();
        void grade(3);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return (
    <>
      <Header title="Revisar" icon={<Repeat weight="duotone" />}>
        <StudyTabs />
        <span className="muted mono">
          {done} feitos · {cards.length} na fila
        </span>
        <TopicSelect empty="Todas as áreas" value={topic} onChange={(v) => (setTopic(v), setShown(false))} />
      </Header>
      <div className="scroll">
        {queue.data && !card && (
          <Empty icon={<CheckCircle weight="duotone" />}>
            <p>{done ? `Fila zerada. ${done} ${done === 1 ? 'revisão' : 'revisões'} agora.` : 'Nenhum cartão vencido.'}</p>
            <p className="muted">Para criar cartões, selecione um trecho em uma página e escolha “Pergunta” ou “Lacuna”.</p>
          </Empty>
        )}
        {card && (
          <div className="review">
            <div className="review-meta">
              <TopicDot id={card.topicId} />
              {card.pageId && <Link to={`/p/${card.pageId}`}>{untitled(card.pageTitle ?? '')}</Link>}
              <span className="spacer" />
              {card.state === 0 && <span>novo</span>}
            </div>
            <div className="review-front">{card.front}</div>
            {card.frontImage && (
              <img className="review-image" src={assetURL(shown && card.backImage ? card.backImage : card.frontImage)} alt={shown ? 'Diagrama revelado' : 'Diagrama com um trecho coberto'} />
            )}
            {shown ? (
              <>
                <div className="review-back">{card.back}</div>
                <div className="grades">
                  {GRADES.map((label, i) => (
                    <button key={label} className={`grade grade-${i + 1}`} onClick={() => void grade(i + 1)}>
                      <kbd>{i + 1}</kbd>
                      {label}
                      <small>{card.preview && interval(card.preview[i]!)}</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button className="btn reveal" onClick={() => setShown(true)}>
                Mostrar resposta <kbd>espaço</kbd>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
