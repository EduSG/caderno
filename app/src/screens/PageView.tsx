import { useQuery } from '@tanstack/react-query';
import { ArrowBendUpLeft, ClockCounterClockwise, DotsThree, Sparkle, FilePlus, FileText, Layout, Play, Plus, Stop, Trash } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { queryClient, refresh, usePages, useSessions } from '../api/queries';
import type { Block, Page, PageDraft, PageMeta, Width } from '../api/types';
import { Canvas } from '../editor/Canvas';
import { createPage, startTimer, stopTimer } from '../lib/actions';
import { pageLabel, untitled } from '../lib/format';
import { readingKey, readingPosition, rememberReading } from '../lib/reading';
import { savers } from '../lib/savers';
import { Saver, type SaveState } from '../lib/saver';
import { instantiate, isBlank } from '../lib/templates';
import { materialize, needsMaterialize } from '../lib/materialize';
import { bottom } from '../lib/layout';
import { GenerateDialog } from './Claude';
import { ancestors, possibleParents } from '../lib/tree';
import { DeletePageDialog } from '../ui/DeletePage';
import { IconButton } from '../ui/Icons';
import { Empty, SourceSelect, StatusSelect, TopicSelect } from '../ui/common';
import { toast } from '../ui/toast';
import { CardDialog, HistoryDialog, SaveTemplateDialog, TemplatePicker, type CardDraft } from './PageExtras';

window.addEventListener('beforeunload', (e) => {
  if ([...savers.values()].some((s) => s.unsaved)) e.preventDefault();
});

interface Live {
  version: number;
  unsaved: boolean;
}

export function PageView() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['page', id],
    queryFn: async () => {
      await savers.get(id)?.flush();
      return api.get<Page>(`/pages/${id}`);
    },
    staleTime: 0,
    gcTime: 0,
  });
  const [base, setBase] = useState<Page | null>(null);
  const live = useRef<Live>({ version: 0, unsaved: false });

  // Recarrega o editor só quando o servidor tem algo mais novo e não há nada pendente aqui.
  useEffect(() => {
    const data = query.data;
    if (!data) return;
    setBase((cur) => (!cur || cur.id !== data.id || (data.version > live.current.version && !live.current.unsaved) ? data : cur));
  }, [query.data]);

  if (query.error) return <Empty>{(query.error as Error).message}</Empty>;
  if (!base || base.id !== id) return <Empty>Carregando página…</Empty>;
  return <PageEditor key={`${base.id}:${base.version}`} page={base} backlinks={query.data?.backlinks ?? base.backlinks} live={live} reload={() => query.refetch()} />;
}

const SAVE_LABEL: Record<SaveState, string> = { saved: 'Salvo', dirty: 'Editando', saving: 'Salvando…', offline: 'Sem conexão, tentando de novo', conflict: 'Conflito' };

function PageEditor({ page, backlinks, live, reload }: { page: Page; backlinks: Page['backlinks']; live: MutableRefObject<Live>; reload: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isNew = location.state?.isNew === true;
  const resume = location.state?.resume === true;
  const scroll = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLElement>(null);
  const options = useRef<HTMLDetailsElement>(null);
  const [insertTarget, setInsertTarget] = useState<HTMLDivElement | null>(null);
  const [formatBar, setFormatBar] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = scroll.current!;
    const key = readingKey();
    const top = readingPosition(page.id);
    rememberReading(key, page.id, top, true);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let pending: number | undefined;
    function flush() {
      if (pending !== undefined) rememberReading(key, page.id, pending);
      pending = undefined;
    }
    function track() {
      pending = element.scrollTop;
      clearTimeout(timeout);
      timeout = setTimeout(flush, 180);
    }
    const frame = requestAnimationFrame(() => {
      if (resume) element.scrollTop = top;
      element.addEventListener('scroll', track, { passive: true });
    });
    window.addEventListener('pagehide', flush);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('scroll', track);
      window.removeEventListener('pagehide', flush);
      clearTimeout(timeout);
      flush();
    };
  }, [page.id, location.key, resume]);

  useEffect(() => {
    function dismiss(event: PointerEvent | KeyboardEvent) {
      const menus = toolbar.current?.querySelectorAll<HTMLDetailsElement>('.page-menu[open]') ?? [];
      for (const menu of menus) {
        if (event instanceof KeyboardEvent) {
          if (event.key !== 'Escape' || !menu.contains(document.activeElement)) continue;
          menu.querySelector('summary')?.focus();
        } else if (event.target instanceof Node && menu.contains(event.target)) {
          continue;
        }
        menu.open = false;
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);
  const [draft, setDraft] = useState<PageDraft>(() => {
    const { title, icon, parentId, topicId, sourceId, status, tags, width, blocks } = page;
    // página vazia já começa com um bloco de texto onde escrever
    const initial: Block[] = blocks.length ? blocks : [{ id: crypto.randomUUID(), type: 'text', x: 0, y: 0, w: 24, h: 6, data: {} }];
    return { title, icon, parentId, topicId, sourceId, status, tags, width, blocks: initial };
  });
  const draftRef = useRef(draft);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [card, setCard] = useState<CardDraft | null>(null);
  const [dialog, setDialog] = useState<'history' | 'template' | 'generate' | null>(null);
  const { data: pages = [] } = usePages();
  const trail = ancestors(pages, draft.parentId);
  const children = pages.filter((p) => p.parentId === page.id);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const mounted = useRef(true);

  const [saver] = useState(() => {
    const s: Saver<PageDraft> = new Saver<PageDraft>(
      page.version,
      (d, version) => api.put<{ version: number }>(`/pages/${page.id}`, { ...d, version }).then((r) => r.version),
      (e) => e instanceof ApiError && e.status === 409,
    );
    return s;
  });
  saver.onState = (state) => {
    live.current = { version: saver.currentVersion, unsaved: saver.unsaved && state !== 'saved' };
    if (state === 'saved') {
      void refresh('pages', 'cards');
      if (!mounted.current) savers.delete(page.id);
    }
    if (state === 'conflict' && !mounted.current) {
      // saiu da página e houve conflito: nada se perde, o rascunho vira uma cópia
      const d = draftRef.current;
      saver.discard();
      void createPage({ ...d, title: `${untitled(d.title)} (cópia em conflito)` }).then(() => toast('Houve um conflito. Sua versão foi guardada como cópia.'));
    }
    if (mounted.current) setSaveState(state);
  };

  useEffect(() => {
    mounted.current = true;
    savers.set(page.id, saver);
    live.current = { version: saver.currentVersion, unsaved: false };
    return () => {
      mounted.current = false;
      void saver.flush().then(() => !saver.unsaved && savers.delete(page.id));
    };
  }, []);

  // grava direto no ref: um desenho pode entregar as últimas mudanças já desmontando
  function change(fn: (d: PageDraft) => PageDraft, persist = true) {
    const next = fn(draftRef.current);
    if (next === draftRef.current) return;
    draftRef.current = next;
    if (mounted.current) setDraft(next);
    if (persist || saver.unsaved) {
      live.current.unsaved = true;
      saver.push(next);
    }
  }
  const set = <K extends keyof PageDraft>(k: K, v: PageDraft[K]) => change((d) => ({ ...d, [k]: v }));

  // conteúdo escrito pelo Claude chega em Markdown e esqueleto; aqui vira editável
  useEffect(() => {
    if (!needsMaterialize(draft.blocks)) return;
    // a lista de páginas resolve os [[Título]] do Markdown em links
    void queryClient
      .ensureQueryData({ queryKey: ['pages'], queryFn: () => api.get<PageMeta[]>('/pages') })
      .catch(() => [] as PageMeta[])
      .then((list) => materialize(draftRef.current.blocks, list))
      .then((done) => {
      // id novo no texto: o editor só lê o conteúdo ao ser criado, então precisa remontar
      if (done.size)
        change((d) => ({
          ...d,
          blocks: d.blocks.map((b) => (done.has(b.id) ? { ...b, id: b.type === 'text' ? crypto.randomUUID() : b.id, data: done.get(b.id)! } : b)),
        }));
    });
  }, [draft.blocks]);
  const updateBlocks = (fn: (b: Block[]) => Block[], persist = true) =>
    change((d) => {
      const blocks = fn(d.blocks);
      const same = blocks.length === d.blocks.length && blocks.every((b, i) => b === d.blocks[i]);
      return same ? d : { ...d, blocks };
    }, persist);

  const actions = useRef(null as unknown as Parameters<typeof Canvas>[0]['actions']['current']);
  actions.current = {
    pageId: page.id,
    openPage: (id) => navigate(`/p/${id}`),
    createPage: (title) => createPage({ title, topicId: draftRef.current.topicId, sourceId: draftRef.current.sourceId }),
    makeCard: (front, back, images) => setCard({ front, back, images }),
    formatBar,
  };

  const running = useSessions().data?.find((s) => s.endedAt === null);
  const studying = running?.pageId === page.id;

  async function restore(versionId: string) {
    // o que estiver pendente precisa chegar ao servidor antes
    await saver.flush();
    if (saver.unsaved) throw new Error('Há alterações que ainda não foram salvas. Resolva isso antes de restaurar.');
    await api.post(`/pages/${page.id}/versions/${versionId}/restore`, { version: saver.currentVersion });
    saver.discard();
    live.current = { version: 0, unsaved: false };
    reload();
    void refresh('pages');
    toast('Versão restaurada.');
  }

  function subpage() {
    const d = draftRef.current;
    void createPage({ parentId: page.id, topicId: d.topicId, sourceId: d.sourceId }).then(
      (p) => navigate(`/p/${p.id}`, { state: { isNew: true } }),
      (e: Error) => toast(e.message),
    );
  }

  async function resolve(keepMine: boolean) {
    const server = await api.get<Page>(`/pages/${page.id}`);
    if (keepMine) return saver.overwrite(server.version);
    saver.discard();
    live.current = { version: 0, unsaved: false };
    reload();
  }

  return (
    <>
      <header className="topbar page-bar" ref={toolbar}>
        {trail.length > 0 && (
          <nav className="crumbs" aria-label="Caminho">
            {trail.map((a) => (
              <Link key={a.id} to={`/p/${a.id}`}>
                {pageLabel(a)}
              </Link>
            ))}
          </nav>
        )}
        <span className={`save save-${saveState}`} role="status">{SAVE_LABEL[saveState]}</span>
        <span className="spacer" />
        <details className="page-menu">
          <summary className="btn"><Plus /> Inserir bloco</summary>
          <div className="page-menu-panel menu" ref={setInsertTarget} />
        </details>
        <button className="btn ghost claude-btn" title="Gerar com IA" onClick={() => setDialog('generate')}>
          <Sparkle weight="fill" /> Gerar
        </button>
        <button className={`btn ${studying ? 'primary' : ''}`} onClick={() => (studying ? stopTimer(running!.id) : startTimer({ pageId: page.id, topicId: draft.topicId, sourceId: draft.sourceId }))}>
          {studying ? <Stop weight="fill" /> : <Play weight="fill" />} {studying ? 'Parar' : 'Estudar'}
        </button>
        <details className="page-menu" ref={options}>
          <summary className="btn ghost icon" aria-label="Mais ações da página"><DotsThree weight="bold" /></summary>
          <div className="page-menu-panel menu">
            <label className="field">
              <span>Largura da página</span>
              <select value={draft.width} onChange={(e) => { set('width', e.target.value as Width); options.current!.open = false; }}>
                <option value="narrow">Estreita</option><option value="wide">Larga</option><option value="full">Inteira</option>
              </select>
            </label>
            <button onClick={() => { options.current!.open = false; subpage(); }}><FilePlus /> Nova subpágina</button>
            <button onClick={() => { options.current!.open = false; setDialog('template'); }}><Layout /> Salvar como modelo</button>
            <button onClick={() => { options.current!.open = false; void saver.flush().then(() => setDialog('history')); }}><ClockCounterClockwise /> Histórico de versões</button>
            <button className="danger" onClick={() => { options.current!.open = false; setDeleting({ id: page.id, title: draft.title }); }}><Trash /> Excluir página</button>
          </div>
        </details>
      </header>

      <div className="format-bar-slot" ref={setFormatBar} />

      {saveState === 'conflict' && (
        <div className="banner">
          Esta página foi alterada em outro lugar.
          <button className="btn small" onClick={() => void resolve(false)}>
            Carregar a do servidor
          </button>
          <button className="btn small primary" onClick={() => void resolve(true)}>
            Manter a minha
          </button>
        </div>
      )}

      <div className="scroll" ref={scroll}>
        <div className={`page-head canvas-wrap width-${draft.width}`}>
          <div className="title-row">
            <IconButton value={draft.icon} onChange={(v) => set('icon', v)} />
            <input className="page-title" value={draft.title} placeholder="Sem título" autoFocus={isNew} onChange={(e) => set('title', e.target.value)} />
          </div>
          <details className="page-properties">
            <summary>Propriedades</summary>
            <div className="props">
              <TopicSelect value={draft.topicId} onChange={(v) => set('topicId', v)} />
              <StatusSelect value={draft.status} onChange={(v) => set('status', v)} />
              <SourceSelect value={draft.sourceId} onChange={(v) => set('sourceId', v)} />
              <select title="Dentro de qual página" value={draft.parentId ?? ''} onChange={(e) => set('parentId', e.target.value || null)}>
                <option value="">Na raiz</option>
                {possibleParents(pages, page.id).map((p) => (
                  <option key={p.id} value={p.id}>
                    Dentro de {[...ancestors(pages, p.parentId), p].map(pageLabel).join(' / ')}
                  </option>
                ))}
              </select>
              <TagInput tags={draft.tags} onChange={(v) => set('tags', v)} />
            </div>
          </details>
        </div>

        {isBlank(draft.blocks) && (
          <div className={`canvas-wrap width-${draft.width}`}>
            <TemplatePicker onPick={(t) => change((d) => ({ ...d, width: t.width, blocks: instantiate(t.blocks) }))} />
          </div>
        )}

        <Canvas blocks={draft.blocks} width={draft.width} actions={actions} update={updateBlocks} insertTarget={insertTarget} />

        {children.length > 0 && (
          <section className={`backlinks canvas-wrap width-${draft.width}`}>
            <h3>Subpáginas</h3>
            {children.map((c) => (
              <div key={c.id} className="subpage-row">
                <button onClick={() => navigate(`/p/${c.id}`)}>
                  {c.icon ? <b className="emoji">{c.icon}</b> : <FileText />} {untitled(c.title)}
                </button>
                <button className="subpage-delete" title="Excluir subpágina" onClick={() => setDeleting(c)}>
                  <Trash />
                </button>
              </div>
            ))}
          </section>
        )}

        {backlinks.length > 0 && (
          <section className={`backlinks canvas-wrap width-${draft.width}`}>
            <h3>Citada em</h3>
            {backlinks.map((b) => (
              <button key={b.id} onClick={() => navigate(`/p/${b.id}`)}>
                <ArrowBendUpLeft /> {pageLabel({ title: b.title, icon: pages.find((p) => p.id === b.id)?.icon })}
              </button>
            ))}
          </section>
        )}
      </div>

      {deleting && <DeletePageDialog page={deleting} onClose={() => setDeleting(null)} />}
      {card && <CardDialog pageId={page.id} initial={card} onClose={() => setCard(null)} />}
      {dialog === 'generate' && (
        <GenerateDialog
          title={draft.title}
          blocks={draft.blocks}
          startY={bottom(isBlank(draft.blocks) ? [] : draft.blocks)}
          onClose={() => setDialog(null)}
          onDone={(title, blocks) => {
            // página em branco: o documento substitui o bloco vazio inicial
            change((d) => ({ ...d, title: d.title.trim() ? d.title : title, blocks: isBlank(d.blocks) ? blocks : [...d.blocks, ...blocks] }));
            toast('Documento inserido. Desenhos aparecem em instantes.');
          }}
        />
      )}
      {dialog === 'history' && <HistoryDialog pageId={page.id} onClose={() => setDialog(null)} onRestore={restore} />}
      {dialog === 'template' && <SaveTemplateDialog suggestion={draft.title} blocks={draft.blocks} width={draft.width} onClose={() => setDialog(null)} />}
    </>
  );
}

function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState('');
  function add() {
    const tag = text.trim().replace(/^#/, '').toLowerCase();
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
    setText('');
  }
  return (
    <div className="tags">
      {tags.map((t) => (
        <button key={t} className="tag" title="Remover" onClick={() => onChange(tags.filter((i) => i !== t))}>
          #{t}
        </button>
      ))}
      <input
        value={text}
        placeholder="+ tag"
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          }
          if (e.key === 'Backspace' && !text) onChange(tags.slice(0, -1));
        }}
      />
    </div>
  );
}
