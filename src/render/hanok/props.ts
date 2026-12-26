import { PACKAGING_MARK, resourcesOfPackaging, type ResourceId } from '../../data/resources';
import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import type { MatKey, PropKind } from '../../data/buildings/types';
import type { StageId } from '../../data/stages';
import type { PlacedProp } from '../../entities/BuildingLayout';
import { boxAt, seg } from './geometry';
import type { Appear, GenCtx, PartInput } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const G = 0.02; // 터 윗면

/** 시드로 모양을 바꾼 저폴리 돌 (비색인, position/normal만) */
function rockGeometry(seed: number): THREE.BufferGeometry {
  const r = mulberry32(seed);
  const g = new THREE.DodecahedronGeometry(0.5, 0);
  const p = g.attributes.position;
  const kx = 0.8 + r() * 0.5, ky = 0.5 + r() * 0.35, kz = 0.75 + r() * 0.45;
  const bump = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let b = bump.get(key);
    if (b === undefined) bump.set(key, (b = 0.82 + r() * 0.36));
    p.setXYZ(i, p.getX(i) * kx * b, Math.max(-0.32, p.getY(i)) * ky * b + 0.16 * ky, p.getZ(i) * kz * b);
  }
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  n.computeVertexNormals();
  return n;
}

interface PropCtx {
  /** 소품 로컬 좌표 부재 추가 */
  part(p: Omit<PartInput, 'stage' | 'order'> & { stage?: StageId; order?: number }): void;
  rand(): number;
  jitter(a: number): number;
  rock(i: number): string;
  params: Record<string, number>;
}

type PropGen = (c: PropCtx) => void;

const log = (c: PropCtx, a: THREE.Vector3, b: THREE.Vector3, d: number, mat: MatKey = 'rawWood', extra: Partial<PartInput> = {}) =>
  c.part({ geom: 'log', mat, matrix: seg(a, b, d, d), tint: 0.9 + c.jitter(0.1), appear: 'drop', dropH: 0.6, ...extra });


/** 시드 돌 한 덩이 (s = 지름 정도) */
const lump = (c: PropCtx, p: THREE.Vector3, s: number, i: number, mat: MatKey = 'rock', extra: Partial<PartInput> = {}, k: [number, number, number] = [1.2, 0.8, 1]) => {
  const m = new THREE.Matrix4().makeRotationY(c.rand() * 6.3);
  m.scale(V(s * k[0], s * k[1], s * k[2]));
  m.setPosition(p.x, p.y, p.z);
  c.part({ geom: c.rock(i), mat, matrix: m, tint: 0.84 + c.jitter(0.1), appear: 'drop', dropH: 0.5, ...extra });
};

/** 각진 돌 블록 (깎인 면) — 기울기 rz(옆으로), ry(돌림) */
const block = (c: PropCtx, x: number, y0: number, z: number, w: number, h: number, d: number, ry = 0, extra: Partial<PartInput> = {}) =>
  c.part({ geom: 'box', mat: 'rock', matrix: boxAt(x, y0 + h / 2, z, w, h, d, ry), tint: 0.84 + c.jitter(0.08), appear: 'rise', dropH: 0.5, ...extra });

/** 포장 표식 색 (PACKAGING_MARK를 켰을 때 자원마다) */
const MARK_MAT: Partial<Record<ResourceId, MatKey>> = { wood: 'wood', stone: 'stone', clay: 'clay', straw: 'thatch', tile: 'tileDark', hide: 'hide' };

const GENS: Record<PropKind, PropGen> = {
  /** 덕: 네 귀 말뚝 안에 통나무를 우물 정 자 모양으로 엇갈려 쌓아 말린다 */
  logCrib(c) {
    const len = c.params.len ?? 2.2, layers = c.params.layers ?? 6, per = 4, d = 0.24;
    const h = 0.12 + layers * d;
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      c.part({ geom: 'box', mat: 'stake', matrix: boxAt(x * (len / 2 + 0.08), (h + 0.35) / 2, z * (len / 2 + 0.08), 0.1, h + 0.35, 0.1, c.jitter(0.2)), appear: 'rise', dropH: 0.6 });
    }
    for (let k = 0; k < layers; k++) {
      const y = G + 0.12 + k * d;
      for (let i = 0; i < per; i++) {
        const o = -len / 2 + 0.15 + (i * (len - 0.3)) / (per - 1);
        const a = k % 2 ? V(o, y, -len / 2) : V(-len / 2, y, o);
        const b = k % 2 ? V(o, y, len / 2) : V(len / 2, y, o);
        log(c, a, b, d * 0.95, 'rawWood', { stockRank: k * per + i });
      }
    }
  },

  /** 장작더미: 짧게 쪼갠 장작을 줄 맞춰 쌓고 양끝을 말뚝으로 막는다 */
  woodpile(c) {
    const len = c.params.len ?? 2, rows = Math.round((c.params.h ?? 1) / 0.15), dep = c.params.depth ?? 0.55;
    const n = Math.floor((len - 0.2) / 0.155);
    for (const x of [-len / 2, len / 2]) {
      c.part({ geom: 'box', mat: 'stake', matrix: boxAt(x, rows * 0.075 + 0.15, 0, 0.08, rows * 0.15 + 0.3, 0.08), appear: 'rise', dropH: 0.5 });
    }
    let rank = 0;
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < n; i++) {
        const x = -len / 2 + 0.12 + i * 0.155 + (r % 2) * 0.07;
        if (x > len / 2 - 0.08) continue;
        const y = G + 0.075 + r * 0.142;
        c.part({
          geom: 'cyl6', mat: (i + r) % 3 ? 'split' : 'rawWood',
          matrix: seg(V(x, y, -dep / 2 + c.jitter(0.03)), V(x, y, dep / 2 + c.jitter(0.03)), 0.14, 0.14),
          tint: 0.88 + c.jitter(0.1), appear: 'drop', dropH: 0.4, stockRank: rank++,
        });
      }
    }
  },

  /** 모탕 + 꽂힌 도끼 */
  choppingBlock(c) {
    c.part({ geom: 'log', mat: 'rawWood', matrix: seg(V(0, G, 0), V(0, G + 0.45, 0), 0.62, 0.62), appear: 'rise', dropH: 0.4 });
    c.part({ geom: 'cyl8', mat: 'split', matrix: seg(V(0, G + 0.45, 0), V(0, G + 0.47, 0), 0.56, 0.56), appear: 'fade' });
    const m = new THREE.Matrix4().makeRotationZ(-0.6);
    m.premultiply(new THREE.Matrix4().makeTranslation(0.05, G + 0.47, 0.04));
    const handle = new THREE.Matrix4().makeTranslation(0, 0.33, 0).multiply(new THREE.Matrix4().makeScale(0.045, 0.7, 0.05));
    c.part({ geom: 'box', mat: 'wood', matrix: m.clone().multiply(handle), appear: 'drop', dropH: 0.6 });
    const head = new THREE.Matrix4().makeTranslation(0, 0.02, 0).multiply(new THREE.Matrix4().makeScale(0.2, 0.09, 0.035));
    c.part({ geom: 'box', mat: 'iron', matrix: m.clone().multiply(head), appear: 'drop', dropH: 0.6 });
    for (let i = 0; i < 3; i++) {
      const a = c.rand() * 6.3, rr = 0.5 + c.rand() * 0.2;
      c.part({ geom: 'cyl6', mat: 'split', matrix: seg(V(Math.cos(a) * rr, G + 0.06, Math.sin(a) * rr), V(Math.cos(a) * rr + 0.3, G + 0.06, Math.sin(a) * rr + 0.1), 0.12, 0.12), appear: 'drop', dropH: 0.3 });
    }
  },

  /** 뚜껑 달린 나무 궤짝 */
  chest(c) {
    const w = c.params.w ?? 0.9, d = c.params.d ?? 0.55, h = c.params.h ?? 0.55;
    c.part({ geom: 'box', mat: 'woodDark', matrix: boxAt(0, G + h / 2, 0, w, h, d), appear: 'drop', dropH: 0.5 });
    c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, G + h + 0.03, 0, w + 0.06, 0.06, d + 0.06), appear: 'drop', dropH: 0.4 });
    for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
      c.part({ geom: 'box', mat: 'iron', matrix: boxAt(x, G + h / 2, 0, 0.05, h + 0.02, d + 0.02), appear: 'fade' });
    }
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(0, G + h - 0.1, d / 2 + 0.012, 0.12, 0.12, 0.02), appear: 'fade' });
  },

  /** 통나무 적치 (터 닦기 때부터 놓아도 된다) */
  logPile(c) {
    const len = c.params.len ?? 2.4, n = c.params.n ?? 5, d = 0.28;
    let k = 0;
    for (let row = 0; k < n; row++) {
      const cnt = Math.max(1, 3 - row);
      for (let i = 0; i < cnt && k < n; i++, k++) {
        const z = (i - (cnt - 1) / 2) * d;
        const y = G + d / 2 + row * d * 0.86;
        log(c, V(-len / 2 + c.jitter(0.1), y, z), V(len / 2 + c.jitter(0.1), y, z), d, 'rawWood', { stockRank: k });
      }
    }
  },

  /** 가공 안 된 돌더미: 큰 돌이 아래, 작은 돌이 위 */
  rockPile(c) {
    const R = c.params.r ?? 1.2, n = c.params.n ?? 9;
    const rocks = Array.from({ length: n }, (_, i) => ({ s: 0.85 - (i / n) * 0.5 + c.jitter(0.08), i }));
    rocks.forEach(({ s, i }) => {
      const a = c.rand() * Math.PI * 2;
      const rr = (R - s / 2) * Math.sqrt((i + 0.5) / n) * 0.9;
      const y = G + (i > n * 0.6 ? s * 0.45 : 0);
      const m = new THREE.Matrix4().makeRotationY(c.rand() * 6.3);
      m.scale(V(s * 1.2, s, s));
      m.setPosition(Math.cos(a) * rr, y, Math.sin(a) * rr);
      c.part({ geom: c.rock(i), mat: 'rock', matrix: m, tint: 0.85 + c.jitter(0.12), appear: 'drop', dropH: 0.7, stockRank: i });
    });
  },

  /** 돌 다듬는 작업대 + 정과 망치 */
  workbench(c) {
    const w = c.params.w ?? 1.5, d = c.params.d ?? 0.7;
    for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) {
      c.part({ geom: 'box', mat: 'fieldstone', matrix: boxAt(x, G + 0.27, 0, 0.32, 0.54, d - 0.12), tint: 0.9 + c.jitter(0.06), appear: 'drop', dropH: 0.5 });
    }
    c.part({ geom: 'box', mat: 'stone', matrix: boxAt(0, G + 0.62, 0, w, 0.16, d), appear: 'drop', dropH: 0.5 });
    c.part({ geom: c.rock(5), mat: 'rock', matrix: boxAt(-0.15, G + 0.7, 0.02, 0.5, 0.35, 0.42), appear: 'drop', dropH: 0.4 });
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(0.35, G + 0.72, 0.12, 0.24, 0.025, 0.025, 0.4), appear: 'fade' });
    c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0.4, G + 0.725, -0.12, 0.36, 0.035, 0.035, -0.3), appear: 'fade' });
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(0.25, G + 0.74, -0.07, 0.07, 0.07, 0.15, -0.3), appear: 'fade' });
  },

  /** 반쯤 쪼갠 돌 */
  splitStone(c) {
    for (const [x, rot] of [[-0.3, 0.2], [0.32, -0.25]]) {
      const m = new THREE.Matrix4().makeRotationY(rot);
      m.scale(V(0.55, 0.62, 0.8));
      m.setPosition(x, G, 0);
      c.part({ geom: c.rock(7), mat: 'rock', matrix: m, tint: 0.9 + c.jitter(0.08), appear: 'drop', dropH: 0.5 });
    }
    for (let i = 0; i < 4; i++) {
      c.part({ geom: 'box', mat: 'rock', matrix: boxAt(c.jitter(0.5), G + 0.04, 0.35 + c.jitter(0.1), 0.1, 0.07, 0.08, c.rand() * 3), appear: 'fade' });
    }
  },

  /** 지게: A자 틀을 작대기로 받쳐 세웠다 */
  jige(c) {
    const H = 1.35, back = 0.32;
    const top = (s: number) => V(s * 0.12, G + H, -back);
    const foot = (s: number) => V(s * 0.24, G, 0);
    for (const s of [-1, 1]) c.part({ geom: 'box', mat: 'wood', matrix: seg(foot(s), top(s), 0.06, 0.06), appear: 'rise', dropH: 0.5 });
    for (const t of [0.25, 0.5, 0.78]) {
      const a = foot(-1).lerp(top(-1), t), b = foot(1).lerp(top(1), t);
      c.part({ geom: 'box', mat: 'wood', matrix: seg(a, b, 0.04, 0.05), appear: 'fade' });
    }
    for (const s of [-1, 1]) {
      const a = foot(s).lerp(top(s), 0.3);
      c.part({ geom: 'box', mat: 'wood', matrix: seg(a, a.clone().add(V(0, 0.18, 0.4)), 0.05, 0.05), appear: 'fade' });
    }
    c.part({ geom: 'box', mat: 'stake', matrix: seg(V(0, G, -back - 0.55), V(0, G + H * 0.8, -back + 0.03), 0.05, 0.05), appear: 'fade' });
  },

  /** 지붕만 있는 차양: 기둥 → 도리 → 서까래 → 이엉 (단계별로 함께 지어진다) */
  canopy(c) {
    const w = c.params.w ?? 3, d = c.params.d ?? 2.2, h = c.params.h ?? 2.1, low = h - 0.45;
    const yAt = (z: number) => G + low + ((z + d / 2) / d) * (h - low);
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
      c.part({ stage: 'plinth', order: 2000, geom: 'plinth', mat: 'fieldstone', matrix: boxAt(x, G + 0.08, z, 0.38, 0.16, 0.38), appear: 'drop', dropH: 0.5 });
      c.part({ stage: 'pillars', order: 2000, geom: 'log', mat: 'rawWood', matrix: seg(V(x, G + 0.16, z), V(x, yAt(z) - 0.1, z), 0.16, 0.16), appear: 'rise', dropH: 1 });
    }
    for (const z of [-d / 2, d / 2]) {
      c.part({ stage: 'frame', order: 2000, geom: 'log', mat: 'rawWood', matrix: seg(V(-w / 2 - 0.25, yAt(z) - 0.02, z), V(w / 2 + 0.25, yAt(z) - 0.02, z), 0.15, 0.15), appear: 'drop', dropH: 1 });
    }
    const nR = Math.max(3, Math.round(w / 0.55));
    for (let i = 0; i <= nR; i++) {
      const x = -w / 2 - 0.1 + ((w + 0.2) * i) / nR;
      c.part({ stage: 'rafters', order: 2000 + i, geom: 'log', mat: 'rawWood', matrix: seg(V(x, yAt(-d / 2 - 0.4) + 0.08, -d / 2 - 0.45), V(x, yAt(d / 2 + 0.4) + 0.08, d / 2 + 0.45), 0.08, 0.08), appear: 'slide', slide: V(0, 0, 1) });
    }
    const slope = Math.atan2(h - low, d);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeRotationX(-slope);
      m.scale(V(w + 0.7 - k * 0.1, 0.16, d + 1.0 - k * 0.15));
      m.setPosition(0, yAt(0) + 0.2 + k * 0.1, 0);
      c.part({ stage: 'roof', order: 2000 + k, geom: 'box', mat: 'thatch', matrix: m, tint: 0.94 + k * 0.04, appear: 'drop', dropH: 0.5 });
    }
  },

  /** 깃대 */
  flagPole(c) {
    const H = c.params.h ?? 6.5;
    c.part({ geom: 'box', mat: 'stone', matrix: boxAt(0, G + 0.15, 0, 0.55, 0.3, 0.55), appear: 'drop', dropH: 0.5 });
    c.part({ geom: 'cyl8', mat: 'pole', matrix: seg(V(0, G, 0), V(0, G + H, 0), 0.11, 0.11), appear: 'rise', dropH: 2 });
    c.part({ geom: 'cone', mat: 'iron', matrix: seg(V(0, G + H, 0), V(0, G + H + 0.3, 0), 0.14, 0.14), appear: 'fade' });
    c.part({ geom: 'box', mat: 'flag', matrix: boxAt(0.7, G + H - 0.7, 0, 1.3, 0.95, 0.03), appear: 'grow', growAxis: 'x', pivot: V(0, G + H - 0.7, 0) });
  },

  /** 박석: 납작하고 불규칙한 판석을 깐 마당 */
  paving(c) {
    const w = c.params.w ?? 6, d = c.params.d ?? 4;
    const nx = Math.max(1, Math.round(w / 0.8)), nz = Math.max(1, Math.round(d / 0.8));
    const cells: [number, number][] = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) cells.push([i, j]);
    // 건물 쪽(뒤)부터 바깥으로
    cells.sort((a, b) => a[1] - b[1] || Math.abs(a[0] - nx / 2) - Math.abs(b[0] - nx / 2));
    for (const [i, j] of cells) {
      const cw = w / nx, cd = d / nz;
      const x = -w / 2 + cw * (i + 0.5) + c.jitter(0.05), z = -d / 2 + cd * (j + 0.5) + c.jitter(0.05);
      c.part({
        geom: 'box', mat: 'stone',
        matrix: boxAt(x, G + 0.03 + c.jitter(0.01), z, cw - 0.06 + c.jitter(0.06), 0.06, cd - 0.06 + c.jitter(0.06), c.jitter(0.06)),
        tint: 0.84 + c.jitter(0.12), appear: 'fade', stagger: 0.012,
      });
    }
  },

  /** 돌을 들어 올리는 삼각 지주와 도르래 (load=1이면 돌이 매달려 있다) */
  derrick(c) {
    const h = c.params.h ?? 4.3, r = c.params.r ?? 1.35;
    const apex = V(0, G + h, 0);
    [0, 2.1, 4.2].forEach((a, i) => {
      const f = V(Math.cos(a + 0.4) * r, G, Math.sin(a + 0.4) * r);
      log(c, f, apex.clone().add(V(Math.cos(a + 0.4) * 0.06, 0.15, Math.sin(a + 0.4) * 0.06)), 0.15, 'rawWood', { order: 2000 + i });
    });
    c.part({ geom: 'cyl8', mat: 'rope', matrix: seg(apex.clone().add(V(0, -0.12, 0)), apex.clone().add(V(0, 0.12, 0)), 0.3, 0.3), appear: 'fade', order: 2010 });
    const py = G + h - 0.42;
    c.part({ geom: 'cyl8', mat: 'wood', matrix: seg(V(0, py, -0.05), V(0, py, 0.05), 0.4, 0.4), appear: 'fade', order: 2011 });
    c.part({ geom: 'box', mat: 'iron', matrix: seg(V(0, py, 0), V(0, G + h - 0.1, 0), 0.04, 0.04), appear: 'fade', order: 2012 });
    const hy = (c.params.load ?? 0) ? G + 1.25 : G + 1.9;
    c.part({ geom: 'box', mat: 'rope', matrix: seg(V(0.2, py, 0), V(0.2, hy + 0.55, 0), 0.035, 0.035), appear: 'fade', order: 2013 });
    for (const sz of [-0.28, 0.28]) c.part({ geom: 'box', mat: 'rope', matrix: seg(V(0.2, hy + 0.55, 0), V(0.2 + sz, hy + 0.3, sz * 0.8), 0.03, 0.03), appear: 'fade', order: 2014 });
    if (c.params.load ?? 0) block(c, 0.2, hy - 0.3, 0, 0.95, 0.6, 0.72, 0.3, { mat: 'stone', appear: 'drop', order: 2015 });
    else c.part({ geom: 'box', mat: 'iron', matrix: boxAt(0.2, hy + 0.25, 0, 0.12, 0.14, 0.05), appear: 'fade', order: 2015 });
    // 끌어당기는 줄과 말뚝
    c.part({ geom: 'box', mat: 'rope', matrix: seg(V(-0.2, py, 0), V(-r * 1.25, G + 0.45, 0.2), 0.035, 0.035), appear: 'fade', order: 2016 });
    c.part({ geom: 'box', mat: 'stake', matrix: boxAt(-r * 1.25, G + 0.3, 0.2, 0.1, 0.6, 0.1, 0.2), appear: 'rise', order: 2017 });
  },

  /** 크기별로 대충 쌓은 돌: 큰 것 · 중간 · 작은 것 세 무더기 (아래 켜부터 재고에 따라 늘고 준다) */
  stoneStack(c) {
    const sizes: [number, number, number][] = [[0.78, 0.42, 0.52], [0.52, 0.3, 0.36], [0.32, 0.2, 0.24]];
    const counts = [c.params.big ?? 6, c.params.mid ?? 9, c.params.small ?? 14];
    const xs = [-0.85, 0.15, 0.95];
    // 무더기마다 3켜까지, 아래 켜가 가장 넓다 (켜 안에서는 z로 줄 세우고 넘치면 x로 한 줄 더)
    const items: { g: number; layer: number; x: number; z: number }[] = [];
    for (let g = 0; g < 3; g++) {
      const n = counts[g];
      const per = [Math.ceil(n * 0.45), Math.ceil(n * 0.33)];
      const layerN = [per[0], Math.min(per[1], n - per[0]), Math.max(0, n - per[0] - per[1])];
      const [sw, , sd] = sizes[g];
      layerN.forEach((m, layer) => {
        const cols = Math.min(m, 3), rows = Math.ceil(m / cols);
        for (let i = 0; i < m; i++) {
          const ci = i % cols, ri = Math.floor(i / cols);
          items.push({
            g, layer,
            x: xs[g] + (ri - (rows - 1) / 2) * (sw * 0.55) + layer * 0.04,
            z: (ci - (cols - 1) / 2) * (sd + 0.05),
          });
        }
      });
    }
    items.sort((p, q) => p.layer - q.layer || p.g - q.g);
    items.forEach(({ g, layer, x, z }, rank) => {
      const [sw, sh, sd] = sizes[g];
      c.part({
        geom: 'box', mat: g === 0 ? 'rock' : 'stone',
        matrix: boxAt(x + c.jitter(0.03), G + (c.params.base ?? 0) + sh * (layer + 0.5), z + c.jitter(0.02), sw * 0.55 + c.jitter(0.04), sh, sd + c.jitter(0.04), Math.PI / 2 + c.jitter(0.1)),
        tint: 0.84 + c.jitter(0.1), appear: 'drop', dropH: 0.4, stockRank: rank,
      });
    });
  },


  /** 받침목(침목): 흙바닥 위에 나란히 깐 굵은 각목 — 그 위에 돌을 쌓는다 */
  sleepers(c) {
    const w = c.params.w ?? 5, d = c.params.d ?? 1.8, n = c.params.n ?? 4;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.2 + (i * (w - 0.4)) / Math.max(1, n - 1);
      c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(x + c.jitter(0.05), G + 0.08, c.jitter(0.05), 0.2, 0.16, d, c.jitter(0.04)), tint: 0.85 + c.jitter(0.08), appear: 'drop', dropH: 0.4 });
    }
  },

  /** 연장 받침돌: 위에 정 두 자루와 쐐기 몇 개, 옆에 자루 긴 쇠메를 기대 둔다 */
  toolStone(c) {
    lump(c, V(0, G, 0), 0.85, 6, 'fieldstone', {}, [1.1, 0.75, 0.9]);
    c.part({ geom: 'box', mat: 'stone', matrix: boxAt(0, G + 0.5, 0, 0.62, 0.08, 0.5, 0.2), appear: 'drop', dropH: 0.3 });
    // 정
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(-0.12, G + 0.56, 0.08, 0.32, 0.03, 0.03, 0.5), appear: 'fade' });
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(-0.05, G + 0.56, -0.12, 0.26, 0.025, 0.025, -0.25), appear: 'fade' });
    // 쐐기 (나무·쇠)
    for (let i = 0; i < 4; i++) {
      c.part({ geom: 'box', mat: i % 2 ? 'wood' : 'iron', matrix: boxAt(0.12 + (i % 2) * 0.1, G + 0.575, -0.15 + i * 0.09, 0.07, 0.07, 0.05, 0.3 + c.jitter(0.3)), appear: 'fade' });
    }
    // 쇠메: 받침돌에 기대 세운 긴 자루 + 쇠 머리
    log(c, V(0.6, G + 0.04, 0.32), V(0.36, G + 0.98, 0.18), 0.055, 'wood');
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(0.62, G + 0.11, 0.33, 0.2, 0.18, 0.32, -0.5), appear: 'fade' });
  },

  /** 들것: 두 장대 사이에 가로대를 대고 돌 몇 개를 얹었다 */
  stretcher(c) {
    const L = c.params.len ?? 2.2;
    for (const z of [-0.32, 0.32]) log(c, V(-L / 2, G + 0.1, z), V(L / 2, G + 0.1, z), 0.07, 'wood');
    for (let i = 0; i < 5; i++) {
      const x = -L / 2 + 0.45 + (i * (L - 0.9)) / 4;
      c.part({ geom: 'box', mat: 'wood', matrix: boxAt(x, G + 0.14, 0, 0.06, 0.04, 0.72), appear: 'fade' });
    }
    for (let i = 0; i < 3; i++) block(c, -0.3 + i * 0.32, G + 0.16, c.jitter(0.1), 0.3, 0.2, 0.26, c.rand() * 3, { mat: 'stone', appear: 'drop' });
  },

  /** 볏짚 낟가리: 볏단을 둥글게 눕혀 켜켜이 쌓고 꼭대기에 짚 고깔 (볏단 하나 = 재고 한 칸) */
  strawStack(c) {
    const R = c.params.r ?? 0.9, layers = c.params.layers ?? 5;
    let rank = 0;
    for (let k = 0; k < layers; k++) {
      const r = R * (1 - k * 0.14), y = G + 0.12 + k * 0.2;
      const n = Math.max(4, Math.round((Math.PI * 2 * r) / 0.32));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + k * 0.3;
        const p0 = V(Math.cos(a) * r * 0.25, y, Math.sin(a) * r * 0.25), p1 = V(Math.cos(a) * r, y - 0.05, Math.sin(a) * r);
        c.part({ geom: 'cyl6', mat: 'thatch', matrix: seg(p0, p1, 0.24, 0.2), tint: 0.9 + c.jitter(0.1), appear: 'drop', dropH: 0.4, stockRank: rank++ });
      }
    }
    c.part({ geom: 'cone', mat: 'thatch', matrix: seg(V(0, G + 0.1 + layers * 0.2, 0), V(0, G + 0.55 + layers * 0.2, 0), R * 0.9, R * 0.9), tint: 0.85, appear: 'drop', dropH: 0.4, stockRank: rank });
  },

  /** 흙 더미: 황토 봉우리를 겹쳐 쌓고 (봉우리 하나 = 재고 한 칸) 거적으로 반쯤 덮는다 (params.cover) */
  clayMound(c) {
    const R = c.params.r ?? 1, n = c.params.n ?? 8;
    for (let i = 0; i < n; i++) {
      const f = i / n, a = c.rand() * 6.3, rr = R * 0.55 * (1 - f) * Math.sqrt(c.rand());
      const s = R * (1.25 - f * 0.75);
      const m = new THREE.Matrix4().makeRotationY(c.rand() * 6.3);
      m.scale(V(s * 1.15, s * (0.55 + f * 0.6), s * 0.95));
      m.setPosition(Math.cos(a) * rr, G + f * R * 0.25, Math.sin(a) * rr * 0.8);
      c.part({ geom: 'dome', mat: 'hwangto', matrix: m, tint: 0.9 + c.jitter(0.08), appear: 'grow', growAxis: 'y', stockRank: i });
    }
    if (c.params.cover ?? 1) {
      // 거적: 뒤쪽 절반을 덮은 얇은 짚 깔개 두 장
      for (const [x, ry] of [[-R * 0.3, 0.25], [R * 0.35, -0.2]]) {
        const m = new THREE.Matrix4().makeRotationY(ry);
        m.multiply(new THREE.Matrix4().makeRotationX(-0.55));
        m.scale(V(R * 1.2, 0.05, R * 1.1));
        m.setPosition(x, G + R * 0.45, -R * 0.35);
        c.part({ geom: 'box', mat: 'mat', matrix: m, tint: 0.92 + c.jitter(0.08), appear: 'fade' });
      }
    }
  },

  /** 세워 쌓은 볏단: 묶은 볏단을 이삭이 위로 가게 촘촘히 세우고 그 위에 한 켜 더 (볏단 하나 = 재고 한 칸, 뒤·아래부터) */
  strawSheaves(c) {
    const w = c.params.w ?? 1.5, d = c.params.d ?? 3, layers = c.params.layers ?? 2, sp = 0.34, h = 0.8;
    const nx = Math.max(1, Math.floor(w / sp)), nz = Math.max(1, Math.floor(d / sp));
    let rank = 0;
    for (let k = 0; k < layers; k++) {
      const y = G + 0.14 + k * (h - 0.06);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const x = -w / 2 + sp * (i + 0.5) + (w - nx * sp) / 2 + c.jitter(0.03);
          const z = -d / 2 + sp * (j + 0.5) + (d - nz * sp) / 2 + c.jitter(0.03);
          const lean = V(c.jitter(0.05), 0, c.jitter(0.05));
          c.part({ geom: 'cyl6', mat: 'thatch', matrix: seg(V(x, y, z), V(x, y + h, z).add(lean), 0.3, 0.3), tint: 0.86 + c.jitter(0.12), appear: 'drop', dropH: 0.4, stockRank: rank++ });
        }
      }
    }
  },

  /** 나무 계단: 디딤돌 위에 옆판 두 장과 디딤판 (높은 바닥 문 앞) — 소품 z+ 쪽이 바깥, 위 끝이 z− */
  woodStairs(c) {
    const w = c.params.w ?? 1.1, H = c.params.h ?? 0.9, n = Math.max(2, Math.round(H / 0.22));
    const run = H * 1.25, z0 = -run / 2, z1 = run / 2;
    c.part({ geom: 'box', mat: 'fieldstone', matrix: boxAt(0, G + 0.08, z1 + 0.3, w + 0.2, 0.16, 0.5, c.jitter(0.05)), tint: 0.92, appear: 'drop', dropH: 0.4 });
    for (const x of [-w / 2, w / 2]) c.part({ geom: 'box', mat: 'woodDark', matrix: seg(V(x, G + 0.05, z1), V(x, G + H, z0), 0.07, 0.24), appear: 'drop', dropH: 0.4 });
    for (let k = 0; k < n; k++) {
      const t = (k + 1) / (n + 0.4);
      c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, G + H * t, z1 - run * t, w, 0.05, 0.28), tint: 0.88 + c.jitter(0.08), appear: 'drop', dropH: 0.3 });
    }
  },

  /** 기와 더미: 암키와를 세워 겹친 줄 (줄 하나 = 재고 한 칸) */
  tileStack(c) {
    const len = c.params.len ?? 1.6, rows = c.params.rows ?? 4;
    c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(0, G + 0.04, 0, len, 0.08, 0.75), appear: 'drop', dropH: 0.3 });
    let rank = 0;
    for (let r = 0; r < rows; r++) {
      const z = -0.27 + (r * 0.54) / Math.max(1, rows - 1);
      const n = Math.floor(len / 0.11);
      for (let i = 0; i < n; i += 3) {
        const x = -len / 2 + 0.08 + i * 0.11;
        const m = new THREE.Matrix4().makeRotationZ(-0.35);
        m.scale(V(0.33, 0.3, 0.24));
        m.setPosition(x + 0.15, G + 0.24, z);
        c.part({ geom: 'sukiwa', mat: 'tile', matrix: m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), tint: 0.9 + c.jitter(0.08), appear: 'drop', dropH: 0.3, stockRank: rank++ });
      }
    }
  },

  /**
   * 자재 창고 포장 더미 (params.pack: 0 포대 · 1 궤짝 · 2 묶음) — 자원 구분 없이 같은 포장 모양으로 차곡차곡.
   * 포대는 눕혀 쌓고, 궤짝은 벽돌처럼 엇갈려 쌓고, 묶음은 가로로 쌓아 올린다. 한 개 = 재고 한 칸 (아래 켜부터 찬다).
   * params: w·d (구역 크기), layers (켜 수)
   */
  packStack(c) {
    const pk = c.params.pack ?? 0;
    const w = c.params.w ?? 1.6, d = c.params.d ?? 1.6, layers = c.params.layers ?? 3;
    let rank = 0;
    const mark = (x: number, y: number, z: number, sx: number, sz: number, along: 'x' | 'z') => {
      if (!PACKAGING_MARK) return;
      const res = resourcesOfPackaging((['sack', 'crate', 'bundle'] as const)[pk]);
      const mat = MARK_MAT[res[rank % res.length]] ?? 'rope';
      const m = along === 'x' ? boxAt(x, y, z, 0.06, sx, sz) : boxAt(x, y, z, sz, sx, 0.06);
      c.part({ geom: 'box', mat, matrix: m, appear: 'fade', stockRank: rank });
    };
    if (pk === 0) {
      // 포대: 가마니 자루를 눕혀 (긴 쪽이 깊이 방향), 켜마다 반 칸씩 엇갈려
      const ux = 0.47, uz = 0.68, h = 0.25;
      const nx = Math.max(1, Math.floor(w / ux)), nz = Math.max(1, Math.floor(d / uz));
      for (let L = 0; L < layers; L++) {
        const off = L % 2 ? ux / 2 : 0, cnt = nx - (L % 2);
        for (let j = 0; j < nz; j++) for (let i = 0; i < cnt; i++) {
          const x = -w / 2 + ux / 2 + off + i * ux + c.jitter(0.02), z = -d / 2 + uz / 2 + j * uz, y = G + h / 2 + L * (h - 0.03);
          c.part({ geom: 'cyl8', mat: 'thatch', matrix: seg(V(x, y, z - uz / 2 + 0.04), V(x, y, z + uz / 2 - 0.04), ux - 0.03, h), tint: 0.8 + c.jitter(0.07), appear: 'drop', dropH: 0.4, stockRank: rank });
          mark(x, y + h * 0.3, z, 0.04, ux * 0.6, 'z');
          rank++;
        }
      }
      return;
    }
    if (pk === 1) {
      // 궤짝: 나무 상자를 벽돌처럼 (켜마다 반 개씩 어긋나게)
      const ux = 0.54, uz = 0.42, h = 0.38;
      const nx = Math.max(1, Math.floor(w / ux)), nz = Math.max(1, Math.floor(d / uz));
      for (let L = 0; L < layers; L++) {
        const off = L % 2 ? ux / 2 : 0, cnt = nx - (L % 2);
        for (let j = 0; j < nz; j++) for (let i = 0; i < cnt; i++) {
          const x = -w / 2 + ux / 2 + off + i * ux, z = -d / 2 + uz / 2 + j * uz, y = G + h / 2 + L * h;
          c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(x, y, z, ux - 0.05, h - 0.04, uz - 0.05, c.jitter(0.03)), tint: 1.05 + c.jitter(0.08), appear: 'drop', dropH: 0.35, stockRank: rank });
          // 두른 띠 두 줄 (짙은 나무) — 상자 모양이 읽히게
          for (const k of [-0.28, 0.28]) {
            c.part({ geom: 'box', mat: 'woodDark', matrix: boxAt(x + k * ux, y, z, 0.045, h - 0.02, uz - 0.03), tint: 0.9, appear: 'fade', stockRank: rank });
          }
          mark(x, y, z + uz / 2 - 0.01, 0.08, ux * 0.5, 'x');
          rank++;
        }
      }
      return;
    }
    // 묶음: 새끼줄로 두 군데 묶은 다발을 가로로 눕혀 쌓아 올린다 (켜마다 반 칸씩 얹혀 둥글게)
    const len = Math.min(w - 0.1, 1.45), dia = 0.32;
    const nx = Math.max(1, Math.floor(w / (len + 0.1))), nz = Math.max(1, Math.floor(d / dia));
    for (let L = 0; L < layers; L++) {
      const off = L % 2 ? dia / 2 : 0, cnt = nz - (L % 2);
      for (let i = 0; i < nx; i++) for (let j = 0; j < cnt; j++) {
        const x = -w / 2 + (len + 0.1) * (i + 0.5), z = -d / 2 + dia / 2 + off + j * dia, y = G + dia / 2 + L * dia * 0.86;
        c.part({ geom: 'cyl8', mat: 'lath', matrix: seg(V(x - len / 2, y, z), V(x + len / 2, y, z), dia - 0.02, dia - 0.02), tint: 0.86 + c.jitter(0.08), appear: 'drop', dropH: 0.35, stockRank: rank });
        for (const k of [-0.3, 0.3]) {
          c.part({ geom: 'cyl8', mat: 'rope', matrix: seg(V(x + k * len - 0.04, y, z), V(x + k * len + 0.04, y, z), dia + 0.03, dia + 0.03), tint: 0.55, appear: 'fade', stockRank: rank });
        }
        mark(x, y + dia * 0.45, z, 0.03, len * 0.15, 'z');
        rank++;
      }
    }
  },

  /** 쌀가마: 짚 가마니를 두세 켜로 (가마니 하나 = 재고 한 칸) */
  sackPile(c) {
    const at: [number, number, number][] = [[-0.45, 0, -0.2], [0.05, 0, -0.2], [0.55, 0, -0.2], [-0.45, 0, 0.3], [0.05, 0, 0.3], [0.55, 0, 0.3], [-0.2, 1, 0.05], [0.3, 1, 0.05], [0.05, 2, 0.05]];
    at.forEach(([x, k, z], i) => {
      c.part({ geom: 'cyl8', mat: 'thatch', matrix: seg(V(x, G + 0.17 + k * 0.3, z - 0.32), V(x, G + 0.17 + k * 0.3, z + 0.32), 0.48, 0.34), tint: 0.82 + c.jitter(0.08), appear: 'drop', dropH: 0.4, stockRank: i });
    });
  },

  /** 흙 체: 나무틀에 굵은 새끼 망을 친 큰 체를 받침대에 비스듬히 세웠다 */
  sieve(c) {
    const w = 1.1, h = 0.8, tilt = 0.95;
    const m0 = new THREE.Matrix4().makeRotationX(-tilt).setPosition(0, G + 0.05, 0);
    const P = (x: number, y: number) => V(x, y, 0).applyMatrix4(m0);
    // 틀
    for (const [a, b] of [[[-w / 2, 0], [w / 2, 0]], [[-w / 2, h], [w / 2, h]], [[-w / 2, 0], [-w / 2, h]], [[w / 2, 0], [w / 2, h]]] as [number, number][][]) {
      c.part({ geom: 'box', mat: 'wood', matrix: seg(P(a[0], a[1]), P(b[0], b[1]), 0.06, 0.06), appear: 'drop', dropH: 0.4 });
    }
    // 망 (가로·세로 새끼줄)
    for (let i = 1; i < 6; i++) c.part({ geom: 'box', mat: 'rope', matrix: seg(P(-w / 2 + (w * i) / 6, 0.03), P(-w / 2 + (w * i) / 6, h - 0.03), 0.015, 0.015), appear: 'fade' });
    for (let j = 1; j < 4; j++) c.part({ geom: 'box', mat: 'rope', matrix: seg(P(-w / 2 + 0.03, (h * j) / 4), P(w / 2 - 0.03, (h * j) / 4), 0.015, 0.015), appear: 'fade' });
    // 받침대 다리 두 개
    for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) log(c, V(x, G, -0.55), P(x, h - 0.05), 0.05, 'wood');
    // 체 아래 걸러진 고운 흙
    const m = new THREE.Matrix4().makeScale(0.9, 0.22, 0.6).setPosition(0, G, 0.2);
    c.part({ geom: 'dome', mat: 'hwangto', matrix: m, tint: 1.05, appear: 'grow', growAxis: 'y' });
  },

  /** 반죽 웅덩이: 둥근 흙 테두리 안에 물에 갠 젖은 흙 */
  mixPit(c) {
    const R = c.params.r ?? 0.9, n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const m = new THREE.Matrix4().makeRotationY(-a);
      m.scale(V(0.42, 0.22 + c.jitter(0.03), 0.3));
      m.setPosition(Math.cos(a) * R, G, Math.sin(a) * R);
      c.part({ geom: 'dome', mat: 'hwangto', matrix: m, tint: 0.88 + c.jitter(0.06), appear: 'grow', growAxis: 'y' });
    }
    c.part({ geom: 'cyl8', mat: 'mud', matrix: boxAt(0, G + 0.035, 0, R * 1.85, 0.04, R * 1.85), appear: 'fade' });
    c.part({ geom: 'cyl8', mat: 'wet', matrix: boxAt(0.15, G + 0.058, -0.1, R * 0.9, 0.01, R * 0.7), appear: 'fade' });
    // 반죽 막대
    log(c, V(R * 0.2, G + 0.06, R * 0.1), V(R * 1.25, G + 0.5, R * 0.55), 0.045, 'wood');
  },

  /** 삽 두 자루와 가래 하나를 벽에 기대 세웠다 (가래: 긴 자루 + 넓은 날 + 양쪽 줄) */
  shovels(c) {
    const lean = (x: number, len: number, bladeW: number, gae = false) => {
      const foot = V(x, G + 0.02, 0.32), top = V(x + 0.05, G + len, -0.08);
      c.part({ geom: 'box', mat: 'wood', matrix: seg(foot.clone().add(V(0, 0.22, -0.05)), top, 0.045, 0.045), appear: 'drop', dropH: 0.5 });
      const m = new THREE.Matrix4().makeRotationX(-0.25);
      m.scale(V(bladeW, 0.3, 0.03));
      m.setPosition(foot.x, G + 0.16, foot.z);
      c.part({ geom: 'box', mat: gae ? 'woodDark' : 'iron', matrix: m, appear: 'drop', dropH: 0.5 });
      if (gae) for (const s of [-1, 1]) c.part({ geom: 'box', mat: 'rope', matrix: seg(V(foot.x + s * bladeW * 0.45, G + 0.28, foot.z - 0.02), V(foot.x + s * 0.3, G + 0.9, 0.2), 0.02, 0.02), appear: 'fade' });
      if (!gae) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(top.x, top.y + 0.04, top.z, 0.16, 0.04, 0.04), appear: 'fade' });
    };
    lean(-0.45, 1.25, 0.24);
    lean(-0.12, 1.2, 0.22);
    lean(0.35, 1.6, 0.38, true);
  },

  /** 삼태기: 짚으로 엮은 쓰레받기 모양 바구니 몇 개 (하나는 흙이 담겼다) */
  baskets(c) {
    const one = (x: number, z: number, ry: number, full: boolean) => {
      const m = new THREE.Matrix4().makeRotationY(ry);
      const P = (px: number, py: number, pz: number) => V(px, py, pz).applyMatrix4(m).add(V(x, 0, z));
      c.part({ geom: 'box', mat: 'thatch', matrix: seg(P(0, G + 0.03, -0.2), P(0, G + 0.03, 0.22), 0.42, 0.04, UPV), tint: 0.95, appear: 'drop', dropH: 0.3 });
      for (const s of [-1, 1]) c.part({ geom: 'box', mat: 'thatch', matrix: seg(P(s * 0.2, G + 0.03, -0.2), P(s * 0.2, G + 0.12, 0.2), 0.04, 0.18), tint: 0.9, appear: 'fade' });
      c.part({ geom: 'box', mat: 'thatch', matrix: seg(P(-0.2, G + 0.16, -0.2), P(0.2, G + 0.16, -0.2), 0.04, 0.26), tint: 0.9, appear: 'fade' });
      if (full) { const k = new THREE.Matrix4().makeScale(0.36, 0.14, 0.32); k.setPosition(P(0, G + 0.05, -0.02)); c.part({ geom: 'dome', mat: 'hwangto', matrix: k, appear: 'grow', growAxis: 'y' }); }
    };
    one(-0.25, 0.05, 0.3, true);
    one(0.3, -0.1, -0.4, false);
  },

  /** 고기 말리는 덕: 기둥 둘에 가로대, 짚끈에 매단 고기 덩이 (재고에 따라 늘고 준다) */
  meatRack(c) {
    const len = c.params.len ?? 2, h = 1.55;
    for (const x of [-len / 2, len / 2]) log(c, V(x, G, 0), V(x, G + h + 0.1, 0), 0.07, 'rawWood');
    log(c, V(-len / 2 - 0.1, G + h, 0), V(len / 2 + 0.1, G + h, 0), 0.06, 'rawWood');
    const n = c.params.n ?? 6;
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.22 + (i * (len - 0.44)) / Math.max(1, n - 1);
      const drop = 0.28 + c.jitter(0.08);
      c.part({ geom: 'box', mat: 'rope', matrix: seg(V(x, G + h, 0), V(x, G + h - drop, 0), 0.015, 0.015), appear: 'fade', stockRank: i });
      const m = new THREE.Matrix4().makeRotationY(c.rand() * 3);
      m.scale(V(0.17, 0.24 + c.jitter(0.04), 0.12));
      m.setPosition(x, G + h - drop - 0.2, 0);
      c.part({ geom: 'dome', mat: 'meat', matrix: m.multiply(new THREE.Matrix4().makeRotationX(Math.PI)), tint: 0.85 + c.jitter(0.12), appear: 'fade', stockRank: i });
    }
  },

  /** 가죽 틀: 나무틀에 가죽을 펴서 끈으로 당겨 말린다 (비스듬히 세움) */
  hideFrame(c) {
    const w = c.params.w ?? 1.1, h = c.params.h ?? 1.2, tilt = 0.35;
    const m0 = new THREE.Matrix4().makeRotationX(-tilt).setPosition(0, G + 0.05, 0);
    const P = (x: number, y: number, z = 0) => V(x, y, z).applyMatrix4(m0);
    for (const [a, b] of [[[-w / 2, 0], [w / 2, 0]], [[-w / 2, h], [w / 2, h]], [[-w / 2, -0.05], [-w / 2, h + 0.1]], [[w / 2, -0.05], [w / 2, h + 0.1]]] as [number, number][][]) {
      log(c, P(a[0], a[1]), P(b[0], b[1]), 0.05, 'rawWood');
    }
    // 가죽 (둥글게 오린 판) + 당기는 끈
    const k = new THREE.Matrix4().makeScale(w * 0.78, h * 0.8, 0.02);
    k.premultiply(m0).setPosition(P(0, h / 2, -0.01));
    const rk = c.params.rank ?? 0;
    c.part({ geom: 'cyl8', mat: 'hide', matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).premultiply(k), tint: 0.95 + c.jitter(0.05), appear: 'fade', stockRank: rk });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ix = Math.cos(a) * w * 0.36, iy = h / 2 + Math.sin(a) * h * 0.37;
      const ox = Math.sign(ix || 1) * w * 0.5 * (Math.abs(Math.cos(a)) > 0.4 ? 1 : 0.6), oy = Math.abs(Math.cos(a)) > 0.4 ? iy : iy > h / 2 ? h : 0;
      c.part({ geom: 'box', mat: 'rope', matrix: seg(P(ix, iy, -0.01), P(ox, oy, 0), 0.012, 0.012), appear: 'fade', stockRank: rk });
    }
    // 뒤 버팀대
    log(c, P(0, h * 0.9), V(0, G, -0.75), 0.045, 'rawWood');
  },

  /** 활 걸이: 벽에 기댄 시렁에 활 두 자루와 화살통 */
  bowRack(c) {
    log(c, V(-0.5, G, 0.15), V(-0.5, G + 1.4, -0.05), 0.05, 'wood');
    log(c, V(0.5, G, 0.15), V(0.5, G + 1.4, -0.05), 0.05, 'wood');
    log(c, V(-0.6, G + 1.2, -0.02), V(0.6, G + 1.2, -0.02), 0.045, 'wood');
    // 활: 걸이에 매단 휜 막대 (위·아래 두 토막) + 시위
    for (const x of [-0.22, 0.2]) {
      const top = V(x, G + 1.25, 0.02), mid = V(x + 0.02, G + 0.85, 0.12), bot = V(x, G + 0.45, 0.02);
      log(c, top, mid, 0.025, 'woodDark');
      log(c, mid, bot, 0.025, 'woodDark');
      c.part({ geom: 'box', mat: 'rope', matrix: seg(top, bot, 0.008, 0.008), appear: 'fade' });
    }
    // 화살통: 원통에 화살 깃
    const q = V(0.45, G, 0.25);
    c.part({ geom: 'cyl8', mat: 'hide', matrix: seg(q, q.clone().add(V(-0.06, 0.7, -0.08)), 0.13, 0.13), appear: 'drop', dropH: 0.4 });
    for (let i = 0; i < 4; i++) c.part({ geom: 'box', mat: 'paper', matrix: seg(q.clone().add(V(-0.06 + (i % 2) * 0.04, 0.68, -0.08 + (i > 1 ? 0.03 : -0.02))), q.clone().add(V(-0.07 + (i % 2) * 0.04, 0.86, -0.1 + (i > 1 ? 0.03 : -0.02))), 0.02, 0.04), appear: 'fade' });
  },

  /** 생선 덕장: 두 기둥에 가로대, 새끼줄에 생선을 줄줄이 꿰어 건다 (저장량에 따라 늘고 준다) */
  fishRack(c) {
    const len = c.params.len ?? 2, h = 1.6;
    for (const x of [-len / 2, len / 2]) log(c, V(x, G, 0), V(x, G + h + 0.1, 0), 0.07, 'rawWood');
    log(c, V(-len / 2 - 0.1, G + h, 0), V(len / 2 + 0.1, G + h, 0), 0.055, 'bamboo');
    const n = c.params.n ?? 8;
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.18 + (i * (len - 0.36)) / Math.max(1, n - 1);
      const drop = 0.12 + c.jitter(0.04);
      c.part({ geom: 'box', mat: 'rope', matrix: seg(V(x, G + h, 0), V(x, G + h - drop, 0), 0.012, 0.012), appear: 'fade', stockRank: i });
      // 머리를 위로 매단 생선: 둥근 몸(반구 둘) + 납작한 꼬리
      const y = G + h - drop - 0.17, yaw = c.rand() * 3, k = 0.9 + c.jitter(0.12);
      for (const flip of [false, true]) {
        const m = new THREE.Matrix4().makeRotationY(yaw).scale(V(0.06 * k, 0.17 * k, 0.03 * k)).setPosition(x, y, 0);
        if (flip) m.multiply(new THREE.Matrix4().makeRotationX(Math.PI));
        c.part({ geom: 'dome', mat: 'fish', matrix: m, tint: 0.9 + c.jitter(0.1), appear: 'fade', stockRank: i });
      }
      const t = new THREE.Matrix4().makeRotationY(yaw).scale(V(0.07 * k, 0.09 * k, 0.012)).setPosition(x, y - 0.21 * k, 0);
      c.part({ geom: 'cone', mat: 'fish', matrix: t, tint: 0.8, appear: 'fade', stockRank: i });
    }
  },

  /** 그물: 벽에 기대 세운 두 막대에 늘어뜨린 그물과 찌(박) 몇 개 */
  netHang(c) {
    log(c, V(-0.55, G, 0.2), V(-0.55, G + 1.6, -0.02), 0.04, 'wood');
    log(c, V(0.55, G, 0.2), V(0.55, G + 1.6, -0.02), 0.04, 'wood');
    log(c, V(-0.65, G + 1.5, 0), V(0.65, G + 1.5, 0), 0.04, 'wood');
    // 늘어진 그물: 위가 넓고 아래로 좁아지는 얇은 판 세 겹
    for (let i = 0; i < 3; i++) {
      const y = G + 1.45 - i * 0.42, w = 1.15 - i * 0.18;
      c.part({ geom: 'box', mat: 'net', matrix: boxAt(c.jitter(0.04), y - 0.2, 0.04 + i * 0.03, w, 0.44, 0.02, 0), tint: 0.9 + c.jitter(0.1), appear: 'fade' });
    }
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Matrix4().makeScale(0.07, 0.05, 0.07).setPosition(-0.45 + i * 0.3, G + 1.38, 0.05);
      c.part({ geom: 'cyl8', mat: 'paper', matrix: m, tint: 0.85, appear: 'fade' });
    }
  },

  /** 기대 세운 낚싯대 세 자루 (대나무) */
  rodLean(c) {
    for (let i = 0; i < 3; i++) {
      const x = -0.3 + i * 0.28 + c.jitter(0.05);
      c.part({ geom: 'box', mat: 'bamboo', matrix: seg(V(x, G, 0.55 + c.jitter(0.08)), V(x + c.jitter(0.15), G + 2.4 + c.jitter(0.2), 0.02), 0.03, 0.03), tint: 0.9 + c.jitter(0.1), appear: 'drop', dropH: 0.5 });
    }
  },

  /** 통발: 대나무로 엮은 원통 (한쪽은 깔때기 입구, 한쪽은 묶은 끝) — 눕혀 둔다 */
  fishTrap(c) {
    const L = 0.75, r = 0.2;
    const body = new THREE.Matrix4().makeRotationZ(Math.PI / 2).scale(V(r * 2, L, r * 2)).setPosition(0, G + r, 0);
    c.part({ geom: 'cyl8', mat: 'bamboo', matrix: body, tint: 0.85 + c.jitter(0.1), appear: 'drop', dropH: 0.3 });
    // 테 (진한 줄 세 개)
    for (const x of [-L * 0.35, 0, L * 0.35]) c.part({ geom: 'cyl8', mat: 'rope', matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 2).scale(V(r * 2.08, 0.03, r * 2.08)).setPosition(x, G + r, 0), appear: 'fade' });
    // 묶은 끝 (원뿔)
    c.part({ geom: 'cone', mat: 'bamboo', matrix: new THREE.Matrix4().makeRotationZ(-Math.PI / 2).scale(V(r * 1.6, 0.25, r * 1.6)).setPosition(L / 2 + 0.12, G + r, 0), tint: 0.8, appear: 'fade' });
  },

  /** 큰 광주리: 납작한 대바구니에 생선 몇 마리 */
  basket(c) {
    c.part({ geom: 'cyl8', mat: 'bamboo', matrix: new THREE.Matrix4().makeScale(0.75, 0.2, 0.75).setPosition(0, G + 0.1, 0), tint: 0.9, appear: 'drop', dropH: 0.3 });
    c.part({ geom: 'cyl8', mat: 'rope', matrix: new THREE.Matrix4().makeScale(0.78, 0.04, 0.78).setPosition(0, G + 0.2, 0), appear: 'fade' });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Matrix4().makeRotationY(c.rand() * 6).scale(V(0.17, 0.05, 0.05)).setPosition(c.jitter(0.12), G + 0.2, c.jitter(0.12));
      c.part({ geom: 'dome', mat: 'fish', matrix: m, tint: 0.9 + c.jitter(0.1), appear: 'fade' });
    }
  },


  /** 서안: 낮은 앉은뱅이 책상 (펼친 책 한 권) + 앉는 쪽에 방석 */
  seoan(c) {
    const seat = c.params.seat ?? 1, teacher = !!c.params.teacher;
    const w = teacher ? 1.0 : 0.82, d = teacher ? 0.46 : 0.38, h = 0.3;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      c.part({ geom: 'box', mat: 'woodDark', matrix: boxAt(sx * (w / 2 - 0.05), G + h / 2, sz * (d / 2 - 0.05), 0.045, h, 0.045), appear: 'drop', dropH: 0.3 });
    }
    c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, G + h + 0.02, 0, w, 0.04, d), appear: 'drop', dropH: 0.3 });
    // 펼친 책 (두 쪽) — 앉는 사람 쪽으로 펼친다
    for (const k of [-1, 1]) c.part({ geom: 'box', mat: 'paper', matrix: boxAt(k * 0.1, G + h + 0.05, seat * 0.02, 0.19, 0.012, 0.26, k * 0.06), appear: 'fade' });
    // 벼루·붓 (훈장 서안은 책 한 권 더)
    c.part({ geom: 'box', mat: 'hearth', matrix: boxAt(w / 2 - 0.13, G + h + 0.055, -seat * 0.08, 0.12, 0.03, 0.16), appear: 'fade' });
    c.part({ geom: 'cyl6', mat: 'woodDark', matrix: seg(V(-w / 2 + 0.08, G + h + 0.05, -seat * 0.1), V(-w / 2 + 0.3, G + h + 0.05, -seat * 0.08), 0.015, 0.015), appear: 'fade' });
    if (teacher) c.part({ geom: 'box', mat: 'jangpan', matrix: boxAt(-w / 2 + 0.2, G + h + 0.07, -seat * 0.02, 0.2, 0.05, 0.28), appear: 'fade' });
    // 방석
    c.part({ geom: 'box', mat: teacher ? 'flag' : 'mat', matrix: boxAt(0, G + 0.03, seat * (d / 2 + 0.33), 0.5, 0.05, 0.5), appear: 'fade' });
  },

  /** 벽에 건 회초리: 못 하나에 가는 싸리 회초리 묶음 */
  hoechori(c) {
    const y = G + 1.35;
    c.part({ geom: 'cyl6', mat: 'iron', matrix: seg(V(0, y, -0.02), V(0, y, 0.06), 0.02, 0.02), appear: 'fade' });
    for (let i = 0; i < 3; i++) {
      const a = V(0, y, 0.05), b = V(-0.08 + i * 0.08 + c.jitter(0.02), y - 0.62, 0.06);
      c.part({ geom: 'cyl6', mat: 'lath', matrix: seg(a, b, 0.014, 0.014), appear: 'fade' });
    }
  },

  /** 책장: 두 칸 선반에 쌓은 책 */
  bookshelf(c) {
    const w = 1.3, d = 0.34, h = 1.2;
    c.part({ geom: 'box', mat: 'woodDark', matrix: boxAt(0, G + h / 2, -d / 2 + 0.02, w, h, 0.03), appear: 'drop', dropH: 0.4 });
    for (const sx of [-1, 1]) c.part({ geom: 'box', mat: 'woodDark', matrix: boxAt(sx * w / 2, G + h / 2, 0, 0.04, h, d), appear: 'drop', dropH: 0.4 });
    for (let k = 0; k < 3; k++) {
      const y = G + 0.05 + k * 0.55;
      c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, y, 0, w, 0.03, d), appear: 'drop', dropH: 0.3 });
      if (k === 2) break;
      let x = -w / 2 + 0.08;
      while (x < w / 2 - 0.12) {
        const n = 2 + Math.floor(c.rand() * 5), bw = 0.18 + c.rand() * 0.08;
        c.part({ geom: 'box', mat: c.rand() < 0.5 ? 'jangpan' : 'paper', matrix: boxAt(x + bw / 2, y + 0.015 + n * 0.012, 0, bw, n * 0.024, 0.26), appear: 'fade', stagger: 0.03 });
        x += bw + 0.05;
      }
    }
  },

  /** 마당 나무: 굵은 줄기 + 동글동글한 잎 덩이 몇 개 */
  yardTree(c) {
    const H = c.params.h ?? 5;
    const top = V(c.jitter(0.25), G + H * 0.55, c.jitter(0.25));
    c.part({ geom: 'log', mat: 'rawWood', matrix: seg(V(0, G, 0), top, 0.42, 0.42), appear: 'rise', dropH: 1 });
    c.part({ geom: 'log', mat: 'rawWood', matrix: seg(top, V(top.x + 0.9, G + H * 0.75, top.z + 0.3), 0.2, 0.2), appear: 'rise', dropH: 1 });
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1 + c.rand(), r = i === 0 ? 0 : 1.1 + c.rand() * 0.6;
      const s = (i === 0 ? 3.2 : 2.1 + c.rand() * 0.8);
      const m = new THREE.Matrix4().makeScale(s, s * 0.78, s);
      m.setPosition(top.x + Math.cos(a) * r, G + H * (i === 0 ? 0.86 : 0.68 + c.rand() * 0.16), top.z + Math.sin(a) * r);
      c.part({ geom: 'dome', mat: 'leaf', matrix: m.multiply(new THREE.Matrix4().makeTranslation(0, -0.18, 0)), tint: 0.86 + c.jitter(0.12), appear: 'fade', stagger: 0.05 });
    }
  },

  /** 짚 허수아비: 말뚝 + 가로 팔 + 볏짚 몸통·머리 (찌르기 연습) */
  scarecrow(c) {
    c.part({ geom: 'cyl6', mat: 'stake', matrix: seg(V(0, G - 0.1, 0), V(0, G + 1.75, 0), 0.09, 0.09), appear: 'rise', dropH: 0.8 });
    c.part({ geom: 'cyl6', mat: 'stake', matrix: seg(V(-0.55, G + 1.35, 0), V(0.55, G + 1.35, 0), 0.06, 0.06), appear: 'drop', dropH: 0.5 });
    const body = new THREE.Matrix4().makeScale(0.46, 0.8, 0.36); body.setPosition(0, G + 1.05, 0);
    c.part({ geom: 'cyl8', mat: 'thatch', matrix: body, tint: 0.95 + c.jitter(0.06), appear: 'drop', dropH: 0.5 });
    const head = new THREE.Matrix4().makeScale(0.34, 0.3, 0.32); head.setPosition(0, G + 1.62, 0);
    c.part({ geom: 'dome', mat: 'thatch', matrix: head, appear: 'drop', dropH: 0.5 });
    // 허리 새끼 띠
    c.part({ geom: 'cyl8', mat: 'rope', matrix: boxAt(0, G + 0.95, 0, 0.5, 0.05, 0.4), appear: 'fade' });
  },

  /** 창 걸이: 두 기둥 사이 가로대에 붉은 자루 당파를 세워 둔다 */
  spearRack(c) {
    const len = c.params.len ?? 2.2, n = c.params.n ?? 5;
    for (const sx of [-1, 1]) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(sx * len / 2, G + 0.75, 0, 0.1, 1.5, 0.1), appear: 'rise', dropH: 0.6 });
    for (const y of [0.25, 1.3]) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, G + y, 0, len + 0.1, 0.07, 0.08), appear: 'drop', dropH: 0.4 });
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.25 + (i * (len - 0.5)) / Math.max(1, n - 1);
      const lean = 0.12;
      const a = V(x, G + 0.05, -0.08), b = V(x, G + 3.1, -0.08 - lean);
      c.part({ geom: 'cyl6', mat: 'lacquer', matrix: seg(a, b, 0.045, 0.045), appear: 'drop', dropH: 0.6, stagger: 0.06 });
      // 세 갈래 날
      for (const k of [-1, 0, 1]) c.part({ geom: 'cone', mat: 'iron', matrix: seg(V(x + k * 0.1, G + 3.1, -0.08 - lean), V(x + k * 0.13, G + 3.45 - Math.abs(k) * 0.12, -0.08 - lean * 1.1), 0.04, 0.04), appear: 'fade' });
      c.part({ geom: 'box', mat: 'iron', matrix: boxAt(x, G + 3.1, -0.08 - lean, 0.26, 0.03, 0.03), appear: 'fade' });
      // 날 밑 붉은 술
      const t = new THREE.Matrix4().makeScale(0.12, 0.16, 0.12); t.setPosition(x, G + 2.95, -0.08 - lean);
      c.part({ geom: 'dome', mat: 'flag', matrix: t, appear: 'fade' });
    }
  },

  /** 북 받침대: 네 다리 틀 위에 큰 북을 비스듬히 + 북채 둘 */
  drum(c) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'lacquer', matrix: boxAt(sx * 0.55, G + 0.55, sz * 0.4, 0.09, 1.1, 0.09), appear: 'rise', dropH: 0.5 });
    for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'lacquer', matrix: boxAt(0, G + 1.05, sz * 0.4, 1.2, 0.08, 0.08), appear: 'drop', dropH: 0.4 });
    const body = new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.35);
    body.scale(V(1.0, 0.62, 1.0)); body.setPosition(0, G + 1.45, 0);
    c.part({ geom: 'cyl8', mat: 'lacquer', matrix: body, appear: 'drop', dropH: 0.6 });
    for (const k of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.35);
      m.scale(V(0.94, 0.02, 0.94));
      m.setPosition(0, G + 1.45 + k * Math.cos(0.35) * 0.31 * -Math.sin(0.35) * 0 + k * 0.1, k * 0.3);
      c.part({ geom: 'cyl8', mat: 'drumSkin', matrix: m, appear: 'fade' });
    }
    for (const sx of [-0.2, 0.2]) c.part({ geom: 'cyl6', mat: 'wood', matrix: seg(V(sx, G + 1.0, 0.45), V(sx + 0.08, G + 1.02, 0.95), 0.035, 0.035), appear: 'fade' });
  },

  /** 활쏘기 과녁: 두 다리 위 널판 과녁 (가운데 붉은 동그라미) */
  archeryTarget(c) {
    for (const sx of [-1, 1]) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(sx * 0.6, G + 0.9, -0.12, 0.08, 1.8, 0.08), appear: 'rise', dropH: 0.6 });
    const board = new THREE.Matrix4().makeRotationX(-0.12); board.scale(V(1.4, 1.5, 0.05)); board.setPosition(0, G + 1.1, 0);
    c.part({ geom: 'box', mat: 'target', matrix: board, appear: 'drop', dropH: 0.5 });
    const ring = new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.12); ring.scale(V(0.55, 0.02, 0.55)); ring.setPosition(0, G + 1.15, 0.035);
    c.part({ geom: 'cyl8', mat: 'flag', matrix: ring, appear: 'fade' });
  },


  // ───────────── 부지 부속 건물·장식 (data/plotAddons) ─────────────

  /** 장독대: 낮은 돌단 + 크고 작은 장독 (뚜껑) — params n 장독 수, w·d 단 크기 */
  jangdok(c) {
    const w = c.params.w ?? 2.2, d = c.params.d ?? 1.4, n = c.params.n ?? 7, h = 0.28;
    // 돌단: 둘레 막돌 + 위 판판한 흙
    let k = 0;
    for (let x = -w / 2; x <= w / 2 + 1e-6; x += 0.42) for (const z of [-d / 2, d / 2]) lump(c, V(x, G, z), 0.36, k++, 'rock', { appear: 'rise' }, [1.1, 0.75, 0.9]);
    for (let z = -d / 2 + 0.42; z < d / 2 - 0.2; z += 0.42) for (const x of [-w / 2, w / 2]) lump(c, V(x, G, z), 0.36, k++, 'rock', { appear: 'rise' }, [0.9, 0.75, 1.1]);
    c.part({ geom: 'box', mat: 'hwangto', matrix: boxAt(0, G + h / 2, 0, w - 0.1, h, d - 0.1), appear: 'rise', dropH: 0.3 });
    const cols = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const row = i < cols ? -1 : 1, ci = i < cols ? i : i - cols, nc = i < cols ? cols : n - cols;
      const big = row === -1 ? 1 : 0.72;
      const r = (0.26 + c.rand() * 0.05) * big, hh = (0.62 + c.rand() * 0.12) * big;
      const x = (ci - (nc - 1) / 2) * ((w - 0.4) / Math.max(1, nc - 0.5)) + c.jitter(0.04), z = row * d * 0.22;
      const body = new THREE.Matrix4().makeScale(r * 2, hh, r * 2); body.setPosition(x, G + h + hh / 2, z);
      c.part({ geom: 'cyl8', mat: 'jar', matrix: body, tint: 0.85 + c.jitter(0.12), appear: 'drop', dropH: 0.4 });
      const belly = new THREE.Matrix4().makeScale(r * 2.3, hh * 0.5, r * 2.3); belly.setPosition(x, G + h + hh * 0.55, z);
      c.part({ geom: 'dome', mat: 'jar', matrix: belly, tint: 0.85 + c.jitter(0.12), appear: 'drop', dropH: 0.4 });
      const lid = new THREE.Matrix4().makeScale(r * 1.9, 0.1 * big, r * 1.9); lid.setPosition(x, G + h + hh, z);
      c.part({ geom: 'dome', mat: 'jar', matrix: lid, tint: 0.7, appear: 'fade' });
    }
  },

  /** 텃밭: 낮은 둑 + 두둑 줄 + 줄마다 채소 포기 (w·d) */
  vegBed(c) {
    const w = c.params.w ?? 3, d = c.params.d ?? 2;
    c.part({ geom: 'box', mat: 'soil', matrix: boxAt(0, G + 0.04, 0, w, 0.08, d), tint: 0.9, appear: 'fade', buried: true });
    const rows = Math.max(2, Math.floor(d / 0.5));
    for (let r = 0; r < rows; r++) {
      const z = -d / 2 + 0.25 + (r * (d - 0.5)) / Math.max(1, rows - 1);
      c.part({ geom: 'box', mat: 'soil', matrix: boxAt(0, G + 0.1, z, w - 0.2, 0.1, 0.28), tint: 0.8, appear: 'rise', dropH: 0.2 });
      for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.38) {
        const m = new THREE.Matrix4().makeScale(0.3 + c.rand() * 0.08, 0.22, 0.3); m.setPosition(x + c.jitter(0.04), G + 0.14, z);
        c.part({ geom: 'dome', mat: 'veg', matrix: m, tint: 0.85 + c.jitter(0.15), appear: 'fade', stagger: 0.01 });
      }
    }
    // 둘레 낮은 대나무 울 (귀마다 말뚝)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.part({ geom: 'cyl6', mat: 'bamboo', matrix: seg(V((sx * w) / 2, 0, (sz * d) / 2), V((sx * w) / 2, G + 0.36, (sz * d) / 2), 0.04, 0.04), appear: 'rise', dropH: 0.2 });
    for (const [ax, az, bx, bz] of [[-w / 2, -d / 2, w / 2, -d / 2], [-w / 2, d / 2, w / 2, d / 2], [-w / 2, -d / 2, -w / 2, d / 2], [w / 2, -d / 2, w / 2, d / 2]]) {
      c.part({ geom: 'cyl6', mat: 'bamboo', matrix: seg(V(ax, G + 0.3, az), V(bx, G + 0.3, bz), 0.025, 0.025), appear: 'fade' });
    }
  },

  /** 닭장: 네 기둥 위 짚 지붕, 둘레 대나무 살, 횃대 + 닭 몇 마리 */
  coop(c) {
    const w = 1.4, d = 1.0, h = 1.1;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(sx * w / 2, h / 2, sz * d / 2, 0.08, h, 0.08), appear: 'rise', dropH: 0.5 });
    for (let x = -w / 2 + 0.12; x < w / 2; x += 0.14) for (const z of [-d / 2, d / 2]) c.part({ geom: 'cyl6', mat: 'bamboo', matrix: seg(V(x, G, z), V(x, G + 0.8, z), 0.025, 0.025), appear: 'rise', dropH: 0.3, stagger: 0.01 });
    const roof = new THREE.Matrix4().makeScale(w + 0.4, 0.35, d + 0.4); roof.setPosition(0, h - 0.02, 0);
    c.part({ geom: 'dome', mat: 'thatch', matrix: roof, appear: 'drop', dropH: 0.5 });
    c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(-w / 2, G + 0.55, 0), V(w / 2, G + 0.55, 0), 0.04, 0.04), appear: 'fade' });
    for (const sx of [-1, 1]) c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V((sx * w) / 2, G + 0.55, -d / 2), V((sx * w) / 2, G + 0.55, d / 2), 0.04, 0.04), appear: 'fade' });
    for (let i = 0; i < 4; i++) {
      const x = -0.45 + i * 0.3 + c.jitter(0.05), on = i % 2 === 0, y = on ? G + 0.57 : G, z = on ? 0 : d / 2 + 0.25 + c.jitter(0.15);
      const b = new THREE.Matrix4().makeScale(0.24, 0.2, 0.32); b.setPosition(x, y + 0.1, z);
      c.part({ geom: 'dome', mat: 'chicken', matrix: b, tint: i === 3 ? 0.7 : 1, appear: 'fade' });
      c.part({ geom: 'box', mat: 'drumSkin', matrix: boxAt(x, y + 0.06, z, 0.07, 0.12, 0.02), appear: 'fade' });
      const hd = new THREE.Matrix4().makeScale(0.1, 0.12, 0.1); hd.setPosition(x, y + 0.24, z + 0.13);
      c.part({ geom: 'dome', mat: 'chicken', matrix: hd, appear: 'fade' });
      c.part({ geom: 'box', mat: 'flag', matrix: boxAt(x, y + 0.31, z + 0.13, 0.03, 0.05, 0.06), appear: 'fade' });
    }
  },

  /** 디딜방아·절구: 기둥 두 개에 건 긴 방앗대 + 확 / 옆에 나무 절구와 공이 */
  bangat(c) {
    for (const sz of [-0.25, 0.25]) c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(-0.2, G + 0.35, sz, 0.12, 0.7, 0.1), appear: 'rise', dropH: 0.4 });
    c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(-0.2, G + 0.62, -0.3), V(-0.2, G + 0.62, 0.3), 0.06, 0.06), appear: 'fade' });
    c.part({ geom: 'log', mat: 'rawWood', matrix: seg(V(-1.25, G + 0.45, 0), V(1.05, G + 0.68, 0), 0.16, 0.16), appear: 'drop', dropH: 0.4 });
    c.part({ geom: 'cyl6', mat: 'woodDark', matrix: seg(V(0.95, G + 0.68, 0), V(0.95, G + 0.28, 0), 0.09, 0.09), appear: 'fade' });
    c.part({ geom: 'cyl8', mat: 'rock', matrix: new THREE.Matrix4().makeScale(0.5, 0.26, 0.5).setPosition(0.95, G + 0.13, 0), appear: 'rise', dropH: 0.3 });
    // 절구
    c.part({ geom: 'cyl8', mat: 'woodDark', matrix: new THREE.Matrix4().makeScale(0.42, 0.55, 0.42).setPosition(-1.05, G + 0.28, 0.45), appear: 'drop', dropH: 0.3 });
    c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(-1.05, G + 0.5, 0.45), V(-0.95, G + 1.3, 0.4), 0.06, 0.06), appear: 'fade' });
  },

  /** 거름더미: 짚을 섞어 쌓은 거무스름한 더미 + 꽂아 둔 쇠스랑 */
  manurePile(c) {
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Matrix4().makeScale(0.9 + c.rand() * 0.4, 0.55 + c.rand() * 0.2, 0.8 + c.rand() * 0.3);
      m.setPosition(c.jitter(0.3), G, c.jitter(0.25));
      c.part({ geom: 'dome', mat: i % 2 ? 'manure' : 'mud', matrix: m, tint: 0.85 + c.jitter(0.1), appear: 'rise', dropH: 0.3 });
    }
    for (let i = 0; i < 6; i++) c.part({ geom: 'box', mat: 'thatch', matrix: boxAt(c.jitter(0.5), G + 0.35 + c.rand() * 0.15, c.jitter(0.4), 0.5, 0.02, 0.03, c.rand() * 3), appear: 'fade' });
    c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(0.55, G + 0.2, 0.2), V(0.75, G + 1.35, 0.35), 0.04, 0.04), appear: 'fade' });
  },

  /** 평상: 네 다리 위 널마루 (식구가 걸터앉아 쉰다) */
  pyeongsang(c) {
    const w = c.params.w ?? 2, d = c.params.d ?? 1.5, h = 0.42;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(sx * (w / 2 - 0.1), h / 2, sz * (d / 2 - 0.1), 0.1, h, 0.1), appear: 'rise', dropH: 0.4 });
    for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0, h - 0.06, sz * (d / 2 - 0.1), w - 0.1, 0.08, 0.07), appear: 'drop', dropH: 0.3 });
    const n = Math.round(w / 0.25);
    for (let i = 0; i < n; i++) c.part({ geom: 'box', mat: 'floor', matrix: boxAt(-w / 2 + (i + 0.5) * (w / n), h, 0, w / n - 0.015, 0.04, d), tint: 0.92 + c.jitter(0.06), appear: 'drop', dropH: 0.3, stagger: 0.02 });
    c.part({ geom: 'box', mat: 'mat', matrix: boxAt(c.jitter(0.1), h + 0.03, 0, w * 0.6, 0.015, d * 0.65), appear: 'fade' });
  },

  /** 빨랫줄: 양 끝 장대 + 줄 + 흰 빨래 몇 장 */
  laundry(c) {
    const len = c.params.len ?? 3.2, h = 1.65;
    for (const sx of [-1, 1]) c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(sx * len / 2, G, 0), V(sx * len / 2, G + h + 0.15, 0), 0.06, 0.06), appear: 'rise', dropH: 0.6 });
    c.part({ geom: 'cyl6', mat: 'rope', matrix: seg(V(-len / 2, G + h, 0), V(len / 2, G + h, 0), 0.015, 0.015), appear: 'fade' });
    for (let x = -len / 2 + 0.45; x < len / 2 - 0.3; x += 0.6 + c.rand() * 0.15) {
      const hh = 0.55 + c.rand() * 0.3;
      c.part({ geom: 'box', mat: 'cloth', matrix: boxAt(x, G + h - hh / 2, 0, 0.42 + c.rand() * 0.12, hh, 0.02, c.jitter(0.08)), tint: 0.94 + c.jitter(0.06), appear: 'fade' });
    }
  },

  /** 과일 나무 (params kind 0 감 · 1 살구 · 2 매화): 잎·열매·꽃은 계절 재고 (season:leaf/fruit/flower) */
  fruitTree(c) {
    const kind = c.params.kind ?? 0, H = c.params.h ?? (kind === 2 ? 2.6 : 3.6);
    const top = V(c.jitter(0.2), G + H * 0.5, c.jitter(0.2));
    c.part({ geom: 'log', mat: kind === 2 ? 'woodDark' : 'rawWood', matrix: seg(V(0, G, 0), top, 0.26, 0.26), appear: 'rise', dropH: 0.8 });
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6 + c.rand(), t = V(top.x + Math.cos(a) * 0.9, top.y + 0.6 + c.rand() * 0.5, top.z + Math.sin(a) * 0.9);
      c.part({ geom: 'log', mat: 'rawWood', matrix: seg(top, t, 0.12, 0.12), appear: 'rise', dropH: 0.6 });
      tips.push(t);
    }
    let lr = 0, fr = 0, br = 0;
    for (const t of tips) {
      const s = 1.3 + c.rand() * 0.4;
      const m = new THREE.Matrix4().makeScale(s, s * 0.7, s); m.setPosition(t.x, t.y - 0.15, t.z);
      c.part({ geom: 'dome', mat: 'leaf', matrix: m, tint: 0.85 + c.jitter(0.12), appear: 'fade', stock: 'season:leaf', stockRank: lr++ });
      for (let j = 0; j < 4; j++) {
        const p = V(t.x + c.jitter(0.55), t.y - 0.05 + c.jitter(0.2), t.z + c.jitter(0.55));
        if (kind !== 2) c.part({ geom: 'dome', mat: 'fruit', matrix: new THREE.Matrix4().makeScale(0.16, 0.16, 0.16).setPosition(p.x, p.y, p.z), tint: kind === 1 ? 1.25 : 1, appear: 'fade', stock: 'season:fruit', stockRank: fr++ });
        const q = V(t.x + c.jitter(0.6), t.y + c.jitter(0.25), t.z + c.jitter(0.6));
        c.part({ geom: 'dome', mat: 'blossom', matrix: new THREE.Matrix4().makeScale(0.32, 0.22, 0.32).setPosition(q.x, q.y, q.z), tint: kind === 2 ? 1.05 : 1.1, appear: 'fade', stock: 'season:flower', stockRank: br++ });
      }
    }
  },

  /** 소나무: 굽은 줄기 + 층층 잎 (사철) */
  pineTree(c) {
    const H = c.params.h ?? 4.2;
    const mid = V(0.35 + c.jitter(0.2), G + H * 0.45, c.jitter(0.2)), top = V(-0.1 + c.jitter(0.2), G + H * 0.85, 0.1);
    c.part({ geom: 'log', mat: 'woodDark', matrix: seg(V(0, G, 0), mid, 0.3, 0.3), appear: 'rise', dropH: 1 });
    c.part({ geom: 'log', mat: 'woodDark', matrix: seg(mid, top, 0.22, 0.22), appear: 'rise', dropH: 1 });
    for (let i = 0; i < 4; i++) {
      const y = G + H * (0.5 + i * 0.11), s = 2.2 - i * 0.4;
      const m = new THREE.Matrix4().makeScale(s, 0.42, s * 0.85); m.setPosition(mid.x + (top.x - mid.x) * (i / 3) + c.jitter(0.3), y, c.jitter(0.3));
      c.part({ geom: 'dome', mat: 'pine', matrix: m, tint: 0.85 + c.jitter(0.1), appear: 'fade', stagger: 0.05 });
    }
  },

  /** 박 넝쿨: 담·지붕 위에 덩굴 잎과 하얀 박 (여름~가을 — season:gourd) */
  gourdVine(c) {
    const len = c.params.len ?? 2, y = c.params.y ?? 1.25;
    c.part({ geom: 'cyl6', mat: 'veg', matrix: seg(V(-len / 2, y, 0), V(len / 2, y + 0.05, 0), 0.04, 0.04), appear: 'fade' });
    let r = 0;
    for (let x = -len / 2 + 0.2; x < len / 2; x += 0.35) {
      c.part({ geom: 'dome', mat: 'veg', matrix: new THREE.Matrix4().makeScale(0.35, 0.18, 0.3).setPosition(x, y + 0.03, c.jitter(0.1)), tint: 0.8 + c.jitter(0.15), appear: 'fade', stock: 'season:leaf', stockRank: r });
      if (r % 2 === 0) c.part({ geom: 'dome', mat: 'gourd', matrix: new THREE.Matrix4().makeScale(0.34, 0.3, 0.34).setPosition(x + 0.1, y + 0.02, c.jitter(0.12)), appear: 'fade', stock: 'season:gourd', stockRank: r / 2 });
      r++;
    }
  },

  /** 멍석 말리기: 둥글게 편 멍석 + 붉은 고추·누런 곡식 (가을 — season:drying) */
  dryingMat(c) {
    c.part({ geom: 'box', mat: 'mat', matrix: boxAt(0, G + 0.012, 0, 1.9, 0.02, 1.3), tint: 0.95, appear: 'fade' });
    let r = 0;
    for (let i = 0; i < 26; i++) {
      const red = i % 3 !== 0;
      c.part({ geom: 'box', mat: red ? 'pepper' : 'thatch', matrix: boxAt(c.jitter(0.8), G + 0.035, c.jitter(0.55), red ? 0.12 : 0.2, 0.03, red ? 0.035 : 0.12, c.rand() * 3), tint: 0.9 + c.jitter(0.1), appear: 'fade', stock: 'season:drying', stockRank: r++ });
    }
  },

  /** 화계: 뒤뜰 계단식 꽃 단 (돌 단 셋 + 꽃 포기) */
  hwagye(c) {
    const w = c.params.w ?? 4;
    for (let k = 0; k < 3; k++) {
      const z = -0.7 + k * 0.6, y = (2 - k) * 0.3;
      c.part({ geom: 'box', mat: 'stone', matrix: boxAt(0, (y + 0.3) / 2, z, w - k * 0.2, y + 0.3, 0.6), tint: 0.9 + c.jitter(0.06), appear: 'rise', dropH: 0.3 });
      for (let x = -w / 2 + 0.4; x < w / 2 - 0.3; x += 0.5) {
        const flower = (x * 7 + k) % 2 > 1;
        c.part({ geom: 'dome', mat: flower ? 'blossom' : 'veg', matrix: new THREE.Matrix4().makeScale(0.36, 0.3, 0.32).setPosition(x + c.jitter(0.08), y + 0.3, z), tint: 0.85 + c.jitter(0.15), appear: 'fade', stagger: 0.01, ...(flower ? { stock: 'season:flower' as const, stockRank: k } : {}) });
      }
    }
  },

  /** 네모난 연못: 돌 둘레 + 물 (w·d) — 가운데 작은 섬 */
  pond(c) {
    const w = c.params.w ?? 5, d = c.params.d ?? 4;
    c.part({ geom: 'box', mat: 'pond', matrix: boxAt(0, G - 0.02, 0, w - 0.3, 0.04, d - 0.3), appear: 'fade', buried: true });
    let k = 0;
    for (let x = -w / 2; x <= w / 2 + 1e-6; x += 0.5) for (const z of [-d / 2, d / 2]) block(c, x, G - 0.05, z, 0.5, 0.22, 0.32, 0, { stagger: 0.01, stockRank: k++ });
    for (let z = -d / 2 + 0.5; z < d / 2 - 0.2; z += 0.5) for (const x of [-w / 2, w / 2]) block(c, x, G - 0.05, z, 0.32, 0.22, 0.5, 0, { stagger: 0.01 });
    lump(c, V(0.4, G, -0.2), 0.9, 99, 'rock', {}, [1.2, 0.6, 1]);
    c.part({ geom: 'dome', mat: 'pine', matrix: new THREE.Matrix4().makeScale(0.7, 0.6, 0.7).setPosition(0.4, G + 0.2, -0.2), appear: 'fade' });
  },

  /** 정자: 네 기둥 + 짧은 마루 + 작은 모임 기와지붕 */
  pavilion(c) {
    const s = 2.4, h = 2.3, fl = 0.55;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.part({ geom: 'cyl8', mat: 'wood', matrix: seg(V(sx * s / 2, G, sz * s / 2), V(sx * s / 2, G + h, sz * s / 2), 0.17, 0.17), appear: 'rise', dropH: 0.8 });
    c.part({ geom: 'box', mat: 'floor', matrix: boxAt(0, G + fl, 0, s + 0.2, 0.08, s + 0.2), appear: 'drop', dropH: 0.4 });
    for (const sx of [-1, 1]) c.part({ geom: 'box', mat: 'beam', matrix: boxAt(sx * s / 2, G + h, 0, 0.14, 0.18, s + 0.3), appear: 'drop', dropH: 0.5 });
    for (const sz of [-1, 1]) c.part({ geom: 'box', mat: 'beam', matrix: boxAt(0, G + h, sz * s / 2, s - 0.14, 0.18, 0.14), appear: 'drop', dropH: 0.5 });
    const roof = new THREE.Matrix4().makeRotationY(Math.PI / 4); roof.scale(V((s + 1.6) * 1.42, 1.25, (s + 1.6) * 1.42)); roof.setPosition(0, G + h + 0.7, 0);
    c.part({ geom: 'cone', mat: 'tileDark', matrix: roof, appear: 'drop', dropH: 0.6 });
    c.part({ geom: 'cyl8', mat: 'ridgePlaster', matrix: new THREE.Matrix4().makeScale(0.22, 0.3, 0.22).setPosition(0, G + h + 1.3, 0), appear: 'fade' });
  },

  /** 소: 몸통·머리·다리·뿔 (구유 앞) */
  cow(c) {
    const m = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);
    c.part({ geom: 'cyl8', mat: 'cow', matrix: seg(V(-0.55, G + 0.85, 0), V(0.5, G + 0.85, 0), 0.62, 0.55), tint: 0.9 + c.jitter(0.1), appear: 'fade' });
    c.part({ geom: 'cyl8', mat: 'cow', matrix: seg(V(0.42, G + 0.92, 0), V(0.78, G + 1.02, 0), 0.34, 0.3), tint: 0.9, appear: 'fade' });
    c.part({ geom: 'dome', mat: 'cow', matrix: m(0.4, 0.42, 0.32, 0.82, G + 0.95, 0), appear: 'fade' });
    c.part({ geom: 'box', mat: 'cow', matrix: boxAt(0.95, G + 0.85, 0, 0.3, 0.22, 0.24), tint: 0.75, appear: 'fade' });
    for (const sz of [-1, 1]) c.part({ geom: 'cyl6', mat: 'drumSkin', matrix: seg(V(0.85, G + 1.12, sz * 0.12), V(0.8, G + 1.25, sz * 0.25), 0.04, 0.04), appear: 'fade' });
    for (const sx of [-0.4, 0.4]) for (const sz of [-0.16, 0.16]) c.part({ geom: 'cyl6', mat: 'cow', matrix: seg(V(sx, G, sz), V(sx, G + 0.6, sz), 0.1, 0.1), tint: 0.8, appear: 'fade' });
    c.part({ geom: 'box', mat: 'rawWood', matrix: boxAt(1.35, G + 0.15, 0, 0.35, 0.3, 0.8), appear: 'drop', dropH: 0.3 });
  },

  /** 낮은 돌담 한 토막 (사당 둘레) */
  lowWall(c) {
    const len = c.params.len ?? 3, h = c.params.h ?? 0.9;
    c.part({ geom: 'box', mat: 'stone', matrix: boxAt(0, h / 2, 0, len, h, 0.4), tint: 0.9 + c.jitter(0.05), appear: 'rise', dropH: 0.4 });
    c.part({ geom: 'box', mat: 'tileDark', matrix: boxAt(0, h + 0.07, 0, len + 0.1, 0.14, 0.55), appear: 'drop', dropH: 0.3 });
  },

  /** 농기구 기대 놓기 (헛간): 지게·쟁기·호미 자루 */
  farmTools(c) {
    for (let i = 0; i < 4; i++) c.part({ geom: 'cyl6', mat: 'rawWood', matrix: seg(V(-0.45 + i * 0.3, G, 0.2), V(-0.4 + i * 0.3, G + 1.2, -0.15), 0.05, 0.05), appear: 'fade' });
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(-0.45, G + 0.05, 0.25, 0.25, 0.04, 0.15), appear: 'fade' });
  },

};

const UPV = V(0, 1, 0);
const DEFAULT_APPEAR: Appear = 'drop';

/**
 * 소품 생성. 소품 부재도 stage/order를 가진다.
 * 기본은 완공 단계에서 하나씩 등장(timed), prop.stage를 주면 그 단계 진행도에 맞춰 놓인다.
 */
export function generateProps(ctx: GenCtx, props: PlacedProp[], seed: number) {
  const rocks: string[] = [];
  const rock = (i: number) => {
    const k = i % 4;
    return (rocks[k] ??= ctx.custom(rockGeometry(seed * 31 + k * 977 + 5)));
  };
  let order = 0;
  /** 자원별 지금까지 나온 재고 순위 끝 (stockFill 'after' 소품은 그 뒤부터) */
  const rankEnd = new Map<string, number>();
  props.forEach((pp, pi) => {
    const rotM = new THREE.Matrix4().makeRotationY(pp.rot);
    const xf = rotM.clone().setPosition(pp.x, pp.y, pp.z);
    const p = pp.def;
    const rankBase = p.stock && p.stockFill === 'after' ? rankEnd.get(p.stock) ?? 0 : 0;
    const pc: PropCtx = {
      params: p.params ?? {},
      rand: ctx.rand,
      jitter: ctx.jitter,
      rock,
      part(q) {
        const stage: StageId = p.stage ?? q.stage ?? 'complete';
        const timed = stage === 'complete';
        const m = (q.matrix ?? new THREE.Matrix4()).clone().premultiply(xf);
        ctx.add({
          ...q,
          collide: `prop:${pi}`,
          stage,
          order: (p.order ?? 5000 + pi * 200) + (q.order ? q.order - 2000 : 0) + order++ * 0.001,
          matrix: m,
          appear: q.appear ?? DEFAULT_APPEAR,
          pivot: q.pivot?.clone().applyMatrix4(xf),
          slide: q.slide?.clone().applyMatrix4(rotM),
          timed: timed || undefined,
          stagger: timed ? q.stagger ?? 0.09 : undefined,
          stock: q.stockRank !== undefined && p.stock ? p.stock : undefined,
          stockRank: q.stockRank !== undefined && p.stock ? rankBase + q.stockRank : undefined,
        });
        if (q.stockRank !== undefined && p.stock) rankEnd.set(p.stock, Math.max(rankEnd.get(p.stock) ?? 0, rankBase + q.stockRank + 1));
      },
    };
    GENS[p.kind](pc);
  });
}
