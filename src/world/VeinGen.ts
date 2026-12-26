import { mulberry32, Noise2D } from '../core/rng';
import { pointInPoly, type P2 } from '../core/geom';
import { ORES, ORE_ORDER, VEIN, type OreId } from '../data/ores';
import type { VeinState } from '../entities/Vein';
import type { Terrain } from './Terrain';

interface Cand { x: number; z: number; h: number; s: number }

/**
 * 광맥 만들기 (시드·지형·시작 자리가 같으면 늘 같다).
 * 1) 종류마다 확률(+ 지역 보정)로 생길지, 생기면 몇 개인지 굴린다.
 * 2) 하나도 없으면 가중치(구리 > 철 > 금)로 한 종류를 골라 하나를 반드시 만든다 (보장).
 * 3) 산 후보 칸(높이·경사 기준, 물·시작 자리 바로 옆 제외)에 불규칙한 타원 영역으로 놓는다.
 *    첫 광맥은 시작 자리에서 nearMax 안의 산에 (없으면 가장 가까운 산), 나머지는 맵 어디든 서로 떨어지게.
 * 산 후보가 없으면 기준을 조금씩 낮춰 찾는다 (가장 높고 가파른 곳).
 */
export function generateVeins(terrain: Terrain, start: [number, number], bonus: Partial<Record<OreId, number>> = {}, seedSalt = 0): VeinState[] {
  const V = VEIN;
  const rand = mulberry32((terrain.seed ^ salt(seedSalt)) >>> 0);
  const noise = new Noise2D(terrain.seed + 7703 + seedSalt);

  // ── 1·2) 굴리기 ──
  const list: OreId[] = [];
  for (const id of ORE_ORDER) {
    const o = ORES[id];
    if (rand() < Math.min(1, Math.max(0, o.chance + (bonus[id] ?? 0)))) {
      const n = o.count[0] + Math.floor(rand() * (o.count[1] - o.count[0] + 1));
      for (let i = 0; i < n; i++) list.push(id);
    }
  }
  if (!list.length) {
    const tot = ORE_ORDER.reduce((a, id) => a + ORES[id].guarantee, 0);
    let r = rand() * tot, pick: OreId = 'copper';
    for (const id of ORE_ORDER) { r -= ORES[id].guarantee; if (r <= 0) { pick = id; break; } }
    list.push(pick);
  }

  // ── 3) 산 후보 ──
  const half = terrain.homeHalf;
  const all: Cand[] = [];
  for (let z = -half + V.edge; z <= half - V.edge; z += V.grid) for (let x = -half + V.edge; x <= half - V.edge; x += V.grid) {
    const h = terrain.heightAt(x, z);
    if (h < 1) continue;
    all.push({ x, z, h, s: terrain.slopeAt(x, z) });
  }
  const nearWater = (x: number, z: number) => {
    for (let a = 0; a < 8; a++) {
      const dx = Math.cos((a / 8) * Math.PI * 2) * V.waterClear, dz = Math.sin((a / 8) * Math.PI * 2) * V.waterClear;
      if (terrain.isWater(x + dx, z + dz)) return true;
    }
    return terrain.isWater(x, z);
  };
  let minH = V.minHeight, minS = V.minSlope;
  let cands: Cand[] = [];
  for (let tries = 0; tries < 4; tries++) {
    cands = all.filter((c) => c.h >= minH && c.s >= minS && Math.hypot(c.x - start[0], c.z - start[1]) >= V.startClear && !nearWater(c.x, c.z));
    if (cands.length >= 4) break;
    minH *= 0.6; minS *= 0.6;
  }
  if (!cands.length) {
    // 정말 산이 없다: 가장 높은 곳들
    cands = all.filter((c) => Math.hypot(c.x - start[0], c.z - start[1]) >= V.startClear && !nearWater(c.x, c.z)).sort((a, b) => b.h - a.h).slice(0, 40);
  }
  const isMountain = (x: number, z: number) => terrain.heightAt(x, z) >= minH * 0.8 && !terrain.isWater(x, z);

  const veins: VeinState[] = [];
  let id = 1;
  const shapeAt = (c: Cand): P2[] | null => {
    const r = V.radius[0] + rand() * (V.radius[1] - V.radius[0]);
    const asp = V.aspect[0] + rand() * (V.aspect[1] - V.aspect[0]);
    // 긴 축은 등고선을 따라 (경사 방향에 수직) — 산비탈을 따라 길게
    const e = terrain.cell;
    const gx = terrain.heightAt(c.x + e, c.z) - terrain.heightAt(c.x - e, c.z);
    const gz = terrain.heightAt(c.x, c.z + e) - terrain.heightAt(c.x, c.z - e);
    const ang = Math.atan2(gz, gx) + Math.PI / 2 + (rand() - 0.5) * 0.6;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const poly: P2[] = [];
    for (let i = 0; i < V.points; i++) {
      const t = (i / V.points) * Math.PI * 2;
      const k = 1 + noise.fbm(c.x * 0.01 + Math.cos(t) * 1.3, c.z * 0.01 + Math.sin(t) * 1.3, 2) * V.wobble * 2.2;
      const lx = Math.cos(t) * r * k, lz = Math.sin(t) * r * asp * k;
      poly.push([c.x + lx * ca - lz * sa, c.z + lx * sa + lz * ca]);
    }
    // 영역 안이 대부분 산이어야 하고, 물·시작 자리 바로 옆이 아니어야 한다
    let n = 0, m = 0;
    for (let dz = -r; dz <= r; dz += 4) for (let dx = -r; dx <= r; dx += 4) {
      const x = c.x + dx, z = c.z + dz;
      if (!pointInPoly(x, z, poly)) continue;
      n++;
      if (terrain.isWater(x, z) || Math.hypot(x - start[0], z - start[1]) < V.startClear * 0.7 || !terrain.inBounds(x, z, 10)) return null;
      if (isMountain(x, z)) m++;
    }
    if (!n || m / n < V.mountainShare * (minH < V.minHeight ? 0.6 : 1)) return null;
    return poly;
  };
  const spaced = (c: Cand) => veins.every((v) => Math.hypot(v.cx - c.x, v.cz - c.z) >= V.spacing);
  const place = (ore: OreId, pool: Cand[]): boolean => {
    for (let t = 0; t < 60 && pool.length; t++) {
      const c = pool[Math.floor(rand() * pool.length)];
      if (!spaced(c)) continue;
      const poly = shapeAt(c);
      if (!poly) continue;
      const o = ORES[ore];
      const max = Math.round(o.reserve[0] + rand() * (o.reserve[1] - o.reserve[0]));
      veins.push({ id: id++, ore, cx: c.x, cz: c.z, poly, max, left: max });
      return true;
    }
    return false;
  };

  // 첫 광맥: 시작 자리 가까운 산 (가까운 순 앞쪽 후보에서) — 종류는 굴린 목록에서 가장 흔한 것(구리 > 철 > 금) 먼저
  list.sort((a, b) => ORE_ORDER.indexOf(a) - ORE_ORDER.indexOf(b));
  const dist = (c: Cand) => Math.hypot(c.x - start[0], c.z - start[1]);
  const near = cands.filter((c) => dist(c) <= V.nearMax);
  const byDist = [...cands].sort((a, b) => dist(a) - dist(b));
  const first = list[0];
  if (!place(first, near) && !place(first, byDist.slice(0, 60)) && !place(first, byDist)) {
    // 모양 검사를 못 넘어도 보장: 가장 가까운 후보에 작은 원으로
    const c = byDist[0] ?? { x: start[0] + V.nearMax * 0.5, z: start[1], h: 0, s: 0 };
    const r = V.radius[0];
    const poly: P2[] = Array.from({ length: V.points }, (_, i) => [c.x + Math.cos((i / V.points) * Math.PI * 2) * r, c.z + Math.sin((i / V.points) * Math.PI * 2) * r * 0.7] as P2);
    const o = ORES[first];
    const max = Math.round(o.reserve[0] + rand() * (o.reserve[1] - o.reserve[0]));
    veins.push({ id: id++, ore: first, cx: c.x, cz: c.z, poly, max, left: max });
  }
  for (const ore of list.slice(1)) place(ore, cands);
  return veins;
}

/** 시드 섞기 (같은 지형에서 검사용으로 다른 굴림) */
function salt(n: number) { return (0x5eed0 + n * 0x9e37) >>> 0; }
