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

const GENS: Record<PropKind, PropGen> = {
  /** 덕: 네 귀 말뚝 안에 통나무를 정(井)자로 엇갈려 쌓아 말린다 */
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

  /** 계단식으로 깎여 나간 바위 절벽: 앞(+z)이 깎인 면, 위로 갈수록 한 단씩 뒤로 물러난다 */
  cliff(c) {
    const w = c.params.w ?? 7, d = c.params.d ?? 3.5, h = c.params.h ?? 3.2, T = c.params.tiers ?? 3;
    const th = h / T;
    const n = Math.max(3, Math.round(w / 1.2));
    for (let t = 0; t < T; t++) {
      const zf = d / 2 - (t * d * 0.78) / T;
      for (let i = 0; i < n; i++) {
        const edge = i === 0 || i === n - 1;
        if (edge && t === T - 1) continue;
        const x0 = -w / 2 + (w * i) / n, x1 = -w / 2 + (w * (i + 1)) / n;
        const zfront = zf - (edge ? 0.45 + c.rand() * 0.3 : c.rand() * 0.18);
        const y0 = t * th - (t ? 0.04 : 0);
        const top = (t + 1) * th + c.jitter(0.14) - (edge ? th * 0.35 : 0);
        block(c, (x0 + x1) / 2 + c.jitter(0.03), G + y0, (zfront - d / 2) / 2, x1 - x0 + 0.05, top - y0, zfront + d / 2, c.jitter(0.04),
          { tint: 0.8 + t * 0.06 + c.jitter(0.05), order: 2000 + t * 50 + i });
      }
    }
    // 꼭대기의 자연 바위면, 발치의 부스러기
    const m = Math.round(w / 1.3);
    for (let i = 0; i < m; i++) {
      lump(c, V(-w / 2 + 0.7 + (i * (w - 1.4)) / Math.max(1, m - 1) + c.jitter(0.2), G + h - 0.25, -d / 2 + 0.5 + c.rand() * 0.5), 1.0 + c.rand() * 0.5, i, 'fieldstone', { order: 2400 + i });
    }
    for (let i = 0; i < 7; i++) {
      lump(c, V(c.jitter(w / 2 - 0.4), G, d / 2 + 0.2 + c.rand() * 0.6), 0.25 + c.rand() * 0.25, i + 1, 'rock', { order: 2500 + i });
    }
  },

  /** 낮은 채석 구덩이: 각진 돌 둑 두 단(바깥 높고 안 낮음) + 파 낸 바닥 + 금 그어 떼어 내는 중인 돌 */
  pit(c) {
    const w = c.params.w ?? 6, d = c.params.d ?? 4.5, gate = c.params.gate ?? 1.5;
    c.part({ geom: 'box', mat: 'soil', matrix: boxAt(0, G + 0.012, 0, w - 0.5, 0.024, d - 0.5), appear: 'fade', order: 2000 });
    let o = 2001;
    for (const [inset, hgt, thick] of [[0, 0.75, 0.6], [0.62, 0.36, 0.5]] as const) {
      const W = w - inset * 2, D = d - inset * 2;
      const sides: [number, number, number, number, boolean][] = [
        [0, -D / 2, W, 0, true], [0, D / 2, W, 0, true], [-W / 2, 0, D, Math.PI / 2, false], [W / 2, 0, D, Math.PI / 2, false],
      ];
      sides.forEach(([cx, cz, len, ry], si) => {
        const nb = Math.max(2, Math.round(len / 1.05));
        for (let i = 0; i < nb; i++) {
          const u = -len / 2 + (len * (i + 0.5)) / nb;
          if (si === 1 && Math.abs(u) < gate / 2) continue;           // 앞쪽 드나드는 길
          const x = ry ? cx : cx + u, z = ry ? cz + u : cz;
          const hh = hgt + c.jitter(0.1);
          block(c, x, G, z, len / nb - 0.05, hh, thick, ry + c.jitter(0.05), { order: o++ });
        }
      });
    }
    // 바닥에 금 그어 반쯤 떼어 낸 블록들
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      if (c.rand() < 0.25) continue;
      block(c, -0.95 + i * 0.95, G + 0.02, -0.4 + j * 0.75, 0.88, 0.32 + c.jitter(0.04), 0.68, 0, { mat: 'stone', order: o++ });
    }
  },

  /** 돌을 들어 올리는 삼각 지주와 도르래, 매달린 돌 */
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
    const hy = G + 1.25;
    c.part({ geom: 'box', mat: 'rope', matrix: seg(V(0.2, py, 0), V(0.2, hy + 0.55, 0), 0.035, 0.035), appear: 'fade', order: 2013 });
    for (const sz of [-0.28, 0.28]) c.part({ geom: 'box', mat: 'rope', matrix: seg(V(0.2, hy + 0.55, 0), V(0.2 + sz, hy + 0.3, sz * 0.8), 0.03, 0.03), appear: 'fade', order: 2014 });
    block(c, 0.2, hy - 0.3, 0, 0.95, 0.6, 0.72, 0.3, { mat: 'stone', appear: 'drop', order: 2015 });
    // 끌어당기는 줄과 말뚝
    c.part({ geom: 'box', mat: 'rope', matrix: seg(V(-0.2, py, 0), V(-r * 1.25, G + 0.45, 0.2), 0.035, 0.035), appear: 'fade', order: 2016 });
    c.part({ geom: 'box', mat: 'stake', matrix: boxAt(-r * 1.25, G + 0.3, 0.2, 0.1, 0.6, 0.1, 0.2), appear: 'rise', order: 2017 });
  },

  /** 받침돌 위 지렛대로 큰 돌 한쪽을 들어 올렸다 */
  lever(c) {
    const m = new THREE.Matrix4().makeRotationZ(0.16);
    m.scale(V(1.3, 0.72, 0.95));
    m.setPosition(0.9, G + 0.38, 0);
    c.part({ geom: 'box', mat: 'rock', matrix: m, tint: 0.86, appear: 'drop', dropH: 0.5 });
    lump(c, V(0.05, G, 0), 0.36, 3, 'fieldstone');
    log(c, V(0.35, G + 0.1, 0.02), V(-1.45, G + 0.95, 0.06), 0.11, 'wood');
    c.part({ geom: 'box', mat: 'wood', matrix: boxAt(0.3, G + 0.07, 0.3, 0.22, 0.1, 0.18, 0.2), appear: 'fade' });
  },

  /** 쐐기를 박아 쪼개다 만 큰 바위 + 기대 놓은 메 */
  wedgedBoulder(c) {
    const s = c.params.s ?? 1.7;
    for (const sx of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationY(sx * 0.06);
      m.scale(V(s * 0.62, s * 1.3, s * 1.15));
      m.setPosition(sx * (s * 0.27 + 0.05), G, 0);
      c.part({ geom: c.rock(2 + (sx > 0 ? 1 : 0)), mat: 'rock', matrix: m, tint: 0.88 + c.jitter(0.05), appear: 'drop', dropH: 0.6 });
    }
    c.part({ geom: 'box', mat: 'fieldstone', matrix: boxAt(0, G + s * 0.22, 0, 0.05, s * 0.4, s * 0.55), tint: 0.45, appear: 'fade' });
    for (let i = 0; i < 4; i++) {
      const z = -s * 0.22 + (i * s * 0.44) / 3;
      c.part({ geom: 'box', mat: i % 2 ? 'wood' : 'iron', matrix: boxAt(0, G + s * 0.6, z, 0.08, 0.2, 0.11), appear: 'drop', dropH: 0.4 });
    }
    log(c, V(s * 0.95, G, 0.35), V(s * 0.62, G + 0.85, 0.25), 0.06, 'wood');
    c.part({ geom: 'box', mat: 'iron', matrix: boxAt(s * 0.95, G + 0.1, 0.35, 0.16, 0.16, 0.3), appear: 'fade' });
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
        matrix: boxAt(x + c.jitter(0.03), G + sh * (layer + 0.5), z + c.jitter(0.02), sw * 0.55 + c.jitter(0.04), sh, sd + c.jitter(0.04), Math.PI / 2 + c.jitter(0.1)),
        tint: 0.84 + c.jitter(0.1), appear: 'drop', dropH: 0.4, stockRank: rank,
      });
    });
  },

  /** 둥근 바위 언덕: 큰 바위 덩어리가 뭉쳐 있고, 앞쪽은 두 단으로 각지게 잘라 냈다 */
  outcrop(c) {
    const w = c.params.w ?? 6, d = c.params.d ?? 4.5, h = c.params.h ?? 2.8;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + c.jitter(0.3);
      const rr = i === 0 ? 0 : 0.55 + c.rand() * 0.25;
      const x = Math.cos(a) * rr * (w / 2 - 1), z = -0.3 + Math.sin(a) * rr * (d / 2 - 1) * 0.8 - (Math.sin(a) > 0 ? 0.4 : 0);
      const s = (i === 0 ? h * 1.25 : h * (0.7 + c.rand() * 0.3));
      lump(c, V(x, G - 0.1, z), s, i, i % 3 ? 'rock' : 'fieldstone', { order: 2000 + i }, [1.3, 0.95, 1.1]);
    }
    for (let t = 0; t < 2; t++) {
      const zf = d / 2 - 0.4 - t * 0.75, nb = 4 - t;
      for (let i = 0; i < nb; i++) {
        const cw = (w * 0.55) / nb;
        const x = -w * 0.275 + cw * (i + 0.5) + t * 0.2;
        const top = h * (0.32 + t * 0.3) + c.jitter(0.1);
        block(c, x, G, zf - 0.6, cw + 0.04, top, 1.2, c.jitter(0.03), { order: 2100 + t * 10 + i });
      }
    }
    for (let i = 0; i < 2; i++) block(c, -0.8 + i * 1.3, G, d / 2 + 0.3, 0.8, 0.4, 0.6, c.jitter(0.3), { mat: 'stone', order: 2200 + i });
  },
};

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
  props.forEach((pp, pi) => {
    const rotM = new THREE.Matrix4().makeRotationY(pp.rot);
    const xf = rotM.clone().setPosition(pp.x, 0, pp.z);
    const p = pp.def;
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
          stage,
          order: (p.order ?? 5000 + pi * 200) + (q.order ? q.order - 2000 : 0) + order++ * 0.001,
          matrix: m,
          appear: q.appear ?? DEFAULT_APPEAR,
          pivot: q.pivot?.clone().applyMatrix4(xf),
          slide: q.slide?.clone().applyMatrix4(rotM),
          timed: timed || undefined,
          stagger: timed ? q.stagger ?? 0.09 : undefined,
          stock: q.stockRank !== undefined && p.stock ? p.stock : undefined,
          stockRank: q.stockRank !== undefined && p.stock ? q.stockRank : undefined,
        });
      },
    };
    GENS[p.kind](pc);
  });
}
