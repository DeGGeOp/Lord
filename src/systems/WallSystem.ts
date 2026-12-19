import type { System } from '../core/Game';
import type { EventBus } from '../core/EventBus';
import { plotType, wallDef, wallRank, type WallId, WALL_RULES } from '../data/plots';
import type { ResourceId } from '../data/resources';
import { alongPerimeter, inPoly, perimeter, type P2, type PlotState, type WallSeg } from '../entities/Plot';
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
  private paths = new Map<number, { poly: P2[]; inset: number; path: WallPath; gateOk: boolean[] | null }>();
  /** main이 잇는다: 이 점이 길 가장자리에 닿는가 (문은 길에 닿는 변에만) */
  roadNear: (x: number, z: number) => boolean = () => true;

  constructor(private plots: PlotSystem, private crew: DebugCrewSystem, private stock: Stockpile, private bus: EventBus) {}

  /** 담장 선 (캐시) */
  path(p: PlotState): WallPath {
    const def = wallDef(p.wall.type);
    const c = this.paths.get(p.id);
    if (c && c.poly === p.poly && c.inset === def.inset) return c.path;
    const pts = inset(p.poly, def.inset);
    const acc = perimeter(pts);
    const path = { pts, acc, length: acc[acc.length - 1] };
    this.paths.set(p.id, { poly: p.poly, inset: def.inset, path, gateOk: null });
    return path;
  }

  /** 담장 선의 변마다 문을 둘 수 있는가 (부지 경계의 그 변이 길에 닿음) */
  private gateOk(p: PlotState): boolean[] {
    this.path(p);
    const c = this.paths.get(p.id)!;
    if (c.gateOk) return c.gateOk;
    const n = p.poly.length;
    const ok = p.poly.map((a, i) => {
      const b = p.poly[(i + 1) % n];
      return this.roadNear((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || this.roadNear(a[0], a[1]) && this.roadNear(b[0], b[1]);
    });
    // 길에 닿은 변이 하나도 없으면 (길이 지워짐) 정면 변
    if (!ok.some(Boolean)) for (let i = 0; i < Math.max(1, p.frontN - 1); i++) ok[i] = true;
    return (c.gateOk = ok);
  }

  /** 문 가운데를 길에 닿는 변 위로 (문 폭 절반만큼 변 끝에서 띄움) */
  clampGate(p: PlotState, s: number): number {
    const w = this.path(p), ok = this.gateOk(p), L = w.length;
    const half = Math.min(wallDef(p.wall.type).gate.width, L * 0.3) / 2;
    s = ((s % L) + L) % L;
    if (ok.every(Boolean)) return s;
    // 이어진 '문 가능' 변들 → 둘레 구간 (닫히지 않은 변에서 시작해 한 바퀴)
    const n = ok.length, i0 = ok.indexOf(false);
    const runs: [number, number][] = [];
    let cur: [number, number] | null = null;
    for (let k = 1; k <= n; k++) {
      const i = (i0 + k) % n, lap = Math.floor((i0 + k) / n);
      const a = w.acc[i] + lap * L, b = w.acc[i + 1] + lap * L;
      if (ok[i]) { if (cur) cur[1] = b; else cur = [a, b]; }
      else if (cur) { runs.push(cur); cur = null; }
    }
    if (cur) runs.push(cur);
    let best = s, bd = Infinity;
    for (const [a0, b0] of runs) {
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

  /** 기본 문 자리: 정면 가운데 */
  defaultGate(p: PlotState) {
    const w = this.path(p);
    return w.acc[Math.max(1, p.frontN - 1)] / 2;
  }

  /** 담장 종류 정하기 — 실패하면 이유 */
  setWall(p: PlotState, type: WallId): string | null {
    if (wallRank(type) < wallRank(plotType(p.type).minWall)) return `${plotType(p.type).name}는 ${wallDef(plotType(p.type).minWall).name} 이상`;
    if (p.wall.type === type) return null;
    p.wall = { type, gate: 0, segs: [] };
    this.paths.delete(p.id);
    if (type !== 'none') { p.wall.gate = this.clampGate(p, this.defaultGate(p)); p.wall.segs = this.layout(p, p.wall.gate); }
    this.bus.emit('wall:progress', { plot: p.id });
    this.bus.emit('plots:changed', { id: p.id });
    return null;
  }

  /** 문 옮기기: 구간을 다시 나누고, 새 구간은 가운데가 속했던 옛 구간의 진행을 물려받는다 (문은 처음부터) */
  moveGate(p: PlotState, s: number) {
    if (p.wall.type === 'none') return;
    s = this.clampGate(p, s);
    if (Math.abs(s - p.wall.gate) < 1e-3) return;
    const L = this.path(p).length;
    this.relayout(p, s, L, L);
  }

  /** 문 자리·둘레가 바뀜: 새 구간은 (둘레 비율로 옮긴) 가운데가 속했던 옛 구간의 진행을 물려받는다 (문은 처음부터) */
  private relayout(p: PlotState, gate: number, oldL: number, L: number) {
    const old = p.wall.segs;
    const segs = this.layout(p, gate);
    for (const g of segs) {
      if (g.gate) continue;
      const mid = ((((g.s0 + g.s1) / 2) % L) / L) * oldL;
      const o = old.find((x) => !x.gate && inRange(mid, x.s0, x.s1, oldL));
      if (o) { g.stage = o.stage; g.work = o.work; g.delivered = { ...o.delivered }; }
    }
    p.wall.gate = ((gate % L) + L) % L;
    p.wall.segs = segs;
    this.bus.emit('wall:progress', { plot: p.id });
  }

  /** 부지 모양이 바뀜 (꼭짓점·변 끌기): 문은 둘레 비율대로 옮기고 길에 닿는 변으로, 구간은 진행을 물려받아 다시 나눈다 */
  reshape(p: PlotState) {
    const c = this.paths.get(p.id);
    if (p.wall.type === 'none') { this.paths.delete(p.id); return; }
    const oldL = c?.path.length ?? this.path(p).length;
    const frac = oldL > 0 ? p.wall.gate / oldL : 0;
    this.paths.delete(p.id);
    const L = this.path(p).length;
    this.relayout(p, this.clampGate(p, frac * L), oldL, L);
  }

  /** 길이 바뀜: 문 가능 변을 다시 */
  roadsChanged() { for (const c of this.paths.values()) c.gateOk = null; }

  /** 둘레를 구간으로: 문 → 문 끝부터 한 바퀴 */
  private layout(p: PlotState, gate: number): WallSeg[] {
    const def = wallDef(p.wall.type), L = this.path(p).length;
    const gw = Math.min(def.gate.width, L * 0.3);
    const g0 = gate - gw / 2, g1 = gate + gw / 2;
    const rest = L - gw;
    const n = Math.max(1, Math.round(rest / def.segLen));
    const segs: WallSeg[] = [{ s0: g0, s1: g1, gate: true, stage: 0, work: 0, delivered: {} }];
    for (let i = 0; i < n; i++) segs.push({ s0: g1 + (rest * i) / n, s1: g1 + (rest * (i + 1)) / n, stage: 0, work: 0, delivered: {} });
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
          const got = this.crew.autoSupply ? want : this.stock.withdraw(res, want);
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
    const w = this.path(p);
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

function inRange(s: number, a: number, b: number, L: number) {
  const x = ((s - a) % L + L) % L;
  return x <= b - a;
}

/** 다각형을 d만큼 안쪽으로 (꼭짓점은 이웃 변 법선 평균, 마이터 2배까지) */
export function inset(poly: P2[], d: number): P2[] {
  if (d <= 0) return poly.slice();
  const n = poly.length;
  const normals: P2[] = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    let nx = -(bz - az) / l, nz = (bx - ax) / l;
    const mx = (ax + bx) / 2 + nx * 0.05, mz = (az + bz) / 2 + nz * 0.05;
    if (!inPoly(poly, mx, mz)) { nx = -nx; nz = -nz; }
    normals.push([nx, nz]);
  }
  return poly.map(([x, z], i) => {
    const a = normals[(i + n - 1) % n], b = normals[i];
    let mx = a[0] + b[0], mz = a[1] + b[1];
    const l = Math.hypot(mx, mz);
    if (l < 1e-6) return [x + b[0] * d, z + b[1] * d] as P2;
    mx /= l; mz /= l;
    const cos = Math.max(0.5, mx * b[0] + mz * b[1]);
    return [x + (mx * d) / cos, z + (mz * d) / cos] as P2;
  });
}
