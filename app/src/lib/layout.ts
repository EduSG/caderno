// Grade livre da página. Os blocos ficam onde a pessoa colocar (sem
// compactação automática); só são empurrados para baixo se fossem se sobrepor.
import type { Block } from '../api/types';

export const COLS = 24;
export const ROW = 8;
export const MIN_W = 4;
export const MIN_H = 6;

type Rect = Pick<Block, 'x' | 'y' | 'w' | 'h'>;

const sharesColumns = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w;
export const overlaps = (a: Rect, b: Rect) => sharesColumns(a, b) && a.y < b.y + b.h && b.y < a.y + a.h;

export function clampRect<T extends Rect>(r: T): T {
  const w = Math.min(COLS, Math.max(MIN_W, Math.round(r.w)));
  return {
    ...r,
    w,
    h: Math.max(MIN_H, Math.round(r.h)),
    x: Math.min(COLS - w, Math.max(0, Math.round(r.x))),
    y: Math.max(0, Math.round(r.y)),
  };
}

const byPosition = (a: Rect, b: Rect) => a.y - b.y || a.x - b.x;

/** Remove sobreposições empurrando para baixo. O bloco `fixedId` não se move. */
export function settle(blocks: Block[], fixedId?: string): Block[] {
  const placed: Block[] = blocks.filter((b) => b.id === fixedId);
  const result = new Map(placed.map((b) => [b.id, b]));
  for (const block of blocks.filter((b) => b.id !== fixedId).sort(byPosition)) {
    let next = block;
    for (let hit = placed.find((p) => overlaps(p, next)); hit; hit = placed.find((p) => overlaps(p, next))) {
      next = { ...next, y: hit.y + hit.h };
    }
    placed.push(next);
    result.set(next.id, next);
  }
  return blocks.map((b) => result.get(b.id)!);
}

export function moveBlock(blocks: Block[], id: string, rect: Partial<Rect>): Block[] {
  return settle(
    blocks.map((b) => (b.id === id ? clampRect({ ...b, ...rect }) : b)),
    id,
  );
}

/**
 * Muda a altura de um bloco (texto crescendo enquanto se digita). Tudo que está
 * abaixo dele, direta ou indiretamente, anda junto, preservando os espaços que a
 * pessoa deixou.
 */
export function resizeHeight(blocks: Block[], id: string, h: number): Block[] {
  const target = blocks.find((b) => b.id === id);
  if (!target || target.h === h) return blocks;
  const delta = h - target.h;
  const moving: Block[] = [target];
  for (const b of [...blocks].sort(byPosition)) {
    if (b.id !== id && moving.some((m) => sharesColumns(m, b) && b.y >= m.y + m.h)) moving.push(b);
  }
  const ids = new Set(moving.map((b) => b.id));
  return settle(
    blocks.map((b) => {
      if (b.id === id) return { ...b, h };
      return ids.has(b.id) ? { ...b, y: Math.max(0, b.y + delta) } : b;
    }),
    id,
  );
}

export const bottom = (blocks: Block[]) => blocks.reduce((m, b) => Math.max(m, b.y + b.h), 0);

/** Ordem de leitura, usada em telas estreitas. */
export const readingOrder = (blocks: Block[]) => [...blocks].sort(byPosition);

/**
 * Onde cai algo solto em (x, y). Se o ponto estiver dentro de um bloco, o novo
 * vai para baixo dele; o que vier depois é empurrado por `moveBlock`.
 */
export function dropRect(blocks: Block[], x: number, y: number, w: number): Rect {
  const rect = clampRect({ x: x - Math.floor(w / 2), y, w, h: MIN_H });
  const covering = () => blocks.find((b) => sharesColumns(b, rect) && b.y <= rect.y && b.y + b.h > rect.y);
  for (let hit = covering(); hit; hit = covering()) rect.y = hit.y + hit.h;
  return rect;
}

/**
 * Coloca `added` ao lado do bloco `anchorId`. Usa o espaço livre à direita se
 * houver; senão divide a largura do bloco âncora com o novo.
 */
export function placeBeside(blocks: Block[], anchorId: string, added: Block): Block[] {
  const anchor = blocks.find((b) => b.id === anchorId);
  if (!anchor) return settle([...blocks, { ...added, x: 0, y: bottom(blocks) }]);
  const right = anchor.x + anchor.w;
  const free = { ...added, x: right, y: anchor.y, w: COLS - right };
  if (free.w >= 8 && !blocks.some((b) => overlaps(b, free))) return [...blocks, free];

  if (anchor.w < MIN_W * 2) return moveBlock([...blocks, added], added.id, { x: 0, y: anchor.y + anchor.h, w: COLS });
  const half = Math.floor(anchor.w / 2);
  const shrunk = blocks.map((b) => (b.id === anchorId ? { ...b, w: half } : b));
  return settle([...shrunk, { ...added, x: anchor.x + half, y: anchor.y, w: anchor.w - half }], added.id);
}
