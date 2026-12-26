import { mulberry32, Noise2D } from '../core/rng';
import { area as polyArea, type P2 } from '../core/geom';
import { ECOLOGY, speciesOf } from '../data/species';
import type { HabitatZone, SpeciesPop } from '../entities/Habitat';
import type { ResourceNode } from '../entities/ResourceNode';
import type { Terrain } from './Terrain';

const DIRS = ['동', '동남', '남', '서남', '서', '서북', '북', '동북'];
/** 맵 가운데에서 본 방향 이름 (z+ = 남) */
function dirName(x: number, z: number) {
  if (Math.hypot(x, z) < 40) return '가운데';
  const a = Math.atan2(z, x); // 0 = 동, π/2 = 남
  return DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

/** 종 수용력: 넓이에 비례, 종별 범위로 자르고 수정자 eco.cap.<종> */
function popOf(ids: string[], area: number, capMul: (id: string) => number): Record<string, SpeciesPop> {
  const out: Record<string, SpeciesPop> = {};
  for (const id of ids) {
    const s = speciesOf(id);
    const cap = Math.round(Math.min(s.capRange[1], Math.max(s.capRange[0], (s.capPerArea * area) / 1000)) * capMul(id));
    if (cap > 0) out[id] = { n: cap, cap };
  }
  return out;
}

/**
 * 서식 구역 만들기 (시드가 같으면 늘 같다).
 * 땅: 12m 격자에 숲 밀도·산 점수를 매기고, 점수 높은 칸에서 서로 먼 씨앗을 골라 가까운 칸을 묶은 뒤
 *     둘레를 따라 들쭉날쭉한 다각형으로. 산 / 깊은 숲 / 숲 가장자리에 따라 2~3종.
 * 물: 강 중심선을 일정 길이로 자른 띠. 강폭이 넓으면 잉어·메기가 많다.
 */
export function generateHabitats(terrain: Terrain, nodes: ResourceNode[], capMul: (id: string) => number = () => 1): HabitatZone[] {
  const E = ECOLOGY;
  const rand = mulberry32(terrain.seed + 9001);
  const noise = new Noise2D(terrain.seed + 9002);
  const half = terrain.homeHalf;
  const zones: HabitatZone[] = [];
  let id = 1;

  // ── 땅 ──
  // 나무 버킷 (점수 계산)
  const B = E.treeRadius;
  const bucket = new Map<string, ResourceNode[]>();
  for (const n of nodes) {
    if (n.kind !== 'tree') continue;
    const k = `${Math.floor(n.x / B)},${Math.floor(n.z / B)}`;
    (bucket.get(k) ?? bucket.set(k, []).get(k)!).push(n);
  }
  const treesNear = (x: number, z: number) => {
    let c = 0;
    const bi = Math.floor(x / B), bj = Math.floor(z / B);
    for (let i = bi - 1; i <= bi + 1; i++) for (let j = bj - 1; j <= bj + 1; j++)
      for (const n of bucket.get(`${i},${j}`) ?? []) if (Math.hypot(n.x - x, n.z - z) <= B) c++;
    return c;
  };
  type Cell = { x: number; z: number; s: number; trees: number; h: number; slope: number; zone: number };
  const cells: Cell[] = [];
  const g = E.grid;
  for (let z = -half + E.edge; z <= half - E.edge; z += g) {
    for (let x = -half + E.edge; x <= half - E.edge; x += g) {
      const h = terrain.heightAt(x, z);
      if (h < 0.8 || terrain.isWater(x, z)) continue;
      const slope = terrain.slopeAt(x, z);
      const trees = treesNear(x, z);
      const s = trees + (h > E.hill ? E.hillBonus : 0) + Math.min(1, slope) * E.slopeBonus;
      if (s >= E.minScore) cells.push({ x, z, s, trees, h, slope, zone: -1 });
    }
  }
  const want = Math.max(E.landMin, Math.min(E.landMax, Math.round(((terrain.homeSize * terrain.homeSize) / 1e4) * E.landPer10k)));
  const seeds: Cell[] = [];
  for (const c of [...cells].sort((a, b) => b.s - a.s)) {
    if (seeds.length >= want) break;
    if (seeds.every((o) => Math.hypot(o.x - c.x, o.z - c.z) >= E.seedGap)) seeds.push(c);
  }
  // 가까운 씨앗에 묶기 (씨앗 간격 안에서만)
  const groups: Cell[][] = seeds.map(() => []);
  for (const c of cells) {
    let best = -1, bd = E.seedGap * 0.85;
    seeds.forEach((s, i) => { const d = Math.hypot(s.x - c.x, s.z - c.z); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) groups[best].push(c);
  }
  const names = new Map<string, number>();
  groups.forEach((grp, gi) => {
    const seed = seeds[gi];
    const list = grp.sort((a, b) => Math.hypot(a.x - seed.x, a.z - seed.z) - Math.hypot(b.x - seed.x, b.z - seed.z)).slice(0, E.cells[1]);
    if (list.length < E.cells[0]) return;
    const cx = list.reduce((a, c) => a + c.x, 0) / list.length, cz = list.reduce((a, c) => a + c.z, 0) / list.length;
    // 둘레: 방향마다 가장 먼 칸 + 칸 반폭, 이웃과 고르게 → 들쭉날쭉
    const V = E.polyVerts;
    const r = new Array(V).fill(g * 0.9);
    for (const c of list) {
      const a = Math.atan2(c.z - cz, c.x - cx), d = Math.hypot(c.x - cx, c.z - cz) + g * 0.6;
      const k = ((Math.round((a / (Math.PI * 2)) * V) % V) + V) % V;
      r[k] = Math.max(r[k], d);
    }
    const sm = r.map((_, k) => (r[(k + V - 1) % V] + r[k] * 2 + r[(k + 1) % V]) / 4);
    const poly: P2[] = sm.map((d, k) => {
      const a = (k / V) * Math.PI * 2;
      const j = 1 + noise.noise(cx * 0.05 + Math.cos(a) * 1.7, cz * 0.05 + Math.sin(a) * 1.7) * E.polyJitter;
      const x = Math.max(-half + 4, Math.min(half - 4, cx + Math.cos(a) * d * j));
      const z = Math.max(-half + 4, Math.min(half - 4, cz + Math.sin(a) * d * j));
      return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
    });
    const ar = polyArea(poly);
    const meanH = list.reduce((a, c) => a + c.h, 0) / list.length;
    const meanT = list.reduce((a, c) => a + c.trees, 0) / list.length;
    const meanS = list.reduce((a, c) => a + c.slope, 0) / list.length;
    const type = meanH > E.hill * 1.6 || meanS > 0.45 ? 'mountain' : meanT > 9 ? 'deep' : 'edge';
    const mix = E.landMix[type];
    const ids = rand() < 0.5 ? [mix.big[0], mix.big[1], mix.small[0]] : [mix.big[0], mix.small[0], mix.small[1]];
    const base = `${dirName(cx, cz)}${type === 'mountain' ? ' 산' : type === 'deep' ? ' 숲' : ' 숲가'}`;
    const nth = (names.get(base) ?? 0) + 1;
    names.set(base, nth);
    zones.push({ id: id++, kind: 'land', name: nth > 1 ? `${base} ${nth}` : base, poly, cx: Math.round(cx * 10) / 10, cz: Math.round(cz * 10) / 10, area: Math.round(ar), pop: popOf(ids, ar, capMul), lastTaken: -999, rest: 999, taken: [] });
  });

  // ── 물: 강·개울 구간 (물줄기마다 축을 따라 일정 길이로 자른 띠) ──
  // seg: 같은 물줄기 안에서 이웃 구간끼리 1 차이 (물줄기마다 1000씩 띄운다 — 낚시터 구간 고르기)
  let seg = 1;
  const water = (left: P2[], right: P2[], mid: [number, number], name: string, stream: boolean, width: number) => {
    const poly: P2[] = [...left, ...right.reverse()], ar = polyArea(poly), ids = E.waterMix[stream || width <= E.wideRiver ? 'narrow' : 'wide'];
    zones.push({ id: id++, kind: 'water', name, poly, cx: Math.round(mid[0] * 10) / 10, cz: Math.round(mid[1] * 10) / 10, area: Math.round(ar), pop: popOf(ids, ar, capMul), lastTaken: -999, rest: 999, taken: [], seg });
    seg++;
  };
  const chans = terrain.channels();
  if (chans) chans.forEach((c, ci) => {
    // 한반도 한 장: 꺾은선 강을 따라 10m 간격 점들을 구간 길이로 자른다
    const step = Math.max(3, Math.round(E.riverSeg / 10)), r1 = (v: number) => Math.round(v * 10) / 10;
    let n0 = 1;
    for (let a = 0; a < c.pts.length - step * 0.4; a += step) {
      const seg0 = c.pts.slice(a, a + step + 1).filter(([x, z]) => Math.abs(x) < half - E.edge && Math.abs(z) < half - E.edge);
      if (seg0.length < 3 || seg0.filter(([x, z]) => terrain.isWater(x, z)).length < seg0.length * 0.5) continue;
      const left: P2[] = [], right: P2[] = [];
      seg0.forEach(([x, z, w], k) => {
        const p = seg0[Math.max(0, k - 1)], q = seg0[Math.min(seg0.length - 1, k + 1)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / L, nz = (q[0] - p[0]) / L, hw = w / 2 + E.riverPad;
        left.push([r1(x - nx * hw), r1(z - nz * hw)]); right.push([r1(x + nx * hw), r1(z + nz * hw)]);
      });
      const m = seg0[Math.floor(seg0.length / 2)];
      water(left, right, [m[0], m[1]], `${c.name || (c.stream ? '개울' : '강')}${!c.name && ci ? ` ${ci + 1}` : ''} ${n0++}구간`, c.stream, seg0.reduce((s, q) => s + q[2], 0) / seg0.length);
    }
    seg += 1000;
  });
  else terrain.ways.forEach((w, wi) => {
    let n0 = 1;
    const lo = Math.max(w.t0, -half + E.edge), hi = Math.min(w.t1, half - E.edge);
    for (let t0 = lo; t0 < hi - E.riverSeg * 0.4; t0 += E.riverSeg) {
      const t1 = Math.min(hi, t0 + E.riverSeg);
      const left: P2[] = [], right: P2[] = [];
      let wSum = 0, n = 0, wet = 0;
      for (let t = t0; t <= t1 + 1e-6; t += 10) {
        const [x, z, wd] = terrain.wayPoint(w, t);
        const hw = wd * 0.8 + E.riverPad;
        const r = (v: number) => Math.round(v * 10) / 10;
        if (w.axis === 'ns') { left.push([r(x - hw), r(z)]); right.push([r(x + hw), r(z)]); }
        else { left.push([r(x), r(z - hw)]); right.push([r(x), r(z + hw)]); }
        wSum += wd; n++;
        if (terrain.isWater(x, z)) wet++;
      }
      if (!n || wet < n * 0.5) continue;
      const poly: P2[] = [...left, ...right.reverse()];
      const ar = polyArea(poly);
      const [mx, mz] = terrain.wayPoint(w, (t0 + t1) / 2);
      const ids = E.waterMix[w.stream ? 'narrow' : wSum / n > E.wideRiver ? 'wide' : 'narrow'];
      const name = terrain.ways.length > 1 || w.stream ? `${w.stream ? '개울' : '강'}${wi ? ` ${wi + 1}` : ''} ${n0}구간` : `강 ${seg}구간`;
      zones.push({ id: id++, kind: 'water', name, poly, cx: Math.round(mx * 10) / 10, cz: Math.round(mz * 10) / 10, area: Math.round(ar), pop: popOf(ids, ar, capMul), lastTaken: -999, rest: 999, taken: [], seg: wi * 1000 + n0 });
      seg++; n0++;
    }
  });
  // ── 물: 바다 (해안을 따라 E.seaCell 칸마다 물가 띠 한 구역) ──
  if (terrain.seaDepth(0, 0) !== -Infinity) {
    const C = E.seaCell;
    const cells = new Map<string, { xs: number[]; zs: number[]; n: number }>();
    for (let z = -half + E.edge; z <= half - E.edge; z += 12) for (let x = -half + E.edge; x <= half - E.edge; x += 12) {
      const d = terrain.seaDepth(x, z);
      if (d < E.seaBand[0] || d > E.seaBand[1] || !terrain.isWater(x, z)) continue;
      const k = `${Math.floor(x / C)},${Math.floor(z / C)}`;
      const c = cells.get(k) ?? cells.set(k, { xs: [], zs: [], n: 0 }).get(k)!;
      c.xs.push(x); c.zs.push(z); c.n++;
    }
    // 해안을 따라 차례가 이어지게: 맵 가운데에서 본 각도 순
    const list = [...cells.values()].filter((c) => c.n >= 6).map((c) => {
      const cx = c.xs.reduce((a, v) => a + v, 0) / c.n, cz = c.zs.reduce((a, v) => a + v, 0) / c.n;
      return { c, cx, cz, a: Math.atan2(cz, cx) };
    }).sort((p, q) => p.a - q.a);
    list.forEach(({ c, cx, cz }, i) => {
      const x0 = Math.min(...c.xs) - 6, x1 = Math.max(...c.xs) + 6, z0 = Math.min(...c.zs) - 6, z1 = Math.max(...c.zs) + 6;
      const poly: P2[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      const ar = c.n * 144;
      zones.push({ id: id++, kind: 'water', name: `바다 ${i + 1}`, poly, cx: Math.round(cx * 10) / 10, cz: Math.round(cz * 10) / 10, area: ar, pop: popOf(E.waterMix.sea, ar, capMul), lastTaken: -999, rest: 999, taken: [], seg: 90000 + i });
    });
  }
  // 땅 짐승 하한: 모자라면 넓은 구역부터 수용력을 한 마리씩 늘린다
  const land = zones.filter((z) => z.kind === 'land').sort((a, b) => b.area - a.area);
  const total = () => land.reduce((a, z) => a + Object.values(z.pop).reduce((b, p) => b + p.cap, 0), 0);
  for (let guard = 0; land.length && total() < E.minLandTotal && guard < 10000; guard++) {
    const z = land[guard % Math.min(land.length, Math.max(1, Math.ceil(land.length / 2)))];
    for (const p of Object.values(z.pop)) { p.cap++; p.n = p.cap; }
  }
  return zones;
}
