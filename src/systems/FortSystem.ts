import { simRandom } from '../core/simRng';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { System } from '../core/Game';
import { bboxOf, pointInPoly, signedArea } from '../core/geom';
import { hostile } from '../data/combat';
import type { ResourceId } from '../data/resources';
import { FORT_OWNER, FORT_PARTS, FORT_RULES, FORTS, GATE_STAGES, fortDef, type FortDef, type FortId, type FortStage } from '../data/walls';
import type { FortGate, FortLine, FortPart, FortPartKind, FortSeg, P2 } from '../entities/Fort';
import { nearestOnPoly, polyLengths, resample, segIntersect, spline } from '../entities/Road';
import type { Terrain } from '../world/Terrain';
import type { Occupancy } from './Occupancy';

export type Mat = Partial<Record<ResourceId, number>>;

/** 성벽 선의 셈 결과 (저장하지 않는다) */
export interface FortGeo {
  pts: P2[];
  len: number;
  step: number;
  closed: boolean;
  /** 표본마다 바깥쪽 단위 벡터 · 진행 방향 */
  nx: Float32Array; nz: Float32Array; tx: Float32Array; tz: Float32Array;
  /** 표본마다 고른 땅 높이 (둘레 평균) */
  gy: Float32Array;
  box: { x0: number; z0: number; x1: number; z1: number };
  /** 안쪽 판정용 성긴 다각형 */
  poly: P2[];
}
export interface WallPoint { x: number; z: number; nx: number; nz: number; tx: number; tz: number; gy: number }
/** 단면: 바깥쪽이 + (성벽 선 = 0) */
export interface FortProfile { outBase: number; outTop: number; inTop: number; inBase: number }
export const fortProfile = (d: FortDef): FortProfile => {
  const h = d.baseW / 2;
  return d.topW > 0 ? { outBase: h, outTop: h - d.batter, inTop: h - d.batter - d.topW, inBase: -h } : { outBase: h, outTop: h, inTop: -h, inBase: -h };
};

export interface FortPlan {
  pts: P2[];
  closed: boolean;
  len: number;
  /** 표본마다 지을 수 없는 까닭 (없으면 null) */
  bad: (string | null)[];
  ok: boolean;
  reason: string;
  gates: number[];
  chis: number[];
  mat: Mat;
  labor: number;
  days: number;
  hallInside: boolean;
}

/** 지금 공사하는 자리 (인부 그림) */
export interface FortSite { line: FortLine; s0: number; s1: number; act: FortStage['act']; stage: string; frac: number; type: FortId; at: 'seg' | 'gate' | 'part' | 'moat' | 'repair'; seg?: number; u?: number }

const OCC_BASE = FORT_OWNER;
const TYPES = Object.keys(FORTS) as FortId[];
const sm = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * 성벽 (읍성 성곽) — data/walls.
 * - 놓기: 길처럼 점을 찍은 곡선. 구간(4m)마다 공정·내구도를 따로 센다. 길이 지나는 곳에 성문을 제안한다.
 * - 공사: 마을 어른 수에 따른 인부가 낮에 앞 구간부터. 단계를 시작할 때 자재를 창고에서 꺼낸다 (모자라면 기다린다).
 * - 성문: 평소 열림, 적이 다가오면 닫히고 아군이 곁에 오면 열린다 (적이 코앞이면 안 연다). 손으로 여닫을 수도 있다.
 * - 내구도: 0이면 무너져 지나갈 수 있다. 목책은 썩고 불에 탄다. 적이 물러나면 인부가 고친다.
 * - 점유: 지어진 구간·닫힌 성문이 길찾기를 막는다. 닫힌 성이면 성문 앞으로 돌아가게 한다 (redirect).
 */
export class FortSystem implements System {
  readonly name = 'fort';
  private geos = new Map<number, FortGeo>();
  private dirty = new Set<number>();
  private sealed = new Map<number, boolean>();
  private runCache = new Map<number, { a: number; b: number }[]>();
  private rasterSig = new Map<number, string>();
  private gateT = 0;
  private slowT = 0;
  private day = -1;
  private clock = 0;
  private hitAt = new Map<number, number>();
  /** 지금 공사하는 자리 · 자재가 모자란 줄 */
  sites: FortSite[] = [];
  stalled = new Map<number, Mat>();
  private retry = new Map<number, number>();
  /** 해자 파인 정점 (줄 id → 정점 · 깊이 · 구간) */
  private moats = new Map<number, { k: number; d: number; seg: number }[]>();
  /** 읍성 줄 (관아가 안에 있는 닫힌 성) */
  private eupseongs: FortLine[] = [];

  // ── main이 잇는 것 ──
  /** 자재 꺼내기 (다 있을 때만 꺼내고 참) */
  take: (mat: Mat) => boolean = () => true;
  /** 자재가 저절로 채워지는가 (디버그) */
  crewCount: () => number = () => FORT_RULES.crew;
  /** 공사 빠르기 (배속 × 수정자) */
  speed: (type: FortId) => number = () => 1;
  /** 수정자 (fort.hp 등) */
  apply: (key: string, base: number) => number = (_k, b) => b;
  roads: () => { pts: P2[]; w: number }[] = () => [];
  halls: () => { x: number; z: number; faction?: string }[] = () => [];
  plotAt: (x: number, z: number) => boolean = () => false;
  /** 낮 시각 검사를 건너뛴다 (디버그·e2e) */
  allDay = false;

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private bus: EventBus) {
    bus.on('terrain:changed', ({ x0, z0, x1, z1 }) => {
      for (const l of this.lines) {
        const g = this.geos.get(l.id);
        if (g && g.box.x1 > x0 && g.box.x0 < x1 && g.box.z1 > z0 && g.box.z0 < z1) this.reground(g);
      }
    });
  }

  get lines(): FortLine[] { return this.state.forts.lines; }
  line(id: number | undefined) { return id == null ? undefined : this.lines.find((l) => l.id === id); }

  // ── 선 ──

  geo(l: { id: number; pts: P2[]; closed: boolean }): FortGeo {
    let g = this.geos.get(l.id);
    if (!g || g.pts !== l.pts) { g = this.makeGeo(l.pts, l.closed); this.geos.set(l.id, g); }
    return g;
  }

  makeGeo(pts: P2[], closed: boolean): FortGeo {
    const n = pts.length, acc = polyLengths(pts), len = acc[n - 1] || 1e-6;
    const g: FortGeo = {
      pts, len, step: len / Math.max(1, n - 1), closed,
      nx: new Float32Array(n), nz: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n), gy: new Float32Array(n),
      box: bboxOf(pts, 16), poly: pts.filter((_, i) => i % 3 === 0 && i < n - 1),
    };
    // 바깥쪽: 닫힌 성은 넓이 부호로, 열린 성벽은 관아 반대쪽
    let sign = 1;
    if (closed) sign = signedArea(pts.slice(0, -1)) > 0 ? 1 : -1;
    else {
      const h = this.halls()[0], m = pts[Math.floor(n / 2)];
      if (h) {
        const a = pts[0], b = pts[n - 1], dx = b[0] - a[0], dz = b[1] - a[1];
        // 왼쪽 법선(dz, −dx)이 관아를 향하면 뒤집는다
        sign = dz * (h.x - m[0]) - dx * (h.z - m[1]) > 0 ? -1 : 1;
      }
    }
    for (let i = 0; i < n; i++) {
      const a = closed ? pts[(i - 1 + n - 1) % (n - 1)] : pts[Math.max(0, i - 1)];
      const b = closed ? pts[(i + 1) % (n - 1)] : pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
      g.tx[i] = dx / d; g.tz[i] = dz / d;
      g.nx[i] = (dz / d) * sign; g.nz[i] = (-dx / d) * sign;
    }
    // 닫힌 성: 법선이 정말 밖을 보는지 한 점으로 확인 (signedArea 부호 약속과 무관하게)
    if (closed) {
      const i = Math.floor(n / 3), x = pts[i][0] + g.nx[i] * 1.5, z = pts[i][1] + g.nz[i] * 1.5;
      if (pointInPoly(x, z, pts)) for (let k = 0; k < n; k++) { g.nx[k] = -g.nx[k]; g.nz[k] = -g.nz[k]; }
    }
    this.reground(g);
    return g;
  }

  /** 땅 높이를 둘레 평균으로 고른다 (성벽 윗면이 잔굴곡을 타지 않게) */
  private reground(g: FortGeo) {
    const n = g.pts.length, raw = g.pts.map(([x, z]) => this.terrain.heightAt(x, z));
    const R = 5;
    for (let i = 0; i < n; i++) {
      let s = 0, w = 0;
      for (let k = -R; k <= R; k++) {
        const j = g.closed ? (i + k + (n - 1) * 2) % (n - 1) : Math.max(0, Math.min(n - 1, i + k));
        const q = R + 1 - Math.abs(k); s += raw[j] * q; w += q;
      }
      g.gy[i] = s / w;
    }
  }

  /** 닫힌 성은 돌려 맞추고, 열린 성벽은 끝에서 멈춘다 */
  wrap(l: { id: number; pts: P2[]; closed: boolean }, s: number) {
    const L = this.geo(l).len;
    return l.closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
  }
  /** a에서 b까지 가까운 쪽 거리 (부호) */
  delta(l: FortLine, a: number, b: number) {
    const L = this.geo(l).len;
    let d = b - a;
    if (l.closed) { d = ((d % L) + L) % L; if (d > L / 2) d -= L; }
    return d;
  }

  at(l: { id: number; pts: P2[]; closed: boolean }, s: number): WallPoint { return this.pointOf(this.geo(l), s); }
  pointOf(g: FortGeo, s: number): WallPoint {
    const L = g.len;
    s = g.closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
    const f = s / g.step, i = Math.min(g.pts.length - 2, Math.floor(f)), t = Math.min(1, f - i), j = i + 1;
    const mix = (a: Float32Array) => a[i] + (a[j] - a[i]) * t;
    let nx = mix(g.nx), nz = mix(g.nz);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    let tx = mix(g.tx), tz = mix(g.tz);
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    return { x: g.pts[i][0] + (g.pts[j][0] - g.pts[i][0]) * t, z: g.pts[i][1] + (g.pts[j][1] - g.pts[i][1]) * t, nx, nz, tx, tz, gy: mix(g.gy) };
  }
  /** 선에서 (s, 바깥 u)만큼 비킨 자리 */
  off(l: FortLine, s: number, u: number): [number, number] { const p = this.at(l, s); return [p.x + p.nx * u, p.z + p.nz * u]; }

  /** 가장 가까운 선 위 자리 · 바깥 거리 (+ 밖) */
  nearest(l: FortLine, x: number, z: number): { s: number; u: number; d: number } {
    const g = this.geo(l), r = nearestOnPoly(g.pts, x, z), p = this.pointOf(g, r.s);
    return { s: r.s, u: (x - p.x) * p.nx + (z - p.z) * p.nz, d: r.d };
  }

  segAt(l: FortLine, s: number): number {
    s = this.wrap(l, s);
    let lo = 0, hi = l.segs.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (l.segs[m].s1 < s) lo = m + 1; else hi = m; }
    return lo;
  }
  gate(l: FortLine, id: number | undefined) { return id == null ? undefined : l.gates.find((g) => g.id === id); }

  stagesOf(seg: FortSeg): FortStage[] { return seg.gate != null ? GATE_STAGES.filter((s) => s.id !== 'tower' || fortDef(seg.type).gate.tower) : fortDef(seg.type).stages; }
  gateStages(l: FortLine, g: FortGate) { const s = l.segs.find((q) => q.gate === g.id); return s ? this.stagesOf(s) : GATE_STAGES; }
  done(l: FortLine, seg: FortSeg): boolean { return (seg.gate != null ? this.gate(l, seg.gate)?.stage ?? 0 : seg.stage) >= this.stagesOf(seg).length; }
  /** 진행 0~1 (노동 몫) */
  progressOf(l: FortLine, seg: FortSeg): number {
    const st = this.stagesOf(seg), o = seg.gate != null ? this.gate(l, seg.gate)! : seg;
    let p = 0;
    const all = st.reduce((a, s) => a + s.share, 0);
    st.forEach((s, k) => { if (k < o.stage) p += s.share; else if (k === o.stage) p += s.share * o.work; });
    return Math.min(1, p / all);
  }
  /** 성벽 전체 진행 */
  progress(l: FortLine) { let a = 0, b = 0; for (const s of l.segs) { const L = s.s1 - s.s0; a += L * this.progressOf(l, s); b += L; } return b ? a / b : 0; }
  complete(l: FortLine) { return l.segs.every((s) => this.done(l, s)); }

  // ── 내구도 ──

  maxHp(l: FortLine, seg: FortSeg): number {
    const full = (t: FortId) => this.apply('fort.hp', fortDef(t).hpPerM * (seg.s1 - seg.s0));
    if (this.done(l, seg) && !seg.from) return full(seg.type);
    const grown = full(seg.type) * this.progressOf(l, seg);
    return Math.max(1, seg.from ? Math.max(full(seg.from) * FORT_RULES.upgradeWeak, grown) : grown);
  }
  hpRatio(l: FortLine, seg: FortSeg) { return seg.hp == null ? 1 : Math.max(0, Math.min(1, seg.hp / this.maxHp(l, seg))); }
  gateMax(l: FortLine, g: FortGate) { const s = l.segs.find((q) => q.gate === g.id); return this.apply('fort.hp', fortDef(s?.type ?? l.type).gate.hp); }
  gateRatio(l: FortLine, g: FortGate) { return g.hp == null ? 1 : Math.max(0, Math.min(1, g.hp / this.gateMax(l, g))); }

  /** 성벽 구간 때리기 (kind: 공격 종류 — data/walls dmg) → 실제 피해 */
  damage(l: FortLine, i: number, amount: number, kind: string): number {
    const seg = l.segs[i];
    if (!seg) return 0;
    if (seg.gate != null) { const g = this.gate(l, seg.gate); return g ? this.damageGate(l, g, amount * (kind === 'catapult' ? 0.5 : 1)) : 0; }
    if (seg.hp === 0) return 0;
    const m = this.maxHp(l, seg), d = amount * (fortDef(seg.from ?? seg.type).dmg[kind] ?? 1);
    if (d <= 0) return 0;
    seg.hp = Math.max(0, Math.min(m, seg.hp ?? m) - d);
    this.hitAt.set(l.id, this.clock);
    if (seg.hp <= 0) this.breach(l, i);
    else this.bus.emit('fort:progress', { line: l.id, seg: i });
    return d;
  }
  private breach(l: FortLine, i: number) {
    l.segs[i].hp = 0; l.segs[i].burn = undefined;
    this.touch(l);
    this.bus.emit('fort:progress', { line: l.id, seg: i });
    this.bus.emit('fort:breach', { line: l.id, seg: i });
  }
  damageGate(l: FortLine, g: FortGate, amount: number): number {
    if (g.hp === 0 || amount <= 0) return 0;
    const m = this.gateMax(l, g);
    g.hp = Math.max(0, Math.min(m, g.hp ?? m) - amount);
    this.hitAt.set(l.id, this.clock);
    if (g.hp <= 0) { g.burn = undefined; this.touch(l); this.bus.emit('fort:breach', { line: l.id, gate: g.id }); }
    this.bus.emit('fort:progress', { line: l.id, seg: l.segs.findIndex((s) => s.gate === g.id) });
    return amount;
  }
  /** 불붙이기 (불화살·횃불): 종류마다 붙을 확률 배율 */
  ignite(l: FortLine, i: number, chance: number, sec: number): boolean {
    const seg = l.segs[i];
    if (!seg) return false;
    if (seg.gate != null) {
      const g = this.gate(l, seg.gate);
      if (!g || g.hp === 0 || g.stage < 3 || g.burn || simRandom() > chance) return false;
      g.burn = sec; this.hitAt.set(l.id, this.clock);
      this.bus.emit('fort:progress', { line: l.id, seg: i });
      return true;
    }
    const k = fortDef(seg.from ?? seg.type).fire.catch;
    if (k <= 0 || seg.hp === 0 || seg.burn || !this.blocks(l, seg) || simRandom() > chance * k) return false;
    seg.burn = sec; this.hitAt.set(l.id, this.clock);
    this.bus.emit('fort:progress', { line: l.id, seg: i });
    return true;
  }
  burning(l: FortLine) { return l.segs.some((s) => s.burn) || l.gates.some((g) => g.burn); }

  // ── 막힘 ──

  /** 이 구간이 사람을 막는가 */
  blocks(l: FortLine, seg: FortSeg): boolean {
    if (seg.gate != null) { const g = this.gate(l, seg.gate); return !!g && g.stage >= 3 && !g.open && g.hp !== 0; }
    if (seg.hp === 0) return false;
    return !!seg.from || seg.stage >= 2;
  }
  /** 꺾은선 (ax,az)→(bx,bz)이 막힌 성벽을 가로지르는가 — 첫 자리 */
  crosses(ax: number, az: number, bx: number, bz: number): { line: FortLine; seg: number; s: number } | null {
    for (const l of this.lines) {
      const g = this.geo(l), B = g.box;
      if (Math.max(ax, bx) < B.x0 || Math.min(ax, bx) > B.x1 || Math.max(az, bz) < B.z0 || Math.min(az, bz) > B.z1) continue;
      let best: { line: FortLine; seg: number; s: number } | null = null, bt = 2;
      const x0 = Math.min(ax, bx) - g.step, x1 = Math.max(ax, bx) + g.step, z0 = Math.min(az, bz) - g.step, z1 = Math.max(az, bz) + g.step;
      for (let i = 0; i < g.pts.length - 1; i++) {
        const p = g.pts[i];
        if (p[0] < x0 || p[0] > x1 || p[1] < z0 || p[1] > z1) continue;
        const q = g.pts[i + 1], h = segIntersect(ax, az, bx, bz, p[0], p[1], q[0], q[1]);
        if (!h || h[0] >= bt) continue;
        const s = (i + h[1]) * g.step, k = this.segAt(l, s);
        if (!this.blocks(l, l.segs[k])) continue;
        bt = h[0]; best = { line: l, seg: k, s };
      }
      if (best) return best;
    }
    return null;
  }

  inside(l: FortLine, x: number, z: number) {
    if (!l.closed) return false;
    const g = this.geo(l);
    return x > g.box.x0 && x < g.box.x1 && z > g.box.z0 && z < g.box.z1 && pointInPoly(x, z, g.poly);
  }
  /** 이 자리를 감싼 닫힌 성 (공사가 끝난 것만 — any면 짓는 중도) */
  around(x: number, z: number, any = false): FortLine | undefined { return this.lines.find((l) => l.closed && (any || this.progress(l) > 0.98) && this.inside(l, x, z)); }
  isSealed(l: FortLine) { return this.sealed.get(l.id) ?? false; }
  /** 적이 다가오면 닫힐 성인가 (지금 성문이 열려 있어도) — 무너진 곳이 없고 모두 막힌 닫힌 성 */
  closable(l: FortLine) {
    return l.closed && l.segs.every((s) => { if (s.gate != null) { const g = this.gate(l, s.gate); return !!g && g.stage >= 3 && g.hp !== 0 && g.manual !== 'open' && !g.forced; } return this.blocks(l, s); });
  }
  /** 읍성 (관아를 감싼 닫힌 성) */
  /** 관아를 품은 다 지은 닫힌 성 (읍성) 찾기 */
  private findEupseongs() { this.eupseongs = this.lines.filter((l) => l.closed && this.progress(l) > 0.98 && this.halls().some((h) => (h.faction ?? undefined) === (l.faction ?? undefined) && this.inside(l, h.x, h.z))); }
  eupseong(faction?: string): FortLine | undefined { return this.eupseongs.find((l) => (l.faction ?? undefined) === faction); }

  /**
   * 닫힌 성을 사이에 둔 길: 갈 수 없으면 자기 쪽 성문 앞(없으면 성벽 앞)으로. 막히지 않았으면 null.
   * systems/Movement가 길찾기 전에 묻는다.
   */
  redirect(x: number, z: number, tx: number, tz: number): [number, number] | null {
    for (const l of this.lines) {
      if (!l.closed || !this.sealed.get(l.id)) continue;
      const a = this.inside(l, x, z), b = this.inside(l, tx, tz);
      if (a === b) continue;
      const side = a ? -1 : 1;
      let best: [number, number] | null = null, bd = Infinity;
      for (const g of l.gates) {
        const p = this.at(l, g.s), d0 = fortDef(this.typeAt(l, g.s)).baseW / 2 + 3 + (g.ong && !a ? FORT_PARTS.ongseong.r + 3 : 0);
        const q: [number, number] = [p.x + p.nx * d0 * side, p.z + p.nz * d0 * side];
        const d = Math.hypot(q[0] - x, q[1] - z) + Math.hypot(q[0] - tx, q[1] - tz);
        if (d < bd) { bd = d; best = q; }
      }
      if (!best) { const n = this.nearest(l, x, z); best = this.off(l, n.s, side * (fortDef(this.typeAt(l, n.s)).baseW / 2 + 2)); }
      return best;
    }
    return null;
  }
  typeAt(l: FortLine, s: number): FortId { const seg = l.segs[this.segAt(l, s)]; return seg?.from ?? seg?.type ?? l.type; }

  // ── 윗면 (통로) ──

  /** 윗면 높이 (월드) */
  topY(l: FortLine, s: number, type?: FortId) { return this.at(l, s).gy + fortDef(type ?? this.typeAt(l, s)).height; }
  walkable(l: FortLine, seg: FortSeg) {
    const d = fortDef(seg.type);
    if (d.topW <= 0 || seg.from || !this.done(l, seg)) return false;
    return seg.gate != null ? d.gate.tower : this.hpRatio(l, seg) > FORT_RULES.walkMin;
  }
  /** 이어진 통로 구간들 [a, b] (닫힌 성이 온통 이어지면 [0, L] 하나) */
  runs(l: FortLine): { a: number; b: number }[] {
    let r = this.runCache.get(l.id);
    if (r) return r;
    r = [];
    let cur: { a: number; b: number; t: FortId } | null = null;
    for (const s of l.segs) {
      if (!this.walkable(l, s)) { if (cur) r.push(cur); cur = null; continue; }
      if (cur && cur.t === s.type) cur.b = s.s1; else { if (cur) r.push(cur); cur = { a: s.s0, b: s.s1, t: s.type }; }
    }
    if (cur) r.push(cur);
    // 닫힌 성: 끝과 처음을 잇는다 (b가 길이를 넘을 수 있다)
    const L = this.geo(l).len;
    if (l.closed && r.length > 1 && r[0].a < 0.01 && r[r.length - 1].b > L - 0.01 && this.typeAt(l, 0.1) === this.typeAt(l, L - 0.1)) { const f = r.shift()!; r[r.length - 1].b = L + f.b; }
    this.runCache.set(l.id, r);
    return r;
  }
  /** s가 든 통로 구간 (없으면 undefined) */
  runAt(l: FortLine, s: number) {
    s = this.wrap(l, s);
    const L = this.geo(l).len;
    return this.runs(l).find((r) => (s >= r.a - 0.01 && s <= r.b + 0.01) || (s + L >= r.a - 0.01 && s + L <= r.b + 0.01));
  }
  /** 같은 통로 구간 안에서 a → b로 가는 방향 거리 (못 가면 null) */
  along(l: FortLine, a: number, b: number): number | null {
    const r = this.runAt(l, a);
    if (!r) return null;
    const L = this.geo(l).len;
    if (l.closed && r.b - r.a >= L - 0.05) return this.delta(l, a, b);
    let x = this.wrap(l, a); if (x < r.a - 0.02) x += L;
    let y = this.wrap(l, b); if (y < r.a - 0.02) y += L;
    return y >= r.a - 0.02 && y <= r.b + 0.02 ? y - x : null;
  }
  /** 다 지은 등성 계단 자리들 */
  stairs(l: FortLine): number[] { return l.parts.filter((p) => p.kind === 'stair' && p.prog >= 1).map((p) => p.s); }
  /** 계단: 꼭대기 바깥 거리 · 바닥 바깥 거리 */
  stairSpan(l: FortLine, s: number) { const d = fortDef(this.typeAt(l, s)), P = fortProfile(d); return { top: P.inTop, foot: P.inTop - d.height * FORT_PARTS.stair.run }; }

  // ── 계획 ──

  plan(ctrl: P2[], type: FortId, opts: { autoChi?: boolean; faction?: string; free?: boolean; gates?: number; steep?: number } = {}): FortPlan {
    const R = FORT_RULES, d = fortDef(type);
    const c = ctrl.slice();
    const closed = c.length >= 4 && Math.hypot(c[0][0] - c[c.length - 1][0], c[0][1] - c[c.length - 1][1]) <= R.closeDist;
    if (closed) c[c.length - 1] = [c[0][0], c[0][1]];
    // 닫힌 성: 이음매가 꺾이지 않게 앞뒤 점을 겹쳐 곡선을 만들고 가운데만 쓴다
    let pts: P2[];
    if (closed) {
      pts = resample(closedSpline(c.slice(0, -1)), R.sampleStep);
      pts[pts.length - 1] = [pts[0][0], pts[0][1]];
    } else pts = spline(c, R.sampleStep);
    const g = this.makeGeo(pts, closed), len = g.len;
    const P = fortProfile(d);
    const hall = this.halls().find((h) => h.faction === opts.faction) ?? this.halls()[0];
    const bad = pts.map(([x, z], i): string | null => {
      if (!this.terrain.inBounds(x, z, 12)) return '지도 밖';
      if (this.terrain.isWater(x, z)) return '물을 건널 수 없음';
      if (this.terrain.slopeAt(x, z) > R.maxSlope * (opts.steep ?? 1)) return '너무 가파름';
      if (!opts.free) {
        if (!hall) return '관아가 있어야 지을 수 있음';
        if (Math.hypot(x - hall.x, z - hall.z) > R.hallRadius) return '관아에서 너무 멂';
      }
      for (const u of [0, P.outBase, P.inBase]) {
        const o = this.occ.ownerOf(this.occ.cellOf(x + g.nx[i] * u, z + g.nz[i] * u));
        if (o > 0) return '건물과 겹침';
        if (o < 0) return '담장·성벽과 겹침';
      }
      if (this.plotAt(x, z)) return '부지와 겹침';
      return null;
    });
    // 스스로 겹침 (열린 성벽이 제 몸을 지나감)
    for (let i = 0; i < pts.length - 1; i += 2) for (let j = i + 12; j < pts.length - 1; j += 2) {
      if (closed && i + pts.length - 1 - j < 12) continue;
      if (Math.abs(pts[i][0] - pts[j][0]) + Math.abs(pts[i][1] - pts[j][1]) < d.baseW * 0.9) { bad[i] ??= '성벽이 스스로 겹침'; }
    }
    // 성문: 길이 지나는 곳
    const gates: number[] = [];
    const w = R.gateWidth, room = w / 2 + 4;
    for (const r of this.roads()) for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      if (Math.max(a[0], b[0]) < g.box.x0 || Math.min(a[0], b[0]) > g.box.x1 || Math.max(a[1], b[1]) < g.box.z0 || Math.min(a[1], b[1]) > g.box.z1) continue;
      for (let k = 0; k + 1 < pts.length; k++) {
        const h = segIntersect(a[0], a[1], b[0], b[1], pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
        if (!h) continue;
        const s = Math.max(room, Math.min(len - room, (k + h[1]) * g.step));
        if (!gates.some((q) => Math.abs(q - s) < w + 6)) gates.push(s);
      }
    }
    if (closed && !gates.length) {
      // 길이 없으면 남쪽(+z)에 하나
      let best = room, bz = -Infinity;
      for (let i = 0; i < pts.length; i++) { const s = i * g.step; if (bad[i] || s < room || s > len - room) continue; if (pts[i][1] > bz) { bz = pts[i][1]; best = s; } }
      gates.push(best);
    }
    // AI 고을: 성문 수를 맞춰 고르게 (길이 없는 쪽에도)
    for (let k = 1, base = gates[0]; closed && opts.gates && gates.length < opts.gates && k < opts.gates; k++) {
      const s0 = (base + (k * len) / opts.gates) % len;
      for (const ds of [0, 6, -6, 12, -12]) {
        const s = Math.max(room, Math.min(len - room, s0 + ds)), i = Math.min(pts.length - 1, Math.round(s / g.step));
        if (bad[i] || gates.some((q) => Math.abs(q - s) < w + 14)) continue;
        gates.push(s); break;
      }
    }
    gates.sort((a, b) => a - b);
    const chis: number[] = [];
    if (opts.autoChi && d.topW > 0) {
      const sp = FORT_PARTS.chi.spacing, n = Math.max(1, Math.round(len / sp));
      for (let k = 0; k < n; k++) { const s = ((k + 0.5) * len) / n; if (gates.every((q) => Math.abs(q - s) > 12) && (closed || (s > 8 && s < len - 8))) chis.push(s); }
    }
    const mat: Mat = {};
    const add = (m: Mat, k: number) => { for (const [r, v] of Object.entries(m) as [ResourceId, number][]) mat[r] = (mat[r] ?? 0) + v * k; };
    const wall = Math.max(0, len - gates.length * w);
    add(d.mat, wall); add(d.gate.mat, gates.length); add(FORT_PARTS.chi.mat, chis.length);
    const labor = d.labor * wall + d.gate.labor * gates.length + FORT_PARTS.chi.labor * chis.length;
    const first = bad.find((b) => b) ?? null;
    const reason = len < 6 ? '너무 짧음' : first ?? '';
    const hallInside = closed && !!hall && pointInPoly(hall.x, hall.z, pts);
    return { pts, closed, len, bad, ok: !reason, reason, gates, chis, mat, labor, days: this.daysFor(labor, type), hallInside };
  }

  /** 노동 → 게임 날 (낮에만 일한다) */
  daysFor(labor: number, type: FortId) {
    const crew = Math.max(1, this.crewCount()), perDay = 720 * (FORT_RULES.workTo - FORT_RULES.workFrom);
    return labor / (crew * FORT_RULES.workRate * Math.max(0.01, this.speed(type)) * perDay);
  }

  /** 짓기 시작 → 성벽 id */
  commit(plan: FortPlan, type: FortId, opts: { faction?: string; done?: boolean } = {}): number {
    const st = this.state.forts, id = st.nextId++;
    const gates: FortGate[] = plan.gates.map((s) => ({ id: st.nextId++, s, w: FORT_RULES.gateWidth, stage: 0, work: 0, open: true }));
    const l: FortLine = { id, pts: plan.pts, closed: plan.closed, type, segs: [], gates, parts: [], faction: opts.faction, created: this.state.time };
    l.segs = this.segment(l, plan.len, type);
    st.lines.push(l);
    for (const s of plan.chis) l.parts.push({ kind: 'chi', s, prog: 0 });
    this.gateStairs(l);
    if (opts.done) this.finish(l);
    this.touch(l);
    this.bus.emit('fort:changed', { line: id });
    return id;
  }

  private segment(l: FortLine, len: number, type: FortId): FortSeg[] {
    const out: FortSeg[] = [];
    const fill = (a: number, b: number) => { const n = Math.max(1, Math.round((b - a) / FORT_RULES.segLen)); for (let k = 0; k < n; k++) out.push({ s0: a + ((b - a) * k) / n, s1: a + ((b - a) * (k + 1)) / n, type, stage: 0, work: 0 }); };
    let at = 0;
    for (const g of [...l.gates].sort((a, b) => a.s - b.s)) {
      if (g.s - g.w / 2 > at + 0.05) fill(at, g.s - g.w / 2);
      out.push({ s0: g.s - g.w / 2, s1: g.s + g.w / 2, type, stage: 0, work: 0, gate: g.id });
      at = g.s + g.w / 2;
    }
    if (len > at + 0.05) fill(at, len);
    return out;
  }

  /** 성문 곁 등성 계단 (올라설 수 있는 성벽만) — 저절로 딸려 온다 */
  private gateStairs(l: FortLine) {
    for (const g of l.gates) {
      if (fortDef(this.newTypeAt(l, g.s)).topW <= 0) continue;
      for (const k of [-1, 1]) {
        const s = this.wrap(l, g.s + k * FORT_PARTS.stair.gateOff);
        if (!l.parts.some((p) => p.kind === 'stair' && Math.abs(this.delta(l, p.s, s)) < 6)) l.parts.push({ kind: 'stair', s, prog: 0, auto: true });
      }
    }
    // 성문이 없어도 하나는
    if (!l.gates.length && fortDef(l.type).topW > 0 && !l.parts.some((p) => p.kind === 'stair')) l.parts.push({ kind: 'stair', s: this.geo(l).len / 2, prog: 0, auto: true });
  }
  private newTypeAt(l: FortLine, s: number) { return l.segs[this.segAt(l, s)]?.type ?? l.type; }

  /** 다 지은 상태로 (디버그·지역 불러오기) */
  finish(l: FortLine, opts: { moat?: boolean } = {}) {
    for (const s of l.segs) { if (s.gate == null) { s.stage = this.stagesOf(s).length; s.work = 0; s.from = undefined; s.hp = undefined; s.paid = undefined; } }
    for (const g of l.gates) { g.stage = this.gateStages(l, g).length; g.work = 0; g.hp = undefined; if (g.ong != null) g.ong = 1; }
    for (const p of l.parts) { p.prog = 1; p.hp = undefined; }
    if (l.moat && opts.moat !== false) { l.moat.prog = 1; this.digMoat(l, true); }
    if (l.nokgak != null) l.nokgak = 1;
    if (fortDef(l.type).topW > 0) l.stones ??= 120;
    this.touch(l);
    this.findEupseongs();
    this.bus.emit('fort:changed', { line: l.id });
  }

  remove(id: number) {
    const l = this.line(id);
    if (!l) return;
    if (l.moat) { l.moat.prog = 0; this.digMoat(l, true); }
    for (let k = 0; k < 16; k++) this.occ.clearWalls(OCC_BASE + id * 16 + k);
    this.state.forts.lines = this.lines.filter((q) => q !== l);
    this.geos.delete(id); this.sealed.delete(id); this.runCache.delete(id); for (let k = 0; k < 16; k++) this.rasterSig.delete(OCC_BASE + id * 16 + k); this.moats.delete(id); this.stalled.delete(id);
    this.eupT = 9;
    this.bus.emit('fort:changed', { line: id });
  }

  // ── 고치기·덧붙이기 (FactionController가 부른다) ──

  /** 개축: 다 지은 구간을 새 종류로 (한 구간씩 허물고 다시 쌓는다) */
  upgrade(id: number, type: FortId): string | null {
    const l = this.line(id);
    if (!l) return '성벽 없음';
    const rank = (t: FortId) => TYPES.indexOf(t);
    const list = l.segs.filter((s) => this.done(l, s) && !s.from && fortDef(s.type).upgradeTo?.includes(type));
    if (!list.length) return '바꿀 구간이 없음';
    for (const s of list) {
      if (rank(type) <= rank(s.type)) continue;
      if (s.gate != null) { const g = this.gate(l, s.gate)!; g.stage = 0; g.work = 0; g.hp = undefined; g.paid = false; s.type = type; continue; }
      s.from = s.type; s.type = type; s.stage = 0; s.work = 0; s.hp = undefined; s.paid = false; s.burn = undefined; s.charred = undefined;
    }
    l.type = type;
    this.gateStairs(l);
    this.touch(l);
    this.bus.emit('fort:changed', { line: id });
    return null;
  }

  /** 성문 더 내기 */
  addGate(id: number, s: number): string | null {
    const l = this.line(id);
    if (!l) return '성벽 없음';
    const L = this.geo(l).len, w = FORT_RULES.gateWidth;
    s = Math.max(w / 2 + 3, Math.min(L - w / 2 - 3, s));
    if (l.gates.some((g) => Math.abs(this.delta(l, g.s, s)) < w + 5)) return '다른 성문과 너무 가까움';
    if (l.parts.some((p) => p.kind === 'chi' && Math.abs(this.delta(l, p.s, s)) < FORT_PARTS.chi.w / 2 + w / 2 + 1)) return '치와 겹침';
    const a = s - w / 2, b = s + w / 2;
    const g: FortGate = { id: this.state.forts.nextId++, s, w, stage: 0, work: 0, open: true };
    const type = l.segs[this.segAt(l, s)].type;
    const out: FortSeg[] = [];
    let put = false;
    const push = () => { if (!put) { out.push({ s0: a, s1: b, type, stage: 0, work: 0, gate: g.id }); put = true; } };
    for (const q of l.segs) {
      if (q.s1 <= a + 1e-6) { out.push(q); continue; }
      if (q.s0 >= b - 1e-6) { push(); out.push(q); continue; }
      const keep = (q.s1 - q.s0), cut = (x0: number, x1: number) => { if (x1 - x0 > 0.15) out.push({ ...q, s0: x0, s1: x1, hp: q.hp == null ? undefined : (q.hp * (x1 - x0)) / keep }); else if (out.length && x0 <= a) out[out.length - 1].s1 = x1; };
      cut(q.s0, Math.min(q.s1, a));
      if (q.s1 >= b) { push(); cut(b, q.s1); }
    }
    push();
    // 자투리로 벌어진 틈 메우기
    for (let i = 1; i < out.length; i++) if (out[i].gate == null) out[i].s0 = out[i - 1].s1; else out[i - 1].s1 = out[i].s0;
    l.segs = out;
    l.gates.push(g);
    if (l.moat) l.moat.fill = l.segs.map(() => 0);
    this.moats.delete(l.id);
    this.gateStairs(l);
    this.touch(l);
    this.bus.emit('fort:changed', { line: id });
    return null;
  }

  /** 치 · 계단 · 망루 더하기 (그 자리에서 가까운 빈 곳) */
  addPart(id: number, kind: FortPartKind, s: number): string | null {
    const l = this.line(id);
    if (!l) return '성벽 없음';
    s = this.wrap(l, s);
    const d = fortDef(this.newTypeAt(l, s));
    if ((kind === 'chi' || kind === 'stair') && d.topW <= 0) return `${d.name}에는 놓을 수 없음`;
    const gap = kind === 'chi' ? FORT_PARTS.chi.w + 6 : kind === 'mangru' ? 8 : 5;
    if (l.parts.some((p) => p.kind === kind && Math.abs(this.delta(l, p.s, s)) < gap)) return '같은 시설과 너무 가까움';
    if (kind === 'chi' && l.gates.some((g) => Math.abs(this.delta(l, g.s, s)) < FORT_PARTS.chi.w / 2 + g.w / 2 + 2)) return '성문과 너무 가까움';
    if (kind === 'chi') { const P = fortProfile(d), [x, z] = this.off(l, s, P.outBase + FORT_PARTS.chi.d); if (this.terrain.isWater(x, z) || this.occ.ownerOf(this.occ.cellOf(x, z)) > 0) return '밖에 자리가 없음'; }
    l.parts.push({ kind, s, prog: 0 });
    this.touch(l);
    this.bus.emit('fort:changed', { line: id });
    return null;
  }
  addOngseong(id: number, gateId: number): string | null {
    const l = this.line(id), g = l && this.gate(l, gateId);
    if (!l || !g) return '성문 없음';
    if (!fortDef(this.newTypeAt(l, g.s)).gate.tower) return '토성·석축 성문에만';
    if (g.ong != null) return '이미 옹성이 있음';
    const P = fortProfile(fortDef(l.type)), R = FORT_PARTS.ongseong.r + 2;
    for (const [du, ds] of [[R, 0], [R * 0.7, R * 0.7], [R * 0.7, -R * 0.7]]) { const [x, z] = this.off(l, g.s + ds, P.outBase + du); if (this.terrain.isWater(x, z) || this.occ.ownerOf(this.occ.cellOf(x, z)) > 0) return '성문 밖에 자리가 없음'; }
    g.ong = 0; g.ongPaid = false;
    this.touch(l);
    this.bus.emit('fort:changed', { line: id });
    return null;
  }
  addMoat(id: number, stakes: boolean): string | null {
    const l = this.line(id);
    if (!l) return '성벽 없음';
    if (l.moat) { if (!stakes || l.moat.stakes) return '이미 해자가 있음'; l.moat.stakes = true; }
    else l.moat = { prog: 0, fill: l.segs.map(() => 0), stakes };
    this.bus.emit('fort:changed', { line: id });
    return null;
  }
  addNokgak(id: number): string | null {
    const l = this.line(id);
    if (!l) return '성벽 없음';
    if (l.nokgak != null) return '이미 녹각이 있음';
    l.nokgak = 0;
    this.bus.emit('fort:changed', { line: id });
    return null;
  }
  setGate(id: number, gateId: number, mode: 'open' | 'closed' | 'auto') {
    const l = this.line(id), g = l && this.gate(l, gateId);
    if (!l || !g) return;
    g.manual = mode === 'auto' ? undefined : mode;
    if (mode !== 'auto' && g.open !== (mode === 'open')) this.swing(l, g, mode === 'open');
  }

  // ── 해자 ──

  moatSpan(l: FortLine) { const P = fortProfile(fortDef(l.type)), M = FORT_PARTS.moat, a = P.outBase + M.offset; return { a, b: a + M.width, c: a + M.width / 2 }; }
  /** 이 구간의 해자가 파인 정도 0~1 (메운 만큼 뺀다) */
  moatOpen(l: FortLine, i: number): number {
    if (!l.moat) return 0;
    const n = l.segs.length, k = Math.max(0, Math.min(1, l.moat.prog * n - i));
    return k * (1 - (l.moat.fill[i] ?? 0));
  }
  private moatCells(l: FortLine) {
    let c = this.moats.get(l.id);
    if (c) return c;
    c = [];
    const g = this.geo(l), M = FORT_PARTS.moat, sp = this.moatSpan(l), t = this.terrain, seen = new Map<number, number>();
    const cell = t.cell;
    for (let s = 0; s < g.len; s += 0.7) {
      const p = this.pointOf(g, s), i = this.segAt(l, s);
      for (let u = sp.a - 1; u <= sp.b + 1; u += 0.7) {
        const x = p.x + p.nx * u, z = p.z + p.nz * u;
        const k = t.vertexOf(x, z), [vx, vz] = t.vertexPos(k);
        if (Math.abs(vx - x) > cell * 0.5 || Math.abs(vz - z) > cell * 0.5) continue;
        const uv = (vx - p.x) * p.nx + (vz - p.z) * p.nz, r = Math.abs(uv - sp.c);
        const f = 1 - sm(M.width / 2 - 1.3, M.width / 2 + 0.5, r);
        if (f <= 0.02) continue;
        const prev = seen.get(k);
        if (prev !== undefined) { if (c[prev].d < f) { c[prev].d = f; c[prev].seg = i; } continue; }
        // 다른 곳에서 판 땅(흙채취장·광산)·물은 건드리지 않는다
        if (t.dugAt(k) > 0.01 || t.isWater(vx, vz)) continue;
        seen.set(k, c.length);
        c.push({ k, d: f, seg: i });
      }
    }
    // 바닥이 물 높이 아래로 내려가지 않게
    for (const q of c) { const [x, z] = t.vertexPos(q.k); q.d = Math.min(q.d * M.depth, Math.max(0, t.heightAt(x, z) - 0.6)); }
    this.moats.set(l.id, c);
    return c;
  }
  /** 해자 깊이를 땅에 (바뀐 정점만) */
  digMoat(l: FortLine, all = false, only?: number) {
    if (!l.moat) return;
    const t = this.terrain;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const q of this.moatCells(l)) {
      if (!all && only !== undefined && Math.abs(q.seg - only) > 1) continue;
      const d = q.d * this.moatOpen(l, q.seg);
      if (Math.abs(t.dugAt(q.k) - d) < 0.03 && !(d === 0 && t.dugAt(q.k) !== 0)) continue;
      t.setDug(q.k, d);
      const [x, z] = t.vertexPos(q.k);
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    if (x0 <= x1) this.bus.emit('terrain:changed', { x0: x0 - 2, z0: z0 - 2, x1: x1 + 2, z1: z1 + 2 });
  }
  /** 해자 메우기 (공격하는 쪽) */
  fillMoat(l: FortLine, i: number, v: number) {
    if (!l.moat) return;
    const f = l.moat.fill[i] ?? 0, n = Math.min(1, f + v);
    l.moat.fill[i] = n;
    if (Math.floor(f * 6) !== Math.floor(n * 6) || n >= 1) { this.digMoat(l, false, i); this.bus.emit('fort:progress', { line: l.id, seg: i }); }
  }
  /** 성문 앞 해자 다리 (문이 열려 있을 때만) — 발밑 높이, 아니면 null */
  bridgeY(x: number, z: number): number | null {
    for (const l of this.lines) {
      if (!l.moat || l.moat.prog <= 0) continue;
      const B = this.geo(l).box;
      if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) continue;
      const sp = this.moatSpan(l);
      for (const g of l.gates) {
        if (!g.open) continue;
        const p = this.at(l, g.s), dx = x - p.x, dz = z - p.z;
        const u = dx * p.nx + dz * p.nz, v = dx * p.tx + dz * p.tz;
        if (Math.abs(v) > g.w / 2 + 0.4 || u < sp.a - 0.7 || u > sp.b + 0.7) continue;
        return this.bankY(l, g) + 0.12;
      }
    }
    return null;
  }
  bankY(l: FortLine, g: FortGate) {
    const sp = this.moatSpan(l), p = this.at(l, g.s);
    return (this.terrain.heightAt(p.x + p.nx * (sp.a - 1.2), p.z + p.nz * (sp.a - 1.2)) + this.terrain.heightAt(p.x + p.nx * (sp.b + 1.2), p.z + p.nz * (sp.b + 1.2))) / 2;
  }

  // ── 점유 ──

  /** 이 줄의 점유·통로를 다시 (다음 틱) */
  touch(l: FortLine) { this.dirty.add(l.id); this.runCache.delete(l.id); }
  rebuildAll() {
    this.geos.clear(); this.moats.clear(); this.sealed.clear(); this.runCache.clear(); this.rasterSig.clear(); this.stalled.clear();
    for (const l of this.lines) { if (l.moat) this.digMoat(l, true); this.sync(l); }
    this.eupT = 9;
  }
  /** 성벽 줄이 사라진 뒤 (새 장면) */
  reset() {
    for (const id of new Set([...this.geos.keys(), ...this.lines.map((l) => l.id)])) for (let k = 0; k < 16; k++) this.occ.clearWalls(OCC_BASE + id * 16 + k);
    this.geos.clear(); this.moats.clear(); this.sealed.clear(); this.runCache.clear(); this.rasterSig.clear(); this.stalled.clear(); this.eupseongs = []; this.sites = [];
  }

  private sync(l: FortLine) {
    const base = OCC_BASE + l.id * 16;
    const by = new Map<number, { lines: P2[][]; hw: number }>();
    const put = (k: number, hw: number, pts: P2[]) => { const e = by.get(k) ?? { lines: [], hw }; e.lines.push(pts); by.set(k, e); };
    const g = this.geo(l);
    // 이어진 막는 구간마다 한 줄. 성문 옆은 두께만큼 짧게 하고(둥근 끝이 문을 막지 않게) 문설주 벽을 따로 놓는다
    let run: { a: number; b: number; t: FortId } | null = null;
    const flush = (r: typeof run) => {
      if (!r) return;
      const hw = fortDef(r.t).baseW / 2 - 0.25;
      const nearGate = (s: number) => l.gates.some((q) => Math.abs(Math.abs(this.delta(l, q.s, s)) - q.w / 2) < 0.05);
      const a = r.a + (nearGate(r.a) ? Math.min(hw, (r.b - r.a) / 2) : 0), b = r.b - (nearGate(r.b) ? Math.min(hw, (r.b - r.a) / 2) : 0);
      const pts: P2[] = [];
      for (let s = a; s < b; s += 1) { const p = this.pointOf(g, s); pts.push([p.x, p.z]); }
      const e = this.pointOf(g, Math.max(a + 0.05, b)); pts.push([e.x, e.z]);
      put(TYPES.indexOf(r.t), hw, pts);
    };
    let sealed = l.closed;
    for (const s of l.segs) {
      const t = s.from ?? s.type;
      const blk = this.blocks(l, s);
      if (!blk) sealed = false;
      if (s.gate != null) {
        flush(run); run = null;
        const q = this.gate(l, s.gate)!, P = fortProfile(fortDef(t));
        if (q.stage >= 1) for (const k of [-1, 1]) put(8, 0.12, [this.off(l, q.s + k * (q.w / 2 + 0.3), P.outBase - 0.2), this.off(l, q.s + k * (q.w / 2 + 0.3), P.inBase + 0.2)]);
        if (blk) { const u = this.doorU(l, q.s); put(9, 0.25, [this.off(l, q.s - q.w / 2, u), this.off(l, q.s + q.w / 2, u)]); }
        // 옹성: 반원 (한쪽 옆이 트였다)
        if (q.ong != null && q.ong > 0.2) { const o = this.ongLine(l, q); if (o.length > 1) put(10, 0.9, o); }
        continue;
      }
      if (!blk) { flush(run); run = null; continue; }
      if (run && run.t === t) run.b = s.s1; else { flush(run); run = { a: s.s0, b: s.s1, t }; }
    }
    flush(run);
    const D = fortDef(l.type), P = fortProfile(D);
    for (const p of l.parts) {
      if (p.prog <= 0.15) continue;
      if (p.kind === 'chi') { const C = FORT_PARTS.chi, h = C.w / 2 - 1.2; for (const k of [-1, 0, 1]) put(11, 1.2, [this.off(l, p.s + k * h, P.outBase - 0.5), this.off(l, p.s + k * h, P.outTop + C.d - 1)]); }
      else if (p.kind === 'mangru') { const [x, z] = this.off(l, p.s, -D.baseW / 2 - FORT_PARTS.mangru.back); put(12, FORT_PARTS.mangru.w / 2, [[x, z], [x + 0.01, z]]); }
      else { const sp = this.stairSpan(l, p.s); if (sp.foot < P.inBase - 0.6) put(13, FORT_PARTS.stair.width / 2 - 0.1, [this.off(l, p.s, P.inBase + 0.2), this.off(l, p.s, sp.foot + 0.9)]); }
    }
    // 바뀐 묶음만 격자에 다시 찍는다 (성문이 여닫힐 때 몸통까지 다시 찍지 않게)
    for (let k = 0; k < 16; k++) {
      const e = by.get(k), sig = e ? `${e.hw}|${e.lines.map((q) => q.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`).join(' ')).join('|')}` : '';
      if (this.rasterSig.get(base + k) === sig) continue;
      this.rasterSig.set(base + k, sig);
      if (e) this.occ.setWalls(base + k, e.lines, e.hw); else this.occ.clearWalls(base + k);
    }
    this.sealed.set(l.id, sealed);
    this.runCache.delete(l.id);
  }
  /** 문짝이 달린 자리 (바깥쪽 가까이) */
  doorU(l: FortLine, s: number) { const D = fortDef(this.typeAt(l, s)); return D.topW > 0 ? fortProfile(D).outTop - 1.2 : 0; }
  /** 옹성 선: 성문 앞 반원, 왼쪽(−s)이 트였다 */
  ongLine(l: FortLine, g: FortGate): P2[] {
    const R = FORT_PARTS.ongseong.r, P = fortProfile(fortDef(l.type)), p = this.at(l, g.s), out: P2[] = [];
    const cx = p.x + p.nx * (P.outTop - 0.5), cz = p.z + p.nz * (P.outTop - 0.5);
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 0.72;
      const v = Math.cos(a) * R, u = Math.sin(a) * R;
      out.push([cx + p.tx * v + p.nx * u, cz + p.tz * v + p.nz * u]);
    }
    return out;
  }

  // ── 매 틱 ──

  private eupT = 9;
  update(dt: number): void {
    this.clock += dt;
    if (!this.lines.length) { this.sites = []; if (this.eupseongs.length) this.eupseongs = []; return; }
    if ((this.gateT += dt) >= 0.25) { this.gates(); this.gateT = 0; }
    if ((this.slowT += dt) >= 0.5) { this.fires(this.slowT); this.slowT = 0; }
    this.build(dt);
    const day = Math.floor(this.state.time);
    if (day !== this.day) { if (this.day >= 0) this.decay(Math.min(5, day - this.day)); this.day = day; }
    if (this.dirty.size) { for (const id of this.dirty) { const l = this.line(id); if (l) this.sync(l); } this.dirty.clear(); this.eupT = 9; }
    if ((this.eupT += dt) >= 2) {
      this.eupT = 0;
      this.findEupseongs();
    }
  }

  private swing(l: FortLine, g: FortGate, open: boolean) {
    g.open = open;
    this.touch(l);
    this.bus.emit('fort:gate', { line: l.id, gate: g.id, open });
  }

  /** 성문 여닫기: 적이 다가오면 닫고, 아군이 코앞이면 연다 */
  private gates() {
    const R = FORT_RULES, units = this.state.units;
    for (const l of this.lines) for (const g of l.gates) {
      if (g.stage < 3 || g.hp === 0) { if (!g.open) this.swing(l, g, true); continue; }
      const p = this.at(l, g.s);
      let foe = Infinity, friend = Infinity;
      for (const u of units) {
        const dx = u.x - p.x, dz = u.z - p.z;
        if (Math.abs(dx) > R.gateCloseR || Math.abs(dz) > R.gateCloseR || u.fallen || u.wall) continue;
        const d = Math.hypot(dx, dz);
        if (hostile(u.faction, l.faction)) { if (u.soldier && d < foe) foe = d; } else if (d < friend) friend = d;
      }
      if (g.forced && foe > R.gateCloseR) g.forced = undefined;
      const want = g.forced ? true : g.manual ? g.manual === 'open' : foe > R.gateCloseR ? true : friend < R.gateOpenR && foe > friend + 9;
      if (want !== g.open) this.swing(l, g, want);
    }
  }

  private fires(dt: number) {
    for (const l of this.lines) {
      l.segs.forEach((s, i) => {
        if (!s.burn) return;
        const F = fortDef(s.from ?? s.type).fire, m = this.maxHp(l, s);
        s.burn = s.burn - dt;
        s.hp = Math.min(m, s.hp ?? m) - F.burnPerSec * m * dt;
        this.hitAt.set(l.id, this.clock);
        // 옆 구간으로 번짐
        for (const k of [-1, 1]) {
          const j = l.closed ? (i + k + l.segs.length) % l.segs.length : i + k, q = l.segs[j];
          if (q && !q.burn && !q.charred && simRandom() < SPREAD * fortDef(q.from ?? q.type).fire.catch * dt) this.ignite(l, j, 1, s.burn > 10 ? s.burn : 10);
        }
        if (s.hp <= 0) { s.charred = true; this.breach(l, i); return; }
        if (s.burn <= 0) { s.burn = undefined; s.charred = true; }
        this.bus.emit('fort:progress', { line: l.id, seg: i });
      });
      for (const g of l.gates) if (g.burn) {
        g.burn -= dt;
        this.damageGate(l, g, this.gateMax(l, g) * GATE_BURN * dt);
        if (g.burn != null && g.burn <= 0) { g.burn = undefined; g.charred = true; }
      }
    }
  }

  /** 썩음 · 비에 깎임 (하루 한 번) */
  private decay(days: number) {
    for (const l of this.lines) l.segs.forEach((s) => {
      if (s.gate != null || !this.done(l, s) || s.hp === 0) return;
      const r = this.apply('fort.decay', fortDef(s.type).decayPerDay) * days;
      if (r <= 0) return;
      const m = this.maxHp(l, s);
      s.hp = Math.max(m * 0.25, (s.hp ?? m) - m * r);
    });
  }

  working() { return this.allDay || (this.state.clock >= FORT_RULES.workFrom && this.state.clock < FORT_RULES.workTo); }
  /** 적이 물러난 지 (초) */
  calm(l: FortLine) { return this.clock - (this.hitAt.get(l.id) ?? -1e9); }

  /** 공사: 인부를 두 자리로 나눠 앞에서부터 · 다 되면 부대 시설 · 그다음 수리 */
  private build(dt: number) {
    this.sites = [];
    if (!this.working()) return;
    const l = this.lines.find((q) => !q.faction && this.workLeft(q));
    // 다른 세력 성벽은 천천히 스스로 고친다
    for (const q of this.lines) if (q.faction && this.calm(q) > FORT_RULES.repairWait * 6) this.repair(q, dt * FORT_RULES.minCrew);
    if (!l) return;
    const under = this.calm(l) < FORT_RULES.repairWait;
    if (under) return;
    const power = this.crewCount() * FORT_RULES.workRate * dt;
    if (!l.noRepair && this.repair(l, power * 0.5)) { this.construct(l, power * 0.5); return; }
    this.construct(l, power);
  }

  private workLeft(l: FortLine) {
    return l.segs.some((s) => !this.done(l, s)) || l.parts.some((p) => p.prog < 1) || l.gates.some((g) => g.ong != null && g.ong < 1) || (l.moat && l.moat.prog < 1) || (l.nokgak != null && l.nokgak < 1)
      || (!l.noRepair && this.needsRepair(l));
  }
  needsRepair(l: FortLine) {
    return l.segs.some((s) => s.gate == null && this.done(l, s) && s.hp != null && this.hpRatio(l, s) < FORT_RULES.repairAt) || l.gates.some((g) => g.hp != null && this.gateRatio(l, g) < 0.999) || (l.moat?.fill.some((f) => f > 0.01) ?? false);
  }

  /** 자재: 이 단계 몫을 한 번에 꺼낸다. 모자라면 잠시 뒤 다시 */
  private pay(l: FortLine, mat: Mat): boolean {
    const m: Mat = {};
    for (const [k, v] of Object.entries(mat) as [ResourceId, number][]) { const q = this.apply('fort.cost', v); if (q > 0.01) m[k] = q; }
    if (l.faction || !Object.keys(m).length) return true;
    const at = this.retry.get(l.id) ?? 0;
    if (this.clock < at) return false;
    if (this.take(m)) { this.stalled.delete(l.id); return true; }
    this.stalled.set(l.id, m);
    this.retry.set(l.id, this.clock + FORT_RULES.matRetry);
    return false;
  }

  private construct(l: FortLine, power: number) {
    const todo: number[] = [];
    for (let i = 0; i < l.segs.length && todo.length < FORT_RULES.jobs; i++) if (!this.done(l, l.segs[i])) todo.push(i);
    if (todo.length) {
      for (const i of todo) {
        const seg = l.segs[i], d = fortDef(seg.type), len = seg.s1 - seg.s0;
        const isGate = seg.gate != null, o = isGate ? this.gate(l, seg.gate)! : seg;
        const st = this.stagesOf(seg)[o.stage];
        const mats = isGate ? d.gate.mat : d.mat, k = (st.mat ?? 0) * (isGate ? 1 : len);
        if (!o.paid) {
          const need: Mat = {};
          for (const [r, v] of Object.entries(mats) as [ResourceId, number][]) need[r] = v * k;
          if (!this.pay(l, need)) continue;
          o.paid = true;
        }
        const total = isGate ? d.gate.labor : d.labor * len;
        o.work += (power / todo.length) * this.speed(seg.type) / Math.max(1e-6, total * st.share);
        const before = this.blocks(l, seg);
        if (o.work >= 1) {
          o.stage++; o.work = 0; o.paid = false;
          if (this.done(l, seg) && !isGate) { seg.from = undefined; seg.hp = undefined; }
          this.touch(l);
        } else if (before !== this.blocks(l, seg)) this.touch(l);
        this.sites.push({ line: l, s0: seg.s0, s1: seg.s1, act: st.act, stage: st.id, frac: o.work, type: seg.type, at: isGate ? 'gate' : 'seg', seg: i });
        this.bus.emit('fort:progress', { line: l.id, seg: i });
      }
      return;
    }
    // 부대 시설: 차례로 하나씩
    const sp = this.speed(l.type);
    const part = l.parts.find((p) => p.prog < 1);
    if (part) {
      const D = FORT_PARTS[part.kind], auto = !!part.auto;
      if (!part.paid && !auto) { if (!this.pay(l, D.mat)) return; }
      part.paid = true;
      part.prog = Math.min(1, part.prog + (power * sp) / (D.labor * (auto ? 0.5 : 1)));
      const w = part.kind === 'chi' ? FORT_PARTS.chi.w / 2 : 1.5;
      this.sites.push({ line: l, s0: part.s - w, s1: part.s + w, act: part.kind === 'mangru' ? 'stake' : part.prog < 0.8 ? 'lay' : 'ram', stage: part.kind, frac: part.prog, type: l.type, at: 'part', u: part.kind === 'chi' ? fortDef(l.type).baseW / 2 + 2 : -fortDef(l.type).baseW / 2 - 2 });
      if (part.prog >= 1) this.touch(l); else if (part.prog > 0.15 && part.prog - (power * sp) / D.labor <= 0.15) this.touch(l);
      this.bus.emit('fort:progress', { line: l.id });
      return;
    }
    const g = l.gates.find((q) => q.ong != null && q.ong < 1);
    if (g) {
      if (!g.ongPaid) { if (!this.pay(l, FORT_PARTS.ongseong.mat)) return; g.ongPaid = true; }
      const b = g.ong!;
      g.ong = Math.min(1, b + (power * sp) / FORT_PARTS.ongseong.labor);
      this.sites.push({ line: l, s0: g.s - 6, s1: g.s + 6, act: 'lay', stage: 'ong', frac: g.ong, type: l.type, at: 'part', u: fortDef(l.type).baseW / 2 + FORT_PARTS.ongseong.r });
      if ((b <= 0.2 && g.ong > 0.2) || g.ong >= 1) this.touch(l);
      this.bus.emit('fort:progress', { line: l.id });
      return;
    }
    const len = this.geo(l).len;
    if (l.moat && l.moat.prog < 1) {
      const M = FORT_PARTS.moat, n = l.segs.length, b = l.moat.prog;
      l.moat.prog = Math.min(1, b + (power * sp) / ((M.laborPerM + (l.moat.stakes ? M.stakesLabor : 0)) * len));
      const i = Math.min(n - 1, Math.floor(l.moat.prog * n)), seg = l.segs[i];
      if (Math.floor(b * n * 5) !== Math.floor(l.moat.prog * n * 5) || l.moat.prog >= 1) { this.digMoat(l, l.moat.prog >= 1, i); this.bus.emit('fort:progress', { line: l.id, seg: i }); }
      this.sites.push({ line: l, s0: seg.s0, s1: seg.s1, act: 'dig', stage: 'moat', frac: l.moat.prog, type: l.type, at: 'moat', u: this.moatSpan(l).c });
      return;
    }
    if (l.nokgak != null && l.nokgak < 1) {
      if (l.nokgak === 0) { const m: Mat = {}; for (const [k, v] of Object.entries(FORT_PARTS.nokgak.mat) as [ResourceId, number][]) m[k] = v * len; if (!this.pay(l, m)) return; }
      const n = l.segs.length, b = l.nokgak;
      l.nokgak = Math.min(1, b + (power * sp) / (FORT_PARTS.nokgak.laborPerM * len));
      const i = Math.min(n - 1, Math.floor(l.nokgak * n)), seg = l.segs[i];
      if (Math.floor(b * n) !== i || l.nokgak >= 1) this.bus.emit('fort:progress', { line: l.id, seg: i });
      this.sites.push({ line: l, s0: seg.s0, s1: seg.s1, act: 'stake', stage: 'nokgak', frac: l.nokgak, type: l.type, at: 'moat', u: this.nokgakU(l) });
    }
  }
  /** 녹각 자리 (해자가 있으면 그 밖, 없으면 성벽 앞) */
  nokgakU(l: FortLine) { return l.moat ? this.moatSpan(l).b + 1.6 : fortDef(l.type).baseW / 2 + 5; }

  /** 수리: 내구도가 떨어진 구간·성문, 메워진 해자 */
  private repair(l: FortLine, power: number): boolean {
    if (this.calm(l) < FORT_RULES.repairWait) return false;
    const R = FORT_RULES;
    const g = l.gates.find((q) => q.hp != null && q.stage >= this.gateStages(l, q).length);
    if (g) {
      const d = fortDef(this.typeAt(l, g.s)).gate, m = this.gateMax(l, g), was = g.hp ?? 0;
      if (!g.paid) { const need: Mat = {}; for (const [k, v] of Object.entries(d.mat) as [ResourceId, number][]) need[k] = v * R.repairShare * (1 - was / m) * 0.5; if (!this.pay(l, need)) return false; g.paid = true; }
      g.hp = Math.min(m, was + (power / (d.labor * R.repairShare)) * m);
      if (g.hp >= m) { g.hp = undefined; g.paid = undefined; g.charred = undefined; }
      if (was <= 0 || !g.hp) this.touch(l);
      const i = l.segs.findIndex((s) => s.gate === g.id);
      this.sites.push({ line: l, s0: g.s - 1.5, s1: g.s + 1.5, act: 'stake', stage: 'repair', frac: this.gateRatio(l, g), type: l.type, at: 'repair', seg: i });
      this.bus.emit('fort:progress', { line: l.id, seg: i });
      return true;
    }
    // 고치기 시작한 구간(paid)을 먼저, 아니면 가장 많이 상한 구간
    let i = -1, low = R.repairAt;
    l.segs.forEach((s, k) => { if (s.gate != null || s.hp == null || !this.done(l, s)) return; const r = this.hpRatio(l, s) - (s.paid ? 10 : 0); if (r < low) { low = r; i = k; } });
    if (i >= 0) {
      const s = l.segs[i], d = fortDef(s.type), len = s.s1 - s.s0, m = this.maxHp(l, s), was = s.hp ?? 0;
      if (!s.paid) { const need: Mat = {}; for (const [k, v] of Object.entries(d.mat) as [ResourceId, number][]) need[k] = v * len * R.repairShare * (1 - was / m); if (!this.pay(l, need)) return false; s.paid = true; }
      s.hp = Math.min(m, was + ((power * this.speed(s.type)) / (d.labor * len * R.repairShare)) * m);
      if (s.hp >= m) { s.hp = undefined; s.paid = undefined; s.charred = undefined; this.touch(l); }
      else if (was <= 0 || (was / m <= R.walkMin && s.hp / m > R.walkMin)) this.touch(l);
      this.sites.push({ line: l, s0: s.s0, s1: s.s1, act: d.topW > 0 ? 'lay' : 'stake', stage: 'repair', frac: this.hpRatio(l, s), type: s.type, at: 'repair', seg: i });
      this.bus.emit('fort:progress', { line: l.id, seg: i });
      return true;
    }
    if (l.moat) {
      const k = l.moat.fill.findIndex((f) => f > 0.01);
      if (k >= 0) {
        const s = l.segs[k], b = l.moat.fill[k];
        l.moat.fill[k] = Math.max(0, b - power / (FORT_PARTS.moat.laborPerM * 0.5 * (s.s1 - s.s0)));
        if (Math.floor(b * 5) !== Math.floor(l.moat.fill[k] * 5) || !l.moat.fill[k]) this.digMoat(l, false, k);
        this.sites.push({ line: l, s0: s.s0, s1: s.s1, act: 'dig', stage: 'repair', frac: 1 - l.moat.fill[k], type: l.type, at: 'moat', u: this.moatSpan(l).c });
        return true;
      }
    }
    return false;
  }

  // ── 자동 성 (AI 지역 · 시험 장면) ──

  /** 관아 둘레를 도는 닫힌 성 계획: 물·가파른 곳·건물을 피해 반지름을 고른다 */
  autoRing(cx: number, cz: number, r0: number, type: FortId, opts: { faction?: string; autoChi?: boolean; rmax?: number; gates?: number; steep?: number } = {}): FortPlan | null {
    const hw = fortDef(type).baseW / 2 + 1;
    const okAt = (x: number, z: number) => {
      if (!this.terrain.inBounds(x, z, 16) || this.terrain.isWater(x, z) || this.terrain.slopeAt(x, z) > FORT_RULES.maxSlope * 0.8 * (opts.steep ?? 1) || this.plotAt(x, z)) return false;
      for (const [a, b] of [[0, 0], [hw, 0], [-hw, 0], [0, hw], [0, -hw]]) if (this.occ.ownerOf(this.occ.cellOf(x + a, z + b)) !== 0) return false;
      return true;
    };
    for (let grow = 0; grow < 8; grow++) {
      const N = 18, rs: number[] = [];
      const base = r0 + grow * 7;
      if (opts.rmax && base > opts.rmax) break;
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        let r = 0;
        for (let q = 0; q <= 16 && !r; q++) for (const sg of q ? [1, -1] : [1]) { const c = base + sg * q * 2.5; if (c > 22 && okAt(cx + Math.cos(a) * c, cz + Math.sin(a) * c)) { r = c; break; } }
        rs.push(r || base);
      }
      // 이웃과 고르게
      for (let it = 0; it < 2; it++) for (let k = 0; k < N; k++) { const m = (rs[(k + N - 1) % N] + rs[(k + 1) % N]) / 2; if (Math.abs(rs[k] - m) > 7) { const c = m + Math.sign(rs[k] - m) * 7, a = (k / N) * Math.PI * 2; if (okAt(cx + Math.cos(a) * c, cz + Math.sin(a) * c)) rs[k] = c; } }
      const ctrl: P2[] = rs.map((r, k) => [cx + Math.cos((k / N) * Math.PI * 2) * r, cz + Math.sin((k / N) * Math.PI * 2) * r]);
      ctrl.push([ctrl[0][0], ctrl[0][1]]);
      const p = this.plan(ctrl, type, { faction: opts.faction, autoChi: opts.autoChi, free: true, gates: opts.gates, steep: opts.steep });
      if (p.ok) return p;
    }
    return null;
  }
}

/** 불이 초당 옆 구간으로 번질 확률 · 성문이 타는 속도 (초당 내구도 몫) */
const SPREAD = 0.02;
const GATE_BURN = 0.01;

/** 점들을 지나는 닫힌 곡선 (첫 점 = 끝 점) */
function closedSpline(r: P2[]): P2[] {
  const n = r.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = r[(i + n - 1) % n], p1 = r[i], p2 = r[(i + 1) % n], p3 = r[(i + 2) % n];
    const k = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 2));
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push([out[0][0], out[0][1]]);
  return out;
}

export type { FortPart };
