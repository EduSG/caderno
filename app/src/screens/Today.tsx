import { ArrowBendDownRight, ArrowRight, BookOpen, CalendarCheck, ChartLineUp, ClockCounterClockwise, Fire, HourglassLow, Moon, Play, Plus, Repeat, Sun, SunHorizon, Target, Timer, X } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { refresh, useDueCards, usePages, useSessions, useSources, useTopics } from '../api/queries';
import type { Session, Source } from '../api/types';
import { mutate, startTimer, useNewPage, useNow } from '../lib/actions';
import { ago, hours, untitled } from '../lib/format';
import { useReadingHistory } from '../lib/reading';
import { dayKey, duration, streak, timeByDay, weekStart } from '../lib/stats';
import { Header, PageMark, Progress, SectionTitle, SourceSelect, TopicDot, TopicSelect } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';
import { SpaceTabs } from '../ui/planner';
import { TodayPlan } from './TodayPlan';

const STALE = 14 * 86_400_000;

export const bumpSource = (s: Source, delta: number) => {
  const current = Math.max(0, s.total ? Math.min(s.total, s.current + delta) : s.current + delta);
  const status = s.total && current === s.total ? 'concluido' : s.status === 'fila' ? 'andamento' : s.status;
  return mutate(api.put(`/sources/${s.id}`, { ...s, current, status }), 'sources');
};

export function Today() {
  const now = useNow(60_000);
  const { data: sessions = [] } = useSessions();
  const { data: pages = [] } = usePages();
  const { data: topics = [] } = useTopics();
  const { data: sources = [] } = useSources();
  const { data: due = [] } = useDueCards();
  const [logging, setLogging] = useState(false);
  const newPage = useNewPage();
  const history = useReadingHistory();
  const recent = history.flatMap(({ id }) => {
    const page = pages.find((p) => p.id === id);
    return page ? [page] : [];
  }).slice(0, 3);

  const days = useMemo(() => timeByDay(sessions, now), [sessions, now]);
  const monday = weekStart(now);
  const week = sessions.filter((s) => s.startedAt >= monday);
  const weekTotal = week.reduce((sum, s) => sum + duration(s, now), 0);
  const goals = topics.filter((t) => !t.archived && t.weeklyGoalMinutes > 0);
  const stale = pages.filter((p) => (p.status === 'estudando' || p.status === 'revisar') && now - p.updatedAt > STALE).slice(-6).reverse();
  const active = sources.filter((s) => s.status === 'andamento');

  return (
    <>
      <Header
        icon={greetingIcon(now)}
        title={
          <>
            {greeting(now)}
            <small>{new Date(now).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</small>
          </>
        }
      >
        <SpaceTabs />
        <button className="btn" onClick={() => setLogging(true)}>
          Registrar estudo
        </button>
        <button className="btn primary" onClick={() => newPage()}>
          <Plus /> Nova página
        </button>
      </Header>
      <div className="scroll">
        <div className="today">
          <section className="panel">
            <SectionTitle icon={<ArrowBendDownRight />}>Continuar estudo</SectionTitle>
            {recent.map((p) => (
              <Link key={p.id} to={`/p/${p.id}`} state={{ resume: true }} className="row line">
                <PageMark page={p} />
                <span className="grow">{untitled(p.title)}</span>
                <ArrowRight />
              </Link>
            ))}
            {recent.length === 0 && <Link className="btn" to="/paginas">Abrir uma página</Link>}
          </section>

          <section className="panel">
            <SectionTitle icon={<Repeat />}>Revisão espaçada</SectionTitle>
            {due.length > 0 ? (
              <Link className="btn primary" to="/revisar">Revisar {due.length} {due.length === 1 ? 'cartão' : 'cartões'} <ArrowRight /></Link>
            ) : <p className="muted">Nenhum cartão para revisar agora.</p>}
          </section>

          <TodayPlan now={now} />

          <div className="metrics">
            <Metric icon={<Timer />} label="Hoje" value={hours(days.get(dayKey(now)) ?? 0)} />
            <Metric icon={<ChartLineUp />} label="Nesta semana" value={hours(weekTotal)}>
              <WeekBars days={days} monday={monday} now={now} />
            </Metric>
            <Metric icon={<Fire weight={streak(days, now) ? 'fill' : 'regular'} />} label="Dias seguidos" value={String(streak(days, now))} hot={streak(days, now) > 0} />
          </div>

          <section className="panel">
            <SectionTitle icon={<Target />}>Metas da semana</SectionTitle>
            {goals.length === 0 && (
              <p className="muted">
                Defina uma meta semanal em <Link to="/areas">Áreas</Link>.
              </p>
            )}
            {goals.map((t) => {
              const done = week.filter((s) => s.topicId === t.id).reduce((sum, s) => sum + duration(s, now), 0);
              return (
                <div key={t.id} className="row goal">
                  <TopicDot id={t.id} />
                  <Progress value={done} max={t.weeklyGoalMinutes * 60_000} color={t.color} />
                  <span className="mono">
                    {hours(done)} / {hours(t.weeklyGoalMinutes * 60_000)}
                  </span>
                </div>
              );
            })}
          </section>

          <section className="panel">
            <SectionTitle icon={<BookOpen />}>Fontes em andamento</SectionTitle>
            {active.length === 0 && (
              <p className="muted">
                Nada em andamento. Veja as <Link to="/fontes">fontes</Link>.
              </p>
            )}
            {active.map((s) => (
              <div key={s.id} className="row source-row">
                <Link to={`/paginas?fonte=${s.id}`}>{s.title}</Link>
                <Progress value={s.current} max={s.total} />
                <span className="mono">
                  {s.current}
                  {s.total ? `/${s.total}` : ''}
                </span>
                <button className="btn small" title={`Mais 1 (${s.unit})`} onClick={() => void bumpSource(s, 1)}>
                  +1
                </button>
                <button className="btn small ghost icon" title="Cronometrar" onClick={() => startTimer({ sourceId: s.id, topicId: s.topicId })}>
                  <Play />
                </button>
              </div>
            ))}
          </section>

          <section className="panel">
            <SectionTitle icon={<HourglassLow />}>Parado há mais de 14 dias</SectionTitle>
            {stale.map((p) => (
              <Link key={p.id} to={`/p/${p.id}`} className="row line">
                <PageMark page={p} />
                <span className="grow">{untitled(p.title)}</span>
                <span className="muted small">{ago(p.updatedAt)}</span>
              </Link>
            ))}
            {stale.length === 0 && <p className="muted">Nada parado.</p>}
          </section>

          <section className="panel">
            <SectionTitle icon={<ClockCounterClockwise />}>Sessões recentes</SectionTitle>
            {sessions.filter((s) => s.endedAt).slice(0, 8).map((s) => (
              <SessionRow key={s.id} session={s} />
            ))}
            {!sessions.some((s) => s.endedAt) && <p className="muted">Use o cronômetro na barra lateral ou registre um estudo feito fora do app.</p>}
          </section>
          <section className="panel wide">
            <SectionTitle icon={<CalendarCheck />}>Último ano</SectionTitle>
            <Heatmap days={days} now={now} />
          </section>
        </div>
      </div>
      {logging && <LogStudy onClose={() => setLogging(false)} />}
    </>
  );
}

const Metric = ({ label, value, icon, hot, children }: { label: string; value: string; icon: React.ReactNode; hot?: boolean; children?: React.ReactNode }) => (
  <div className={`metric ${hot ? 'hot' : ''}`}>
    <span>
      {icon} {label}
    </span>
    <strong>{value}</strong>
    {children}
  </div>
);

function greeting(now: number) {
  const h = new Date(now).getHours();
  return h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
function greetingIcon(now: number) {
  const h = new Date(now).getHours();
  return h >= 6 && h < 12 ? <SunHorizon weight="duotone" /> : h >= 12 && h < 18 ? <Sun weight="duotone" /> : <Moon weight="duotone" />;
}

/** Tempo de cada dia da semana atual, em barras. */
function WeekBars({ days, monday, now }: { days: Map<string, number>; monday: number; now: number }) {
  const list = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    return { key: dayKey(d.getTime()), ms: days.get(dayKey(d.getTime())) ?? 0, future: d.getTime() > now };
  });
  const max = Math.max(30 * 60_000, ...list.map((d) => d.ms));
  return (
    <span className="week-bars" aria-hidden="true">
      {list.map((d, i) => (
        <i key={d.key} title={d.key} className={`${d.key === dayKey(now) ? 'is-today' : ''} ${d.future ? 'future' : ''}`} style={{ height: `${Math.max(8, (d.ms / max) * 100)}%`, animationDelay: `${i * 30}ms` }} />
      ))}
    </span>
  );
}

function SessionRow({ session: s }: { session: Session }) {
  const page = usePages().data?.find((p) => p.id === s.pageId);
  const source = useSources().data?.find((i) => i.id === s.sourceId);
  return (
    <div className="row line session">
      <span className="mono muted">{new Date(s.startedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
      <TopicDot id={s.topicId} />
      <span className="grow">{s.note || (page ? untitled(page.title) : source?.title) || ''}</span>
      <span className="mono">{hours(duration(s, Date.now()))}</span>
      <ConfirmButton className="btn ghost small icon" title="Excluir sessão" onConfirm={() => void mutate(api.del(`/sessions/${s.id}`), 'sessions')}>
        <X />
      </ConfirmButton>
    </div>
  );
}

function Heatmap({ days, now }: { days: Map<string, number>; now: number }) {
  const start = new Date(weekStart(now));
  start.setDate(start.getDate() - 51 * 7);
  const cells = Array.from({ length: 52 * 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
  const level = (ms: number) => (ms === 0 ? 0 : ms < 30 * 60_000 ? 1 : ms < 60 * 60_000 ? 2 : ms < 120 * 60_000 ? 3 : 4);
  return (
    <div className="heatmap-wrap">
      <div className="heatmap">
        {cells.map((d) => {
          const ms = days.get(dayKey(d.getTime())) ?? 0;
          const label = `${d.toLocaleDateString('pt-BR')}: ${ms ? hours(ms) : 'sem estudo'}`;
          return <i key={d.getTime()} className={`heat-${level(ms)} ${d.getTime() > now ? 'future' : ''}`} title={label} />;
        })}
      </div>
      <div className="heat-legend">
        menos {[0, 1, 2, 3, 4].map((n) => <i key={n} className={`heat-${n}`} />)} mais
      </div>
    </div>
  );
}

function LogStudy({ onClose }: { onClose: () => void }) {
  const [topicId, setTopic] = useState<string | null>(null);
  const [sourceId, setSource] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(30);
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() - 30 * 60_000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [note, setNote] = useState('');
  return (
    <FormDialog
      title="Registrar estudo"
      submit="Registrar"
      onClose={onClose}
      onSubmit={async () => {
        const startedAt = new Date(when).getTime();
        await api.post('/sessions', { topicId, sourceId, note, startedAt, endedAt: startedAt + minutes * 60_000 });
        await refresh('sessions');
      }}
    >
      <div className="cols">
        <Field label="Começou em">
          <input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <Field label="Minutos">
          <input type="number" min={1} max={1440} required value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </Field>
      </div>
      <div className="cols">
        <Field label="Área">
          <TopicSelect value={topicId} onChange={setTopic} />
        </Field>
        <Field label="Fonte">
          <SourceSelect value={sourceId} onChange={setSource} />
        </Field>
      </div>
      <Field label="O que você estudou">
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
