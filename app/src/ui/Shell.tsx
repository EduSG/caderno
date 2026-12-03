import { Books, CalendarBlank, CalendarDots, CardsThree, CirclesFour, ClockCounterClockwise, FileText, GearSix, Kanban, List, LockKey, MagnifyingGlass, Play, Plus, Repeat, Stop, Trash } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useBackupStatus, useDueCards, usePages, useSessions, useTasks, useTopics } from '../api/queries';
import { dueState } from '../lib/planner';
import { QuickCapture } from './QuickCapture';
import { startTimer, stopTimer, useNewPage, useNow } from '../lib/actions';
import { clock, untitled } from '../lib/format';
import { PageMark } from './common';
import { Palette } from './Palette';
import { PageTree } from './PageTree';

function Timer() {
  const running = useSessions().data?.find((s) => s.endedAt === null);
  const page = usePages().data?.find((p) => p.id === running?.pageId);
  const task = useTasks().data?.find((t) => t.id === running?.taskId);
  const topic = useTopics().data?.find((t) => t.id === running?.topicId);
  const now = useNow(1000);

  useEffect(() => {
    document.title = running ? `${clock(Date.now() - running.startedAt)} · Caderno` : 'Caderno';
  }, [running, now]);

  if (!running)
    return (
      <button className="timer idle" onClick={() => startTimer()}>
        <Play weight="fill" /> Iniciar cronômetro
      </button>
    );
  return (
    <div className="timer">
      <div>
        <strong>{clock(now - running.startedAt)}</strong>
        <small>{task ? task.title : page ? untitled(page.title) : (topic?.name ?? 'Estudo livre')}</small>
      </div>
      <button title="Parar" onClick={() => stopTimer(running.id)}>
        <Stop weight="fill" />
      </button>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState(false);
  const [capture, setCapture] = useState(false);
  const late = useTasks().data?.filter((t) => dueState(t) === 'atrasada').length ?? 0;
  const [open, setOpen] = useState(false);
  const { data: pages = [] } = usePages();
  const due = useDueCards().data?.length ?? 0;
  const backupFailed = !!useBackupStatus().data?.error;
  const newPage = useNewPage();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        // dentro do Excalidraw o Ctrl+K é "adicionar link"
        if ((e.target as HTMLElement).closest('.excalidraw')) return;
        e.preventDefault();
        setSearch((s) => !s);
      }
      // Ctrl+Alt+C dentro de um wireframe é "copiar estilo"
      if (e.altKey && e.code === 'KeyC' && !((e.ctrlKey || e.metaKey) && (e.target as HTMLElement).closest?.('.wire'))) {
        e.preventDefault();
        setCapture(true);
      }
      if (e.altKey && e.code === 'KeyN') {
        e.preventDefault();
        void newPage();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [newPage]);

  const link = (to: string, icon: ReactNode, label: string, badge?: number) => (
    <NavLink to={to} end={to === '/'}>
      {icon}
      <span>{label}</span>
      {!!badge && <em>{badge}</em>}
    </NavLink>
  );

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <button className="nav-toggle" aria-label="Menu" onClick={() => setOpen((o) => !o)}>
        <List />
      </button>
      <div className="scrim" onClick={() => setOpen(false)} />
      <aside>
        <div className="brand">
          <img src="/icon.svg" alt="" /> Caderno
          <button title="Nova página (Alt+N)" onClick={() => newPage()}>
            <Plus weight="bold" />
          </button>
        </div>
        <button className="search-button" onClick={() => setSearch(true)}>
          <MagnifyingGlass /> Buscar <kbd>Ctrl K</kbd>
        </button>
        <nav>
          {link('/', <CalendarBlank />, 'Hoje')}
          {link('/agenda', <CalendarDots />, 'Agenda')}
          {link('/tarefas', <Kanban />, 'Tarefas', late)}
          {link('/revisar', <Repeat />, 'Revisar', due)}
          {link('/paginas', <FileText />, 'Páginas')}
          {link('/fontes', <Books />, 'Fontes')}
          {link('/areas', <CirclesFour />, 'Áreas')}
          {link('/cartoes', <CardsThree />, 'Cartões')}
          {link('/cofre', <LockKey />, 'Cofre')}
        </nav>
        <div className="recent">
          {pages.length > 0 && (
            <h4>
              <ClockCounterClockwise /> Recentes
            </h4>
          )}
          {pages.slice(0, 5).map((p) => (
            <NavLink key={p.id} to={`/p/${p.id}`}>
              <PageMark page={p} />
              <span>{untitled(p.title)}</span>
            </NavLink>
          ))}
          <PageTree pages={pages} />
        </div>
        <Timer />
        <nav className="footer-nav">
          {link('/lixeira', <Trash />, 'Lixeira')}
          {link('/ajustes', <GearSix />, 'Ajustes', backupFailed ? 1 : 0)}
        </nav>
      </aside>
      <main>
        {/* a chave muda a cada tela e dispara a animação de entrada */}
        <div className="route" key={location.pathname}>
          {children}
        </div>
      </main>
      {search && <Palette onClose={() => setSearch(false)} onCapture={() => setCapture(true)} />}
      {capture && <QuickCapture onClose={() => setCapture(false)} />}
    </div>
  );
}
