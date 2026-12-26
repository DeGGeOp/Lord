import { mulberry32, Noise2D } from '../core/rng';
import type { ResourceNode } from '../entities/ResourceNode';
import { Terrain } from './Terrain';
import { MAP } from '../data/map';
import { EXTRA_TREES } from '../data/regionTraits';
import { KOREA } from '../data/koreaWorld';
import type { KoreaTerrain } from '../korea/KoreaTerrain';

/**
 * 지형 위에 나무와 바위를 배치한다 (시드 결정론적).
 * clear = 시작 자리 (그 둘레는 비워 둔다, 예전 지형은 맵 가운데). 지역 지형이면 숲·바위 밀도와 침엽수 비율을 따른다.
 */
export function generateNature(terrain: Terrain, clear: [number, number] = [0, 0]): ResourceNode[] {
  const L = terrain.land;
  const forestK = L?.forest ?? 1, rockK = L?.rock ?? 1;
  const coniferLow = L?.conifer ?? 0.55, coniferHigh = L ? Math.min(0.98, L.conifer + 0.35) : 0.9;
  const rand = mulberry32(terrain.seed ^ 0x9e3779b9);
  const forest = new Noise2D(terrain.seed + 101);
  const nodes: ResourceNode[] = [];
  let id = 1;
  const half = terrain.half - 4;
  const spawnClear = 38; // 시작 지점 주변은 비워 둔다

  // 수: 맵 넓이에 비례 (data/map MAP.treesPer10k · rocksPer10k)
  const area = (terrain.size * terrain.size) / 1e4;
  const maxTrees = Math.round(area * MAP.treesPer10k * forestK), maxRocks = Math.round(area * MAP.rocksPer10k * rockK);
  // 나무: 숲 노이즈가 높은 곳에 군락
  for (let k = 0; k < maxTrees * 8.2 && nodes.length < maxTrees; k++) {
    const x = (rand() * 2 - 1) * half;
    const z = (rand() * 2 - 1) * half;
    if (Math.hypot(x - clear[0], z - clear[1]) < spawnClear) continue;
    const h = terrain.heightAt(x, z);
    if (h < 0.9 || h > 52) continue;
    const slope = terrain.slopeAt(x, z);
    if (slope > 0.9) continue;
    const f = forest.fbm(x * 0.018, z * 0.018, 3) + (h > 8 ? 0.25 : 0);
    if (f < 0.12 + rand() * 0.25) continue;
    // 높은 곳일수록 소나무
    const pine = h > 10 ? rand() < coniferHigh : rand() < coniferLow;
    nodes.push({
      id: id++, kind: 'tree', variant: pine ? 0 : 1, x, z,
      rot: rand() * Math.PI * 2,
      scale: 0.75 + rand() * 0.6,
      amount: 20, max: 20,
    });
  }

  // 바위: 산자락(경사 중간)과 강가
  let rocks = 0;
  for (let k = 0; k < maxRocks * 19 && rocks < maxRocks; k++) {
    const x = (rand() * 2 - 1) * half;
    const z = (rand() * 2 - 1) * half;
    if (Math.hypot(x - clear[0], z - clear[1]) < spawnClear) continue;
    const h = terrain.heightAt(x, z);
    if (h < 0.5) continue;
    const slope = terrain.slopeAt(x, z);
    const nearMountain = slope > 0.25 && slope < 1.1 && h < 40;
    const clusters = forest.noise(x * 0.03 + 50, z * 0.03) > 0.35;
    if (!nearMountain && !clusters) continue;
    if (rand() < 0.5) continue;
    nodes.push({
      id: id++, kind: 'rock', variant: 0, x, z,
      rot: rand() * Math.PI * 2,
      scale: 0.6 + rand() * 1.6,
      amount: 40, max: 40,
    });
    rocks++;
  }
  return nodes;
}

/**
 * 산악 지역에 더 자라는 나무 (data/regionTraits extraTrees): 산비탈에만.
 * 처음 나무·바위 뒤에 번호를 이어 붙인다 — 저장은 손댄 자연물을 번호로 적으므로 앞 번호가 바뀌면 안 된다.
 */
export function addHillTrees(terrain: Terrain, clear: [number, number], nodes: ResourceNode[], share: number): number {
  if (share <= 0) return 0;
  const E = EXTRA_TREES, rand = mulberry32(terrain.seed ^ 0x51f3a7), forest = new Noise2D(terrain.seed + 101), half = terrain.half - 4;
  const conifer = Math.min(0.98, (terrain.land?.conifer ?? 0.6) + 0.35);
  const want = Math.round(nodes.reduce((a, n) => a + (n.kind === 'tree' ? 1 : 0), 0) * share);
  let id = nodes.reduce((a, n) => Math.max(a, n.id), 0) + 1, n = 0;
  for (let k = 0; k < want * 14 && n < want; k++) {
    const x = (rand() * 2 - 1) * half, z = (rand() * 2 - 1) * half;
    if (Math.hypot(x - clear[0], z - clear[1]) < 45) continue;
    const h = terrain.heightAt(x, z), s = terrain.slopeAt(x, z);
    if (h < 1.2 || h > E.maxHeight || s < E.slope[0] || s > E.slope[1]) continue;
    if (forest.fbm(x * 0.018, z * 0.018, 3) + (h > 8 ? 0.25 : 0) < E.noise + rand() * 0.2) continue;
    nodes.push({ id: id++, kind: 'tree', variant: rand() < conifer ? 0 : 1, x, z, rot: rand() * Math.PI * 2, scale: 0.75 + rand() * 0.6, amount: 20, max: 20 });
    n++;
  }
  return n;
}

// ── 한반도 한 장: 타일(KOREA.nature.tile)마다 따로 ─────────────

const pick = new Noise2D(KOREA.seed + 70);
export const seedOf = (x: number, z: number) => (Math.imul(Math.round(x) + 1e6, 73856093) ^ Math.imul(Math.round(z) + 1e6, 19349663) ^ KOREA.seed) >>> 0;
export const groundSlope = (T: KoreaTerrain, x: number, z: number, h: number) => Math.hypot(T.heightAt(x + 2, z) - h, T.heightAt(x, z + 2) - h) / 2;
/** 솔밭인가: 북쪽·높은 곳일수록 */
export const pineLand = (T: KoreaTerrain, top: number, x: number, z: number, h: number) => pick.fbm(x / 160, z / 160, 2) * 0.5 + h / top + (0.2 - z / T.halfZ) * 0.35 > 0.28;

/**
 * 타일 하나의 나무(0 소나무 · 1 넓은잎나무)와 바위(2). 자리마다 시드가 같아, 화면(작업자)과 게임 셈이 같은 나무를 본다.
 */
export function worldNature(T: KoreaTerrain, top: number, x0: number, z0: number, size: number, put: (kind: number, x: number, y: number, z: number, scale: number, rot: number, light: number) => void) {
  const F = KOREA.forest, rand = mulberry32(seedOf(x0, z0)), area = (size * size) / 1e4;
  const inPad = (x: number, z: number) => T.islet(x, z) || T.p.clear.some((q) => Math.hypot(x - q.x, z - q.z) < q.r) || T.p.pads.some((q) => Math.hypot(x - q.x, z - q.z) < q.r);
  const add = (kind: number, x: number, y: number, z: number, s: number) => { const rot = rand() * 6.283, light = 0.88 + rand() * 0.24; put(kind, x, y, z, s, rot, light); };
  for (let t = Math.round(area * F.treesPer10k); t > 0; t--) {
    const x = x0 + rand() * size, z = z0 + rand() * size, r = rand();
    const h = T.heightAt(x, z); if (h < 1.4) continue;
    if (r < T.forest(x, z, h, groundSlope(T, x, z, h)) + 0.02 && !inPad(x, z)) add(rand() < (pineLand(T, top, x, z, h) ? 0.85 : 0.35) ? 0 : 1, x, h, z, 0.75 + rand() * 0.7);
  }
  for (let t = Math.round(area * F.rocksPer10k); t > 0; t--) {
    const x = x0 + rand() * size, z = z0 + rand() * size, r = rand();
    const h = T.heightAt(x, z); if (h < 0.6 || T.river(x, z).edge < 0.5 || inPad(x, z)) continue;
    if (r < 0.12 + T.roughAt(x, z)) add(2, x, h, z, 0.5 + rand() * 1.3);
  }
}

/** 타일 하나의 나무·바위를 게임 자원 노드로. 번호 = 타일 번호 × 1024 + 차례 (지도 크기가 같으면 늘 같다) */
export function worldNodes(T: KoreaTerrain, i: number, j: number): ResourceNode[] {
  const size = KOREA.nature.tile, w = Math.ceil(T.halfX / size) + 1, h = Math.ceil(T.halfZ / size) + 1, out: ResourceNode[] = [];
  let id = ((j + h) * w * 2 + i + w) * 1024;
  worldNature(T, T.p.top, i * size, j * size, size, (kind, x, _y, z, scale, rot) => {
    const tree = kind < 2;
    out.push({ id: id++, kind: tree ? 'tree' : 'rock', variant: tree ? kind : 0, x, z, rot, scale, amount: tree ? 20 : 40, max: tree ? 20 : 40 });
  });
  return out;
}
