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

  /** 길이 놓인(계획 포함) 칸인가 — RoadNetwork가 채운다 */
  roadAt: (cell: number) => boolean = () => false;

  constructor(private terrain: Terrain, private nodes: ResourceNode[] = []) {
    this.half = terrain.half;
    this.n = Math.ceil((this.half * 2) / this.cell);
    this.owner = new Int32Array(this.n * this.n);
    this.reserve = new Int32Array(this.n * this.n);
  }

  /** 좌표가 든 칸 (맵 밖이면 -1) */
  cellOf(x: number, z: number): number {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }

  /** 칸을 차지한 건물 uid (0 = 빈 칸) */
  ownerOf(cell: number): number {
    return cell < 0 ? 0 : this.owner[cell];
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
    return { def, layout, x, z, rot, cells, clear, rects };
  }

  /** 놓을 수 있는가: 물·급경사·맵 밖·다른 건물·다른 건물의 통로를 검사하고 터 높이를 정한다 */
  evaluate(fp: Footprint, ignoreUid = -1): Evaluation {
    const t = this.terrain;
    const cellOk = new Map<number, boolean>();
    let sum = 0, cnt = 0;
    for (const c of fp.cells) {
      const [x, z] = this.center(c);
      sum += t.heightAt(x, z);
      cnt++;
    }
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
      if (this.roadAt(c)) { fail(c, '길과 겹침'); continue; }
      const r = this.reserve[c];
      if (r && r !== ignoreUid) { fail(c, '다른 건물의 출입로'); continue; }
      if (t.slopeAt(x, z) > 0.5 || Math.abs(t.heightAt(x, z) - baseY) > 1.6) { fail(c, '경사가 급함'); continue; }
    }
    for (const c of fp.clear) {
      const [x, z] = this.center(c);
      cellOk.set(c, true);
      const o = this.owner[c];
      if ((o && o !== ignoreUid) || !t.inBounds(x, z, 2) || t.isWater(x, z)) fail(c, '출입구가 막힘');
    }
    return { ok, baseY, cellOk, reason };
  }

  /** 이 원 안에 남은 노드들 (고스트 미리보기·채집 구역 검사) */
  nodesIn(kind: string, x: number, z: number, r: number): ResourceNode[] {
    return this.nodes.filter((n) => n.kind === kind && n.amount > 0 && Math.abs(n.x - x) <= r && Math.abs(n.z - z) <= r && Math.hypot(n.x - x, n.z - z) <= r);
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
