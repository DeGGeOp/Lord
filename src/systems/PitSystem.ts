import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { bboxOf, type P2 } from '../core/geom';
import { COLLIDE } from '../data/colliders';
import { PIT } from '../data/quarryPit';
import type { ResourceId } from '../data/resources';
import type { LShape } from '../entities/BuildingColliders';
import { pitBench, pitCorners, pitDepth, pitDims, pitL, pitW, PIT_DONE, stairGeom, type PitState } from '../entities/Pit';
import type { ColliderSystem, WEntry, WFloor } from './ColliderSystem';
import type { Occupancy } from './Occupancy';
import type { Stockpile } from './Stockpile';

/** 구덩이 한 곳의 일하는 자리 (월드) */
export interface PitSpot { x: number; z: number; fx: number; fz: number }

/**
 * 채석 구덩이: 공정(경계 표시 → 파 내려가기 → 발판 계단 → 완공)·깊이·충돌체·바닥 높이.
 * - 구덩이 안 바닥 높이는 groundAt이 땅 대신 돌려준다 (사람 발 높이·충돌 바닥) — 깊어지면 천천히(PIT.sink) 따라간다.
 * - 벽 = 막힘(네 변, 계단 위 끝만 틈), 계단 = 올라서는 경사 바닥 + 양옆 막힘(아래쪽 낮은 곳은 열림), 계단 위·아래 = 좁은 통로(번갈아 지나가기).
 * - 저장: PitState만 (충돌체·지금 보이는 깊이는 다시 만든다)
 */
export class PitSystem implements System {
  readonly name = 'pits';
  /** 지금 높이를 맞춰 가는 깊이 (저장 안 함) */
  private cur = new Map<number, number>();
  private keys = new Map<number, string>();
  /** 디버그: 깊이 단계를 바로 바꿔 본다 (null = 끔) */
  debugBench: number | null = null;

  constructor(private state: GameState, private bus: EventBus, private stock: Stockpile, private colliders: ColliderSystem, private occ: Occupancy) {}

  update(dt: number) {
    const alive = new Set<number>();
    for (const p of this.state.pits) {
      alive.add(p.uid);
      const want = this.targetDepth(p);
      const c = this.cur.get(p.uid);
      const now = c === undefined ? want : c + Math.sign(want - c) * Math.min(Math.abs(want - c), PIT.sink * dt);
      if (now !== c) this.cur.set(p.uid, now);
      this.syncColliders(p);
    }
    for (const uid of [...this.cur.keys()]) if (!alive.has(uid)) this.forget(uid);
  }

  /** 공정·캐낸 양에 따른 깊이 (디버그 단계 덮어쓰기) */
  targetDepth(p: PitState) {
    if (this.debugBench !== null && p.stage >= PIT_DONE) return PIT.depth + this.debugBench * PIT.deepen.per;
    return pitDepth(p);
  }

  /** 채석장이 일하는 구덩이 */
  of(b: { uid: number; pit?: number }): PitState | undefined {
    const p = b.pit !== undefined ? this.state.pit(b.pit) : undefined;
    return p && p.quarry === b.uid ? p : undefined;
  }

  /** 지금 보이는(높이를 맞춘) 깊이 */
  depthOf(p: PitState) { return this.cur.get(p.uid) ?? this.targetDepth(p); }
  floorY(p: PitState) { return p.rimY - this.depthOf(p); }

  /** 바닥 높이: 구덩이 안이면 구덩이 바닥, 아니면 땅 */
  groundAt(x: number, z: number, ground: number): number {
    for (const p of this.state.pits) {
      if (Math.abs(x - p.x) > p.w + p.d || Math.abs(z - p.z) > p.w + p.d) continue;
      const [lx, lz] = pitL(p, x, z);
      const D = pitDims(p);
      if (Math.abs(lx) < D.w / 2 && Math.abs(lz) < D.d / 2) {
        const d = this.depthOf(p);
        if (d > 0.01) return p.rimY - d;
      }
    }
    return ground;
  }

  /** (x,z)가 구덩이 안 (바닥 위)인가 */
  inside(p: PitState, x: number, z: number, margin = 0) {
    const [lx, lz] = pitL(p, x, z);
    const D = pitDims(p);
    return Math.abs(lx) < D.w / 2 - margin && Math.abs(lz) < D.d / 2 - margin;
  }

  // ── 만들기·없애기 ─────────────────────

  create(quarry: number | null, x: number, z: number, rot: number, w: number, d: number, stair: number, rimY: number): PitState {
    const p: PitState = { uid: this.state.newUid(), quarry, x, z, rot, w, d, rimY, stair, stage: 0, work: 0, mined: 0, reserve: PIT.reserve };
    this.state.pits.push(p);
    this.occupy(p);
    this.bus.emit('pit:changed', { uid: p.uid });
    return p;
  }

  /** 불러온 뒤: 점유·충돌체 다시 */
  restore() {
    for (const uid of [...this.keys.keys()]) this.forget(uid);
    for (const p of this.state.pits) { this.occupy(p); this.bus.emit('pit:changed', { uid: p.uid }); }
  }

  /** 다 지우기 (불러오기·초기화) */
  clear() {
    for (const p of this.state.pits) this.forget(p.uid);
    this.state.pits = [];
  }

  private occupy(p: PitState) {
    this.occ.occupyPoly(p.uid, pitCorners({ w: p.w + 0.6, d: p.d + 0.6 }).map(([x, z]) => pitW(p, x, z)));
  }

  private forget(uid: number) {
    this.cur.delete(uid);
    this.keys.delete(uid);
    this.colliders.dropStatic(uid);
    this.occ.releasePoly(uid);
  }

  /** 채석장이 철거됨 → 구덩이는 남되 일하지 않는다 */
  unlink(quarryUid: number) {
    for (const p of this.state.pits) if (p.quarry === quarryUid) { p.quarry = null; this.bus.emit('pit:changed', { uid: p.uid }); }
  }

  // ── 공정 ───────────────────────────

  stageName(p: PitState) { return p.stage >= PIT_DONE ? '완공' : PIT.stages[p.stage].name; }

  /** 지금 단계 자재를 창고에서 꺼낸다 (모자라면 false — 일꾼이 기다린다) */
  pay(p: PitState): boolean {
    if (p.stage >= PIT_DONE || p.paid) return true;
    const mats = Object.entries(PIT.stages[p.stage].materials) as [ResourceId, number][];
    for (const [r, n] of mats) if (this.stock.availableTotal(r) < n - 1e-6) return false;
    for (const [r, n] of mats) this.stock.withdraw(r, n, p.uid, '구덩이 공사');
    p.paid = true;
    return true;
  }

  /** 노동을 들인다. 단계가 끝나면 다음 단계로 */
  addWork(p: PitState, amt: number) {
    if (p.stage >= PIT_DONE || !this.pay(p)) return;
    const before = Math.floor(this.stepFrac(p) * 20);
    p.work += amt;
    const need = PIT.stages[p.stage].work;
    if (p.work >= need) {
      p.stage++;
      p.work = 0;
      p.paid = false;
      this.bus.emit('pit:changed', { uid: p.uid });
    } else if (Math.floor(this.stepFrac(p) * 20) !== before) this.bus.emit('pit:changed', { uid: p.uid });
  }

  /** 지금 단계 진행 (0~1) */
  stepFrac(p: PitState) { return p.stage >= PIT_DONE ? 1 : p.work / PIT.stages[p.stage].work; }

  /** 전체 공정 (0~1) */
  progress(p: PitState) {
    const tot = PIT.stages.reduce((a, s) => a + s.work, 0);
    let done = 0;
    for (let i = 0; i < Math.min(p.stage, PIT_DONE); i++) done += PIT.stages[i].work;
    return Math.min(1, (done + (p.stage < PIT_DONE ? p.work : 0)) / tot);
  }

  /** 캐낸 돌을 더한다 (깊이 단계가 바뀌면 알림) */
  mine(p: PitState, amt: number) {
    const before = pitDepth(p);
    p.mined = Math.min(p.reserve, p.mined + amt);
    if (pitDepth(p) !== before) this.bus.emit('pit:changed', { uid: p.uid });
  }

  // ── 일하는 자리 ─────────────────────

  /** 공사 자리: 구덩이 둘레 바깥 (안쪽을 본다) */
  rimSpots(p: PitState): PitSpot[] {
    const out: PitSpot[] = [];
    const off = PIT.fence.off + 0.55;
    const a = p.w / 2, b = p.d / 2;
    const side = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.floor(L / 1.6));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const lx = x0 + (x1 - x0) * t, lz = z0 + (z1 - z0) * t;
        const [x, z] = pitW(p, lx + nx * off, lz + nz * off), [fx, fz] = pitW(p, lx - nx, lz - nz);
        out.push({ x, z, fx, fz });
      }
    };
    side(-a, b, a, b, 0, 1); side(a, -b, -a, -b, 0, -1); side(a, b, a, -b, 1, 0); side(-a, -b, -a, b, -1, 0);
    return out;
  }

  /** 채굴 자리: 구덩이 안 벽 앞 (계단 자리는 뺀다) */
  mineSpots(p: PitState): PitSpot[] {
    const out: PitSpot[] = [];
    const S = PIT.spot;
    const D = pitDims(p);
    const st = stairGeom({ ...D, stair: p.stair }, this.depthOf(p));
    const a = D.w / 2, b = D.d / 2;
    const walls: [P2, P2, P2][] = [[[-a, b], [a, b], [0, 1]], [[a, -b], [-a, -b], [0, -1]], [[a, b], [a, -b], [1, 0]], [[-a, -b], [-a, b], [-1, 0]]];
    for (const [p0, p1, n] of walls) {
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const k = Math.max(1, Math.floor((L - 1.2) / S.gap));
      for (let i = 0; i < k; i++) {
        const t = (i + 0.5) / k;
        const wx = p0[0] + (p1[0] - p0[0]) * t, wz = p0[1] + (p1[1] - p0[1]) * t;
        const lx = wx - n[0] * S.off, lz = wz - n[1] * S.off;
        // 계단 띠와 그 옆은 비운다
        const sx = (lx - st.top[0]) * st.t[0] + (lz - st.top[1]) * st.t[1];
        const sn = -((lx - st.top[0]) * st.n[0] + (lz - st.top[1]) * st.n[1]);
        if (Math.abs(sx) < st.width / 2 + 0.6 && sn > -0.6 && sn < st.run + 0.6) continue;
        const [x, z] = pitW(p, lx, lz), [fx, fz] = pitW(p, wx + n[0] * 0.2, wz + n[1] * 0.2);
        out.push({ x, z, fx, fz });
      }
    }
    return out;
  }

  /** 계단 위(밖)·아래(바닥) 점 */
  stairEnds(p: PitState): { top: P2; bot: P2 } {
    const st = this.stairs(p);
    return {
      top: pitW(p, st.top[0] + st.n[0] * 0.9, st.top[1] + st.n[1] * 0.9),
      bot: pitW(p, st.bot[0] - st.n[0] * 0.6, st.bot[1] - st.n[1] * 0.6),
    };
  }

  /** 땅 높이 (main이 지형으로) */
  heightAt: (x: number, z: number) => number = () => 0;

  /** 계단 위 끝 높이: 가장자리 높이와 그 자리 땅 중 높은 쪽 (턱 없이 올라서게) */
  stairTopY(p: PitState) {
    const st = this.stairs(p);
    const [x, z] = pitW(p, st.top[0] + st.n[0] * 0.45, st.top[1] + st.n[1] * 0.45);
    return Math.max(p.rimY, this.heightAt(x, z));
  }

  /** 계단 (지금 크기·깊이) */
  stairs(p: PitState) { return stairGeom({ ...pitDims(p), stair: p.stair }, this.depthOf(p)); }

  // ── 충돌체 ─────────────────────────

  private syncColliders(p: PitState) {
    const depth = this.depthOf(p);
    const q = Math.round(depth * 20) / 20;
    const key = `${p.x}|${p.z}|${p.rot}|${p.w}|${p.d}|${p.stage}|${q}|${pitBench(p)}`;
    if (this.keys.get(p.uid) === key) return;
    this.keys.set(p.uid, key);
    // 경계 표시만 한 구덩이·얕은 구덩이: 충돌 없음
    if (depth < COLLIDE.stepMax) { this.colliders.dropStatic(p.uid); return; }
    const hw = 0.12;
    const W = (x: number, z: number) => pitW(p, x, z);
    const D = pitDims(p);
    const a = D.w / 2 + hw, b = D.d / 2 + hw;
    const st = this.stairs(p);
    const shapes: LShape[] = [];
    const seg = (id: string, x0: number, z0: number, x1: number, z1: number) => shapes.push({ id, k: 'seg', a: W(x0, z0), b: W(x1, z1), hw });
    const done = p.stage >= PIT_DONE;
    // 네 벽 (계단 위 끝은 틈 — 계단이 놓인 뒤)
    const sides: [P2, P2, number][] = [[[-a, b], [a, b], 0], [[a, -b], [-a, -b], 1], [[a, b], [a, -b], 2], [[-a, -b], [-a, b], 3]];
    for (const [p0, p1, i] of sides) {
      if (!done || i !== p.stair) { seg(`pw${i}`, p0[0], p0[1], p1[0], p1[1]); continue; }
      // 계단 폭만큼 비운 두 토막
      const along = (v: P2) => v[0] * st.t[0] + v[1] * st.t[1];
      const c = along(st.top), g0 = c - st.width / 2 - 0.05, g1 = c + st.width / 2 + 0.05;
      const s0 = along(p0), s1 = along(p1);
      const pt = (s: number): P2 => [p0[0] + (p1[0] - p0[0]) * ((s - s0) / (s1 - s0)), p0[1] + (p1[1] - p0[1]) * ((s - s0) / (s1 - s0))];
      const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
      if (g0 > lo) { const A = pt(lo), B = pt(g0); seg(`pw${i}a`, A[0], A[1], B[0], B[1]); }
      if (g1 < hi) { const A = pt(g1), B = pt(hi); seg(`pw${i}b`, A[0], A[1], B[0], B[1]); }
    }
    const floors: Omit<WFloor, 'box'>[] = [];
    const portals: [P2, P2][] = [];
    const entries: WEntry[] = [];
    if (done) {
      // 계단 옆: 바닥보다 stepMax 넘게 높은 곳은 막힘
      const hwS = st.width / 2 + 0.04;
      const open = Math.min(st.run, (COLLIDE.stepMax / Math.max(0.01, depth)) * st.run);
      for (const sgn of [-1, 1]) {
        const ox = st.t[0] * hwS * sgn, oz = st.t[1] * hwS * sgn;
        seg(`ps${sgn}`, st.top[0] + ox, st.top[1] + oz, st.bot[0] + ox + st.n[0] * open, st.bot[1] + oz + st.n[1] * open);
      }
      // 계단 바닥: 위 끝(벽 밖 0.4m까지) = 가장자리, 아래 끝 = 바닥
      const hwF = st.width / 2;
      const out = 0.45;
      const poly: P2[] = [
        [st.top[0] + st.n[0] * out - st.t[0] * hwF, st.top[1] + st.n[1] * out - st.t[1] * hwF],
        [st.top[0] + st.n[0] * out + st.t[0] * hwF, st.top[1] + st.n[1] * out + st.t[1] * hwF],
        [st.bot[0] + st.t[0] * hwF, st.bot[1] + st.t[1] * hwF],
        [st.bot[0] - st.t[0] * hwF, st.bot[1] - st.t[1] * hwF],
      ];
      const [bx, bz] = W(st.bot[0], st.bot[1]);
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      // 경사: 아래 끝(o)에서 n(구덩이 안쪽)의 반대로 run만큼 가면 가장자리 높이
      const nn: P2 = [-st.n[0], -st.n[1]];
      const wn: P2 = [nn[0] * c + nn[1] * s, -nn[0] * s + nn[1] * c];
      floors.push({ pts: poly.map(([x, z]) => W(x, z)), y: this.stairTopY(p), ramp: 0, kind: 'stairs' as WFloor['kind'], slope: { ox: bx, oz: bz, nx: wn[0], nz: wn[1], len: st.run, y0: p.rimY - depth } });
      const top = W(st.top[0] + st.n[0] * 0.8, st.top[1] + st.n[1] * 0.8), bot = W(st.bot[0] - st.n[0] * 0.5, st.bot[1] - st.n[1] * 0.5);
      portals.push([top, bot]);
      // 좁은 통로 (위·아래 끝): 번갈아 지나가기
      const wnOut: P2 = [-wn[0], -wn[1]];
      for (const [pp, k] of [[W(st.top[0], st.top[1]), 0], [W(st.bot[0], st.bot[1]), 1]] as [P2, number][]) {
        entries.push({ uid: p.uid, idx: k, p: pp, n: wnOut, out: top, inn: bot, room: -1, hinged: false, interior: false, width: st.width - 0.1 });
      }
    }
    const corners = pitCorners({ w: p.w + 2, d: p.d + 2 }).map(([x, z]) => W(x, z));
    this.colliders.setStatic(p.uid, key, { shapes, floors, portals, entries, box: bboxOf(corners) });
  }
}
