// Telas de partida: o esqueleto comum de cada tipo de tela, para não começar do zero.
// Saem sem posição e passam pelo mesmo posicionamento automático do Claude (parseWire).
import { DEVICES, parseWire, type Device, type Screen } from './types';

type Raw = Record<string, unknown>;

export const STARTERS: { id: string; label: string; build: (d: Device) => { name: string; items: Raw[] } }[] = [
  { id: 'blank', label: 'Em branco', build: () => ({ name: 'Tela', items: [] }) },
  {
    id: 'login',
    label: 'Login',
    build: (d) => {
      const w = Math.min(360, DEVICES[d].w - 48);
      const x = Math.round((DEVICES[d].w - w) / 2 / 8) * 8;
      const at = (it: Raw) => ({ x, w, ...it });
      return {
        name: 'Login',
        items: [
          at({ kind: 'image', h: 64, y: d === 'mobile' ? 96 : 120, text: 'Logo' }),
          at({ kind: 'heading', text: 'Entrar' }),
          at({ kind: 'input', text: 'E-mail' }),
          at({ kind: 'input', text: 'Senha' }),
          at({ kind: 'checkbox', text: 'Lembrar de mim' }),
          at({ kind: 'button', text: 'Entrar', variant: 'primary' }),
          at({ kind: 'link', text: 'Esqueci a senha' }),
        ],
      };
    },
  },
  {
    id: 'list',
    label: 'Listagem',
    build: (d) => {
      const wide = d !== 'mobile';
      return {
        name: 'Listagem',
        items: [
          { kind: 'navbar', text: 'Sistema, Início, Cadastros, Relatórios' },
          { kind: 'heading', text: 'Clientes', row: 1, w: wide ? 560 : 220 },
          { kind: 'button', text: 'Novo', variant: 'primary', row: 1, w: 100 },
          { kind: 'search', text: 'Buscar por nome ou e-mail…' },
          wide ? { kind: 'table', text: 'Nome, E-mail, Cidade, Status', w: DEVICES[d].w - 48, h: 320 } : { kind: 'list', text: 'Ana Souza, Bruno Lima, Carla Dias, Diego Rocha', h: 320 },
          ...(d === 'mobile' ? [{ kind: 'tabbar', text: 'Início, Clientes, Perfil' }] : []),
        ],
      };
    },
  },
  {
    id: 'form',
    label: 'Formulário',
    build: (d) => {
      const pair = d !== 'mobile';
      return {
        name: 'Formulário',
        items: [
          { kind: 'navbar', text: 'Sistema, Início, Cadastros, Relatórios' },
          { kind: 'heading', text: 'Novo cliente' },
          { kind: 'input', text: 'Nome', row: pair ? 1 : undefined },
          { kind: 'input', text: 'E-mail', row: pair ? 1 : undefined },
          { kind: 'input', text: 'Telefone', row: pair ? 2 : undefined },
          { kind: 'select', text: 'Estado', row: pair ? 2 : undefined, w: 320 },
          { kind: 'textarea', text: 'Observações', w: pair ? 656 : undefined },
          { kind: 'button', text: 'Salvar', variant: 'primary', row: 3 },
          { kind: 'button', text: 'Cancelar', variant: 'secondary', row: 3 },
        ],
      };
    },
  },
  {
    id: 'dashboard',
    label: 'Painel',
    build: (d) => {
      const wide = d === 'desktop';
      const cardW = wide ? 304 : d === 'tablet' ? 240 : undefined;
      const cards = ['Vendas hoje', 'Pedidos abertos', 'Clientes novos'].map((text) => ({ kind: 'card', text, h: 120, w: cardW, row: d === 'mobile' ? undefined : 1 }));
      return {
        name: 'Painel',
        items: [
          ...(wide ? [{ kind: 'navbar', text: 'Sistema' }, { kind: 'sidebar', text: 'Painel, Pedidos, Clientes, Relatórios, Ajustes' }] : [{ kind: 'navbar', text: 'Sistema' }]),
          { kind: 'heading', text: 'Painel' },
          ...cards,
          { kind: 'chart', text: 'Vendas por mês', w: wide ? 944 : undefined, h: 240 },
          ...(d === 'mobile' ? [{ kind: 'tabbar', text: 'Painel, Pedidos, Perfil' }] : []),
        ],
      };
    },
  },
];

/** monta a tela de partida já com posições, ids únicos e o nome pedido */
export function starterScreen(id: string, device: Device, taken: string[], name?: string): Screen {
  const s = (STARTERS.find((x) => x.id === id) ?? STARTERS[0]!).build(device);
  const screen = parseWire({ device, screens: [s] }).screens[0]!;
  let sid = 1;
  while (taken.includes(`s${sid}`)) sid++;
  screen.id = `s${sid}`;
  screen.name = name ?? (id === 'blank' ? `Tela ${taken.length + 1}` : s.name);
  // ids que não colidem quando a tela for copiada ou receber componentes novos
  screen.items = screen.items.map((i) => ({ ...i, id: newItemId() }));
  return screen;
}

export const newItemId = () => crypto.randomUUID().slice(0, 8);
