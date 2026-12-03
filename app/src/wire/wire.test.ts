import { describe, expect, it } from 'vitest';
import { STARTERS, starterScreen } from './starters';
import { DEVICES, numberReqs, parseWire, reqsMarkdown, toMermaid, type Device } from './types';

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

describe('decisões e fluxo', () => {
  const w = parseWire({
    screens: [
      {
        name: 'Login',
        items: [
          {
            kind: 'button',
            text: 'Entrar',
            req: 'Autentica',
            cases: [
              { kind: 'ok', if: 'credenciais válidas', to: 'Painel' },
              { kind: 'error', if: 'senha errada', then: 'mostra "Senha inválida"' },
              { kind: 'error', if: 'sem internet', then: 'avisa e tenta de novo', to: 'Login' },
            ],
          },
          { kind: 'link', text: 'Esqueci a senha', to: 'Painel' },
        ],
      },
      { name: 'Painel', items: [] },
    ],
  });

  it('decisões aceitam o nome da tela e viram o id', () => {
    const c = w.screens[0]!.items[0]!.cases!;
    expect(c[0]).toEqual({ kind: 'ok', if: 'credenciais válidas', to: 's2' });
    expect(c[1]!.to).toBeUndefined();
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', cases: [{ kind: 'boom', if: 'x' }] }] }] })).toThrow('ok, error ou alt');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', cases: [{ if: 'x', to: 'Nada' }] }] }] })).toThrow('"Nada", que não é nenhuma tela');
  });

  it('o Mermaid gerado tem telas, losango, ramos e erros pontilhados', () => {
    const m = toMermaid(w);
    expect(m).toMatch(/^flowchart LR/);
    expect(m).toContain('S0["Login"]:::screen');
    expect(m).toContain('S0 --> D0{"Entrar"}:::decision');
    expect(m).toContain('D0 -->|"✓ credenciais válidas"| S1');
    // erro sem destino: mensagem e volta pontilhada para a mesma tela
    expect(m).toContain('D0 -.->|"✗ senha errada"| D0M1("mostra #quot;Senha inválida#quot;"):::error');
    expect(m).toContain('D0M1 -.-> S0');
    expect(m).toContain('S0 -->|"Esqueci a senha"| S1');
  });

  it('o Markdown traz as decisões e o bloco mermaid', () => {
    const md = reqsMarkdown(w);
    expect(md).toContain('  - ✗ senha errada: mostra "Senha inválida"');
    expect(md).toContain('  - ✓ credenciais válidas → Painel');
    expect(md).toContain('```mermaid\nflowchart LR');
    expect(reqsMarkdown({ ...w, flow: 'flowchart TD\n  A-->B' })).toContain('```mermaid\nflowchart TD\n  A-->B\n```');
  });
});

describe('aparência', () => {
  it('estilo e fundo da tela passam conferidos, limitados e em minúsculas', () => {
    const w = parseWire({ screens: [{ bg: '#F8FAFC', items: [{ kind: 'button', style: { fill: '#2563EB', radius: 999, opacity: 1, shadow: 'none', bold: false, fontSize: 4 } }] }] });
    expect(w.screens[0]!.bg).toBe('#f8fafc');
    expect(w.screens[0]!.items[0]!.style).toEqual({ fill: '#2563eb', radius: 400, fontSize: 8 });
    expect(parseWire({ screens: [{ items: [{ kind: 'button', style: { opacity: 1 } }] }] }).screens[0]!.items[0]!.style).toBeUndefined();
  });

  it('erros de estilo dizem o campo', () => {
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', style: { fill: 'azul' } }] }] })).toThrow('style.fill "azul" não é uma cor');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', style: { dash: 'wavy' } }] }] })).toThrow('solid, dashed ou dotted');
    expect(() => parseWire({ screens: [{ items: [{ kind: 'button', style: { radius: '8px' } }] }] })).toThrow('style.radius precisa ser um número');
    expect(() => parseWire({ screens: [{ bg: 'red', items: [] }] })).toThrow('bg "red" não é uma cor');
  });
});

describe('fundo da tela', () => {
  it('escolhe a paleta do esboço pelo brilho do fundo', async () => {
    const { paperTone } = await import('./WireItem');
    expect(paperTone(undefined)).toBe('');
    expect(paperTone('transparent')).toBe('');
    expect(paperTone('#f8fafc')).toBe('paper-light');
    expect(paperTone('#fff')).toBe('paper-light');
    expect(paperTone('#0f172a')).toBe('paper-dark');
    expect(paperTone('#2563eb')).toBe('paper-dark');
  });
});
