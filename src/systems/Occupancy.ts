import type { BuildingDef } from '../data/buildings/types';
import { getLayout, rectToWorld, type Layout, type Rect } from '../entities/BuildingLayout';
import type { ResourceNode } from '../entities/ResourceNode';
import type { Terrain } from '../world/Terrain';

export interface Footprint {
  def: BuildingDef;
  layout: Layout;
  x: number;
  z: number;
  rot: number;
  /** 점유 칸 (격자 인덱스) */
  cells: number[];
  /** 출입 통로 칸 */
  clear: number[];
  /** 월드 좌표 점유 사각형 */
  rects: Rect[];
  /** 작업 터 칸 (경사 검사 완화) */
  yard: Set<number>;
}

export interface Evaluation {
  ok: boolean;
  baseY: number;
  /** 칸별 판정 (false = 놓을 수 없음) */
  cellOk: Map<number, boolean>;
  reason: string;
}

/**
 * 점유 격자 (2m 칸). 건물은 사각 바운딩박스가 아니라 평면 계산이 준 실제 영역(ㄱ자 등)만 차지한다.
 * 출입구 앞 통로는 '예약' 칸으로 두어 다른 건물이 막지 못한다.
 */
export class Occupancy {
  readonly cell = 2;
  readonly n: number;
  private half: number;
  private owner: Int32Array;
  private reserve: Int32Array;
  private byUid = new Map<number, { cells: number[]; clear: number[] }>();

  constructor(private terrain: Terrain, private nodes: ResourceNode[] = []) {
    this.half = terrain.half;
    this.n = Math.ceil((this.half * 2) / this.cell);
    this.owner = new Int32Array(this.n * this.n);
    this.reserve = new Int32Array(this.n * this.n);
  }

  center(i: number): [number, number] {
    const gx = i % this.n, gz = Math.floor(i / this.n);
    return [-this.half + (gx + 0.5) * this.cell, -this.half + (gz + 0.5) * this.cell];
  }

  /** 중심이 사각형 안에 드는 칸들 */
  private cellsIn(rects: Rect[]): number[] {
    const out = new Set<number>();
    for (const r of rects) {
      const i0 = Math.max(0, Math.ceil((r.x0 + this.half) / this.cell - 0.5));
      const i1 = Math.min(this.n - 1, Math.floor((r.x1 + this.half) / this.cell - 0.5));
      const j0 = Math.max(0, Math.ceil((r.z0 + this.half) / this.cell - 0.5));
      const j1 = Math.min(this.n - 1, Math.floor((r.z1 + this.half) / this.cell - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.add(j * this.n + i);
    }
    return [...out];
  }

  footprint(def: BuildingDef, variantId: string | undefined, seed: number, x: number, z: number, rot: number): Footprint {
    const layout = getLayout(def, variantId, seed);
    const rects = layout.occupancy.map((r) => rectToWorld(r, x, z, rot));
    const cells = this.cellsIn(rects);
    const own = new Set(cells);
    const clear = this.cellsIn(layout.clearance.map((r) => rectToWorld(r, x, z, rot))).filter((c) => !own.has(c));
    const yard = new Set(this.cellsIn(layout.yard.map((r) => rectToWorld(r, x, z, rot))).filter((c) => own.has(c)));
    return { def, layout, x, z, rot, cells, clear, rects, yard };
  }

  /** 놓을 수 있는가: 물·급경사·맵 밖·다른 건물·다른 건물의 통로를 검사하고 터 높이를 정한다 */
  evaluate(fp: Footprint, ignoreUid = -1): Evaluation {
    const t = this.terrain;
    const cellOk = new Map<number, boolean>();
    // 터 높이는 건물 본체 칸으로 정한다 (작업 터는 비탈에 걸쳐도 된다)
    let sum = 0, cnt = 0;
    const body = fp.cells.filter((c) => !fp.yard.has(c));
    for (const c of body.length ? body : fp.cells) {
      const [x, z] = this.center(c);
      sum += t.heightAt(x, z);
      cnt++;
    }
    const rule = fp.def.placement;
    const yardSlope = rule?.yardSlope ?? 0.5;
    const baseY = cnt ? sum / cnt : 0;
    let ok = fp.cells.length > 0, reason = '';
    const fail = (c: number, why: string) => { cellOk.set(c, false); ok = false; reason ||= why; };
    for (const c of fp.cells) {
      const [x, z] = this.center(c);
      cellOk.set(c, true);
      if (!t.inBounds(x, z, 4)) { fail(c, '맵 밖'); continue; }
      if (t.isWater(x, z) || t.heightAt(x, z) < 0.15) { fail(c, '물가'); continue; }
      const o = this.owner[c];
      if (o && o !== ignoreUid) { fail(c, '다른 건물과 겹침'); continue; }
      const r = this.reserve[c];
      if (r && r !== ignoreUid) { fail(c, '다른 건물의 출입로'); continue; }
      const yd = fp.yard.has(c);
      if (t.slopeAt(x, z) > (yd ? yardSlope : 0.5) || Math.abs(t.heightAt(x, z) - baseY) > (yd ? 3.2 : 1.6)) { fail(c, '경사가 급함'); continue; }
    }
    // 배치 조건 (바위 근처 등)
    if (rule?.near && !this.nearOk(fp, rule.near, rule.orSlope)) {
      ok = false;
      reason = reason || (rule.message ?? '조건에 맞는 자리가 아님');
    }
    for (const c of fp.clear) {
      const [x, z] = this.center(c);
      cellOk.set(c, true);
      const o = this.owner[c];
      if ((o && o !== ignoreUid) || !t.inBounds(x, z, 2) || t.isWater(x, z)) fail(c, '출입구가 막힘');
    }
    return { ok, baseY, cellOk, reason };
  }

  /** 점유 영역 가장자리에서 radius 안에 노드가 있거나, 근처에 orSlope 이상인 산비탈이 있는가 */
  private nearOk(fp: Footprint, near: { kind: string; radius: number }, orSlope?: number): boolean {
    const R = near.radius;
    const dist = (x: number, z: number) => Math.min(...fp.rects.map((r) =>
      Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1))));
    for (const n of this.nodes) {
      if (n.kind !== near.kind || n.amount <= 0) continue;
      if (Math.abs(n.x - fp.x) > 60 || Math.abs(n.z - fp.z) > 60) continue;
      if (dist(n.x, n.z) <= R) return true;
    }
    if (orSlope !== undefined) {
      const t = this.terrain;
      const b = fp.rects.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), x1: Math.max(a.x1, r.x1), z0: Math.min(a.z0, r.z0), z1: Math.max(a.z1, r.z1) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
      for (let x = b.x0 - R; x <= b.x1 + R; x += 2.5) for (let z = b.z0 - R; z <= b.z1 + R; z += 2.5) {
        if (t.inBounds(x, z, 2) && dist(x, z) <= R && t.slopeAt(x, z) >= orSlope) return true;
      }
    }
    return false;
  }

  /** 가장 가까운 노드 (없으면 null) */
  nearestNode(kind: string, x: number, z: number, maxDist = 40): ResourceNode | null {
    let best: ResourceNode | null = null, bd = maxDist;
    for (const n of this.nodes) {
      if (n.kind !== kind || n.amount <= 0) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** 기본 회전: 작업 터(yardDir)가 가장 가까운 노드를 향하는 회전 (0~3) */
  faceRotation(def: BuildingDef, variantId: string | undefined, seed: number, x: number, z: number, fallback = 0): number {
    const rule = def.placement;
    const dir = getLayout(def, variantId, seed).yardDir;
    if (!rule?.faceNearest || !rule.near || !dir) return fallback;
    const n = this.nearestNode(rule.near.kind, x, z);
    if (!n) return fallback;
    const tx = n.x - x, tz = n.z - z;
    let best = fallback, bd = -Infinity;
    for (let r = 0; r < 4; r++) {
      const a = (r * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
      const wx = dir[0] * c + dir[1] * s, wz = -dir[0] * s + dir[1] * c;
      const d = wx * tx + wz * tz;
      if (d > bd) { bd = d; best = r; }
    }
    return best;
  }

  occupy(uid: number, fp: Footprint) {
    this.release(uid);
    for (const c of fp.cells) this.owner[c] = uid;
    for (const c of fp.clear) if (!this.owner[c]) this.reserve[c] = uid;
    this.byUid.set(uid, { cells: fp.cells, clear: fp.clear });
  }

  release(uid: number) {
    const e = this.byUid.get(uid);
    if (!e) return;
    for (const c of e.cells) if (this.owner[c] === uid) this.owner[c] = 0;
    for (const c of e.clear) if (this.reserve[c] === uid) this.reserve[c] = 0;
    this.byUid.delete(uid);
  }

  clearAll() {
    this.owner.fill(0);
    this.reserve.fill(0);
    this.byUid.clear();
  }
}
