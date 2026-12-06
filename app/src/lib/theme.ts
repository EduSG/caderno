// Aparência: tema, cor de destaque, contraste e animações. É preferência de cada
// aparelho, então fica no localStorage; os atributos vão no <html> e o CSS faz o resto.
import { useSyncExternalStore } from 'react';

export type Resolved = 'dark' | 'light' | 'cream' | 'meianoite' | 'floresta' | 'ameixa' | 'preto' | 'nevoa';
export type ThemeMode = Resolved | 'system';

/** Temas da tela de Aparência. scheme diz se é escuro ou claro (navegador, Excalidraw, Mermaid);
 *  preview são as cores do cartão: fundo, blocos. As cores de verdade ficam no base.css. */
export const THEMES: { id: Resolved; label: string; scheme: 'dark' | 'light'; preview: [string, string] }[] = [
  { id: 'dark', label: 'Escuro', scheme: 'dark', preview: ['#0f1011', '#1f2124'] },
  { id: 'light', label: 'Claro', scheme: 'light', preview: ['#f8f7f4', '#e6e3dc'] },
  { id: 'cream', label: 'Creme', scheme: 'light', preview: ['#f5eedf', '#e3d7be'] },
  { id: 'meianoite', label: 'Meia-noite', scheme: 'dark', preview: ['#0e1420', '#1d2638'] },
  { id: 'floresta', label: 'Floresta', scheme: 'dark', preview: ['#0f1512', '#1e2a23'] },
  { id: 'ameixa', label: 'Ameixa', scheme: 'dark', preview: ['#15111a', '#271f30'] },
  { id: 'preto', label: 'Preto', scheme: 'dark', preview: ['#000000', '#16171a'] },
  { id: 'nevoa', label: 'Névoa', scheme: 'light', preview: ['#f1f4f8', '#dce3ec'] },
];
export type Accent = 'ambar' | 'azul' | 'verde' | 'rosa' | 'violeta' | 'ciano';

export interface Appearance {
  theme: ThemeMode;
  accent: Accent;
  highContrast: boolean;
  reduceMotion: boolean;
}

export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  { id: 'ambar', label: 'Âmbar', swatch: '#e0a43b' },
  { id: 'azul', label: 'Azul', swatch: '#6f9fe8' },
  { id: 'verde', label: 'Verde', swatch: '#5fb98a' },
  { id: 'rosa', label: 'Rosa', swatch: '#e57f9c' },
  { id: 'violeta', label: 'Violeta', swatch: '#a68cf0' },
  { id: 'ciano', label: 'Ciano', swatch: '#4fb8c4' },
];

const KEY = 'caderno.appearance';
const DEFAULT: Appearance = { theme: 'dark', accent: 'ambar', highContrast: false, reduceMotion: false };

function load(): Appearance {
  try {
    return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT;
  }
}

let current = load();
const listeners = new Set<() => void>();
const dark = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export const resolvedTheme = (a = current): Resolved =>
  a.theme === 'system' ? (dark?.matches === false ? 'light' : 'dark') : THEMES.some((t) => t.id === a.theme) ? (a.theme as Resolved) : 'dark';
/** esquema de cores do navegador e do Excalidraw: o creme e a névoa são temas claros */
export const schemeOf = (t: Resolved): 'dark' | 'light' => THEMES.find((x) => x.id === t)?.scheme ?? 'dark';

function apply() {
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme();
  root.dataset.scheme = schemeOf(resolvedTheme());
  root.dataset.accent = current.accent;
  root.dataset.contrast = current.highContrast ? 'high' : 'normal';
  root.dataset.motion = current.reduceMotion ? 'reduced' : 'full';
  root.style.colorScheme = schemeOf(resolvedTheme());
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', schemeOf(resolvedTheme()));
}

export function setAppearance(patch: Partial<Appearance>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* preferência opcional */
  }
  // a troca de tema anima as cores, mas só durante a troca
  document.documentElement.classList.add('theme-switching');
  apply();
  setTimeout(() => document.documentElement.classList.remove('theme-switching'), 260);
  listeners.forEach((l) => l());
}

export function initAppearance() {
  apply();
  dark?.addEventListener('change', () => {
    if (current.theme !== 'system') return;
    apply();
    listeners.forEach((l) => l());
  });
}

export function useAppearance(): Appearance & { resolved: Resolved } {
  const a = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  );
  return { ...a, resolved: resolvedTheme(a) };
}
