// Posições 3D dos nós. A altura vem do desenho 2D (camadas de árvore e de BFS
// continuam lidas de cima para baixo); largura e profundidade saem de uma
// simulação de forças curta e determinística, que abre o grafo no espaço.
import { Vector3 } from 'three';
import { layoutGraph, type Anim } from './types';

type GraphAnim = Extract<Anim, { kind: 'graph' }>;

export function layout3d(anim: GraphAnim): Map<string, Vector3> {
  const flat = layoutGraph(anim);
  const ids = anim.nodes.map((n) => n.id);
  const circle = anim.layout === 'circle';
  const levels = new Set([...flat.values()].map((p) => p.y.toFixed(3))).size;
  const widest = Math.max(...[...new Set([...flat.values()].map((p) => p.y.toFixed(3)))].map((y) => [...flat.values()].filter((p) => p.y.toFixed(3) === y).length));
  const W = Math.max(4, widest * 1.7);
  const H = circle ? W : Math.max(2, (levels - 1) * 1.9);
  // árvores com direção (como a de busca) guardam a ordem esquerda → direita
  const anchor = anim.directed ? 0.25 : 0.03;

  const home = ids.map((id) => {
    const p = flat.get(id)!;
    return { x: (p.x - 0.5) * W, y: (0.5 - p.y) * H };
  });
  const pos = ids.map((_, i) => new Vector3(home[i]!.x, home[i]!.y, (((i * 37) % 11) - 5) * 0.18));
  const index = new Map(ids.map((id, i) => [id, i]));
  const links = anim.edges.map((e) => [index.get(e.from)!, index.get(e.to)!] as const);
  const rest = 1.9;

  for (let it = 0; it < 240; it++) {
    const force = pos.map(() => new Vector3());
    for (let a = 0; a < pos.length; a++)
      for (let b = a + 1; b < pos.length; b++) {
        const d = pos[a]!.clone().sub(pos[b]!);
        const len = Math.max(0.2, d.length());
        d.multiplyScalar(1.6 / (len * len * len));
        force[a]!.add(d);
        force[b]!.sub(d);
      }
    for (const [a, b] of links) {
      const d = pos[b]!.clone().sub(pos[a]!);
      const len = d.length() || 1e-3;
      d.multiplyScalar((0.08 * (len - rest)) / len);
      force[a]!.add(d);
      force[b]!.sub(d);
    }
    const cool = 1 - it / 240;
    pos.forEach((p, i) => {
      const f = force[i]!;
      f.x += (home[i]!.x - p.x) * anchor;
      f.z -= p.z * 0.02;
      if (circle) f.y += (home[i]!.y - p.y) * anchor;
      else f.y = 0; // a camada é fixa
      p.addScaledVector(f.clampLength(0, 0.5), cool);
    });
  }
  const center = pos.reduce((c, p) => c.add(p), new Vector3()).multiplyScalar(1 / pos.length);
  return new Map(ids.map((id, i) => [id, pos[i]!.clone().sub(center)]));
}
