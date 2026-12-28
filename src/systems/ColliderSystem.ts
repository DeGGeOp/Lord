import { simRandom } from '../core/simRng';
import { PagedGrid } from '../core/PagedGrid';
import { podiumEdges, podiumStair } from '../entities/PodiumGeom';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bboxOf, distToEdges, pointInPoly, type Box, type P2 } from '../core/geom';
import { COLLIDE } from '../data/colliders';
import type { BuildingState } from '../entities/Building';
import { buildingColliders, type LFloor, type LRest, type LShape } from '../entities/BuildingColliders';
import { getLayout, localToWorld, type Entry, type Layout } from '../entities/BuildingLayout';
import type { UnitStateData } from '../entities/Unit';
import type { Occupancy } from './Occupancy';

type WShape = { /** 이미 살핀 표시 (near) */ mark?: number } & (
  | { k: 'circle'; x: number; z: number; r: number; uid: number; box: Box; edge?: false }
  | { k: 'seg'; ax: number; az: number; bx: number; bz: number; hw: number; uid: number; box: Box; edge?: boolean }
  | { k: 'poly'; pts: P2[]; uid: number; box: Box; edge?: false });

export interface WFloor { pts: P2[]; y: number; ramp: number; box: Box; kind: LFloor['kind']; slope?: { ox: number; oz: number; nx: number; nz: number; len: number; y0: number } }

/** 월드 문 (드나드는 곳) */
export interface WEntry {
  uid: number;
  idx: number;
  p: P2; n: P2; out: P2; inn: P2; step?: P2;
  room: number; room2?: number; hinged: boolean; folding?: boolean; interior: boolean; width: number;
}

/** 월드 쉬는 자리 */
export interface WRest extends Omit<LRest, 'x' | 'z' | 'bx' | 'bz' | 'ax' | 'az' | 'y'> {
  uid: number;
  key: string;
  x: number; z: number; bx: number; bz: number; ax: number; az: number;
  /** 월드 높이 */
  y: number;
}

/** 건물이 아닌 충돌체 묶음 (월드 좌표) */
export interface StaticSet {
  shapes: LShape[];
  floors: Omit<WFloor, 'box'>[];
  portals: [P2, P2][];
  entries?: WEntry[];
  box: Box;
}

/** 충돌체를 만들 때의 건물 자리 */
const place = (b: BuildingState) => ({ defId: b.defId, variantId: b.variantId, seed: b.seed, x: b.x, z: b.z, rot: b.rot, baseY: b.baseY, run: b.podium?.run });

interface BEntry {
  at?: ReturnType<typeof place>;
  key: string;
  ver: number;
  complete: boolean;
  ids: Set<string>;
  shapes: WShape[];
  floors: WFloor[];
  entries: WEntry[];
  rests: WRest[];
  blockCells: number[];
  portalCells: number[];
  box: Box;
  hashKeys: number[];
}

/** 공간 해시 열쇠: ±16km까지 겹치지 않고 2^30 안에 든다 (작은 정수라 빠르다) */
const HB = 16384;
const hkey = (i: number, j: number) => (i + HB) * 32768 + (j + HB);

/**
 * 건물 충돌체: 부재에서 만든 충돌체(entities/BuildingColliders)를 부재가 나타날 때 켜고,
 *  - 공간 해시(연속 충돌·바닥 높이)와
 *  - 0.5m 길찾기 래스터(막힘 / 통로: 문·댓돌·계단)를 바뀐 건물 둘레만 다시 칠한다.
 * 매 틱 끝(post)에 움직인 사람을 충돌체 밖으로 밀고(정면이면 옆으로 비켜 가기), 사람끼리 떼고,
 * 좁은 문에서는 번갈아 지나가게 기다린다. 새 충돌체 안에 있던 사람은 천천히 걸어 나온다.
 * 저장하지 않는다 (불러오면 부재에서 다시 만든다).
 */
export class ColliderSystem {
  private per = new Map<number, BEntry>();
  private statics = new Set<number>();
  private hash = new Map<number, WShape[]>();
  /** 막힌 칸 수 / 통로 칸 수 (길찾기) */
  readonly block: PagedGrid<Uint16Array>;
  readonly portal: PagedGrid<Uint16Array>;
  /** 이 건물의 켜진 충돌체 id·버전 (BuildingVisual) — main이 채운다 */
  idsOf: (b: BuildingState) => { ver: number; ids: () => Set<string> } | null = () => null;
  /** 래스터가 바뀐 범위 (길찾기 무효화) */
  onDirty: (b: Box) => void = () => {};
  /** 카메라 가까이 (조향 빈도) */
  focus: () => [number, number] = () => [0, 0];
  /** 불러온 직후: 겹친 사람을 곧바로 빈 자리로 (불러오기 보정) */
  snapTicks = 0;
  /** 디버그: 충돌체 안에 든 사람 경고 수 */
  insideWarnings = 0;
  insideNow = 0;
  private inT = new Map<number, number>();
  /** 성능 (ms, 마지막 틱) */
  lastMs = 0;
  private prev = new Map<number, [number, number]>();
  private waitT = new Map<number, number>();
  private tick = 0;
  version = 0;
  /** 맨땅 높이 (main) */
  groundAt: (x: number, z: number) => number = () => 0;

  readonly sync: System = { name: 'colliders', update: () => this.syncAll() };
  readonly post: System = { name: 'collision', update: (dt) => this.resolveAll(dt) };

  constructor(private state: GameState, private occ: Occupancy) {
    this.block = new PagedGrid(occ.n, Uint16Array);
    this.portal = new PagedGrid(occ.n, Uint16Array);
  }

  layoutOf(b: BuildingState): Layout { return getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid); }

  // ── 건물 충돌체 맞추기 ─────────────────

  /**
   * 건물이 아닌 충돌체 (채석 구덩이·그루터기): 월드 좌표로 바로 넣는다. key가 같으면 그대로.
   * uid는 건물과 겹치지 않는 번호 (구덩이 = 건물 번호 공간, 그루터기 묶음 = 음수).
   */
  setStatic(uid: number, key: string, d: StaticSet) {
    const old = this.per.get(uid);
    if (old && old.key === key) return;
    this.statics.add(uid);
    const shapes: WShape[] = d.shapes.map((sh) => this.worldShape(sh, uid, (x, z) => [x, z]));
    const floors: WFloor[] = d.floors.map((f) => ({ ...f, box: bboxOf(f.pts) }));
    const blockCells = this.rasterShapes(shapes);
    const portalCells: number[] = [];
    for (const [a, q] of d.portals) this.cellsNearSeg(a, q, COLLIDE.portalHalf, (c) => portalCells.push(c));
    let box = d.box;
    for (const sh of shapes) box = union(box, sh.box);
    for (const f of floors) box = union(box, f.box);
    const same = old && sameCells(old.blockCells, blockCells) && sameCells(old.portalCells, portalCells);
    if (old) this.unhash(old);
    if (old && !same) { for (const c of old.blockCells) this.block.add(c, -1); for (const c of old.portalCells) this.portal.add(c, -1); }
    const e: BEntry = { key, ver: 0, complete: true, ids: new Set(), shapes, floors, entries: d.entries ?? [], rests: [], blockCells, portalCells, box, hashKeys: [] };
    if (!old || !same) { for (const c of blockCells) this.block.add(c, 1); for (const c of portalCells) this.portal.add(c, 1); }
    this.hashIn(e);
    this.per.set(uid, e);
    this.version++;
    if (!same) this.onDirty(old ? union(old.box, box) : box);
  }

  dropStatic(uid: number) {
    if (!this.statics.delete(uid)) return;
    this.drop(uid);
  }

  private syncAll() {
    const alive = new Set<number>(this.statics);
    for (const b of this.state.buildings) {
      alive.add(b.uid);
      const src = this.idsOf(b);
      const e = this.per.get(b.uid);
      const complete = b.status === 'complete';
      if (!src) { if (e) this.drop(b.uid); continue; }
      if (e && e.ver === src.ver && e.complete === complete && e.at && e.at.defId === b.defId && e.at.variantId === b.variantId && e.at.seed === b.seed && e.at.x === b.x && e.at.z === b.z && e.at.rot === b.rot && e.at.baseY === b.baseY && e.at.run === b.podium?.run) continue;
      const key = `${b.defId}|${b.variantId}|${b.seed}|${b.x}|${b.z}|${b.rot}|${b.baseY}|${b.podium?.run ?? ''}`;
      if (e && e.key === key && e.ver === src.ver && e.complete === complete) { e.at = place(b); continue; }
      this.rebuild(b, src.ver, src.ids(), key, complete);
    }
    for (const uid of [...this.per.keys()]) if (!alive.has(uid)) this.drop(uid);
  }

  private rebuild(b: BuildingState, ver: number, ids: Set<string>, key: string, complete: boolean) {
    const L = this.layoutOf(b);
    const C = buildingColliders(L);
    const W = (x: number, z: number) => localToWorld(x, z, b.x, b.z, b.rot);
    const on = (id: string) => id === 'pile' ? !complete && b.stageIndex > 0 : ids.has(id);
    const shapes: WShape[] = [];
    let podPortal: [P2, P2] | null = null;
    for (const s of C.shapes) {
      if (!on(s.id)) continue;
      shapes.push(this.worldShape(s, b.uid, W));
    }
    const floors: WFloor[] = [];
    for (const f of C.floors) {
      if (!on(f.id)) continue;
      const pts = f.pts.map(([x, z]) => W(x, z));
      const wf: WFloor = { pts, y: b.baseY + f.y, ramp: f.ramp, box: bboxOf(pts), kind: f.kind };
      if (f.slope) {
        const [ox, oz] = W(f.slope.o[0], f.slope.o[1]);
        const c = Math.cos(b.rot), s = Math.sin(b.rot);
        const [nx, nz] = [f.slope.n[0] * c + f.slope.n[1] * s, -f.slope.n[0] * s + f.slope.n[1] * c];
        wf.slope = { ox, oz, nx, nz, len: f.slope.len, y0: b.baseY + f.slope.y0 };
      }
      floors.push(wf);
    }
    // 높은 기단: 돌벽은 막고, 입구 앞 돌계단으로만 오른다
    const pod = b.podium;
    if (pod && ids.has('fnd')) {
      for (const r of L.occupancy) { const pts = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].map(([x, z]) => W(x, z)); floors.push({ pts, y: b.baseY, ramp: 0, box: bboxOf(pts), kind: 'foundation' }); }
      const st = podiumStair(L), hw = st.w / 2, tx = -st.n[1], tz = st.n[0];
      for (const e of podiumEdges(L, 0.8)) {
        const m: P2 = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2], [gx, gz] = W(m[0] + e.n[0] * 0.3, m[1] + e.n[1] * 0.3);
        if (b.baseY - this.groundAt(gx, gz) < 0.5) continue;
        const u = Math.abs((m[0] - st.p[0]) * tx + (m[1] - st.p[1]) * tz), v = Math.abs((m[0] - st.p[0]) * st.n[0] + (m[1] - st.p[1]) * st.n[1]);
        if (pod.run > 0 && v < 0.3 && u < hw + 0.35) continue;
        shapes.push(this.worldShape({ id: 'fnd', k: 'seg', a: e.a, b: e.b, hw: 0.1, edge: true }, b.uid, W));
      }
      if (pod.run > 0) {
        const q = (o: number, d: number) => W(st.p[0] + tx * o + st.n[0] * d, st.p[1] + tz * o + st.n[1] * d), pts = [q(-hw, -0.1), q(hw, -0.1), q(hw, pod.run), q(-hw, pod.run)], [ox, oz] = q(0, pod.run), n = rotN(st.n, b.rot);
        floors.push({ pts, y: b.baseY, ramp: 0, box: bboxOf(pts), kind: 'stairs', slope: { ox, oz, nx: n[0], nz: n[1], len: pod.run, y0: b.baseY - pod.drop } });
        podPortal = [q(0, pod.run + 0.5), q(0, -0.8)];
      }
    }
    const entries: WEntry[] = L.entries.map((en: Entry, idx) => ({
      uid: b.uid, idx, p: W(en.p[0], en.p[1]), n: rotN(en.n, b.rot), out: W(en.out[0], en.out[1]), inn: W(en.inn[0], en.inn[1]),
      step: en.step && W(en.step[0], en.step[1]), room: en.room, room2: en.room2, hinged: en.hinged, folding: en.folding, interior: en.interior, width: en.width,
    }));
    const rests: WRest[] = [];
    C.rests.forEach((r, i) => {
      if (!on(r.id)) return;
      const [x, z] = W(r.x, r.z), [ax, az] = W(r.ax, r.az), [bx, bz] = rotN([r.bx, r.bz], b.rot);
      rests.push({ ...r, uid: b.uid, key: `${b.uid}:${i}`, x, z, ax, az, bx, bz, y: b.baseY + r.y });
    });
    // 래스터: 막힘 + 통로
    const blockCells = this.rasterShapes(shapes);
    const portalCells: number[] = [];
    for (const p of C.portals) {
      const a = W(p.a[0], p.a[1]), q = W(p.b[0], p.b[1]);
      this.cellsNearSeg(a, q, COLLIDE.portalHalf, (c) => portalCells.push(c));
    }
    if (podPortal) this.cellsNearSeg(podPortal[0], podPortal[1], COLLIDE.portalHalf, (c) => portalCells.push(c));
    let box = bboxOf(L.foundation.map(([x, z]) => W(x, z)), 1);
    if (pod) for (const f of floors) box = union(box, f.box);
    for (const s of shapes) box = union(box, s.box);
    const old = this.per.get(b.uid);
    const same = old && sameCells(old.blockCells, blockCells) && sameCells(old.portalCells, portalCells);
    if (old) this.unhash(old);
    if (old && !same) { for (const c of old.blockCells) this.block.add(c, -1); for (const c of old.portalCells) this.portal.add(c, -1); }
    const e: BEntry = { key, ver, complete, ids, shapes, floors, entries, rests, blockCells, portalCells, box, hashKeys: [] };
    if (!old || !same) { for (const c of blockCells) this.block.add(c, 1); for (const c of portalCells) this.portal.add(c, 1); }
    this.hashIn(e);
    this.per.set(b.uid, e);
    this.version++;
    if (!same) this.onDirty(old ? union(old.box, box) : box);
  }

  private drop(uid: number) {
    const e = this.per.get(uid);
    if (!e) return;
    this.unhash(e);
    for (const c of e.blockCells) this.block.add(c, -1);
    for (const c of e.portalCells) this.portal.add(c, -1);
    this.per.delete(uid);
    this.version++;
    this.onDirty(e.box);
  }

  private worldShape(s: LShape, uid: number, W: (x: number, z: number) => P2): WShape {
    if (s.k === 'circle') {
      const [x, z] = W(s.x, s.z);
      return { k: 'circle', x, z, r: s.r, uid, box: { x0: x - s.r, z0: z - s.r, x1: x + s.r, z1: z + s.r } };
    }
    if (s.k === 'seg') {
      const [ax, az] = W(s.a[0], s.a[1]), [bx, bz] = W(s.b[0], s.b[1]);
      return { k: 'seg', ax, az, bx, bz, hw: s.hw, uid, edge: s.edge, box: bboxOf([[ax, az], [bx, bz]], s.hw) };
    }
    const pts = s.pts.map(([x, z]) => W(x, z));
    return { k: 'poly', pts, uid, box: bboxOf(pts) };
  }

  private hashIn(e: BEntry) {
    const B = COLLIDE.bucket;
    for (const s of e.shapes) {
      const i0 = Math.floor(s.box.x0 / B), i1 = Math.floor(s.box.x1 / B), j0 = Math.floor(s.box.z0 / B), j1 = Math.floor(s.box.z1 / B);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = hkey(i, j);
        let l = this.hash.get(k);
        if (!l) this.hash.set(k, (l = []));
        l.push(s);
        e.hashKeys.push(k);
      }
    }
  }

  private unhash(e: BEntry) {
    const mine = new Set(e.shapes);
    for (const k of new Set(e.hashKeys)) {
      const l = this.hash.get(k);
      if (!l) continue;
      const kept = l.filter((s) => !mine.has(s));
      if (kept.length) this.hash.set(k, kept); else this.hash.delete(k);
    }
    e.hashKeys = [];
  }

  // ── 래스터 ─────────────────────────

  private cellRange(b: Box): [number, number, number, number] {
    const c = this.occ.cell, h = this.occ.n * c / 2, n = this.occ.n;
    return [Math.max(0, Math.floor((b.x0 + h) / c)), Math.max(0, Math.floor((b.z0 + h) / c)), Math.min(n - 1, Math.floor((b.x1 + h) / c)), Math.min(n - 1, Math.floor((b.z1 + h) / c))];
  }

  private eachCell(b: Box, fn: (c: number, x: number, z: number) => void) {
    const cs = this.occ.cell, h = this.occ.n * cs / 2, n = this.occ.n;
    const [i0, j0, i1, j1] = this.cellRange(b);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * n + i, -h + (i + 0.5) * cs, -h + (j + 0.5) * cs);
  }

  private rasterShapes(shapes: WShape[]): number[] {
    const out = new Set<number>();
    for (const s of shapes) {
      // 얇은 벽이 칸 가운데와 가운데 사이에 걸치면 어느 칸도 막히지 않아 길이 벽을 뚫고 난다 → 벽은 적어도 한 줄은 막히게
      const pad = s.k === 'seg' ? Math.max(COLLIDE.rasterPad, this.occ.cell / 2 - s.hw + 1e-3) : COLLIDE.rasterPad;
      const b = { x0: s.box.x0 - pad, z0: s.box.z0 - pad, x1: s.box.x1 + pad, z1: s.box.z1 + pad };
      this.eachCell(b, (c, x, z) => { if (shapeDist(s, x, z) < pad) out.add(c); });
    }
    return [...out].sort((a, b) => a - b);
  }

  private cellsNearSeg(a: P2, b: P2, r: number, fn: (c: number) => void) {
    const box = bboxOf([a, b], r + this.occ.cell);
    this.eachCell(box, (c, x, z) => { if (segDist(x, z, a[0], a[1], b[0], b[1]) <= r + this.occ.cell * 0.36) fn(c); });
  }

  // ── 질의 ───────────────────────────

  private mark = 0;
  private near(x: number, z: number, r: number, fn: (s: WShape) => void) {
    const B = COLLIDE.bucket;
    const i0 = Math.floor((x - r) / B), i1 = Math.floor((x + r) / B), j0 = Math.floor((z - r) / B), j1 = Math.floor((z + r) / B);
    // 여러 칸에 걸친 것은 이번 살피기에서 한 번만 (표시 번호로 가른다)
    const many = i0 !== i1 || j0 !== j1, mark = ++this.mark;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.hash.get(hkey(i, j));
      if (!l) continue;
      for (const s of l) {
        if (s.box.x0 > x + r || s.box.x1 < x - r || s.box.z0 > z + r || s.box.z1 < z - r) continue;
        if (many) { if (s.mark === mark) continue; s.mark = mark; }
        fn(s);
      }
    }
  }

  /** (x,z)에 반지름 r 몸이 들어가면 겹치는가 */
  blockedAt(x: number, z: number, r = COLLIDE.bodyR, u?: UnitStateData): boolean {
    let hit = false;
    this.near(x, z, r, (s) => { if (!hit && !this.ignore(s, u) && shapeDist(s, x, z) < r - 0.01) hit = true; });
    return hit;
  }

  /** 가장 가까운 빈 자리 (없으면 그대로) */
  freePoint(x: number, z: number, r = COLLIDE.bodyR, u?: UnitStateData): [number, number] {
    if (!this.blockedAt(x, z, r, u)) return [x, z];
    for (let d = 0.2; d <= 5; d += 0.2) {
      const n = Math.max(8, Math.round(d * 10));
      let best: [number, number] | null = null, bd = Infinity;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (this.blockedAt(px, pz, r, u)) continue;
        const c = this.occ.cellOf(px, pz);
        if (c >= 0 && this.block.get(c) && !this.portal.get(c)) continue;
        const sc = simRandom() * 0.01;
        if (sc < bd) { bd = sc; best = [px, pz]; }
      }
      if (best) return best;
    }
    return [x, z];
  }

  /** 바닥 높이: 땅(ground)과 올라선 단(기단·마루·댓돌·방바닥·계단) 중 높은 쪽 */
  floorAt(x: number, z: number, ground: number): number {
    let h = ground;
    for (const e of this.per.values()) {
      const b = e.box;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      for (const f of e.floors) {
        if (x < f.box.x0 || x > f.box.x1 || z < f.box.z0 || z > f.box.z1) continue;
        if (!pointInPoly(x, z, f.pts)) continue;
        let v = f.y;
        if (f.slope) {
          const sl = f.slope;
          const t = Math.max(0, Math.min(1, -((x - sl.ox) * sl.nx + (z - sl.oz) * sl.nz) / sl.len));
          v = sl.y0 + (f.y - sl.y0) * t;
        } else if (f.ramp > 0) {
          const d = distToEdges(x, z, f.pts);
          if (d < f.ramp) { const t = d / f.ramp; v = ground + (f.y - ground) * t * t * (3 - 2 * t); }
        }
        if (v > h) h = v;
      }
    }
    return h;
  }

  entriesOf(uid: number): WEntry[] { return this.per.get(uid)?.entries ?? []; }
  restsOf(uid: number): WRest[] { return this.per.get(uid)?.rests ?? []; }
  hasBuilding(uid: number) { return this.per.has(uid); }
  shapesOf(uid: number) { return this.per.get(uid)?.shapes ?? []; }
  floorsOf(uid: number) { return this.per.get(uid)?.floors ?? []; }
  /** 디버그: 모든 건물 */
  all() { return this.per; }

  /** 짓는 중인 자기 현장의 단 가장자리는 일꾼이 넘는다 (비계·발판으로 오르내림) */
  private ignore(s: WShape, u?: UnitStateData) {
    return !!u && s.edge === true && u.role === 'build' && u.home === s.uid;
  }

  // ── 매 틱: 밀어내기 · 사람끼리 · 좁은 문 ─────────

  /** 충돌 판정을 건너뛰는 사람: 앉은 사람, 자리 맞추는 마지막 걸음, 수레 */
  onBoat: (id: number) => boolean = () => false;
  private skip(u: UnitStateData) {
    return this.onBoat(u.id) || u.state === 'sit' || !!u.align || !!u.vehicle || u.role === 'cart' || u.role === 'test' || !!u.direct || u.tunnel !== undefined;
  }

  /** 사람 해시와 다 쓴 칸 목록 (틱마다 다시 쓴다) */
  private crowd = new Map<number, UnitStateData[]>();
  private pool: UnitStateData[][] = [];

  private resolveAll(dt: number) {
    const t0 = performance.now();
    this.tick++;
    const units = this.state.units;
    const [fx, fz] = this.focus();
    const C = COLLIDE;
    // 사람 해시 (1m)
    const grid = this.crowd, pool = this.pool;
    for (const l of grid.values()) { l.length = 0; pool.push(l); }
    grid.clear();
    for (const u of units) {
      const k = hkey(Math.floor(u.x), Math.floor(u.z));
      let l = grid.get(k);
      if (!l) grid.set(k, (l = pool.pop() ?? []));
      l.push(u);
    }
    const doorWait = this.doorGrid();
    let inside = 0;
    const stuck: number[] = [];
    for (const u of units) {
      const pv = this.prev.get(u.id);
      const ox = pv ? pv[0] : u.x, oz = pv ? pv[1] : u.z;
      const mvx = u.x - ox, mvz = u.z - oz;
      const moved = Math.hypot(mvx, mvz);
      if (this.skip(u) || moved > 3) continue;
      const far = Math.hypot(u.x - fx, u.z - fz) > C.farDist;
      if (far && (this.tick + u.id) % C.farEvery !== 0 && moved < 1e-4) continue;
      // 좁은 문: 맞은편에서 지나는 사람이 있으면 기다린다
      if (moved > 1e-4 && doorWait.size) {
        const w = this.waitAtDoor(u, ox, oz, mvx, mvz, doorWait.get(Math.floor(u.x / 4) * 65536 + Math.floor(u.z / 4)) ?? [], dt);
        if (w) { u.x = ox; u.z = oz; continue; }
      }
      // 충돌체 밖으로
      for (let it = 0; it < 3; it++) {
        let px = 0, pz = 0, deep = 0, n = 0;
        this.near(u.x, u.z, C.bodyR, (s) => {
          if (this.ignore(s, u)) return;
          const r = penetrate(s, u.x, u.z, C.bodyR);
          if (!r) return;
          px += r[0] * r[2]; pz += r[1] * r[2];
          deep = Math.max(deep, r[2]);
          n++;
        });
        if (!n) break;
        const L = Math.hypot(px, pz) || 1;
        const nx = px / L, nz = pz / L;
        if (deep > C.snapMax && this.snapTicks <= 0 && moved < deep) {
          // 새로 생긴 충돌체 안: 천천히 걸어 나온다
          const step = Math.min(deep, C.evictSpeed * dt);
          u.x += nx * step; u.z += nz * step;
          break;
        }
        u.x += px; u.z += pz;
        // 정면으로 부딪혔으면 옆으로 비켜 간다
        if (moved > 1e-4 && it === 0) {
          const dot = (mvx * nx + mvz * nz) / moved;
          if (dot < -0.7) {
            const side = (mvx * nz - mvz * nx) >= 0 ? 1 : -1;
            const sgn = Math.abs(mvx * nz - mvz * nx) < 1e-6 ? (u.id % 2 ? 1 : -1) : side;
            u.x += -nz * sgn * moved * C.slide;
            u.z += nx * sgn * moved * C.slide;
          }
        }
      }
      // 사람끼리 (움직인 사람만 비켜 선다)
      if (moved > 1e-4) {
        const ci = Math.floor(u.x), cj = Math.floor(u.z);
        let sx = 0, sz = 0;
        for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
          const l = grid.get(hkey(i, j));
          if (!l) continue;
          for (const o of l) {
            if (o === u || o.state === 'sit' || o.vehicle) continue;
            const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz);
            if (d >= C.sepDist || d < 1e-5) continue;
            const k = (C.sepDist - d) * 0.5;
            sx += (dx / d) * k; sz += (dz / d) * k;
          }
        }
        const sl = Math.hypot(sx, sz);
        if (sl > 1e-5) {
          const m = Math.min(sl, C.sepMax) / sl;
          const nx2 = u.x + sx * m, nz2 = u.z + sz * m;
          if (!this.blockedAt(nx2, nz2, C.bodyR, u)) { u.x = nx2; u.z = nz2; }
        }
      }
      if (this.deepInside(u) > 0.05) {
        inside++;
        const t = (this.inT.get(u.id) ?? 0) + 1;
        this.inT.set(u.id, t);
        // 오래 끼었으면 가장 가까운 빈 자리로 빼낸다. 그래도 끼어 있으면 경고
        if (t === C.warnTicks) {
          const [qx, qz] = this.freePoint(u.x, u.z, C.bodyR, u);
          u.x = qx; u.z = qz;
          if (this.deepInside(u) > 0.05) stuck.push(u.id); else this.inT.delete(u.id);
        }
      } else this.inT.delete(u.id);
    }
    for (const u of units) { const p = this.prev.get(u.id); if (p) { p[0] = u.x; p[1] = u.z; } else this.prev.set(u.id, [u.x, u.z]); }
    if (this.tick % 50 === 0) {
      const alive = new Set(units.map((u) => u.id));
      for (const id of this.prev.keys()) if (!alive.has(id)) { this.prev.delete(id); this.waitT.delete(id); }
    }
    if (this.snapTicks > 0 && --this.snapTicks === 0) {
      const n = this.settleAll();
      if (n) console.info(`[불러오기] 건물과 겹친 사람 ${n}명을 가장 가까운 빈 자리로 옮김`);
    }
    this.insideNow = inside;
    // 경고: 밀려 나가는 중(잠깐)은 빼고, warnTicks 넘게 충돌체 안에 머문 사람만
    if (stuck.length && this.snapTicks <= 0) {
      this.insideWarnings += stuck.length;
      if (this.insideWarnings <= 20) for (const id of stuck) {
        const u = units.find((q) => q.id === id)!;
        console.warn(`[충돌] 사람 #${id} (${u.role}/${u.state}) 이 충돌체 안에 ${(C.warnTicks / 10).toFixed(0)}초 넘게 있음 @ ${u.x.toFixed(1)},${u.z.toFixed(1)}`);
      }
    }
    this.lastMs = performance.now() - t0;
  }

  /** 디버그: 이 사람이 충돌체 안으로 들어간 깊이 */
  deepInside(u: UnitStateData): number {
    if (this.skip(u)) return 0;
    let deep = 0;
    this.near(u.x, u.z, COLLIDE.bodyR, (s) => {
      if (this.ignore(s, u)) return;
      const r = penetrate(s, u.x, u.z, COLLIDE.bodyR);
      if (r) deep = Math.max(deep, r[2]);
    });
    return deep;
  }

  /** 불러온 뒤: 충돌체 안의 사람은 가장 가까운 빈 자리로 (불러오기 보정) */
  settleAll() {
    let n = 0;
    for (const u of this.state.units) {
      if (this.skip(u)) continue;
      if (this.blockedAt(u.x, u.z, COLLIDE.bodyR, u)) {
        const [x, z] = this.freePoint(u.x, u.z, COLLIDE.bodyR, u);
        u.x = x; u.z = z; n++;
        this.prev.set(u.id, [x, z]);
      }
    }
    return n;
  }

  /** 지금 가까이 문이 있는 곳들 (좁은 여닫이 문) */
  private doorsNear(): WEntry[] {
    const out: WEntry[] = [];
    for (const e of this.per.values()) for (const en of e.entries) if (en.hinged || en.width < 1.2) out.push(en);
    return out;
  }

  /** 4m 칸 → 그 칸에서 기다릴 만큼 가까운 문. 문 앞에 선 사람 목록은 틱마다 비운다 */
  private doorGrid(): Map<number, WEntry[]> {
    const g = new Map<number, WEntry[]>(), R = COLLIDE.doorWaitR;
    this.atDoor.clear();
    for (const d of this.doorsNear()) {
      for (let i = Math.floor((d.p[0] - R) / 4); i <= Math.floor((d.p[0] + R) / 4); i++) for (let j = Math.floor((d.p[1] - R) / 4); j <= Math.floor((d.p[1] + R) / 4); j++) {
        const k = i * 65536 + j, l = g.get(k); if (l) l.push(d); else g.set(k, [d]);
      }
    }
    return g;
  }
  private atDoor = new Map<WEntry, UnitStateData[]>();
  private peopleAt(d: WEntry) {
    let l = this.atDoor.get(d);
    if (!l) this.atDoor.set(d, (l = this.state.units.filter((o) => Math.hypot(o.x - d.p[0], o.z - d.p[1]) <= COLLIDE.doorBusyR + 1)));
    return l;
  }

  private waitAtDoor(u: UnitStateData, ox: number, oz: number, mvx: number, mvz: number, doors: WEntry[], dt: number): boolean {
    const C = COLLIDE;
    for (const d of doors) {
      const dx = d.p[0] - u.x, dz = d.p[1] - u.z;
      const dist = Math.hypot(dx, dz);
      if (dist > C.doorWaitR || dist < C.doorBusyR) continue;
      // 문 쪽으로 다가가는 중인가
      if (mvx * dx + mvz * dz <= 0) continue;
      const busy = this.peopleAt(d).some((o) => {
        if (o === u) return false;
        if (Math.hypot(o.x - d.p[0], o.z - d.p[1]) > C.doorBusyR) return false;
        const pv = this.prev.get(o.id);
        if (!pv) return false;
        const omx = o.x - pv[0], omz = o.z - pv[1];
        return omx * mvx + omz * mvz < 0 || Math.hypot(omx, omz) < 1e-4;
      });
      if (!busy) continue;
      const w = (this.waitT.get(u.id) ?? 0) + dt;
      this.waitT.set(u.id, w);
      if (w < C.doorWaitMax) return true;
      // 충분히 기다렸다: 문 근처를 벗어날 때까지 기다림 시간을 지우지 않는다 (지우면 다시 처음부터 기다려 문 앞에 붙박인다)
      return false;
    }
    this.waitT.delete(u.id);
    void ox; void oz;
    return false;
  }
}

function rotN(n: P2, rot: number): P2 {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [n[0] * c + n[1] * s, -n[0] * s + n[1] * c];
}
const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) });
function sameCells(a: number[], b: number[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}
/** 모양 겉면까지 거리 (안이면 음수) */
function shapeDist(s: WShape, x: number, z: number): number {
  if (s.k === 'circle') return Math.hypot(x - s.x, z - s.z) - s.r;
  if (s.k === 'seg') return segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.hw;
  const d = distToEdges(x, z, s.pts);
  return pointInPoly(x, z, s.pts) ? -d : d;
}
/** 반지름 r 원이 모양에 파고든 [밀 방향 x, z, 깊이] (안 겹치면 null) */
function penetrate(s: WShape, x: number, z: number, r: number): [number, number, number] | null {
  if (s.k === 'circle') {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    const p = s.r + r - d;
    if (p <= 0) return null;
    return d < 1e-6 ? [1, 0, p] : [dx / d, dz / d, p];
  }
  if (s.k === 'seg') {
    const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
    const cx = s.ax + dx * t, cz = s.az + dz * t;
    const ex = x - cx, ez = z - cz, d = Math.hypot(ex, ez);
    const p = s.hw + r - d;
    if (p <= 0) return null;
    if (d < 1e-6) { const L = Math.sqrt(L2); return [-dz / L, dx / L, p]; }
    return [ex / d, ez / d, p];
  }
  // 다각형: 가장 가까운 변
  const pts = s.pts;
  const inside = pointInPoly(x, z, pts);
  let best = Infinity, bx = 0, bz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    const cx = a[0] + dx * t, cz = a[1] + dz * t;
    const d = Math.hypot(x - cx, z - cz);
    if (d < best) { best = d; bx = cx; bz = cz; }
  }
  if (!inside && best >= r) return null;
  let nx = x - bx, nz = z - bz;
  const L = Math.hypot(nx, nz) || 1;
  nx /= L; nz /= L;
  if (inside) { nx = -nx; nz = -nz; return [nx, nz, best + r]; }
  return [nx, nz, r - best];
}
