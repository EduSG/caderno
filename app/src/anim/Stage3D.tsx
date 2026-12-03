// Palco 3D (three.js puro). Cada objeto tem um alvo (posição, escala, cor,
// brilho) que muda a cada passo; o laço aproxima o atual do alvo e para de
// desenhar quando tudo assenta e a câmera está parada, para não gastar bateria.
//
// Visual: luz de estúdio (mapa de ambiente + luz principal com sombra macia +
// luz de recorte), mesa que se dissolve no fundo, materiais com verniz e
// "bloom" só no que brilha (destaques e mensagens). Os rótulos são desenhados
// numa cena à parte, depois do bloom, para ficarem nítidos e sem halo.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { edgeMark, itemKeys, layoutFlow, type Anim, type ArrayStep, type FlowStep, type FlowType, type GraphStep } from './types';
import { layout3d } from './layout3d';

type ArrayAnim = Extract<Anim, { kind: 'array' }>;
type GraphAnim = Extract<Anim, { kind: 'graph' }>;
type FlowAnim = Extract<Anim, { kind: 'flow' }>;

/** destaque → variável de cor do tema (as mesmas do 2D, em anim.css) */
const MARK_VAR: Record<string, string> = {
  none: '--st-a_estudar',
  compare: '--accent',
  current: '--accent',
  swap: '--danger',
  done: '--ok',
  found: '--ok',
  active: '--st-estudando',
  frontier: '--st-estudando',
  visited: '--ok',
  used: '--accent',
  muted: '--line-strong',
};
/** quanto cada destaque brilha (emissão, que o bloom transforma em halo) */
const MARK_GLOW: Record<string, number> = { compare: 0.45, current: 0.55, swap: 0.6, found: 0.5, active: 0.3, frontier: 0.25, busy: 0.5, used: 0.35 };

/** cor dos pacotes por tipo de mensagem (as mesmas do 2D) */
const PACKET_VAR: Record<string, string> = { request: '--accent', response: '--ok', error: '--danger', event: '--st-estudando' };

type Mat = THREE.MeshPhysicalMaterial | THREE.MeshBasicMaterial;

interface Actor {
  obj: THREE.Object3D;
  mat?: Mat;
  pos: THREE.Vector3;
  scale: THREE.Vector3;
  color: THREE.Color;
  /** emissão alvo e atual (só em materiais físicos) */
  glow: number;
  glowNow: number;
  /** 0 some, 1 aparece (escala aplicada por cima) */
  show: number;
  shown: number;
}

interface LabelStyle {
  color: string;
  px?: number;
  /** pílula com fundo (padrão) ou só texto com contorno, para ir sobre esferas */
  plain?: boolean;
  bg?: string;
}

function labelSprite(text: string, font: string, style: LabelStyle): THREE.Sprite {
  const px = (style.px ?? 44) * 2; // desenhado em dobro: nítido mesmo de perto
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const setFont = () => (ctx.font = `600 ${px}px ${font}`);
  setFont();
  const padX = style.plain ? px * 0.2 : px * 0.55;
  const w = Math.ceil(ctx.measureText(text).width + padX * 2);
  const h = Math.ceil(px * (style.plain ? 1.3 : 1.55));
  c.width = w;
  c.height = h;
  setFont();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (style.plain) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.18;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.strokeText(text, w / 2, h / 2 + px * 0.04);
  } else {
    const r = h / 2;
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.fillStyle = style.bg ?? 'rgba(12, 13, 15, 0.72)';
    ctx.fill();
    ctx.lineWidth = px * 0.05;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.stroke();
  }
  ctx.fillStyle = style.color;
  ctx.fillText(text, w / 2, h / 2 + px * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false }));
  sprite.renderOrder = 10;
  const worldH = 0.36 * ((style.px ?? 44) / 44) * (style.plain ? 1 : 1.25);
  sprite.scale.set((worldH * w) / h, worldH, 1);
  return sprite;
}

/** mesa de estúdio: cor do painel no centro, grade fina, bordas que somem no fundo */
function stageTexture(base: string, line: string, size: number): THREE.CanvasTexture {
  const px = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, px, px);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  const cells = Math.round(size);
  for (let i = 0; i <= cells; i++) {
    const p = (i / cells) * px;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, px);
    ctx.moveTo(0, p);
    ctx.lineTo(px, p);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // apaga as bordas em degradê: a mesa se dissolve no fundo
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  // queda suave (quase gaussiana): sem borda visível nem grade no horizonte
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    g.addColorStop(t, `rgba(0,0,0,${Math.exp(-4.2 * t * t).toFixed(3)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export default function Stage3D({ anim, index, stepMs = 1100 }: { anim: ArrayAnim | GraphAnim | FlowAnim; index: number; stepMs?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const stepMsRef = useRef(stepMs);
  stepMsRef.current = stepMs;
  const apply = useRef<(i: number) => void>(() => {});

  useEffect(() => {
    const el = host.current!;
    const css = getComputedStyle(el);
    const cssVar = (v: string, fallback: string) => css.getPropertyValue(v).trim() || fallback;
    const cssColor = (v: string) => new THREE.Color(cssVar(v, '#888'));
    const font = cssVar('--sans', 'sans-serif');
    const textColor = cssVar('--text', '#ddd');
    const mutedColor = cssVar('--muted', '#999');
    const bgColor = cssColor('--surface');
    const light = bgColor.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
    /** ligações sem destaque: no tema claro, --line-strong some no piso branco */
    const edgeVar = light ? '--muted' : '--line-strong';
    const pillBg = light ? 'rgba(255, 255, 255, 0.82)' : 'rgba(12, 13, 15, 0.72)';
    const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- renderizador, luz e pós-processamento ----------
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    const pixelRatio = Math.min(2, window.devicePixelRatio);
    renderer.setPixelRatio(pixelRatio);
    // sem mapeamento de tons: ACES e Neutral esmagam cores muito escuras, e o
    // fundo do tema (#151618) sairia quase preto. A luz é moderada; o brilho
    // fica por conta do bloom.
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = bgColor;
    scene.fog = new THREE.Fog(bgColor, 30, 80);
    /** rótulos: desenhados por último, direto na tela, sem tom nem bloom */
    const labels = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envMap = pmrem.fromScene(room, 0.04).texture;
    scene.environment = envMap;
    scene.environmentIntensity = light ? 0.45 : 0.28;

    scene.add(new THREE.HemisphereLight(0xffffff, light ? 0xb8bcc4 : 0x50555e, light ? 0.6 : 0.55));
    const key = new THREE.DirectionalLight(0xfff4e6, light ? 1.5 : 1.35);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 6;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x9db9ff, light ? 0.5 : 0.9);
    scene.add(rim, rim.target);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    // no tema claro o fundo e o piso já passam do limiar: o bloom lavaria a cena inteira,
    // então ali ele só pega o que passar do branco (na prática, nada)
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), light ? 0.3 : 0.6, 0.5, light ? 1.01 : 0.88);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49; // não passa por baixo da mesa
    // a roda do mouse continua rolando a página; Ctrl + roda aproxima
    controls.enableZoom = false;
    let userMoved = false;
    const zoom = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const offset = camera.position.clone().sub(controls.target);
      offset.multiplyScalar(Math.min(1.25, Math.max(0.8, 1 + e.deltaY * 0.0015)));
      offset.clampLength(2, 80);
      camera.position.copy(controls.target).add(offset);
      userMoved = true;
      kick();
    };
    renderer.domElement.addEventListener('wheel', zoom, { passive: false });

    const disposables: { dispose(): void }[] = [renderer, controls, pmrem, envMap, composer, bloom];
    const actors = new Map<string, Actor>();
    const add = (key: string, obj: THREE.Object3D, mat?: Mat): Actor => {
      (obj instanceof THREE.Sprite ? labels : scene).add(obj);
      const a: Actor = { obj, mat, pos: obj.position.clone(), scale: obj.scale.clone(), color: mat ? mat.color.clone() : new THREE.Color(), glow: 0, glowNow: 0, show: 1, shown: 0 };
      actors.set(key, a);
      return a;
    };
    const material = (opts: THREE.MeshPhysicalMaterialParameters = {}) => {
      const m = new THREE.MeshPhysicalMaterial({ color: cssColor(MARK_VAR.none!), roughness: 0.42, metalness: 0.0, clearcoat: 0.55, clearcoatRoughness: 0.28, ...opts });
      disposables.push(m);
      return m;
    };
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    const sprite = (text: string, style: Partial<LabelStyle> = {}) => {
      const s = labelSprite(text, font, { color: textColor, bg: pillBg, ...style });
      disposables.push(s.material, s.material.map!);
      return s;
    };
    /** mesa sob a cena, centrada em (cx, cz), na altura y */
    const stage = (w: number, d: number, y = 0, cx = 0, cz = 0) => {
      const size = Math.max(w, d) * 1.6 + 6;
      const geo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
      // piso sem luz: a cor é exatamente a do tema e some no fundo, sem degrau
      const tex = stageTexture(cssVar('--raised', '#222'), cssVar('--line-strong', '#333'), size);
      const base = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
      const floor = new THREE.Mesh(geo, base);
      // por cima, um plano que só desenha as sombras
      const shadowMat = new THREE.ShadowMaterial({ opacity: light ? 0.16 : 0.42, depthWrite: false });
      const shadows = new THREE.Mesh(geo, shadowMat);
      shadows.receiveShadow = true;
      for (const m of [floor, shadows]) {
        m.position.set(cx, y, cz);
        m.renderOrder = -1;
        scene.add(m);
      }
      shadows.position.y += 0.002;
      disposables.push(geo, base, tex, shadowMat);
    };

    /** de onde a câmera olha; a distância sai do enquadramento */
    const viewDir = new THREE.Vector3(0, 0.45, 1);
    let update: (i: number) => void;
    /** mensagens em voo (fluxo): posição calculada pelo tempo, não pelo alvo */
    const flights: { ball: THREE.Mesh; trail: THREE.Mesh[]; label: THREE.Sprite; from: THREE.Vector3; to: THREE.Vector3; start: number; dur: number }[] = [];

    if (anim.kind === 'array') {
      // um ator por item (pela identidade estável entre passos) e um por ponteiro
      const steps = anim.steps;
      const n = Math.max(...steps.map((s) => s.values.length));
      const gap = 1.25;
      const numeric = steps.every((s) => s.values.every((v) => typeof v === 'number'));
      const top = numeric ? Math.max(1e-9, ...steps.flatMap((s) => s.values.map((v) => Math.abs(v as number)))) : 1;
      const box = new RoundedBoxGeometry(0.88, 1, 0.88, 4, 0.07);
      box.translate(0, 0.5, 0);
      disposables.push(box);
      stage(n * gap + 2, 6);
      const items = new Map<string, { bar: Actor; label: Actor }>();
      for (const s of steps)
        itemKeys(s.values).forEach((k, i) => {
          if (items.has(k)) return;
          const mat = material();
          const bar = add(`bar:${k}`, mesh(box, mat), mat);
          const label = add(`lbl:${k}`, sprite(String(s.values[i])));
          items.set(k, { bar, label });
        });
      const pointerNames = [...new Set(steps.flatMap((s) => Object.keys(s.pointers ?? {})))];
      const pointers = new Map(pointerNames.map((p) => [p, add(`ptr:${p}`, sprite(`↑ ${p}`, { color: cssVar('--accent', '#e0a43b'), px: 36 }))]));
      const xAt = (i: number) => (i - (n - 1) / 2) * gap;
      const height = (v: number | string) => (numeric ? 0.3 + (3.2 * Math.abs(v as number)) / top : 1);
      update = (idx) => {
        const s = steps[idx] as ArrayStep;
        const keys = itemKeys(s.values);
        const here = new Set(keys);
        for (const [k, it] of items) {
          const i = keys.indexOf(k);
          it.bar.show = it.label.show = here.has(k) ? 1 : 0;
          if (i < 0) continue;
          const h = height(s.values[i]!);
          const mark = s.marks?.[i] ?? 'none';
          it.bar.pos.set(xAt(i), mark === 'swap' ? 0.3 : 0, mark === 'compare' || mark === 'active' ? 0.5 : 0);
          it.bar.scale.set(1, h, mark === 'muted' ? 0.6 : 1);
          it.bar.color.copy(cssColor(MARK_VAR[mark] ?? MARK_VAR.none!));
          it.bar.glow = MARK_GLOW[mark] ?? 0;
          it.label.pos.set(xAt(i), it.bar.pos.y + h + 0.38, it.bar.pos.z);
        }
        const rows = new Map<number, number>();
        for (const [name, a] of pointers) {
          const i = s.pointers?.[name];
          a.show = i !== undefined && i >= 0 && i < s.values.length ? 1 : 0;
          if (!a.show) continue;
          const row = rows.get(i!) ?? 0;
          rows.set(i!, row + 1);
          a.pos.set(xAt(i!), 0.1, 1.2 + row * 0.5);
        }
      };
      viewDir.set(0, 0.55, 1);
    } else if (anim.kind === 'flow') {
      // componentes sobre a mesa, cada tipo com sua forma; mensagens voam em arco
      const flat = layoutFlow(anim);
      const cols = new Set([...flat.values()].map((p) => p.x)).size;
      const rows = new Set([...flat.values()].map((p) => p.y)).size;
      const W = Math.max(3, (cols - 1) * 3.3);
      const D = Math.max(1.5, (rows - 1) * 3.4);
      const at = new Map([...flat].map(([id, p]) => [id, new THREE.Vector3((p.x - 0.5) * W, 0, (p.y - 0.5) * D)]));
      stage(W + 4, D + 4);

      type Shape = { geo: THREE.BufferGeometry; h: number; flat?: boolean; rings?: number[] };
      const shapes: Record<string, Shape> = {};
      const shape = (type: FlowType): Shape => {
        const kind = ['db', 'storage'].includes(type) ? 'cyl' : ['queue', 'topic'].includes(type) ? 'tube' : ['lb', 'gateway'].includes(type) ? 'gem' : ['client', 'user', 'external'].includes(type) ? 'ball' : type === 'cache' ? 'flat' : 'box';
        if (!shapes[kind]) {
          const geo =
            kind === 'cyl' ? new THREE.CylinderGeometry(0.55, 0.55, 1.05, 48)
            : kind === 'tube' ? new THREE.CapsuleGeometry(0.34, 1.05, 8, 24).rotateZ(Math.PI / 2)
            : kind === 'gem' ? new THREE.OctahedronGeometry(0.62)
            : kind === 'ball' ? new THREE.SphereGeometry(0.5, 40, 24)
            : kind === 'flat' ? new RoundedBoxGeometry(1.05, 0.45, 1.05, 4, 0.12)
            : new RoundedBoxGeometry(1.25, 0.85, 0.95, 4, 0.14);
          geo.computeBoundingBox();
          const bb = geo.boundingBox!;
          geo.translate(0, -bb.min.y + (kind === 'gem' || kind === 'ball' ? 0.12 : 0), 0); // apoia na mesa
          disposables.push(geo);
          const h = bb.max.y - bb.min.y;
          shapes[kind] = { geo, h, flat: kind === 'gem', rings: kind === 'cyl' ? [h * 0.36, h * 0.68] : undefined };
        }
        return shapes[kind]!;
      };
      const ringGeo = new THREE.TorusGeometry(0.56, 0.03, 10, 64).rotateX(Math.PI / 2);
      const haloGeo = new THREE.RingGeometry(0.82, 0.92, 64).rotateX(-Math.PI / 2);
      disposables.push(ringGeo, haloGeo);
      const flowColor = (mark: string) => {
        if (mark === 'busy') return cssColor('--accent').lerp(cssColor('--danger'), 0.55);
        if (mark === 'down') return cssColor('--danger').lerp(bgColor, 0.5);
        return cssColor({ active: '--accent', ok: '--ok', muted: '--line-strong' }[mark] ?? '--st-a_estudar');
      };
      const comps = anim.nodes.map((n) => {
        const sh = shape(n.type ?? 'service');
        const mat = material({ flatShading: !!sh.flat });
        const body = mesh(sh.geo, mat);
        // os anéis do "banco de dados" acompanham a cor do corpo
        for (const y of sh.rings ?? []) {
          const ring = mesh(ringGeo, mat);
          ring.position.y = y;
          body.add(ring);
        }
        const actor = add(`node:${n.id}`, body, mat);
        actor.pos.copy(at.get(n.id)!);
        body.position.copy(actor.pos);
        // anel de status no chão: aceso quando o componente tem destaque
        const haloMat = new THREE.MeshBasicMaterial({ color: cssColor('--accent'), transparent: true, opacity: 0.85, toneMapped: false });
        disposables.push(haloMat);
        const halo = add(`halo:${n.id}`, new THREE.Mesh(haloGeo, haloMat), haloMat);
        halo.pos.copy(actor.pos).setY(0.015);
        halo.obj.position.copy(halo.pos);
        const label = add(`lbl:${n.id}`, sprite(n.label ?? n.id, { px: 42 }));
        label.pos.copy(actor.pos).add(new THREE.Vector3(0, sh.h + 0.5, 0));
        label.obj.position.copy(label.pos);
        return { n, body: actor, halo, h: sh.h, extra: new Map<string, Actor>() };
      });
      const linkActors = anim.links.map((l, k) => {
        const mat = material({ roughness: 0.5, clearcoat: 0 });
        const a = at.get(l.from)!.clone().setY(0.22);
        const b = at.get(l.to)!.clone().setY(0.22);
        const dir = b.clone().sub(a).normalize();
        const start = a.clone().addScaledVector(dir, 0.8);
        const end = b.clone().addScaledVector(dir, -0.85);
        const rodGeo = new THREE.CylinderGeometry(0.04, 0.04, 1, 10).translate(0, 0.5, 0).rotateX(Math.PI / 2);
        const headGeo = new THREE.ConeGeometry(0.12, 0.28, 16).rotateX(Math.PI / 2);
        disposables.push(rodGeo, headGeo);
        const rod = add(`link:${k}`, mesh(rodGeo, mat), mat);
        rod.obj.position.copy(start);
        rod.obj.lookAt(end);
        rod.pos.copy(start);
        rod.scale.set(1, 1, Math.max(0.01, start.distanceTo(end)));
        const head = add(`head:${k}`, mesh(headGeo, mat));
        head.obj.position.copy(end);
        head.obj.lookAt(end.clone().add(dir));
        head.pos.copy(end);
        if (l.label) {
          const tag = add(`llbl:${k}`, sprite(l.label, { color: mutedColor, px: 30 }));
          tag.pos.copy(start).lerp(end, 0.5).add(new THREE.Vector3(0, 0.3, 0));
          tag.obj.position.copy(tag.pos);
        }
        return { l, rod };
      });
      // um conjunto de esferas reaproveitado a cada passo, cada uma com um rastro
      const pool = Math.max(0, ...anim.steps.map((s) => (s as FlowStep).packets?.length ?? 0));
      const packetGeo = new THREE.SphereGeometry(0.16, 24, 16);
      disposables.push(packetGeo);
      const TRAIL = 7;
      const packets = Array.from({ length: pool }, () => {
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.2, emissiveIntensity: 3 });
        disposables.push(mat);
        const ball = new THREE.Mesh(packetGeo, mat);
        ball.visible = false;
        scene.add(ball);
        const trail = Array.from({ length: TRAIL }, (_, i) => {
          const tm = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45 * (1 - i / TRAIL), toneMapped: false, depthWrite: false });
          disposables.push(tm);
          const t = new THREE.Mesh(packetGeo, tm);
          t.scale.setScalar(0.8 * (1 - i / (TRAIL + 2)));
          t.visible = false;
          scene.add(t);
          return t;
        });
        return { ball, mat, trail, label: null as THREE.Sprite | null };
      });
      const sub = (c: (typeof comps)[number], key: string, text: string | undefined, offset: THREE.Vector3, style: Partial<LabelStyle>) => {
        for (const [t, a] of c.extra) if (t.startsWith(key)) a.show = t === key + text ? 1 : 0;
        if (!text || c.extra.has(key + text)) return;
        const a = add(`${key}:${c.n.id}:${text}`, sprite(text, style));
        a.pos.copy(c.body.pos).add(offset);
        a.obj.position.copy(a.pos);
        c.extra.set(key + text, a);
      };
      update = (idx) => {
        const s = anim.steps[idx] as FlowStep;
        for (const c of comps) {
          const mark = s.nodes?.[c.n.id] ?? 'none';
          c.body.color.copy(flowColor(mark));
          c.body.glow = MARK_GLOW[mark] ?? 0;
          c.body.scale.set(1, mark === 'down' ? 0.5 : mark === 'busy' ? 1.12 : 1, 1);
          c.halo.show = mark === 'none' || mark === 'muted' ? 0 : 1;
          if (c.halo.show) c.halo.color.copy(mark === 'down' ? cssColor('--danger') : flowColor(mark));
          sub(c, 'sub|', s.labels?.[c.n.id], new THREE.Vector3(0, 0.1, 1.15), { color: mutedColor, px: 34 });
          const items = s.items?.[c.n.id];
          sub(c, 'items|', items?.length ? (items.length > 6 ? [...items.slice(0, 6), `+${items.length - 6}`] : items).join('  ') : undefined, new THREE.Vector3(0, c.h + 1.05, 0), { color: cssVar('--st-estudando', '#7f9fc4'), px: 32 });
        }
        for (const x of linkActors) {
          const mark = s.links?.[`${x.l.from}>${x.l.to}`];
          x.rod.color.copy(cssColor(mark === 'down' ? '--danger' : mark === 'active' ? '--accent' : edgeVar));
          x.rod.glow = mark === 'active' ? 0.5 : 0;
        }
        // mensagens: cada uma sai na sua vez (hop) e voa em arco até o destino
        flights.length = 0;
        const list = s.packets ?? [];
        const hops = Math.max(0, ...list.map((p) => p.hop ?? 0)) + 1;
        const dur = (stepMsRef.current * 0.8) / hops;
        const now = performance.now();
        packets.forEach((pk, j) => {
          const p = list[j];
          pk.ball.visible = false;
          for (const t of pk.trail) t.visible = false;
          if (pk.label) {
            // o rótulo é de um passo só: libera a textura na hora
            pk.label.removeFromParent();
            pk.label.material.map?.dispose();
            pk.label.material.dispose();
            pk.label = null;
          }
          if (!p) return;
          const color = cssColor(PACKET_VAR[p.kind ?? 'request']!);
          pk.mat.color.copy(color);
          pk.mat.emissive.copy(color);
          for (const t of pk.trail) (t.material as THREE.MeshBasicMaterial).color.copy(color);
          const label = p.label ? labelSprite(p.label, font, { color: cssVar(PACKET_VAR[p.kind ?? 'request']!, '#fff'), bg: pillBg, px: 32 }) : new THREE.Sprite();
          label.visible = false;
          labels.add(label);
          pk.label = label;
          flights.push({
            ball: pk.ball,
            trail: pk.trail,
            label,
            from: at.get(p.from)!.clone().setY(0.6),
            to: at.get(p.to)!.clone().setY(0.6),
            start: now + (p.hop ?? 0) * dur,
            dur: reducedMotion() ? 1 : dur,
          });
        });
      };
      viewDir.set(0, 1.35, 1);
    } else {
      // nós como esferas, arestas como tubos que acompanham as pontas
      const pos = layout3d(anim);
      const sphere = new THREE.SphereGeometry(0.5, 40, 24);
      const rod = new THREE.CylinderGeometry(0.06, 0.06, 1, 12);
      rod.translate(0, 0.5, 0);
      rod.rotateX(Math.PI / 2); // eixo do cilindro em +z, para lookAt
      const cone = new THREE.ConeGeometry(0.16, 0.36, 18);
      cone.rotateX(Math.PI / 2);
      disposables.push(sphere, rod, cone);
      const box = new THREE.Box3().setFromPoints([...pos.values()]);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      stage(size.x + 4, size.z + 4, box.min.y - 1.1, center.x, center.z);
      const nodes = anim.nodes.map((nd) => {
        const mat = material();
        const ball = add(`node:${nd.id}`, mesh(sphere, mat), mat);
        ball.pos.copy(pos.get(nd.id)!);
        ball.obj.position.copy(ball.pos);
        const label = add(`lbl:${nd.id}`, sprite(nd.label ?? nd.id, { color: '#ffffff', px: 64, plain: true }));
        label.pos.copy(ball.pos);
        label.obj.position.copy(label.pos);
        return { nd, ball, label, sub: new Map<string, Actor>() };
      });
      const edges = anim.edges.map((e, k) => {
        const mat = material({ roughness: 0.5, clearcoat: 0 });
        const line = add(`edge:${k}`, mesh(rod, mat), mat);
        const head = anim.directed ? add(`head:${k}`, mesh(cone, mat)) : undefined;
        const a = pos.get(e.from)!;
        const b = pos.get(e.to)!;
        const dir = b.clone().sub(a).normalize();
        const start = a.clone().addScaledVector(dir, 0.5);
        const end = b.clone().addScaledVector(dir, anim.directed ? -0.68 : -0.5);
        for (const x of [line, head]) {
          if (!x) continue;
          x.obj.position.copy(x === line ? start : end);
          x.obj.lookAt(x === line ? end : end.clone().add(dir));
          x.pos.copy(x.obj.position);
        }
        line.scale.set(1, 1, Math.max(0.01, start.distanceTo(end)));
        let label: Actor | undefined;
        if (e.label) {
          label = add(`elbl:${k}`, sprite(e.label, { color: mutedColor, px: 30 }));
          label.pos.copy(a).add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.3, 0));
          label.obj.position.copy(label.pos);
        }
        return { e, line, head, label };
      });
      update = (idx) => {
        const s = anim.steps[idx] as GraphStep;
        const shown = s.show ? new Set(s.show) : null;
        const visible = (id: string) => !shown || shown.has(id);
        for (const x of nodes) {
          const mark = s.nodes?.[x.nd.id] ?? 'none';
          x.ball.show = x.label.show = visible(x.nd.id) ? 1 : 0;
          x.ball.color.copy(cssColor(MARK_VAR[mark] ?? MARK_VAR.none!));
          x.ball.glow = MARK_GLOW[mark] ?? 0;
          x.ball.scale.setScalar(mark === 'current' || mark === 'found' ? 1.25 : 1);
          // o texto sob o nó (distância, contador) é recriado só quando muda
          const text = s.labels?.[x.nd.id];
          for (const [t, a] of x.sub) a.show = t === text && x.ball.show ? 1 : 0;
          if (text && !x.sub.has(text)) {
            const a = add(`sub:${x.nd.id}:${text}`, sprite(text, { color: mutedColor, px: 30 }));
            a.pos.copy(x.ball.pos).add(new THREE.Vector3(0, -0.85, 0));
            a.obj.position.copy(a.pos);
            x.sub.set(text, a);
          }
        }
        for (const x of edges) {
          const mark = edgeMark(s, x.e, anim.directed) ?? 'none';
          const on = visible(x.e.from) && visible(x.e.to) ? 1 : 0;
          for (const a of [x.line, x.head, x.label]) if (a) a.show = on;
          x.line.color.copy(cssColor(mark === 'none' ? edgeVar : MARK_VAR[mark]!));
          x.line.glow = mark === 'active' || mark === 'used' ? 0.4 : 0;
          x.line.scale.set(mark === 'active' || mark === 'used' ? 1.7 : 1, mark === 'active' || mark === 'used' ? 1.7 : 1, x.line.scale.z);
        }
      };
      viewDir.set(0.25, 0.6, 1);
    }

    // ---------- laço sob demanda ----------
    let frame = 0;
    let idle = 0;
    let last = performance.now();
    let visible = true;
    /** para onde a câmera desliza ao abrir (até a pessoa mexer) */
    const camGoal = new THREE.Vector3();
    let gliding = false;
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const reduced = reducedMotion();
      const k = reduced ? 1 : 1 - Math.exp(-dt * 9);
      if (gliding) {
        if (userMoved || reduced) gliding = false;
        else {
          camera.position.lerp(camGoal, 1 - Math.exp(-dt * 3.2));
          if (camera.position.distanceTo(camGoal) < 0.01) gliding = false;
        }
      }
      let moving = controls.update() || gliding;
      for (const f of flights) {
        const raw = (now - f.start) / f.dur;
        const t = Math.min(1, raw);
        // chegou: fica um instante no destino e some (com movimento reduzido, fica)
        const on = t >= 0 && (raw < 1.35 || f.dur <= 1);
        f.ball.visible = f.label.visible = on;
        if (raw >= 1 && raw < 1.35) moving = true;
        if (t < 0) moving = true;
        const at = (e: number) => {
          const p = new THREE.Vector3().lerpVectors(f.from, f.to, e);
          p.y += Math.sin(Math.PI * e) * 1.0;
          return p;
        };
        f.trail.forEach((m, i) => {
          const te = t - (i + 1) * 0.045;
          m.visible = on && t < 1 && te > 0;
          if (m.visible) m.position.copy(at(ease(te)));
        });
        if (!on) continue;
        f.ball.position.copy(at(ease(t)));
        f.label.position.copy(f.ball.position).add(new THREE.Vector3(0, 0.42, 0));
        if (t < 1) moving = true;
      }
      for (const a of actors.values()) {
        const d = a.obj.position.distanceTo(a.pos) + Math.abs(a.shown - a.show) + Math.abs(a.glowNow - a.glow);
        a.obj.position.lerp(a.pos, k);
        a.shown += (a.show - a.shown) * k;
        a.glowNow += (a.glow - a.glowNow) * k;
        const target = a.scale.clone().multiplyScalar(Math.max(0.0001, a.shown));
        a.obj.scale.lerp(target, k);
        a.obj.visible = a.shown > 0.02;
        if (a.mat) {
          const c = a.mat.color;
          if (Math.abs(c.r - a.color.r) + Math.abs(c.g - a.color.g) + Math.abs(c.b - a.color.b) > 1e-3) moving = true;
          c.lerp(a.color, k);
          if (a.mat instanceof THREE.MeshPhysicalMaterial) a.mat.emissive.copy(c).multiplyScalar(a.glowNow);
          else a.mat.opacity = 0.85 * a.shown;
        }
        if (d > 1e-3 || a.obj.scale.distanceTo(target) > 1e-3) moving = true;
      }
      renderer.clear();
      composer.render();
      renderer.clearDepth();
      renderer.render(labels, camera);
      idle = moving ? 0 : idle + 1;
      frame = visible && idle < 20 ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => {
      idle = 0;
      if (!frame && visible) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    controls.addEventListener('start', () => {
      userMoved = true;
      kick();
    });
    controls.addEventListener('change', kick);

    // enquadra a cena inteira; depois que a pessoa mexe na câmera, não mexemos mais
    let first = true;
    const fit = () => {
      // distância mínima para cada objeto visível caber, olhando pela direção escolhida
      const dir = viewDir.clone().normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
      const up = dir.clone().cross(right);
      const points = [...actors.values()].filter((a) => a.show > 0).map((a) => a.pos.clone().add(new THREE.Vector3(0, a.obj instanceof THREE.Mesh && a.scale.y > 1 ? a.scale.y : 0, 0)));
      if (!points.length) return;
      const bounds = new THREE.Box3().setFromPoints(points);
      const center = bounds.getCenter(new THREE.Vector3());
      const radius = bounds.getSize(new THREE.Vector3()).length() / 2 + 1;
      const tv = Math.tan((camera.fov * Math.PI) / 360);
      const th = tv * camera.aspect;
      const margin = 0.8;
      let dist = 3;
      for (const p of points) {
        const d = p.clone().sub(center);
        const z = d.dot(dir);
        dist = Math.max(dist, z + (Math.abs(d.dot(right)) + margin) / th, z + (Math.abs(d.dot(up)) + margin) / tv);
      }
      controls.target.copy(center);
      camGoal.copy(center).addScaledVector(dir, dist);
      // a primeira vez chega deslizando, de um pouco mais longe e de lado
      if (first && !reducedMotion()) {
        camera.position.copy(center).addScaledVector(dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.35), dist * 1.45);
        gliding = true;
      } else if (!gliding) camera.position.copy(camGoal);
      first = false;
      camera.lookAt(center);
      // névoa e sombra acompanham o tamanho da cena
      (scene.fog as THREE.Fog).near = dist + radius * 0.6;
      (scene.fog as THREE.Fog).far = dist + radius * 4 + 20;
      key.position.copy(center).add(new THREE.Vector3(radius * 0.7, radius * 1.6 + 4, radius * 0.9));
      key.target.position.copy(center);
      const sc = key.shadow.camera;
      sc.left = sc.bottom = -radius - 2;
      sc.right = sc.top = radius + 2;
      sc.near = 0.5;
      sc.far = radius * 5 + 20;
      sc.updateProjectionMatrix();
      rim.position.copy(center).add(new THREE.Vector3(-radius, radius * 0.8, -radius * 1.4));
      rim.target.position.copy(center);
    };
    const resize = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!userMoved) fit();
      kick();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) kick();
    });
    io.observe(el);

    apply.current = (i) => {
      update(i);
      kick();
    };
    update(index);
    // começa já no estado do passo atual, sem animar a entrada inteira
    for (const a of actors.values()) {
      a.obj.position.copy(a.pos);
      a.shown = a.show;
      a.glowNow = a.glow;
      a.obj.scale.copy(a.scale).multiplyScalar(Math.max(0.0001, a.shown));
      a.obj.visible = a.shown > 0.02;
      a.mat?.color.copy(a.color);
    }
    resize();
    kick();

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      for (const f of flights) f.label.material.map?.dispose();
      for (const d of disposables) d.dispose();
      renderer.domElement.remove();
      apply.current = () => {};
    };
    // a cena é montada de novo só quando a animação muda; o passo vem pelo apply
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anim]);

  useEffect(() => apply.current(index), [index]);

  return <div ref={host} className="stage3d" title="Arraste para girar; Ctrl + roda aproxima" />;
}
