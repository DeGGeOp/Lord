import { WORK_SPOTS } from '../data/fidget';
import { pointInPoly } from '../core/geom';
import { offsetPolygon, type Layout, type P2 } from './BuildingLayout';

/**
 * 건설 현장의 자리 기하 (건물 로컬 좌표). 렌더(비계 발판 높이)와 시뮬레이션(일꾼 자리·동선)이 함께 쓴다.
 * - scaffold: 비계 기둥 둘레 (외곽선 + 처마 + 0.38), plankY = 비계 발판 높이 (기단 바닥 기준, 그림만)
 * - walk: 땅에서 건물 둘레를 도는 길 — 기단 가장자리와 비계 기둥 사이 (비계가 없을 때는 기단 + bodyGap)
 * - foundation: 기단 윗면 (망치질하는 일꾼은 기둥 앞 기단 위에 올라선다 — 비계·지붕에는 오르지 않는다)
 */
export interface SiteGeom {
  scaffold: P2[];
  plankY: number;
  walk: P2[];
  /** 비계가 서 있는 동안 걷는 둘레 */
  walkScaffold: P2[];
  /** 현장 자재더미 (BuildingVisual 자재 더미와 같은 자리) */
  pile: P2;
  /** 기단 윗면 테두리 (외곽선 + 기단 여유) */
  foundation: P2[];
}

/** 기단이 다 쌓인 단계 (이때부터 기단 위에 설 수 있다) */
const FOUNDATION_DONE = new Set(['plinth', 'pillars', 'frame', 'rafters', 'walls', 'roof', 'complete']);

/**
 * 선 바닥 높이 (건물 로컬 x·z, 기단 바닥 기준 y): 기단이 다 쌓였고 그 위면 기단 윗면, 아니면 땅(groundLocal).
 */
export function standLocalY(L: Layout, stage: string, x: number, z: number, groundLocal: number): number {
  if (!FOUNDATION_DONE.has(stage)) return groundLocal;
  const g = siteGeom(L);
  return pointInPoly(x, z, g.foundation) ? Math.max(groundLocal, L.spec.foundation.height) : groundLocal;
}

/** 비계 발판 높이: 처마 높이 Ye (기단 바닥 기준) → 1.4m 간격 가로대 중 가장 위 */
export function plankHeight(Ye: number): number {
  const top = Ye + 0.9;
  return Math.floor((top - 0.2) / 1.4) * 1.4 + 0.05;
}

/** 처마 높이 대략값 (렌더 모델이 없을 때 — 기단 + 주춧돌 + 기둥 + 보·도리) */
export function approxEave(L: Layout): number {
  return L.spec.foundation.height + 0.22 + L.spec.pillarHeight + 0.5;
}

const cache = new WeakMap<Layout, Map<number, SiteGeom>>();

export function siteGeom(L: Layout, Ye = approxEave(L)): SiteGeom {
  let m = cache.get(L);
  if (!m) cache.set(L, (m = new Map()));
  const key = Math.round(Ye * 1000);
  const hit = m.get(key);
  if (hit) return hit;
  const s = L.spec;
  const scaffOff = s.overhang + 0.38;
  const scaffold = offsetPolygon(L.outline, () => scaffOff);
  const fEdge = s.foundation.margin;
  const walk = offsetPolygon(L.outline, () => fEdge + WORK_SPOTS.bodyGap);
  // 비계가 있으면 기단 가장자리와 비계 기둥 사이 가운데 (좁으면 비계 바깥)
  const mid = (fEdge + scaffOff) / 2;
  const walkScaffold = scaffOff - fEdge > 0.55 ? offsetPolygon(L.outline, () => mid) : offsetPolygon(L.outline, () => scaffOff + 0.45);
  const plankY = plankHeight(Ye);
  const g: SiteGeom = {
    scaffold, plankY, walk, walkScaffold,
    pile: [L.site.x0 + 0.45, L.site.z1 - 0.7],
    foundation: offsetPolygon(L.outline, () => fEdge),
  };
  m.set(key, g);
  return g;
}

/** 둘레 위 가장 가까운 점의 호 길이 */
export function ringProject(ring: readonly P2[], x: number, z: number): { s: number; d: number; total: number } {
  let acc = 0, best = { s: 0, d: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, len = Math.sqrt(L2);
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best.d) best = { s: acc + t * len, d };
    acc += len;
  }
  return { ...best, total: acc };
}

/** 둘레 위 호 길이 s0 → s1을 짧은 쪽으로 도는 꼭짓점 목록 (끝점 포함) */
export function ringPath(ring: readonly P2[], s0: number, s1: number): P2[] {
  const segs: { a: number; len: number }[] = [];
  let acc = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    segs.push({ a: acc, len });
    acc += len;
  }
  const total = acc || 1;
  const at = (s: number): P2 => {
    s = ((s % total) + total) % total;
    for (let i = 0; i < segs.length; i++) {
      if (s <= segs[i].a + segs[i].len + 1e-9) {
        const t = segs[i].len ? (s - segs[i].a) / segs[i].len : 0;
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        return [ax + (bx - ax) * t, az + (bz - az) * t];
      }
    }
    return [ring[0][0], ring[0][1]];
  };
  let fwd = s1 - s0;
  fwd = ((fwd % total) + total) % total;
  const dirn = fwd <= total / 2 ? 1 : -1;
  const dist = dirn > 0 ? fwd : total - fwd;
  const out: P2[] = [at(s0)];
  // 지나는 꼭짓점
  const verts = segs.map((g) => g.a);
  const passed: number[] = [];
  for (const v of verts) {
    let d = dirn > 0 ? v - s0 : s0 - v;
    d = ((d % total) + total) % total;
    if (d > 1e-6 && d < dist - 1e-6) passed.push(d);
  }
  passed.sort((p, q) => p - q);
  for (const d of passed) out.push(at(s0 + dirn * d));
  out.push(at(s1));
  return out;
}

/** 둘레를 따라 간격마다 점 (호 길이 s, 점, 바깥 방향) */
export function ringSamples(ring: readonly P2[], gap: number, inset = 0.4): { s: number; p: P2; n: P2 }[] {
  const out: { s: number; p: P2; n: P2 }[] = [];
  let acc = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const t: P2 = [dx / len, dz / len], n: P2 = [-t[1], t[0]];
    const usable = len - 2 * inset;
    if (usable > 0) {
      const k = Math.max(1, Math.round(usable / gap));
      for (let j = 0; j < k; j++) {
        const u = inset + usable * ((j + 0.5) / k);
        out.push({ s: acc + u, p: [a[0] + t[0] * u, a[1] + t[1] * u], n });
      }
    }
    acc += len;
  }
  return out;
}
