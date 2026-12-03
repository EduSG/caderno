// Como os requisitos aparecem: a lista ao lado do palco e a visão de documento (modo Requisitos).
import { ArrowRight, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { CASE_KINDS, DEVICES, itemName, REQ_KINDS, type Item, screenHeight, type Device, type NumberedReq, type ReqKind, type Screen, type Wire } from './types';
import { itemLook, paperTone, WireItem } from './WireItem';

const KINDS = Object.keys(REQ_KINDS) as ReqKind[];

/** as decisões do componente, uma por linha, com a cor do tipo */
function Cases({ item, names }: { item: Item; names: Map<string, string> }) {
  if (!item.cases?.length) return null;
  return (
    <ul className="wire-case-list">
      {item.cases.map((c, n) => (
        <li key={n} className={`c-${c.kind}`}>
          <span className="wire-case-mark">{CASE_KINDS[c.kind].mark}</span>
          <span>
            <b>{c.if || '(sem condição)'}</b>
            {c.then && <>: {c.then}</>}
            {c.to && <em> → {names.get(c.to)}</em>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** contadores RF / RN / RNF; clicar filtra pelo tipo */
function Counts({ reqs, filter, onFilter }: { reqs: NumberedReq[]; filter: ReqKind | null; onFilter: (k: ReqKind | null) => void }) {
  return (
    <div className="wire-counts" role="group" aria-label="Filtrar por tipo">
      {KINDS.map((k) => {
        const n = reqs.filter((r) => r.req.kind === k).length;
        return (
          <button
            key={k}
            type="button"
            className={`r-${k} ${filter === k ? 'on' : ''} ${filter && filter !== k ? 'off' : ''}`}
            disabled={!n}
            title={`${REQ_KINDS[k].label}: ${n}${filter === k ? ' (clique para mostrar todos)' : ''}`}
            onClick={() => onFilter(filter === k ? null : k)}
          >
            <b>{REQ_KINDS[k].prefix}</b> {n}
          </button>
        );
      })}
    </div>
  );
}

function Card(props: { r: NumberedReq; names: Map<string, string>; hot: boolean; onHot: (id: string) => void; onJump: () => void }) {
  const { r } = props;
  return (
    <li>
      <button
        type="button"
        className={`wire-card r-${r.req.kind} ${props.hot ? 'hot' : ''}`}
        onClick={props.onJump}
        onPointerEnter={() => props.onHot(r.item.id)}
        onPointerLeave={() => props.onHot('')}
      >
        <span className="wire-card-top">
          <span className={`wire-code r-${r.req.kind}`}>{r.code}</span>
          <small>{itemName(r.item)}</small>
        </span>
        <span className="wire-card-text">{r.req.text}</span>
        <Cases item={r.item} names={props.names} />
        {r.item.to && (
          <small className="wire-goes">
            <ArrowRight /> leva a {props.names.get(r.item.to)}
          </small>
        )}
      </button>
    </li>
  );
}

/** a lista ao lado do palco: a tela aberta em cima, as outras recolhidas */
export function ReqList(props: { wire: Wire; reqs: NumberedReq[]; screen: Screen; hot: string; onHot: (id: string) => void; onJump: (screen: string, item: string) => void; onScreen: (id: string) => void }) {
  const { wire, reqs, screen } = props;
  const [filter, setFilter] = useState<ReqKind | null>(null);
  const [open, setOpen] = useState<string[]>([]);
  const names = new Map(wire.screens.map((s) => [s.id, s.name]));
  if (!reqs.length)
    return (
      <div className="wire-reqs no-reqs">
        <b className="wire-reqs-title">Requisitos</b>
        <p className="muted small">Nenhum requisito ainda. Em Editar, selecione um componente e escreva o que o sistema deve fazer nele: ele ganha um número (RF01, RN01…) e aparece aqui.</p>
      </div>
    );
  const shown = filter ? reqs.filter((r) => r.req.kind === filter) : reqs;
  const order = [screen, ...wire.screens.filter((s) => s.id !== screen.id)];
  return (
    <div className="wire-reqs">
      <div className="wire-reqs-head">
        <b className="wire-reqs-title">Requisitos</b>
        <Counts reqs={reqs} filter={filter} onFilter={setFilter} />
      </div>
      {order.map((s) => {
        const mine = shown.filter((r) => r.screen.id === s.id);
        const current = s.id === screen.id;
        if (!mine.length && !(current && s.note)) return null;
        const expanded = current || open.includes(s.id);
        return (
          <section key={s.id} className={current ? 'current' : ''}>
            <button
              type="button"
              className="wire-sec-head"
              onClick={() => (current ? undefined : setOpen((o) => (o.includes(s.id) ? o.filter((x) => x !== s.id) : [...o, s.id])))}
              onDoubleClick={() => props.onScreen(s.id)}
              title={current ? undefined : 'Clique abre a lista; duplo clique abre a tela'}
            >
              {!current && <CaretRight className={expanded ? 'open' : ''} />}
              <span>{s.name}</span>
              <span className="wire-sec-n">{mine.length}</span>
            </button>
            {expanded && (
              <>
                {current && s.note && <p className="wire-note">{s.note}</p>}
                <ul>
                  {mine.map((r) => (
                    <Card key={r.code} r={r} names={names} hot={current && props.hot === r.item.id} onHot={current ? props.onHot : () => {}} onJump={() => props.onJump(s.id, r.item.id)} />
                  ))}
                </ul>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** a tela em miniatura, sem interação, com os marcadores dos requisitos; "hot" é "tela/componente" (ids só são únicos dentro da tela) */
function Preview({ screen, device, codes, hot, onHot }: { screen: Screen; device: Device; codes: Map<string, NumberedReq>; hot: string; onHot: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const dev = DEVICES[device];
  const h = screenHeight(screen, device);
  const scale = w ? Math.min(1, (w - 24) / dev.w, 520 / h) : 0; // 24: o espaçamento da caixa
  return (
    <div ref={box} className="wire-preview">
      {scale > 0 && (
        <div className="wire-paper-wrap" style={{ width: dev.w * scale, height: h * scale }}>
          <div className={`wire-paper device-${device} ${paperTone(screen.bg)}`} style={{ width: dev.w, height: h, transform: `scale(${scale})`, background: screen.bg }}>
            {screen.items.map((i) => {
              const r = codes.get(i.id);
              const look = itemLook(i);
              return (
                <div key={i.id} className={`wire-item k-${i.kind} ${look.cls} ${hot === `${screen.id}/${i.id}` ? 'hot' : ''} ${r ? 'has-req' : ''}`} style={{ ...look.vars, left: i.x, top: i.y, width: i.w, height: i.h }} onPointerEnter={() => r && onHot(`${screen.id}/${i.id}`)} onPointerLeave={() => onHot('')}>
                  <WireItem item={i} />
                  {r && (
                    <span
                      className={`wire-pin r-${r.req.kind}`}
                      style={{ left: Math.min(i.w, dev.w - i.x - 28 / scale), top: Math.max(0, 12 / scale - i.y), transform: `translate(-50%, -50%) scale(${1 / scale})` }}
                    >
                      {r.code}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** modo Requisitos: o documento de especificação, tela por tela */
export function ReqDoc({ wire, reqs, onOpen }: { wire: Wire; reqs: NumberedReq[]; onOpen: (screen: string, item?: string) => void }) {
  const [filter, setFilter] = useState<ReqKind | null>(null);
  const [hot, setHot] = useState('');
  const names = new Map(wire.screens.map((s) => [s.id, s.name]));
  const shown = filter ? reqs.filter((r) => r.req.kind === filter) : reqs;
  return (
    <div className="wire-doc">
      <div className="wire-doc-head">
        <span className="muted small">
          {reqs.length} {reqs.length === 1 ? 'requisito' : 'requisitos'} em {wire.screens.length} {wire.screens.length === 1 ? 'tela' : 'telas'}. Passe o mouse para achar o componente; clique para abrir a tela.
        </span>
        <span className="spacer" />
        <Counts reqs={reqs} filter={filter} onFilter={setFilter} />
      </div>
      {wire.screens.map((s, n) => {
        const mine = shown.filter((r) => r.screen.id === s.id);
        const codes = new Map(mine.map((r) => [r.item.id, r]));
        const links = s.items.filter((i) => i.to && !i.req && !i.cases?.length);
        const decisions = s.items.filter((i) => i.cases?.length && !i.req);
        if (filter && !mine.length) return null;
        return (
          <section key={s.id} className="wire-doc-screen">
            <h3>
              <span className="wire-doc-n">{n + 1}</span>
              <button type="button" onClick={() => onOpen(s.id)} title="Abrir a tela">
                {s.name}
              </button>
            </h3>
            {s.note && <p className="wire-note">{s.note}</p>}
            <div className="wire-doc-body">
              <Preview screen={s} device={wire.device} codes={codes} hot={hot} onHot={setHot} />
              <div className="wire-doc-list">
                {mine.length ? (
                  <table className="wire-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Componente</th>
                        <th>Descrição</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mine.map((r) => (
                        <tr key={r.code} className={hot === `${s.id}/${r.item.id}` ? 'hot' : ''} onPointerEnter={() => setHot(`${s.id}/${r.item.id}`)} onPointerLeave={() => setHot('')} onClick={() => onOpen(s.id, r.item.id)}>
                          <td>
                            <span className={`wire-code r-${r.req.kind}`} title={REQ_KINDS[r.req.kind].label}>
                              {r.code}
                            </span>
                          </td>
                          <td className="muted">{itemName(r.item)}</td>
                          <td>
                            <div className="wire-td-desc">
                              <span className="wire-card-text">{r.req.text}</span>
                              <Cases item={r.item} names={names} />
                              {r.item.to && (
                                <small className="wire-goes">
                                  <ArrowRight /> leva a {names.get(r.item.to)}
                                </small>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="muted small">Nenhum requisito nesta tela.</p>
                )}
                {!filter && decisions.length > 0 && (
                  <div className="wire-doc-decisions">
                    {decisions.map((i) => (
                      <div key={i.id}>
                        <small className="muted">{itemName(i)}</small>
                        <Cases item={i} names={names} />
                      </div>
                    ))}
                  </div>
                )}
                {!filter && links.length > 0 && (
                  <p className="wire-doc-links muted small">
                    Navegação:{' '}
                    {links.map((i, k) => (
                      <span key={i.id}>
                        {k > 0 && ' · '}
                        {itemName(i)} → {names.get(i.to!)}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
