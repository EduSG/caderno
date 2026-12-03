import { describe, expect, it } from 'vitest';
import { STARTERS, starterScreen } from './starters';
import { DEVICES, numberReqs, parseWire, reqsMarkdown, type Device } from './types';

describe('parseWire', () => {
  it('empilha componentes sem posição e põe lado a lado os do mesmo row', () => {
    const w = parseWire({
      screens: [
        {
          name: 'Clientes',
          items: [
            { kind: 'navbar', text: 'Sistema' },
            { kind: 'heading', text: 'Clientes', row: 1 },
            { kind: 'button', text: 'Novo', row: 1 },
            { kind: 'table', text: 'Nome, E-mail' },
          ],
        },
      ],
    });
    const [nav, h, b, t] = w.screens[0]!.items;
    expect(w.device).toBe('desktop');
    expect(nav).toMatchObject({ x: 0, y: 0, w: 1280 });
    expect(h!.y).toBe(56 + 24);
    expect(b!.y).toBe(h!.y);
    expect(b!.x).toBe(h!.x + h!.w + 16);
    expect(t!.y).toBe(h!.y + Math.max(h!.h, b!.h) + 24);
  });

  it('menu lateral empurra o conteúdo para a direita', () => {
    const w = parseWire({ screens: [{ items: [{ kind: 'sidebar', text: 'A, B' }, { kind: 'heading', text: 'Oi' }] }] });
    const [side, h] = w.screens[0]!.items;
    expect(side!.h).toBe(DEVICES.desktop.h);
    expect(h!.x).toBe(side!.w + 24);
  });

  it('barra de abas vai para o pé e desce se o conteúdo passar dela', () => {
    const w = parseWire({ device: 'mobile', screens: [{ items: [{ kind: 'heading', text: 'Oi' }, { kind: 'tabbar', text: 'A, B' }] }] });
    expect(w.screens[0]!.items[1]!.y).toBe(DEVICES.mobile.h - 60);
    const long = parseWire({ device: 'mobile', screens: [{ items: [{ kind: 'list', h: 900 }, { kind: 'tabbar', text: 'A, B' }] }] });
    expect(long.screens[0]!.items[1]!.y).toBe(24 + 900 + 24);
  });

  it('no celular, a largura padrão cabe na tela', () => {
    const w = parseWire({ device: 'mobile', screens: [{ items: [{ kind: 'table' }] }] });
    expect(w.screens[0]!.items[0]!.w).toBe(390 - 48);
  });

  it('links aceitam o nome da tela e viram o id', () => {
    const w = parseWire({
      screens: [
        { name: 'Login', items: [{ kind: 'button', text: 'Entrar', to: 'Painel' }] },
        { id: 'p', name: 'Painel', items: [] },
      ],
    });
    expect(w.screens[0]!.items[0]!.to).toBe('p');
  });

  it('retângulo puro aceita texto e estilo', () => {
    const w = parseWire({ screens: [{ items: [{ kind: 'rect', text: 'Mapa', variant: 'filled' }] }] });
    expect(w.screens[0]!.items[0]).toMatchObject({ kind: 'rect', text: 'Mapa', variant: 'filled', w: 160, h: 104 });
    expect(() => parseWire({ screens: [{ items: [{ kind: 'rect', variant: 'primary' }] }] })).toThrow('outline, filled, dashed');
  });

  it('requisito em texto puro vira funcional', () => {
    const w = parseWire({ screens: [{ items: [{ kind: 'button', req: 'Salva o cadastro' }] }] });
    expect(w.screens[0]!.items[0]!.req).toEqual({ kind: 'func', text: 'Salva o cadastro' });
  });

  it('erros dizem onde e o que está errado', () => {
    expect(() => parseWire({ screens: [] })).toThrow('pelo menos uma tela');
    expect(() => parseWire({ device: 'tv', screens: [{ items: [] }] })).toThrow('device "tv"');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'carrossel' }] }] })).toThrow('Tela 1, componente 1: kind "carrossel"');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', variant: 'azul' }] }] })).toThrow('primary');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', to: 'Nada' }] }] })).toThrow('"Nada" não aponta');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', req: { kind: 'x', text: 'a' } }] }] })).toThrow('func, rule ou nfr');
  });

  it('descarta campos desconhecidos e é estável', () => {
    const raw = { title: 'T', screens: [{ name: 'A', evil: 1, items: [{ kind: 'button', onclick: 'x', text: 'Ok' }] }] };
    const once = parseWire(raw);
    expect(JSON.stringify(once)).not.toMatch(/evil|onclick/);
    expect(parseWire(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});

describe('requisitos', () => {
  const w = parseWire({
    title: 'Clientes',
    screens: [
      {
        name: 'Lista',
        note: 'Atendentes consultam clientes.',
        items: [
          { kind: 'button', text: 'Novo', x: 900, y: 80, req: { kind: 'func', text: 'Abre o cadastro' }, to: 'Cadastro' },
          { kind: 'search', x: 24, y: 80, req: { kind: 'func', text: 'Busca por nome' } },
          { kind: 'table', text: 'Nome, E-mail', x: 24, y: 140, req: { kind: 'nfr', text: 'Carrega em até 1 s' } },
        ],
      },
      { name: 'Cadastro', items: [{ kind: 'input', text: 'CPF', req: { kind: 'rule', text: 'CPF único' } }] },
    ],
  });

  it('numera por tipo, tela a tela, na ordem de leitura', () => {
    expect(numberReqs(w).map((r) => `${r.code} ${r.req.text}`)).toEqual(['RF01 Busca por nome', 'RF02 Abre o cadastro', 'RNF01 Carrega em até 1 s', 'RN01 CPF único']);
  });

  it('Markdown traz tela, objetivo, componente e destino', () => {
    const md = reqsMarkdown(w);
    expect(md).toContain('## Requisitos: Clientes');
    expect(md).toContain('### Lista\n\nAtendentes consultam clientes.');
    expect(md).toContain('- **RF02** (Botão "Novo"): Abre o cadastro → leva a "Cadastro"');
    expect(md).toContain('- **RN01** (Campo "CPF"): CPF único');
  });
});

describe('modelos de tela', () => {
  for (const device of Object.keys(DEVICES) as Device[])
    for (const s of STARTERS)
      it(`${s.label} no ${DEVICES[device].label} cabe na largura e não se sobrepõe`, () => {
        const screen = starterScreen(s.id, device, ['s1']);
        expect(screen.id).toBe('s2');
        const dev = DEVICES[device];
        for (const i of screen.items) expect(i.x + i.w, `${i.kind} passa da largura`).toBeLessThanOrEqual(dev.w);
        // nenhum par se sobrepõe, exceto o menu lateral abaixo da barra do topo
        const items = screen.items;
        for (let a = 0; a < items.length; a++)
          for (let b = a + 1; b < items.length; b++) {
            const p = items[a]!;
            const q = items[b]!;
            const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
            expect(overlap, `${p.kind} (${p.text}) sobre ${q.kind} (${q.text})`).toBe(false);
          }
      });
});
