import type { System } from '../core/Game';
import type { EventBus } from '../core/EventBus';
import { PLOT_RULES, plotType, WALL_LOOK, wallDef, wallRank, type WallId, WALL_RULES } from '../data/plots';
import type { ResourceId } from '../data/resources';
import { signedArea } from '../core/geom';
import { alongPerimeter, distToEdges, perimeter, type P2, type PlotState, type WallSeg } from '../entities/Plot';
import type { DebugCrewSystem } from './DebugCrewSystem';
import type { PlotSystem } from './PlotSystem';
import type { Stockpile } from './Stockpile';

type Materials = Partial<Record<ResourceId, number>>;

/** 담장이 지나는 선: 부지 경계를 inset만큼 안으로 들인 닫힌 꺾은선 */
export interface WallPath { pts: P2[]; acc: number[]; length: number }

/**
 * 담장.
 * - 부지 경계를 따라 구간(segLen)으로 나누고, 길 쪽(정면)에 문 구간 하나.
 * - 구간마다 공정 단계(울타리: 말뚝 → 가로대 → 싸리 엮기 / 돌담: 기초 → 돌 3켜 → 담 지붕), 문은 마지막에.
 * - 건물과 같은 가상 인부(배속·자동 공급)를 담장마다 WALL_RULES.crew명. 노동은 들어온 자재 비율까지만.
 * - 양반가 부지는 돌담 미만을 고를 수 없다.
 */
export class WallSystem implements System {
  readonly name = 'walls';
  private paths = new Map<number, { poly: P2[]; inset: number; path: WallPath; skip: boolean[]; key: string; gateOk: boolean[] | null; corners?: number[] }>();
  /** 모양이 바뀌기 전의 담장 선 (reshape 전까지) */
  private prev = new Map<number, WallPath>();
  /** main이 잇는다: 이 점이 길 가장자리에 닿는가 (문은 길에 닿는 변에만) */
  roadNear: (x: number, z: number) => boolean = () => true;

  constructor(private plots: PlotSystem, private crew: DebugCrewSystem, private stock: Stockpile, private bus: EventBus) {}

  /** 담장 선 (캐시) — 이웃 부지와 맞댄 변은 경계선 위(안쪽으로 들이지 않음), 짓는 쪽이 아니면 skip */
  path(p: PlotState): WallPath {
    const def = wallDef(p.wall.type);
    const c = this.paths.get(p.id);
    if (c && c.poly === p.poly && c.inset === def.inset) return c.path;
    // 모양이 바뀌기 전 선은 reshape가 진행을 물려줄 때 쓴다
    if (c && c.poly !== p.poly && !this.prev.has(p.id)) this.prev.set(p.id, c.path);
    const b = this.build(p);
    this.paths.set(p.id, { poly: p.poly, inset: def.inset, path: b.path, skip: b.skip, key: b.key, gateOk: null });
    return b.path;
  }

  /** 담장 선의 모서리 (cornerDeg 넘게 꺾인 꼭짓점)의 둘레 거리 */
  corners(p: PlotState): number[] {
    const w = this.path(p), c = this.paths.get(p.id)!;
    if (c.corners) return c.corners;
    const n = w.pts.length, lim = Math.cos((WALL_LOOK.cornerDeg * Math.PI) / 180);
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = w.pts[(i + n - 1) % n], b = w.pts[i], d = w.pts[(i + 1) % n];
      const ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - b[0], vz = d[1] - b[1];
      const l = Math.hypot(ux, uz) * Math.hypot(vx, vz);
      if (l > 1e-9 && (ux * vx + uz * vz) / l < lim) out.push(w.acc[i]);
    }
    return (c.corners = out);
  }

  /** 담장 선 변 k를 짓지 않는가 (이웃 부지가 맞댄 변을 짓는다) */
  skipped(p: PlotState, k: number) { this.path(p); return this.paths.get(p.id)!.skip[k]; }

  /**
   * 담장 선 만들기.
   * 1) 부지 경계를 0.25m마다 보고 이웃 부지 경계와 맞닿은 곳(shareTol)을 찾는다 → 맞댄 구간은 한 줄만:
   *    담장 등급이 높은 쪽이 짓고, 같으면 먼저 생긴(id 작은) 부지. 맞댄 구간은 두 부지 모두 경계선 위에 선을 둔다(끝이 맞붙게).
   * 2) 변마다 안쪽 거리(맞댄 곳 0, 나머지 inset)로 평행 이동한 선의 교점 → 오목·볼록 모서리 모두 마이터로 꺾인다.
   */
  private build(p: PlotState): { path: WallPath; skip: boolean[]; key: string } {
    const d = wallDef(p.wall.type).inset, tol = PLOT_RULES.draw.shareTol;
    const poly = p.poly, n = poly.length;
    const mine = wallRank(p.wall.type);
    const b = this.plots.box(poly);
    const near = this.plots.plots.filter((q) => {
      if (q.id === p.id) return false;
      const qb = this.plots.box(q.poly);
      return qb.x0 <= b.x1 + tol && qb.x1 >= b.x0 - tol && qb.z0 <= b.z1 + tol && qb.z1 >= b.z0 - tol;
    });
    // 점의 상태: 0 = 혼자, 1 = 맞댐(내가 짓는다), 2 = 맞댐(이웃이 짓는다)
    const stateAt = (x: number, z: number): number => {
      let st = 0;
      for (const q of near) {
        if (distToEdges(q.poly, x, z) > tol) continue;
        const r = wallRank(q.wall.type);
        if (r > mine || (r === mine && q.id < p.id)) return 2;
        st = 1;
      }
      return st;
    };
    // 경계를 상태가 같은 조각으로: [점, 이 점에서 시작하는 조각의 상태]
    const pts: { q: P2; st: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], c = poly[(i + 1) % n];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const k = Math.max(2, Math.ceil(L / 0.25));
      const sts: number[] = [];
      for (let j = 0; j < k; j++) { const t = (j + 0.5) / k; sts.push(near.length ? stateAt(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t) : 0); }
      pts.push({ q: a, st: sts[0] });
      for (let j = 1; j < k; j++) {
        if (sts[j] === sts[j - 1]) continue;
        const t = j / k;
        pts.push({ q: [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], st: sts[j] });
      }
    }
    // 변마다 안쪽 법선·거리 → 꼭짓점은 두 평행선의 교점 (거의 평행하고 거리가 다르면 짧은 턱)
    const m = pts.length, sgn = signedArea(poly) >= 0 ? 1 : -1;
    const nrm = pts.map(({ q }, i) => {
      const c = pts[(i + 1) % m].q;
      const L = Math.hypot(c[0] - q[0], c[1] - q[1]) || 1;
      return [(-(c[1] - q[1]) / L) * sgn, ((c[0] - q[0]) / L) * sgn] as P2;
    });
    const off = pts.map(({ st }) => (st ? 0 : d));
    const out: P2[] = [], skip: boolean[] = [];
    for (let i = 0; i < m; i++) {
      const v = pts[i].q, h = (i + m - 1) % m;
      const na = nrm[h], nb = nrm[i], da = off[h], db = off[i];
      const cr = na[0] * nb[1] - na[1] * nb[0];
      const here = pts[i].st === 2;
      if (Math.abs(cr) < 0.05) {
        if (Math.abs(da - db) < 1e-6) out.push([v[0] + nb[0] * db, v[1] + nb[1] * db]);
        else { out.push([v[0] + na[0] * da, v[1] + na[1] * da]); skip.push(false); out.push([v[0] + nb[0] * db, v[1] + nb[1] * db]); }
      } else {
        // x·na = da, x·nb = db
        let x = (da * nb[1] - db * na[1]) / cr, z = (db * na[0] - da * nb[0]) / cr;
        const lim = 2 * Math.max(da, db), l = Math.hypot(x, z);
        if (l > lim && l > 0) { x *= lim / l; z *= lim / l; }
        out.push([v[0] + x, v[1] + z]);
      }
      skip.push(here);
    }
    const acc = perimeter(out);
    const key = out.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`).join(';') + '|' + skip.map(Number).join('');
    return { path: { pts: out, acc, length: acc[acc.length - 1] }, skip, key };
  }

  /** 담장 선의 변마다 문을 둘 수 있는가 (길에 닿고, 이웃이 짓는 맞댄 변이 아님) */
  private gateOk(p: PlotState): boolean[] {
    const w = this.path(p);
    const c = this.paths.get(p.id)!;
    if (c.gateOk) return c.gateOk;
    const n = w.pts.length;
    const ok = w.pts.map((a, i) => {
      if (c.skip[i]) return false;
      const b = w.pts[(i + 1) % n];
      return this.roadNear((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || this.roadNear(a[0], a[1]) && this.roadNear(b[0], b[1]);
    });
    // 길에 닿은 변이 하나도 없으면 (길이 지워짐) 짓는 변 아무 데나
    if (!ok.some(Boolean)) c.skip.forEach((sk, i) => { ok[i] = !sk; });
    if (!ok.some(Boolean)) ok.fill(true);
    return (c.gateOk = ok);
  }

  /** 문 가운데를 길에 닿는 변 위로 (문 폭 절반만큼 변 끝에서 띄움) */
  clampGate(p: PlotState, s: number): number {
    const w = this.path(p), ok = this.gateOk(p), L = w.length;
    const half = Math.min(wallDef(p.wall.type).gate.width, L * 0.3) / 2;
    s = ((s % L) + L) % L;
    if (ok.every(Boolean)) return s;
    let best = s, bd = Infinity;
    for (const [a0, b0] of runs(w, ok)) {
      let a = a0 + half, b = b0 - half;
      if (b < a) a = b = (a0 + b0) / 2;
      for (let lap = -2; lap <= 2; lap++) {
        const t = s + lap * L, c = Math.max(a, Math.min(b, t));
        if (Math.abs(c - t) < bd) { bd = Math.abs(c - t); best = c; }
      }
    }
    return ((best % L) + L) % L;
  }

  at(p: PlotState, s: number) { const w = this.path(p); return alongPerimeter(w.pts, w.acc, s); }

  /** 기본 문 자리: 정면 변 가운데에서 가장 가까운 담장 선 위 */
  defaultGate(p: PlotState) {
    const f = p.poly.slice(0, Math.max(2, p.frontN));
    const acc = perimeter(f), half = acc[f.length - 1] / 2;
    let i = 0;
    while (i < f.length - 2 && acc[i + 1] < half) i++;
    const a = f[i], b = f[i + 1], t = (half - acc[i]) / (acc[i + 1] - acc[i] || 1);
    return this.nearestS(p, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t).s;
  }

  /** 담장 종류 정하기 — 실패하면 이유 */
  setWall(p: PlotState, type: WallId): string | null {
    if (wallRank(type) < wallRank(plotType(p.type).minWall)) return `${plotType(p.type).name}는 ${wallDef(plotType(p.type).minWall).name} 이상`;
    if (p.wall.type === type) return null;
    const keep = p.wall.gateBy != null ? { gateBy: p.wall.gateBy, gateW: p.wall.gateW } : {};
    p.wall = { type, gate: p.wall.gate, segs: [], ...keep };
    this.paths.delete(p.id);
    this.prev.delete(p.id);
    if (type !== 'none') { p.wall.gate = keep.gateBy != null ? p.wall.gate : this.clampGate(p, this.defaultGate(p)); p.wall.segs = this.layout(p, p.wall.gate); }
    this.bus.emit('wall:progress', { plot: p.id });
    this.bus.emit('plots:changed', { id: p.id });
    return null;
  }

  /** 문 옮기기: 구간을 다시 나누고, 새 구간은 옛 담장 선의 같은 자리 구간의 진행을 물려받는다 (문은 처음부터) */
  moveGate(p: PlotState, s: number) {
    if (p.wall.type === 'none' || p.wall.gateBy != null) return;
    s = this.clampGate(p, s);
    if (Math.abs(s - p.wall.gate) < 1e-3) return;
    this.relayout(p, s, this.path(p));
  }

  /**
   * 구간 다시 나누기: 새 구간의 가운데가 옛 담장 선 위(허용 오차 안)에 있으면 그 자리 옛 구간의 진행을 물려받는다
   * → 모양을 고쳐도 그대로인 변의 지은 담은 남고, 바뀐 변은 처음부터.
   */
  private relayout(p: PlotState, gate: number, oldPath: WallPath) {
    const old = p.wall.segs;
    const L = this.path(p).length;
    p.wall.gate = ((gate % L) + L) % L;
    const segs = this.layout(p, p.wall.gate);
    for (const g of segs) {
      if (g.gate) continue;
      const m = this.at(p, (g.s0 + g.s1) / 2);
      const r = nearestOn(oldPath, m.x, m.z);
      if (r.d > PLOT_RULES.draw.shareTol) continue;
      const o = old.find((x) => !x.gate && inRange(r.s, x.s0, x.s1, oldPath.length));
      if (o) { g.stage = o.stage; g.work = o.work; g.delivered = { ...o.delivered }; }
    }
    p.wall.segs = segs;
    this.bus.emit('wall:progress', { plot: p.id });
  }

  /** 부지 모양이 바뀜 (꼭짓점 끌기·추가·삭제, 길 변 갱신): 문은 가장 가까운 자리로, 구간은 진행을 물려받아 다시 나눈다 */
  reshape(p: PlotState) {
    if (p.wall.type === 'none') { this.paths.delete(p.id); this.prev.delete(p.id); return; }
    const c = this.paths.get(p.id);
    const oldPath = this.prev.get(p.id) ?? (c && c.poly !== p.poly ? c.path : null) ?? this.path(p);
    this.prev.delete(p.id);
    const g = alongPerimeter(oldPath.pts, oldPath.acc, p.wall.gate);
    this.paths.delete(p.id);
    this.relayout(p, this.clampGate(p, this.nearestS(p, g.x, g.z).s), oldPath);
  }

  /** 부지가 생김·바뀜·지워짐·담장 종류: 맞댄 변이 달라진 담장을 다시 깐다 */
  plotsChanged() {
    const live = new Set(this.plots.plots.map((p) => p.id));
    for (const id of [...this.paths.keys()]) if (!live.has(id)) { this.paths.delete(id); this.prev.delete(id); }
    for (const p of this.plots.plots) {
      if (p.wall.type === 'none') continue;
      const c = this.paths.get(p.id);
      if (!c || c.poly !== p.poly) continue; // 모양이 바뀐 부지는 reshape가 맡는다
      const b = this.build(p);
      if (b.key === c.key) continue;
      const oldPath = c.path;
      const g = alongPerimeter(oldPath.pts, oldPath.acc, p.wall.gate);
      this.paths.set(p.id, { poly: p.poly, inset: c.inset, path: b.path, skip: b.skip, key: b.key, gateOk: null });
      this.relayout(p, this.clampGate(p, this.nearestS(p, g.x, g.z).s), oldPath);
    }
  }

  /**
   * 문 자리 검사 (대문 겸 사랑채): (x, z)에서 가장 가까운 담장 선이 길에 닿는 변인가, 얼마나 떨어졌나
   */
  gateSpot(p: PlotState, x: number, z: number): { s: number; d: number; ok: boolean } {
    if (p.wall.type === 'none') return { s: 0, d: Infinity, ok: false };
    const w = this.path(p), r = nearestOn(w, x, z), ok = this.gateOk(p);
    let i = 0;
    while (i < w.pts.length - 1 && w.acc[i + 1] < r.s) i++;
    return { ...r, ok: !!ok[i] };
  }

  /** 대문 겸 사랑채가 부지 문을 맡는다: 문을 (x, z) 앞 담장 선으로 옮기고 폭을 건물 폭으로, 문 짓기는 없앤다 */
  adoptGate(p: PlotState, uid: number, x: number, z: number, width: number) {
    if (p.wall.type === 'none') return;
    p.wall.gateBy = uid;
    p.wall.gateW = width;
    this.relayout(p, this.nearestS(p, x, z).s, this.path(p));
    this.bus.emit('plots:changed', { id: p.id });
  }

  /** 대문 겸 사랑채가 없어짐: 담장 문을 다시 (같은 자리, 기본 폭) */
  releaseGate(p: PlotState) {
    if (p.wall.gateBy == null) return;
    p.wall.gateBy = undefined;
    p.wall.gateW = undefined;
    if (p.wall.type === 'none') return;
    this.relayout(p, this.clampGate(p, p.wall.gate), this.path(p));
    this.bus.emit('plots:changed', { id: p.id });
  }

  /** 길이 바뀜: 문 가능 변을 다시 */
  roadsChanged() { for (const c of this.paths.values()) c.gateOk = null; }

  /** 둘레를 구간으로: 짓는 변(skip 아님)의 이어진 구간마다, 문 구간을 빼고 segLen 안팎으로 고르게 */
  private layout(p: PlotState, gate: number): WallSeg[] {
    const def = wallDef(p.wall.type), w = this.path(p), L = w.length;
    const skip = this.paths.get(p.id)!.skip;
    const gw = p.wall.gateW != null ? Math.min(p.wall.gateW, L * 0.45) : Math.min(def.gate.width, L * 0.3);
    const g0 = gate - gw / 2, g1 = gate + gw / 2;
    // 대문 겸 사랑채가 문을 대신하면 문 구간은 지을 것 없음 (건물이 문)
    const segs: WallSeg[] = [{ s0: g0, s1: g1, gate: true, stage: p.wall.gateBy != null ? 1 : 0, work: 0, delivered: {} }];
    const build = skip.map((x) => !x);
    let spans: [number, number][];
    if (build.every(Boolean)) spans = [[g1, g0 + L]];
    else {
      spans = [];
      for (const [a, b] of runs(w, build)) {
        // 문 구간 빼기 (한 바퀴 앞뒤도)
        let cut: [number, number][] = [[a, b]];
        for (let lap = -1; lap <= 2; lap++) {
          const x0 = g0 + lap * L, x1 = g1 + lap * L;
          cut = cut.flatMap(([u, v]): [number, number][] => (x1 <= u || x0 >= v ? [[u, v]] : [[u, Math.max(u, x0)], [Math.min(v, x1), v]]));
        }
        spans.push(...cut.filter(([u, v]) => v - u > 0.05));
      }
    }
    for (const [a, b] of spans) {
      const n = Math.max(1, Math.round((b - a) / def.segLen));
      for (let i = 0; i < n; i++) segs.push({ s0: a + ((b - a) * i) / n, s1: a + ((b - a) * (i + 1)) / n, stage: 0, work: 0, delivered: {} });
    }
    return segs;
  }

  stagesOf(p: PlotState, g: WallSeg) { return g.gate ? 1 : wallDef(p.wall.type).stages.length; }
  segDone(p: PlotState, g: WallSeg) { return g.stage >= this.stagesOf(p, g); }

  /** 지금 단계에 필요한 노동·자재 */
  need(p: PlotState, g: WallSeg): { work: number; mat: Materials } {
    const def = wallDef(p.wall.type);
    if (g.gate) return { work: def.gate.work, mat: def.gate.materials };
    const st = def.stages[g.stage];
    if (!st) return { work: 0, mat: {} };
    const len = g.s1 - g.s0, mat: Materials = {};
    for (const [k, v] of Object.entries(st.materialsPerM) as [ResourceId, number][]) mat[k] = v * len;
    return { work: st.workPerM * len, mat };
  }

  private ratio(g: WallSeg, mat: Materials) {
    let r = 1;
    for (const [k, v] of Object.entries(mat) as [ResourceId, number][]) if (v > 0) r = Math.min(r, (g.delivered[k] ?? 0) / v);
    return r;
  }

  /** 지금 단계 진행 0..1 (겉모습) */
  stageFrac(p: PlotState, g: WallSeg) {
    const n = this.need(p, g);
    return n.work > 0 ? Math.min(1, g.work / n.work) : 0;
  }

  complete(p: PlotState) { return p.wall.type !== 'none' && p.wall.segs.every((g) => this.segDone(p, g)); }

  /** 전체 진행 0..1 */
  progress(p: PlotState) {
    if (p.wall.type === 'none') return 1;
    let done = 0, all = 0;
    const def = wallDef(p.wall.type);
    for (const g of p.wall.segs) {
      const len = g.s1 - g.s0;
      const ws = g.gate ? [def.gate.work] : def.stages.map((s) => s.workPerM * len);
      ws.forEach((w, k) => { all += w; if (k < g.stage) done += w; else if (k === g.stage) done += Math.min(w, g.work); });
    }
    return all > 0 ? done / all : 1;
  }

  /** 자재가 없어 멈췄는가 (맡은 구간 중 하나라도 자재 0) */
  stalled(p: PlotState): Materials | null {
    for (const g of this.working(p)) {
      const n = this.need(p, g);
      const miss: Materials = {};
      for (const [k, v] of Object.entries(n.mat) as [ResourceId, number][]) { const m = v - (g.delivered[k] ?? 0); if (m > 1e-6) miss[k] = m; }
      if (Object.keys(miss).length && this.ratio(g, n.mat) <= 1e-6) return miss;
    }
    return null;
  }

  /** 인부가 맡는 구간: 안 끝난 담 구간 앞에서부터, 담이 다 끝나면 문 */
  private working(p: PlotState): WallSeg[] {
    const open = p.wall.segs.filter((g) => !g.gate && !this.segDone(p, g));
    if (open.length) return open.slice(0, WALL_RULES.crew);
    return p.wall.segs.filter((g) => g.gate && !this.segDone(p, g));
  }

  update(dt: number): void {
    const k = dt * this.crew.speed;
    for (const p of this.plots.plots) {
      if (p.wall.type === 'none') continue;
      let moved = false;
      for (const g of this.working(p)) {
        const n = this.need(p, g);
        // 자재 반입
        let budget = this.crew.carryRate * k;
        for (const [res, v] of Object.entries(n.mat) as [ResourceId, number][]) {
          if (budget <= 0) break;
          const want = Math.min(budget, v - (g.delivered[res] ?? 0));
          if (want <= 1e-6) continue;
          const got = this.crew.autoSupply ? want : this.stock.withdraw(res, want, -1, '담장 공사');
          if (got > 0) g.delivered[res] = (g.delivered[res] ?? 0) + got;
          budget -= got;
        }
        const before = g.work;
        g.work = Math.min(n.work * this.ratio(g, n.mat), g.work + this.crew.workRate * k);
        if (g.work !== before) moved = true;
        if (g.work >= n.work - 1e-6) { g.stage++; g.work = 0; g.delivered = {}; moved = true; }
      }
      if (moved) this.bus.emit('wall:progress', { plot: p.id });
    }
  }

  /** 디버그: 모든 담장 완공 */
  completeAll() {
    for (const p of this.plots.plots) {
      for (const g of p.wall.segs) { g.stage = this.stagesOf(p, g); g.work = 0; g.delivered = {}; }
      this.bus.emit('wall:progress', { plot: p.id });
    }
  }

  /** 클릭한 점에서 가장 가까운 담장 둘레 거리 */
  nearestS(p: PlotState, x: number, z: number): { s: number; d: number } {
    return nearestOn(this.path(p), x, z);
  }
}

/** 담장 선에서 가장 가까운 둘레 거리 */
function nearestOn(w: WallPath, x: number, z: number): { s: number; d: number } {
  {
    let best = { s: 0, d: Infinity };
    for (let i = 0; i < w.pts.length; i++) {
      const [ax, az] = w.pts[i], [bx, bz] = w.pts[(i + 1) % w.pts.length];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < best.d) best = { s: w.acc[i] + Math.sqrt(L2) * t, d };
    }
    return best;
  }
}

/** ok인 변이 이어진 둘레 구간들 (닫힌 선 — ok 아닌 변에서 시작해 한 바퀴, 끝이 L을 넘을 수 있음) */
function runs(w: WallPath, ok: boolean[]): [number, number][] {
  const n = ok.length, L = w.length, i0 = ok.indexOf(false);
  if (i0 < 0) return [[0, L]];
  const out: [number, number][] = [];
  let cur: [number, number] | null = null;
  for (let k = 1; k <= n; k++) {
    const i = (i0 + k) % n, lap = Math.floor((i0 + k) / n);
    const a = w.acc[i] + lap * L, b = w.acc[i + 1] + lap * L;
    if (ok[i]) { if (cur) cur[1] = b; else cur = [a, b]; }
    else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

function inRange(s: number, a: number, b: number, L: number) {
  const x = ((s - a) % L + L) % L;
  return x <= b - a;
}
