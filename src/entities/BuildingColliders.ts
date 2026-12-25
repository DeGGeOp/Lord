import { COLLIDE, PROP_COLLIDE } from '../data/colliders';
import { FLOORS } from '../data/rooms';
import { WELL } from '../data/water';
import { DOOR_KINDS, propSize, type Facade, type Layout, type P2, type Rect } from './BuildingLayout';
import { siteGeom } from './SiteGeom';
import { MINE } from '../data/mine';
import { hutRect, mineDims } from './MineGeom';
import { baySpan, doorGap, wallDims } from './WallFit';

/**
 * 건물 충돌체 (건물 로컬, 순수 계산). 생성기가 같은 id를 부재에 붙이고(PartSpec.collide),
 * 그 부재가 나타나면 이 id의 충돌체가 켜진다 (systems/ColliderSystem).
 *
 *  pli:i / pil:i   주춧돌·기둥 원
 *  w:면:칸         벽 (문·분합문 칸은 문 틈을 비운다) — 하방(문지방)이 놓이면 켜진다
 *  fnd             기단 윗면 (낮으면 가장자리가 부드럽게 오르고, 높으면 가장자리를 막고 계단에서만)
 *  maru:k          마루 윗면 + 가장자리 막기 (댓돌·계단 틈)
 *  step:k          댓돌 윗면
 *  flr:g           방·부엌·헛간 바닥 (+ 문지방)
 *  agu:g           부엌 부뚜막
 *  scf:k           비계 기둥
 *  prop:i          소품
 *  stall:i         칸막이 (자재 창고 칸 나누기)
 *  pile            현장 자재 더미 (공사 중에만)
 *  (id 없음)       통로: 문·댓돌·계단을 지나는 칸 (길찾기 래스터에서 늘 연다)
 */
export type LShape =
  | { id: string; k: 'circle'; x: number; z: number; r: number }
  | { id: string; k: 'seg'; a: P2; b: P2; hw: number; edge?: boolean }
  | { id: string; k: 'poly'; pts: P2[] };

export interface LFloor {
  id: string;
  pts: P2[];
  /** 윗면 높이 (기단 바닥 = 건물 baseY 기준) */
  y: number;
  /** 가장자리에서 높이가 오르는 거리 (0 = 평평) */
  ramp: number;
  /** 계단: 바깥 가장자리 쪽 방향 n, 그 가장자리에서 y0 → 안쪽 끝 y */
  slope?: { o: P2; n: P2; len: number; y0: number };
  /** 디버그 색 구분 */
  kind: 'foundation' | 'maru' | 'step' | 'room' | 'stairs';
}

export interface LPortal { a: P2; b: P2 }

/** 쉬는 자리 후보 (건물 로컬) */
export interface LRest {
  kind: 'edge' | 'floor' | 'lean';
  /** 활성 id (그 부재가 있어야 쓸 수 있다) */
  id: string;
  /** 골반(앉기)·발(서기) 자리 */
  x: number;
  z: number;
  /** 등 쪽 방향 (벽·마루 안쪽) — 사람은 그 반대(앞)를 본다 */
  bx: number;
  bz: number;
  /** 앉는 면 높이 (기단 바닥 기준) — edge: 마루 윗면 / floor: 바닥 */
  y: number;
  /** 다가가는 점 (여기서 마지막 한 걸음은 정렬 걸음) */
  ax: number;
  az: number;
  room?: number;
}

export interface ColliderSet {
  shapes: LShape[];
  floors: LFloor[];
  portals: LPortal[];
  rests: LRest[];
}

const cache = new WeakMap<Layout, ColliderSet>();
const rectPts = (r: Rect): P2[] => [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
const dirOf = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) < e;

/** 한 줄 [0,len] 에서 막을 구간들 빼기 */
function subtract(len: number, gaps: [number, number][]): [number, number][] {
  let out: [number, number][] = [[0, len]];
  for (const [g0, g1] of gaps) {
    const next: [number, number][] = [];
    for (const [a, b] of out) {
      if (g1 <= a || g0 >= b) { next.push([a, b]); continue; }
      if (g0 > a) next.push([a, g0]);
      if (g1 < b) next.push([g1, b]);
    }
    out = next;
  }
  return out.filter(([a, b]) => b - a > 0.05);
}

/** 계단 사각형 (BuildingLayout 점유 계산과 같은 식) */
export function stairsRect(L: Layout): Rect | null {
  const s = L.spec;
  if (!s.steps) return null;
  const e = L.entrance;
  if (Math.abs(e.n[1]) < 0.5) return null;
  const fb = L.foundationRects.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), x1: Math.max(a.x1, r.x1), z0: Math.min(a.z0, r.z0), z1: Math.max(a.z1, r.z1) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
  const courses = Math.max(2, Math.round(s.foundation.height / 0.24));
  const sw = Math.max(2.2, Math.min(e.width - 0.3, 4)) + 0.5;
  const edge = e.n[1] > 0.5 ? fb.z1 : fb.z0;
  const len = courses * 0.34;
  return { x0: e.p[0] - sw / 2, x1: e.p[0] + sw / 2, z0: Math.min(edge, edge + e.n[1] * len), z1: Math.max(edge, edge + e.n[1] * len) };
}

export function buildingColliders(L: Layout): ColliderSet {
  const hit = cache.get(L);
  if (hit) return hit;
  const s = L.spec, C = COLLIDE;
  const fH = s.foundation.height;
  const pr = s.pillarRadius;
  const shapes: LShape[] = [];
  const floors: LFloor[] = [];
  const portals: LPortal[] = [];
  const rests: LRest[] = [];

  // 우물: 둥근 돌 몸체(첫 켜 돌이 놓이면) + 기둥 — 물 긷는 자리는 몸체 바깥
  if (L.well) {
    shapes.push({ id: 'wbody', k: 'circle', x: 0, z: 0, r: WELL.outerR + 0.04 });
    L.pillars.forEach(([x, z], i) => shapes.push({ id: `pil:${i}`, k: 'circle', x, z, r: pr + C.pillarPad }));
    const [px, pz] = siteGeom(L).pile;
    shapes.push({ id: 'pile', k: 'seg', a: [px, pz + 0.3], b: [px, pz - 4 * 1.15 - 0.3], hw: C.pileHalf });
    const set = { shapes, floors, portals, rests };
    cache.set(L, set);
    return set;
  }

  // 마당 (연무장 연병장): 소품과 자재 더미만 막는다 — 건물 동은 부속 건물이 따로
  if (L.yard) {
    // 평상: 긴 두 변에 걸터앉는 자리 (쉼 자리 — 식구가 앉아 쉰다)
    L.props.forEach((p, i) => {
      if (p.def.kind !== 'pyeongsang') return;
      const w = p.def.params?.w ?? 2, d = p.def.params?.d ?? 1.5, c = Math.cos(p.rot), sn = Math.sin(p.rot);
      const W = (lx: number, lz: number): P2 => [p.x + lx * c + lz * sn, p.z - lx * sn + lz * c];
      for (const side of [-1, 1]) for (const k of [-0.5, 0.5]) {
        const [x, z] = W(k * w * 0.5, side * (d / 2 + 0.05)), [ax, az] = W(k * w * 0.5, side * (d / 2 + 0.85));
        const nx = (ax - x) / 0.8, nz = (az - z) / 0.8;
        rests.push({ kind: 'edge', id: `ps:${i}`, x, z, bx: -nx, bz: -nz, y: 0.46, ax, az });
      }
    });
    L.props.forEach((p, i) => {
      const mode = PROP_COLLIDE[p.def.kind] ?? 'box';
      if (mode === 'none') return;
      if (mode === 'circle') { shapes.push({ id: `prop:${i}`, k: 'circle', x: p.x, z: p.z, r: 0.25 }); return; }
      const [w, d] = propSize(p.def);
      const c = Math.cos(p.rot), sn = Math.sin(p.rot), hw = w / 2, hd = d / 2;
      shapes.push({ id: `prop:${i}`, k: 'poly', pts: ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as P2[]).map(([x, z]) => [p.x + x * c + z * sn, p.z - x * sn + z * c] as P2) });
    });
    const [px, pz] = siteGeom(L).pile;
    shapes.push({ id: 'pile', k: 'seg', a: [px, pz + 0.3], b: [px, pz - 4 * 1.15 - 0.3], hw: C.pileHalf });
    const set = { shapes, floors, portals, rests };
    cache.set(L, set);
    return set;
  }

  // 광산: 깎인 바위벽(갱구 틈) · 갱도 양옆 · 옆 바위 · 작업막 기둥·벽 · 광석 더미 · 선별대 — 갱도 안 사람은 충돌을 끈다
  if (L.mine) {
    const { hw, hd, wallZ, sideX } = mineDims();
    const P = MINE.portal, gx0 = P.x - P.w / 2 - 0.12, gx1 = P.x + P.w / 2 + 0.12;
    shapes.push({ id: 'mwall', k: 'seg', a: [-sideX, wallZ], b: [gx0, wallZ], hw: C.wallHalf });
    shapes.push({ id: 'mwall', k: 'seg', a: [gx1, wallZ], b: [sideX, wallZ], hw: C.wallHalf });
    for (const x of [gx0, gx1]) shapes.push({ id: 'mwall', k: 'seg', a: [x, wallZ], b: [x, wallZ - P.depth], hw: C.wallHalf });
    shapes.push({ id: 'mwall', k: 'seg', a: [gx0, wallZ - P.depth], b: [gx1, wallZ - P.depth], hw: C.wallHalf });
    // 옆 바위: 앞으로 갈수록 낮아진다 — 사람 키보다 낮은 앞쪽 2m는 막지 않는다
    for (const s of [-1, 1]) shapes.push({ id: 'mwall', k: 'seg', a: [s * (hw + 0.15), wallZ], b: [s * (hw + 0.15), hd - 2], hw: C.wallHalf });
    L.pillars.forEach(([x, z], i) => shapes.push({ id: `pil:${i}`, k: 'circle', x, z, r: pr + C.pillarPad }));
    const h = hutRect();
    shapes.push({ id: 'hwall', k: 'seg', a: [h.x0, h.z0], b: [h.x1, h.z0], hw: C.wallHalf });
    shapes.push({ id: 'hwall', k: 'seg', a: [h.x0, h.z0], b: [h.x0, h.z1], hw: C.wallHalf });
    shapes.push({ id: 'hwall', k: 'seg', a: [h.x1, h.z0], b: [h.x1, h.z1 - 0.9], hw: C.wallHalf });
    shapes.push({ id: 'heap', k: 'circle', x: MINE.heap.x, z: MINE.heap.z, r: MINE.heap.r * 0.8 });
    shapes.push({ id: 'mtable', k: 'circle', x: MINE.table.x, z: MINE.table.z, r: Math.max(MINE.table.w, MINE.table.d) * 0.55 });
    const [px, pz] = siteGeom(L).pile;
    shapes.push({ id: 'pile', k: 'seg', a: [px, pz + 0.3], b: [px, pz - 4 * 1.15 - 0.3], hw: C.pileHalf });
    const set = { shapes, floors, portals, rests };
    cache.set(L, set);
    return set;
  }

  // 주춧돌·기둥
  L.pillars.forEach(([x, z], i) => {
    shapes.push({ id: `pli:${i}`, k: 'circle', x, z, r: pr * 2 });
    shapes.push({ id: `pil:${i}`, k: 'circle', x, z, r: pr + C.pillarPad });
  });

  // 벽 (문 틈 비움)
  const wallSegs = (f: Facade) => {
    const t = dirOf(f.a, f.b);
    const P = (u: number): P2 => [f.a[0] + t[0] * u, f.a[1] + t[1] * u];
    f.kinds.forEach((k, i) => {
      if (k === 'open' || k === 'lifted' || k === 'tallDoor') return;
      // 문설주 쪽은 경계 가운데까지 막는다 (기둥 쪽은 기둥 원이 막는다)
      const [b0, b1] = baySpan(s, f, i);
      const a0 = f.posts?.[i] === 'stud' ? f.cuts[i] : b0, a1 = f.posts?.[i + 1] === 'stud' ? f.cuts[i + 1] : b1;
      const id = `w:${f.name}:${i}`;
      if (k === 'door') {
        const mid = (b0 + b1) / 2, w = doorGap(s, f, i);
        if (mid - w / 2 - a0 > 0.05) shapes.push({ id, k: 'seg', a: P(a0), b: P(mid - w / 2), hw: C.wallHalf });
        if (a1 - mid - w / 2 > 0.05) shapes.push({ id, k: 'seg', a: P(mid + w / 2), b: P(a1), hw: C.wallHalf });
      } else shapes.push({ id, k: 'seg', a: P(a0), b: P(a1), hw: C.wallHalf });
    });
    // 기둥 사이 (칸 끝 기둥 반지름만큼) 빈틈은 기둥 원이 막는다
  };
  for (const f of L.facades) wallSegs(f);

  // 칸막이 (자재 창고) — 생성기 7. 벽의 stalls와 같은 자리
  if (s.stalls && L.masses[0]) {
    const m = L.masses[0];
    const zb = m.rect.z0 + wallDims(s).post, zf = m.rect.z1 - (s.stalls.front ?? 0.3);
    m.lines.slice(1, -1).forEach((x, i) => shapes.push({ id: `stall:${i}`, k: 'seg', a: [x, zb], b: [x, zf], hw: C.wallHalf }));
  }

  // 기단: 낮으면 가장자리가 부드럽게 오르고, 높으면 가장자리를 막는다 (계단 틈)
  const high = fH > C.stepMax;
  floors.push({ id: 'fnd', pts: L.foundation, y: fH, ramp: high ? 0 : C.ramp, kind: 'foundation' });
  const st = stairsRect(L);
  if (st) {
    const n = L.entrance.n;
    const outer = n[1] > 0 ? st.z1 : st.z0;
    floors.push({ id: 'fnd', pts: rectPts(st), y: fH, ramp: 0, kind: 'stairs', slope: { o: [L.entrance.p[0], outer], n, len: st.z1 - st.z0, y0: 0 } });
    // 계단 양옆 막기
    for (const x of [st.x0, st.x1]) shapes.push({ id: 'fnd', k: 'seg', a: [x, st.z0], b: [x, st.z1], hw: C.edgeHalf, edge: true });
    portals.push({ a: [L.entrance.p[0], outer + n[1] * 0.4], b: [L.entrance.p[0], outer - n[1] * ((st.z1 - st.z0) + 0.5)] });
  }
  if (high) {
    const F = L.foundation;
    F.forEach((a, i) => {
      const b = F[(i + 1) % F.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const t = dirOf(a, b);
      const gaps: [number, number][] = [];
      if (st && near(a[1], b[1], 0.02) && (near(a[1], st.z0, 0.05) || near(a[1], st.z1, 0.05))) {
        const u0 = (st.x0 - a[0]) * t[0], u1 = (st.x1 - a[0]) * t[0];
        gaps.push([Math.min(u0, u1), Math.max(u0, u1)]);
      }
      for (const [g0, g1] of subtract(len, gaps)) {
        shapes.push({ id: 'fnd', k: 'seg', a: [a[0] + t[0] * g0, a[1] + t[1] * g0], b: [a[0] + t[0] * g1, a[1] + t[1] * g1], hw: C.edgeHalf, edge: true });
      }
    });
  }

  // 마루: 윗면 + 가장자리 막기 (댓돌·계단 앞만 틈)
  const maruY = fH + L.maruHeight;
  L.maru.forEach((z, k) => {
    const r = z.rect;
    floors.push({ id: `maru:${k}`, pts: rectPts(r), y: maruY, ramp: 0, kind: 'maru' });
    if (z.kind === 'daecheong' || !z.n) return;
    if (L.maruHeight + (high ? 0 : fH) <= C.stepMax) return;
    const n = z.n;
    const edges: [P2, P2, boolean][] = [
      [[r.x0, r.z0], [r.x1, r.z0], n[1] < -0.5], [[r.x1, r.z0], [r.x1, r.z1], n[0] > 0.5],
      [[r.x1, r.z1], [r.x0, r.z1], n[1] > 0.5], [[r.x0, r.z1], [r.x0, r.z0], n[0] < -0.5],
    ];
    for (const [a, b, outer] of edges) {
      const t = dirOf(a, b);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // 안쪽 변 (벽 쪽)은 막지 않는다 — 벽이 막는다
      const inner = Math.abs(t[0] * n[0] + t[1] * n[1]) < 0.5 && !outer;
      if (inner) continue;
      const gaps: [number, number][] = [];
      const along = (p: P2) => (p[0] - a[0]) * t[0] + (p[1] - a[1]) * t[1];
      // 다른 마루와 맞닿은 구간
      for (const o of L.maru) {
        if (o === z) continue;
        const R = o.rect, e = 0.12;
        const ax = Math.abs(t[0]) > 0.5;
        const line = ax ? a[1] : a[0];
        if (ax ? line < R.z0 - e || line > R.z1 + e : line < R.x0 - e || line > R.x1 + e) continue;
        const u0 = along(ax ? [R.x0, a[1]] : [a[0], R.z0]), u1 = along(ax ? [R.x1, a[1]] : [a[0], R.z1]);
        gaps.push([Math.min(u0, u1) - e, Math.max(u0, u1) + e]);
      }
      if (outer) {
        const g = C.stepGap / 2;
        if (z.step) { const u = along(z.step); gaps.push([u - g, u + g]); }
        else if (near(n[0], L.entrance.n[0], 0.1) && near(n[1], L.entrance.n[1], 0.1)) { const u = along(L.entrance.p); gaps.push([u - g * 1.2, u + g * 1.2]); }
      }
      for (const [g0, g1] of subtract(len, gaps)) {
        shapes.push({ id: `maru:${k}`, k: 'seg', a: [a[0] + t[0] * g0, a[1] + t[1] * g0], b: [a[0] + t[0] * g1, a[1] + t[1] * g1], hw: C.edgeHalf, edge: true });
      }
      // 마루 끝 걸터앉는 자리 (바깥 변, 댓돌 틈 피해서)
      if (outer) {
        for (const [g0, g1] of subtract(len, gaps.map(([p, q]) => [p - 0.2, q + 0.2]))) {
          const nSeat = Math.floor((g1 - g0 - 0.4) / 0.75) + 1;
          for (let q = 0; q < nSeat; q++) {
            const u = nSeat === 1 ? (g0 + g1) / 2 : g0 + 0.2 + ((g1 - g0 - 0.4) * q) / (nSeat - 1);
            const ex = a[0] + t[0] * u, ez = a[1] + t[1] * u;
            rests.push({ kind: 'edge', id: `maru:${k}`, x: ex + n[0] * 0.1, z: ez + n[1] * 0.1, bx: -n[0], bz: -n[1], y: maruY, ax: ex + n[0] * 0.9, az: ez + n[1] * 0.9 });
          }
        }
      }
    }
    if (z.step) {
      const [sx, sz] = z.step;
      const ax = z.along === 'x';
      const hw = 0.5, hd = 0.25;
      floors.push({ id: `step:${k}`, pts: ax ? rectPts({ x0: sx - hw, x1: sx + hw, z0: sz - hd, z1: sz + hd }) : rectPts({ x0: sx - hd, x1: sx + hd, z0: sz - hw, z1: sz + hw }), y: fH + 0.22, ramp: 0, kind: 'step' });
      portals.push({ a: [sx + n[0] * 0.7, sz + n[1] * 0.7], b: [sx - n[0] * 0.75, sz - n[1] * 0.75] });
    }
  });

  // 방 바닥 · 문지방 · 부뚜막
  L.rooms.forEach((rm, g) => {
    if (!rm) return;
    const use = rm.use;
    if (use === 'hall') return; // 대청·트인 칸은 마루
    const rise = use === 'room' ? FLOORS.room.rise : use === 'kitchen' ? FLOORS.kitchen.rise : FLOORS.barn.rise;
    const r = rm.rect, e = C.wallHalf;
    floors.push({ id: `flr:${g}`, pts: rectPts({ x0: r.x0 + e, x1: r.x1 - e, z0: r.z0 + e, z1: r.z1 - e }), y: fH + rise, ramp: 0, kind: 'room' });
    if (use === 'kitchen') {
      const b = budumakOf(L, g);
      if (b) {
        const B = FLOORS.kitchen.budumak;
        const { c, t, n } = b;
        const hw = B.w / 2, hd = B.d / 2;
        const P = (u: number, v: number): P2 => [c[0] + t[0] * u + n[0] * v, c[1] + t[1] * u + n[1] * v];
        shapes.push({ id: `agu:${g}`, k: 'poly', pts: [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)] });
      }
    }
    // 방 안 쉬는 자리: 벽 기대 앉기 (벽마다 가운데), 책상다리 (방 가운데)
    if (use === 'room') {
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      const off = e + 0.3;
      const walls: [number, number, number, number][] = [[cx, r.z0 + off, 0, -1], [cx, r.z1 - off, 0, 1], [r.x0 + off, cz, -1, 0], [r.x1 - off, cz, 1, 0]];
      for (const [x, z, bx, bz] of walls) {
        // 그 벽에 문이 있으면 건너뛴다
        const wx = x + bx * off, wz = z + bz * off;
        if (L.entries.some((en) => Math.hypot(en.p[0] - wx, en.p[1] - wz) < 0.9)) continue;
        rests.push({ kind: 'floor', id: `flr:${g}`, x, z, bx, bz, y: fH + rise, ax: x - bx * 0.5, az: z - bz * 0.5, room: g });
      }
      rests.push({ kind: 'floor', id: `flr:${g}`, x: cx, z: cz, bx: 0, bz: 0, y: fH + rise, ax: cx, az: cz + 0.3, room: g });
    }
  });

  // 문: 통로 칸 + 문지방 높이
  for (const en of L.entries) {
    portals.push({ a: en.out, b: en.inn });
    const rm = L.rooms[en.room], rm2 = en.room2 !== undefined ? L.rooms[en.room2] : undefined;
    if (rm?.use === 'room' || rm2?.use === 'room') {
      const t: P2 = [-en.n[1], en.n[0]];
      const hw = Math.min(en.width, 1.2) / 2, d = 0.2;
      const P = (u: number, v: number): P2 => [en.p[0] + t[0] * u + en.n[0] * v, en.p[1] + t[1] * u + en.n[1] * v];
      floors.push({ id: `flr:${rm?.use === 'room' ? en.room : en.room2}`, pts: [P(-hw, -d), P(hw, -d), P(hw, d), P(-hw, d)], y: fH + FLOORS.room.rise, ramp: 0, kind: 'room' });
    }
  }

  // 벽 기대 서기: 바깥 벽 (창·벽 칸 가운데, 땅 쪽). 기단 위라면 기단 높이
  for (const f of L.facades) {
    if (f.interior) continue;
    const t = dirOf(f.a, f.b);
    f.kinds.forEach((k, i) => {
      if (k !== 'wall' && k !== 'window') return;
      if (f.cuts[i + 1] - f.cuts[i] < 1.6) return;
      const u = (f.cuts[i] + f.cuts[i + 1]) / 2;
      const wx = f.a[0] + t[0] * u, wz = f.a[1] + t[1] * u;
      // 마루가 덮은 벽은 건너뛴다
      const q: P2 = [wx + f.n[0] * 0.4, wz + f.n[1] * 0.4];
      if (L.maru.some((z) => q[0] > z.rect.x0 && q[0] < z.rect.x1 && q[1] > z.rect.z0 && q[1] < z.rect.z1)) return;
      const d = C.wallHalf + 0.24;
      rests.push({ kind: 'lean', id: `w:${f.name}:${i}`, x: wx + f.n[0] * d, z: wz + f.n[1] * d, bx: -f.n[0], bz: -f.n[1], y: fH, ax: wx + f.n[0] * (d + 0.6), az: wz + f.n[1] * (d + 0.6) });
    });
  }

  // 비계 기둥 (생성기 비계와 같은 둘레·간격)
  for (const [x, z, k] of scaffoldPoles(L)) shapes.push({ id: `scf:${k}`, k: 'circle', x, z, r: C.scaffoldR });

  // 소품
  L.props.forEach((p, i) => {
    const mode = PROP_COLLIDE[p.def.kind] ?? 'box';
    if (mode === 'none') return;
    if (mode === 'circle') { shapes.push({ id: `prop:${i}`, k: 'circle', x: p.x, z: p.z, r: 0.2 }); return; }
    const [w, d] = propSize(p.def);
    const c = Math.cos(p.rot), sn = Math.sin(p.rot), hw = w / 2, hd = d / 2;
    shapes.push({ id: `prop:${i}`, k: 'poly', pts: ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as P2[]).map(([x, z]) => [p.x + x * c + z * sn, p.z - x * sn + z * c] as P2) });
  });

  // 현장 자재 더미 (BuildingVisual MaterialPiles 자리: 자원 칸이 -z로 1.15m씩)
  const [px, pz] = siteGeom(L).pile;
  shapes.push({ id: 'pile', k: 'seg', a: [px, pz + 0.3], b: [px, pz - 4 * 1.15 - 0.3], hw: C.pileHalf });

  const set = { shapes, floors, portals, rests };
  cache.set(L, set);
  return set;
}

/** 비계 기둥 자리 [x, z, 번호] — 생성기 비계와 같은 계산 */
export function scaffoldPoles(L: Layout): [number, number, number][] {
  const ring = siteGeom(L).scaffold;
  const out: [number, number, number][] = [];
  let k = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 2.3));
    for (let j = 0; j < n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n, k++]);
  });
  return out;
}

/** 부엌 부뚜막 자리: 방 쪽 칸막이 앞 (없으면 뒷벽 앞) — 가운데 c, 벽을 따라 t, 부엌 쪽 n */
export function budumakOf(L: Layout, g: number): { c: P2; t: P2; n: P2 } | null {
  const rm = L.rooms[g];
  if (!rm) return null;
  const B = FLOORS.kitchen.budumak;
  const inRoom = (p: P2) => p[0] > rm.rect.x0 && p[0] < rm.rect.x1 && p[1] > rm.rect.z0 && p[1] < rm.rect.z1;
  let best: { c: P2; t: P2; n: P2 } | null = null;
  for (const f of L.facades) {
    const t = dirOf(f.a, f.b);
    const len = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    for (const side of [1, -1]) {
      const n: P2 = [f.n[0] * side, f.n[1] * side];
      // 부엌 쪽에 놓인 벽면인가
      const u = len / 2;
      const m: P2 = [f.a[0] + t[0] * u + n[0] * 0.4, f.a[1] + t[1] * u + n[1] * 0.4];
      if (!inRoom(m)) continue;
      // 벽 칸 하나 (문 아닌) — 칸 가운데
      for (let i = f.kinds.length - 1; i >= 0; i--) {
        if (DOOR_KINDS.includes(f.kinds[i]) || f.kinds[i] === 'open') continue;
        const uu = (f.cuts[i] + f.cuts[i + 1]) / 2;
        if (f.cuts[i + 1] - f.cuts[i] < B.w + 0.3) continue;
        const d = wallDims(L.spec).beamT / 2 + B.d / 2;
        const c: P2 = [f.a[0] + t[0] * uu + n[0] * d, f.a[1] + t[1] * uu + n[1] * d];
        if (!inRoom(c)) continue;
        const roomSide = L.rooms.findIndex((r) => r && r.use === 'room' && (() => { const q: P2 = [c[0] - n[0] * (d + 0.3), c[1] - n[1] * (d + 0.3)]; return q[0] > r.rect.x0 && q[0] < r.rect.x1 && q[1] > r.rect.z0 && q[1] < r.rect.z1; })());
        const cand = { c, t, n };
        if (roomSide >= 0) return cand;
        if (!best && !f.interior && f.name === 'back') best = cand;
        if (!best) best = cand;
      }
    }
  }
  return best;
}
