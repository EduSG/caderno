// Wireframes para levantar requisitos (bloco "wire" na página).
// Como nas animações, é só dados: telas com componentes posicionados em pixels do
// aparelho, e cada componente pode carregar um requisito numerado e um link para
// outra tela (o modo "Navegar" segue os links, como um protótipo).
// O servidor confere o mesmo formato em server/wireframe.go.

export type Device = 'desktop' | 'tablet' | 'mobile';
export const DEVICES: Record<Device, { w: number; h: number; label: string }> = {
  desktop: { w: 1280, h: 800, label: 'Computador' },
  tablet: { w: 820, h: 1100, label: 'Tablet' },
  mobile: { w: 390, h: 780, label: 'Celular' },
};

export type ReqKind = 'func' | 'rule' | 'nfr';
export const REQ_KINDS: Record<ReqKind, { prefix: string; label: string }> = {
  func: { prefix: 'RF', label: 'Funcional' },
  rule: { prefix: 'RN', label: 'Regra de negócio' },
  nfr: { prefix: 'RNF', label: 'Não funcional' },
};

export interface Req {
  kind: ReqKind;
  text: string;
}

export const ITEM_KINDS = [
  'navbar',
  'sidebar',
  'tabbar',
  'heading',
  'text',
  'button',
  'link',
  'input',
  'textarea',
  'select',
  'checkbox',
  'radio',
  'toggle',
  'search',
  'tabs',
  'card',
  'list',
  'table',
  'image',
  'avatar',
  'chart',
  'alert',
  'badge',
  'modal',
  'box',
  'divider',
  'rect',
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** o que pode acontecer quando a pessoa usa o componente: sucesso, erro ou caminho alternativo */
export type CaseKind = 'ok' | 'error' | 'alt';
export const CASE_KINDS: Record<CaseKind, { mark: string; label: string }> = {
  ok: { mark: '✓', label: 'Deu certo' },
  error: { mark: '✗', label: 'Erro' },
  alt: { mark: '↪', label: 'Alternativa' },
};

export interface Case {
  kind: CaseKind;
  /** a condição: "senha errada", "sem internet", "credenciais válidas" */
  if: string;
  /** o que o sistema faz: "mostra 'E-mail ou senha inválidos'" */
  then?: string;
  /** id da tela para onde vai; sem "to", continua na mesma */
  to?: string;
}

/** aparência própria do componente, como no Figma; o que não vier segue o tema */
export interface ItemStyle {
  fill?: string;
  ink?: string;
  stroke?: string;
  strokeWidth?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  radius?: number;
  shadow?: 'sm' | 'md' | 'lg';
  opacity?: number;
  fontSize?: number;
  bold?: boolean;
}
export const DASHES = ['solid', 'dashed', 'dotted'] as const;
export const SHADOWS = ['sm', 'md', 'lg'] as const;
/** #rgb, #rrggbb, #rrggbbaa ou transparent */
export const isColor = (v: unknown): v is string => typeof v === 'string' && (v === 'transparent' || /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v));

/** confere o estilo e devolve só o que vale; erros dizem o campo */
export function parseStyle(raw: unknown, at: string): ItemStyle | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at}: "style" precisa ser um objeto.`);
  const r = raw as Record<string, unknown>;
  const out: ItemStyle = {};
  for (const k of ['fill', 'ink', 'stroke'] as const) {
    if (r[k] === undefined || r[k] === null || r[k] === '') continue;
    if (!isColor(r[k])) throw new Error(`${at}: style.${k} "${String(r[k])}" não é uma cor: use #rrggbb ou transparent.`);
    out[k] = (r[k] as string).toLowerCase();
  }
  const n = (k: 'strokeWidth' | 'radius' | 'opacity' | 'fontSize', min: number, max: number) => {
    const v = r[k];
    if (v === undefined || v === null) return;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${at}: style.${k} precisa ser um número.`);
    out[k] = Math.min(max, Math.max(min, k === 'opacity' ? Math.round(v * 100) / 100 : Math.round(v)));
  };
  n('strokeWidth', 0, 16);
  n('radius', 0, 400);
  n('opacity', 0.05, 1);
  n('fontSize', 8, 96);
  if (r.dash !== undefined && r.dash !== null) {
    if (!DASHES.includes(r.dash as never)) throw new Error(`${at}: style.dash "${String(r.dash)}" não existe: use solid, dashed ou dotted.`);
    out.dash = r.dash as ItemStyle['dash'];
  }
  if (r.shadow !== undefined && r.shadow !== null && r.shadow !== 'none') {
    if (!SHADOWS.includes(r.shadow as never)) throw new Error(`${at}: style.shadow "${String(r.shadow)}" não existe: use sm, md ou lg.`);
    out.shadow = r.shadow as ItemStyle['shadow'];
  }
  if (r.bold === true) out.bold = true;
  if (out.opacity === 1) delete out.opacity;
  return Object.keys(out).length ? out : undefined;
}

export interface Item {
  id: string;
  kind: ItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** o que aparece no componente; listas (menu, abas, colunas, opções) separadas por vírgula */
  text?: string;
  /** button: primary | secondary | danger; alert: info | success | warning | error; rect: outline | filled | dashed */
  variant?: string;
  req?: Req;
  /** id da tela para onde o componente leva */
  to?: string;
  /** decisões: os caminhos possíveis ao usar o componente (substituem o "to" na navegação) */
  cases?: Case[];
  style?: ItemStyle;
}

export interface Screen {
  id: string;
  name: string;
  /** para que serve a tela; sai no topo dos requisitos dela */
  note?: string;
  /** cor de fundo da tela */
  bg?: string;
  items: Item[];
}

export interface Wire {
  title?: string;
  device: Device;
  screens: Screen[];
  /** diagrama de fluxo em Mermaid escrito à mão; sem ele, o fluxo sai das telas (toMermaid) */
  flow?: string;
}

/** tamanho inicial, texto de exemplo e como pedir o texto no painel */
export const KIND_INFO: Record<ItemKind, { label: string; w: number | 'full'; h: number; text?: string; hint?: string; variants?: string[] }> = {
  navbar: { label: 'Barra do topo', w: 'full', h: 56, text: 'Marca, Início, Produtos, Contato', hint: 'marca, depois os itens do menu' },
  sidebar: { label: 'Menu lateral', w: 220, h: 480, text: 'Painel, Pedidos, Clientes, Ajustes', hint: 'itens do menu; o primeiro fica ativo' },
  tabbar: { label: 'Barra de abas (celular)', w: 'full', h: 60, text: 'Início, Buscar, Perfil', hint: 'itens; o primeiro fica ativo' },
  heading: { label: 'Título', w: 420, h: 40, text: 'Título da tela' },
  text: { label: 'Parágrafo', w: 420, h: 64, hint: 'deixe vazio para linhas de exemplo' },
  button: { label: 'Botão', w: 140, h: 40, text: 'Salvar', variants: ['primary', 'secondary', 'danger'] },
  link: { label: 'Link', w: 140, h: 24, text: 'Esqueci a senha' },
  input: { label: 'Campo', w: 320, h: 64, text: 'E-mail', hint: 'rótulo do campo' },
  textarea: { label: 'Texto longo', w: 320, h: 120, text: 'Observações', hint: 'rótulo do campo' },
  select: { label: 'Seleção', w: 240, h: 64, text: 'Estado', hint: 'rótulo do campo' },
  checkbox: { label: 'Caixa de marcar', w: 220, h: 24, text: 'Lembrar de mim' },
  radio: { label: 'Opções', w: 220, h: 72, text: 'Pix, Cartão, Boleto', hint: 'opções; a primeira fica marcada' },
  toggle: { label: 'Interruptor', w: 220, h: 28, text: 'Receber avisos' },
  search: { label: 'Busca', w: 320, h: 40, text: 'Buscar…' },
  tabs: { label: 'Abas', w: 420, h: 40, text: 'Geral, Segurança, Avisos', hint: 'abas; a primeira fica ativa' },
  card: { label: 'Cartão', w: 280, h: 160, text: 'Título do cartão' },
  list: { label: 'Lista', w: 360, h: 200, text: 'Item 1, Item 2, Item 3', hint: 'itens da lista' },
  table: { label: 'Tabela', w: 640, h: 220, text: 'Nome, E-mail, Status', hint: 'colunas' },
  image: { label: 'Imagem', w: 240, h: 160, text: '', hint: 'legenda (opcional)' },
  avatar: { label: 'Avatar', w: 48, h: 48 },
  chart: { label: 'Gráfico', w: 400, h: 220, text: 'Vendas por mês' },
  alert: { label: 'Aviso', w: 420, h: 48, text: 'Dados salvos.', variants: ['info', 'success', 'warning', 'error'] },
  badge: { label: 'Etiqueta', w: 80, h: 24, text: 'Novo' },
  modal: { label: 'Janela (modal)', w: 420, h: 240, text: 'Confirmar exclusão?', hint: 'título da janela' },
  box: { label: 'Área', w: 400, h: 200, text: 'Seção', hint: 'nome da área (opcional)' },
  divider: { label: 'Divisória', w: 400, h: 8 },
  rect: { label: 'Retângulo', w: 160, h: 104, hint: 'texto no meio (opcional)', variants: ['outline', 'filled', 'dashed'] },
};

/** itens de uma lista no texto: "a, b, c" ou uma por linha */
export const splitList = (s: string | undefined) =>
  (s ?? '')
    .split(/[\n,]/)
    .map((t) => t.trim())
    .filter(Boolean);

const GAP = 24;
const MARGIN = 24;
export const SNAP = 8;
export const snap = (v: number) => Math.round(v / SNAP) * SNAP;

export function defaultSize(kind: ItemKind, device: Device) {
  const dev = DEVICES[device];
  const info = KIND_INFO[kind];
  const full = kind === 'navbar' || kind === 'tabbar';
  const w = info.w === 'full' ? dev.w : Math.min(info.w, dev.w - 2 * MARGIN);
  return { w: full ? dev.w : w, h: kind === 'sidebar' ? Math.min(info.h, dev.h - 56) : info.h };
}

/** altura útil da tela: a do aparelho ou até o último componente, o que for maior */
export function screenHeight(s: Screen, device: Device) {
  const bottom = Math.max(0, ...s.items.map((i) => i.y + i.h));
  return bottom <= DEVICES[device].h ? DEVICES[device].h : bottom + GAP;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/**
 * Confere e completa um wireframe vindo do banco, do JSON ou do Claude.
 * Componentes sem posição empilham um embaixo do outro; os que repetem o mesmo
 * "row" ficam lado a lado. Ids que faltam saem da ordem; "to" aceita o id ou o
 * nome da tela. Campos desconhecidos são descartados.
 */
export function parseWire(raw: unknown): Wire {
  if (!raw || typeof raw !== 'object') throw new Error('O wireframe precisa ser um objeto.');
  const r = raw as Record<string, unknown>;
  const device: Device = r.device === undefined ? 'desktop' : (r.device as Device);
  if (!(device in DEVICES)) throw new Error(`device "${String(r.device)}" não existe: use desktop, tablet ou mobile.`);
  if (!Array.isArray(r.screens) || r.screens.length === 0) throw new Error('O wireframe precisa de pelo menos uma tela em "screens".');
  if (r.screens.length > 40) throw new Error('No máximo 40 telas.');
  const dev = DEVICES[device];

  const screens: (Screen & { links: Map<Item, string>; caseLinks: [Case, string][] })[] = r.screens.map((rs: any, si: number) => {
    const where = `Tela ${si + 1}`;
    if (!rs || typeof rs !== 'object') throw new Error(`${where}: precisa ser um objeto.`);
    if (!Array.isArray(rs.items)) throw new Error(`${where}: falta a lista "items".`);
    if (rs.items.length > 300) throw new Error(`${where}: no máximo 300 componentes.`);
    const links = new Map<Item, string>();
    const caseLinks: [Case, string][] = [];
    const ids = new Set<string>();
    // posicionamento automático: uma coluna de conteúdo que desce; "row" igual ao
    // anterior põe ao lado; barra do topo e de abas ocupam a largura toda
    let top = 0; // abaixo da barra do topo
    let left = MARGIN; // à direita do menu lateral
    let cursorY = MARGIN;
    let rowKey: unknown = undefined;
    let rowX = 0;
    let rowY = 0;
    const items: Item[] = rs.items.map((ri: any, ii: number) => {
      const at = `${where}, componente ${ii + 1}`;
      if (!ri || typeof ri !== 'object') throw new Error(`${at}: precisa ser um objeto.`);
      const kind = ri.kind as ItemKind;
      if (!ITEM_KINDS.includes(kind)) throw new Error(`${at}: kind "${String(ri.kind)}" não existe.`);
      const size = defaultSize(kind, device);
      const auto = num(ri.x) === undefined || num(ri.y) === undefined;
      let w = num(ri.w) ?? size.w;
      let h = num(ri.h) ?? size.h;
      let x = num(ri.x);
      let y = num(ri.y);
      if (auto) {
        if (kind === 'navbar') {
          x ??= 0;
          y ??= top;
          top = y + h;
          cursorY = Math.max(cursorY, top + GAP);
          rowKey = undefined;
        } else if (kind === 'sidebar') {
          x ??= 0;
          y ??= top;
          if (num(ri.h) === undefined) h = Math.max(h, dev.h - y);
          left = x + w + MARGIN;
          cursorY = y + MARGIN;
          rowKey = undefined;
        } else if (kind === 'tabbar') {
          x ??= 0;
          y ??= dev.h - h;
        } else {
          const room = dev.w - left - MARGIN;
          if (num(ri.w) === undefined) w = Math.min(w, room);
          if (ri.row !== undefined && ri.row === rowKey) {
            x ??= rowX;
            y ??= rowY;
          } else {
            x ??= left;
            y ??= cursorY;
            rowKey = ri.row;
            rowY = y;
          }
          rowX = x + w + 16;
          cursorY = Math.max(cursorY, y + h + GAP);
        }
      }
      else if (kind !== 'tabbar' && kind !== 'sidebar' && kind !== 'modal') {
        // posição dada à mão: o que vier depois sem posição continua embaixo dele
        cursorY = Math.max(cursorY, y! + h + GAP);
        rowKey = undefined;
      }
      w = Math.max(8, Math.min(w, dev.w * 2));
      h = Math.max(8, Math.min(h, 5000));
      let id = str(ri.id, 80) || `i${ii + 1}`;
      while (ids.has(id)) id += '_';
      ids.add(id);
      const item: Item = { id, kind, x: Math.round(x!), y: Math.round(y!), w: Math.round(w), h: Math.round(h) };
      const text = str(ri.text);
      if (text !== undefined) item.text = text;
      const variant = str(ri.variant, 20);
      if (variant) {
        const ok = KIND_INFO[kind].variants;
        if (!ok?.includes(variant)) throw new Error(`${at}: variant "${variant}" não existe${ok ? ` (use ${ok.join(', ')})` : ''}.`);
        item.variant = variant;
      }
      if (ri.req !== undefined && ri.req !== null) {
        const req = typeof ri.req === 'string' ? { kind: 'func', text: ri.req } : ri.req;
        const rk = (req.kind ?? 'func') as ReqKind;
        if (!(rk in REQ_KINDS)) throw new Error(`${at}: req.kind "${String(req.kind)}" não existe: use func, rule ou nfr.`);
        const rt = str(req.text, 4000)?.trim();
        if (rt) item.req = { kind: rk, text: rt };
      }
      const style = parseStyle(ri.style, at);
      if (style) item.style = style;
      const to = str(ri.to, 120);
      if (to) links.set(item, to);
      if (ri.cases !== undefined && ri.cases !== null) {
        if (!Array.isArray(ri.cases)) throw new Error(`${at}: "cases" precisa ser uma lista.`);
        if (ri.cases.length > 12) throw new Error(`${at}: no máximo 12 decisões por componente.`);
        const cases: Case[] = ri.cases.map((rc: any, ci: number) => {
          const kind = (rc?.kind ?? 'alt') as CaseKind;
          if (!(kind in CASE_KINDS)) throw new Error(`${at}, decisão ${ci + 1}: kind "${String(rc?.kind)}" não existe: use ok, error ou alt.`);
          const c: Case = { kind, if: (str(rc?.if, 300) ?? '').trim() };
          const then = str(rc?.then, 1000)?.trim();
          if (then) c.then = then;
          const cto = str(rc?.to, 120);
          if (cto) caseLinks.push([c, cto]);
          return c;
        });
        if (cases.length) item.cases = cases;
      }
      return item;
    });
    // componentes "colados" à barra de baixo ficariam escondidos por ela
    const tab = items.find((i) => i.kind === 'tabbar');
    if (tab) {
      const bottom = Math.max(...items.filter((i) => i !== tab).map((i) => i.y + i.h), 0);
      if (bottom + GAP > tab.y && rs.items.find((ri: any) => ri.kind === 'tabbar' && num(ri.y) === undefined)) tab.y = bottom + GAP;
    }
    const screen: Screen & { links: Map<Item, string>; caseLinks: [Case, string][] } = { id: str(rs.id, 80) || `s${si + 1}`, name: str(rs.name, 120)?.trim() || `Tela ${si + 1}`, items, links, caseLinks };
    const note = str(rs.note, 4000)?.trim();
    if (note) screen.note = note;
    if (rs.bg !== undefined && rs.bg !== null && rs.bg !== '') {
      if (!isColor(rs.bg)) throw new Error(`Tela "${screen.name}": bg "${String(rs.bg)}" não é uma cor: use #rrggbb.`);
      screen.bg = rs.bg.toLowerCase();
    }
    return screen;
  });

  const seen = new Set<string>();
  for (const s of screens) {
    while (seen.has(s.id)) s.id += '_';
    seen.add(s.id);
  }
  const byRef = new Map<string, string>();
  for (const s of screens) byRef.set(s.name.toLowerCase(), s.id);
  for (const s of screens) byRef.set(s.id.toLowerCase(), s.id);
  const out: Wire = { device, screens: [] };
  const title = str(r.title, 200)?.trim();
  if (title) out.title = title;
  for (const { links, caseLinks, ...s } of screens) {
    for (const [item, ref] of links) {
      const target = byRef.get(ref.toLowerCase());
      if (!target) throw new Error(`Tela "${s.name}": o link "${ref}" não aponta para nenhuma tela.`);
      item.to = target;
    }
    for (const [c, ref] of caseLinks) {
      const target = byRef.get(ref.toLowerCase());
      if (!target) throw new Error(`Tela "${s.name}": a decisão "${c.if}" vai para "${ref}", que não é nenhuma tela.`);
      c.to = target;
    }
    out.screens.push(s);
  }
  const flow = str(r.flow, 20000)?.trim();
  if (flow) out.flow = flow;
  return out;
}

export interface NumberedReq {
  code: string;
  req: Req;
  item: Item;
  screen: Screen;
}

/** numera os requisitos na ordem de leitura: tela por tela, de cima para baixo */
export function numberReqs(w: Wire): NumberedReq[] {
  const count: Record<ReqKind, number> = { func: 0, rule: 0, nfr: 0 };
  const out: NumberedReq[] = [];
  for (const screen of w.screens) {
    const ordered = [...screen.items].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const item of ordered) {
      if (!item.req) continue;
      const n = ++count[item.req.kind];
      out.push({ code: `${REQ_KINDS[item.req.kind].prefix}${String(n).padStart(2, '0')}`, req: item.req, item, screen });
    }
  }
  return out;
}

/** como o componente se chama na lista de requisitos: Botão "Entrar" */
export function itemName(i: Item) {
  const first = KIND_INFO[i.kind].hint?.startsWith('itens') || i.kind === 'tabs' || i.kind === 'table' || i.kind === 'radio' ? '' : (i.text ?? '').split('\n')[0]!.trim();
  return first ? `${KIND_INFO[i.kind].label} "${first.length > 40 ? first.slice(0, 39) + '…' : first}"` : KIND_INFO[i.kind].label;
}

/** "✗ senha errada: mostra 'Senha inválida' → Login" */
export function caseText(c: Case, names: Map<string, string>) {
  return `${CASE_KINDS[c.kind].mark} ${c.if || '(sem condição)'}${c.then ? `: ${c.then}` : ''}${c.to ? ` → ${names.get(c.to) ?? c.to}` : ''}`;
}

/** texto curto que o componente mostra, para rótulos do fluxo */
const shortName = (i: Item) => {
  const t = (i.text ?? '').split(/[\n,]/)[0]!.trim();
  return t && !KIND_INFO[i.kind].hint?.startsWith('itens') ? t : KIND_INFO[i.kind].label;
};
const mq = (s: string) => `"${s.replace(/"/g, '#quot;').replace(/\n/g, ' ').slice(0, 120)}"`;

/**
 * Fluxo em Mermaid gerado das telas: cada tela é um nó, links viram setas, e
 * componentes com decisões viram um losango com um ramo por caso (erros em
 * vermelho e pontilhados de volta à tela quando não saem dela).
 * Os nós das telas se chamam S0, S1… na ordem; o app usa isso para o clique.
 */
export function toMermaid(w: Wire): string {
  const idx = new Map(w.screens.map((s, n) => [s.id, `S${n}`]));
  const lines = ['flowchart LR'];
  for (const s of w.screens) lines.push(`  ${idx.get(s.id)}[${mq(s.name)}]:::screen`);
  let d = 0;
  for (const s of w.screens) {
    const from = idx.get(s.id)!;
    for (const i of [...s.items].sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (i.cases?.length) {
        const dec = `D${d++}`;
        lines.push(`  ${from} --> ${dec}{${mq(shortName(i))}}:::decision`);
        i.cases.forEach((c, n) => {
          const label = mq(`${CASE_KINDS[c.kind].mark} ${c.if || '…'}`);
          const back = c.to ? idx.get(c.to)! : from;
          const arrow = c.kind === 'error' ? '-.->' : '-->';
          if (c.then) {
            const msg = `${dec}M${n}`;
            lines.push(`  ${dec} ${arrow}|${label}| ${msg}(${mq(c.then)}):::${c.kind}`);
            lines.push(`  ${msg} ${c.to ? '-->' : '-.->'} ${back}`);
          } else lines.push(`  ${dec} ${arrow}|${label}| ${back}`);
        });
      } else if (i.to) lines.push(`  ${from} -->|${mq(shortName(i))}| ${idx.get(i.to)}`);
    }
  }
  lines.push(
    '  classDef screen stroke-width:2px',
    '  classDef decision stroke-dasharray:0',
    '  classDef error fill:#e0786d22,stroke:#e0786d,color:#e0786d',
    '  classDef ok fill:#7fae9222,stroke:#7fae92,color:#7fae92',
    '  classDef alt fill:#7f9fc422,stroke:#7f9fc4,color:#7f9fc4',
  );
  return lines.join('\n');
}

/** os requisitos em Markdown, para copiar para um documento ou issue */
export function reqsMarkdown(w: Wire): string {
  const reqs = numberReqs(w);
  const names = new Map(w.screens.map((s) => [s.id, s.name]));
  const lines: string[] = [`## Requisitos${w.title ? `: ${w.title}` : ''}`];
  for (const s of w.screens) {
    const mine = reqs.filter((r) => r.screen === s);
    const flows = s.items.filter((i) => (i.to || i.cases?.length) && !i.req);
    if (!mine.length && !s.note && !flows.length) continue;
    lines.push('', `### ${s.name}`);
    if (s.note) lines.push('', s.note);
    if (mine.length || flows.length) lines.push('');
    const cases = (i: Item) => (i.cases ?? []).map((c) => `  - ${caseText(c, names)}`);
    for (const r of mine) lines.push(`- **${r.code}** (${itemName(r.item)}): ${r.req.text}${r.item.to ? ` → leva a "${names.get(r.item.to)}"` : ''}`, ...cases(r.item));
    for (const i of flows) lines.push(i.cases?.length ? `- ${itemName(i)}:` : `- ${itemName(i)} → leva a "${names.get(i.to!)}"`, ...cases(i));
  }
  if (lines.length === 1) lines.push('', 'Nenhum requisito anotado ainda.');
  const hasFlow = w.flow || w.screens.some((s) => s.items.some((i) => i.to || i.cases?.length));
  if (hasFlow) lines.push('', '### Fluxo', '', '```mermaid', w.flow ?? toMermaid(w), '```');
  return lines.join('\n');
}

/** o que a busca e o Claude leem do wireframe */
export function wireText(w: Wire): string {
  const parts = [w.title ?? ''];
  for (const s of w.screens) {
    parts.push(s.name, s.note ?? '');
    for (const i of s.items) parts.push(i.text ?? '', i.req?.text ?? '', ...(i.cases ?? []).flatMap((c) => [c.if, c.then ?? '']));
  }
  return parts.filter(Boolean).join(' · ');
}
