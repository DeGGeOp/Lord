import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { area as polyArea, bboxOf, centroid, distToEdges, minWidth, offsetPoly, pointInPoly, polysOverlap, samplesIn, selfIntersects, signedArea, type P2 } from '../core/geom';
import { EARTH_RULES as R, EARTH_STAGES, FIELD_SLOPE, type EarthAct, type EarthKind } from '../data/earthworks';
import type { ResourceId } from '../data/resources';
import type { Bench, EarthDesign, EarthStair, Earthwork, EarthWall } from '../entities/Earthwork';
import type { Terrain } from '../world/Terrain';
import type { Occupancy } from './Occupancy';
import { clipHalf } from './LandSystem';

export type Mat = Partial<Record<ResourceId, number>>;
export interface EarthPlan extends EarthDesign { ok: boolean; reason: string; stone: number; /** + 남는 흙 / − 모자라는 흙 (자원) */ clay: number; labor: number; days: number }
/** 지금 공사 자리 (그림: 인부) */
export interface EarthSite { work: Earthwork; act: EarthAct; frac: number; stage: string }

/** 점유·길찾기 번호 (성벽 FORT_OWNER보다 작고 부지보다 크다) */
const OWNER = 400_000;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * 비탈 다루기 (data/earthworks): 축대 · 땅 깎기 · 계단식 논밭.
 * - 터(bench)마다 평평한 높이 y가 있다. 터보다 높은 땅은 지형 정점을 깎고(terrain.dug), 낮은 쪽은
 *   축대·계단식이면 돌벽 + 흙판(render/EarthworkRenderer), 땅 깎기면 지형 정점을 돋운다.
 * - 흙판 위 높이는 terrain.setPatches로 알려 준다 — 건물·사람·길찾기가 모두 같은 높이를 본다.
 * - 공사: 단계마다 자재를 한 번에 꺼내고 인부 노동을 쌓는다. 지형은 저장하지 않고 단계로 다시 깎는다.
 */
export class EarthworkSystem implements System {
  readonly name = 'earthworks';
  sites: EarthSite[] = [];
  stalled = new Map<number, Mat>();
  /** 마당 정점마다 적용한 정도를 끊어 적은 값 (바뀔 때만 지형을 다시) */
  private applied = new Map<number, string>();
  private retry = new Map<number, number>();
  /** 우리가 건드린 정점 (광산·흙채취가 판 자리는 건드리지 않는다) */
  private own = new Set<number>();
  private clock = 0;
  /** main이 잇는다 */
  crewCount: () => number = () => 3;
  /** 일 빠르기 (초당 노동 = 인부 × speed) */
  speed: () => number = () => 1;
  working: () => boolean = () => true;
  daySec = 720;
  take: (mat: Mat, why: string) => boolean = () => true;
  give: (res: ResourceId, amt: number, at: P2, why: string) => number = () => 0;
  /** 부지 다각형들 (field: 논·밭) */
  plots: () => { id: number; poly: P2[]; field: boolean }[] = () => [];
  onClear: (w: EarthDesign) => void = () => {};
  onDone: (w: Earthwork) => void = () => {};

  constructor(private state: GameState, private terrain: Terrain, private occ: Occupancy, private bus: EventBus) {}

  get list() { return this.state.earth.list; }
  get(id: number | null | undefined) { return this.list.find((w) => w.id === id); }
  ofPlot(plot: number) { return this.list.find((w) => w.plot === plot); }
  done(w: Earthwork) { return w.stage >= EARTH_STAGES[w.kind].length; }
  stagesOf(w: { kind: EarthKind }) { return EARTH_STAGES[w.kind]; }
  at(x: number, z: number) { return this.list.find((w) => w.benches.some((b) => pointInPoly(x, z, b.poly))); }

  // ── 설계 ──────────────────────────

  /** 다각형 안 땅의 평균 비탈 (가장 잘 맞는 평면) · 오르막 방향 */
  slopeOf(poly: readonly P2[]): { g: number; ux: number; uz: number } {
    const ps = samplesIn(poly, 2);
    const n = ps.length;
    if (n < 3) return { g: 0, ux: 1, uz: 0 };
    let mx = 0, mz = 0, mh = 0;
    const hs = ps.map(([x, z]) => this.terrain.heightAt(x, z));
    ps.forEach(([x, z], i) => { mx += x; mz += z; mh += hs[i]; });
    mx /= n; mz /= n; mh /= n;
    let xx = 0, zz = 0, xz = 0, xh = 0, zh = 0;
    ps.forEach(([x, z], i) => { const a = x - mx, b = z - mz, h = hs[i] - mh; xx += a * a; zz += b * b; xz += a * b; xh += a * h; zh += b * h; });
    const d = xx * zz - xz * xz;
    if (Math.abs(d) < 1e-6) return { g: 0, ux: 1, uz: 0 };
    const gx = (xh * zz - zh * xz) / d, gz = (zh * xx - xh * xz) / d, g = Math.hypot(gx, gz);
    return g < 1e-6 ? { g: 0, ux: 1, uz: 0 } : { g, ux: gx / g, uz: gz / g };
  }

  /** 두 점(벽 줄) + 깊이 쪽 점 → 네모 터 */
  static rect(a: P2, b: P2, c: P2): P2[] {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    const d = (c[0] - a[0]) * nx + (c[1] - a[1]) * nz;
    return [a, b, [b[0] + nx * d, b[1] + nz * d], [a[0] + nx * d, a[1] + nz * d]];
  }

  /** 축대 · 땅 깎기: 네모(또는 볼록 다각형) 터. lift = 저절로 잡은 높이에서 올리고 내리는 양 */
  plan(kind: 'terrace' | 'grade', poly: P2[], lift = 0): EarthPlan {
    const K = R[kind], t = this.terrain;
    const pts = samplesIn(poly, 1), hs = pts.map(([x, z]) => t.heightAt(x, z));
    if (poly.length < 3 || pts.length < 4) return this.fail(kind, '터가 너무 작음');
    const mean = hs.reduce((a, b) => a + b, 0) / hs.length;
    const edge = this.ring(poly, 0.4).map(([x, z]) => t.heightAt(x, z));
    // 깎는 흙과 메우는 흙이 비슷한 높이에서 시작해 벽(돋움) 한도에 맞춘다
    const low = kind === 'terrace' ? Math.min(...edge, ...hs) + R.terrace.maxWall : Math.min(...hs) + R.grade.maxFill;
    const y = r2(Math.min(mean, low - 0.02) + lift);
    const p = this.design(kind, [{ poly, y }]);
    if (!p.ok) return p;
    if (p.area < K.minArea || minWidth(poly) < K.minSide - 0.05) return { ...p, ok: false, reason: `터가 너무 좁음 (한 변 ${K.minSide}m · ${K.minArea}㎡ 이상)` };
    if (p.area > K.maxArea) return { ...p, ok: false, reason: `한 번에 ${K.maxArea}㎡까지` };
    if (kind === 'terrace') {
      if (p.high > R.terrace.maxWall + 0.05) return { ...p, ok: false, reason: `축대가 너무 높음 (${p.high.toFixed(1)}m > ${R.terrace.maxWall}m)` };
      if (p.high < R.wallMin) return { ...p, ok: false, reason: '평평한 땅 — 축대가 필요 없음' };
    } else {
      const fill = y - Math.min(...hs);
      if (fill > R.grade.maxFill + 0.05) return { ...p, ok: false, reason: `낮은 쪽을 너무 많이 메움 (${fill.toFixed(1)}m > ${R.grade.maxFill}m) — 축대를 쓰세요` };
      if (p.cut + p.fill < 3) return { ...p, ok: false, reason: '이미 평평함' };
    }
    if (p.deep > K.maxCut) return { ...p, ok: false, reason: `너무 깊이 깎음 (${p.deep.toFixed(1)}m > ${K.maxCut}m) — 깊이를 줄이세요` };
    return p;
  }

  /** 이 논·밭이 계단을 만들어야 할 만큼 가파른가 */
  needsTerrace(poly: readonly P2[], field: 'paddy' | 'dryfield') { return this.slopeOf(poly).g > FIELD_SLOPE[field]; }

  /** 계단식 논밭: 오르막을 가로질러 띠로 나눈다 */
  planField(poly: P2[], plot?: number): EarthPlan {
    const P = R.paddy, s = this.slopeOf(poly);
    if (s.g > P.maxSlope) return this.fail('paddy', `너무 가팔라 계단을 못 만듦 (비탈 ${s.g.toFixed(2)} > ${P.maxSlope})`);
    const ds = poly.map(([x, z]) => x * s.ux + z * s.uz), lo = Math.min(...ds), hi = Math.max(...ds);
    const w = Math.max(P.minStrip, P.riser / Math.max(0.05, s.g)), n = Math.max(1, Math.round((hi - lo) / w));
    const benches: Bench[] = [];
    for (let i = 0; i < n; i++) {
      let q: P2[] = poly.map((v) => [v[0], v[1]] as P2);
      const line = (d: number): [P2, P2] => { const o: P2 = [s.ux * d, s.uz * d]; return [o, [o[0] - s.uz, o[1] + s.ux]]; };
      const cut = (d: number, up: boolean) => {
        const [a, b] = line(d), side = (b[0] - a[0]) * (a[1] + s.uz - a[1]) - (b[1] - a[1]) * (a[0] + s.ux - a[0]) >= 0 ? 1 : -1;
        q = clipHalf(q, a, b, (up ? side : -side) as 1 | -1);
      };
      if (i > 0) cut(lo + ((hi - lo) * i) / n, true);
      if (i < n - 1) cut(lo + ((hi - lo) * (i + 1)) / n, false);
      if (q.length < 3 || polyArea(q) < 4) continue;
      const hs = samplesIn(q, 1).map(([x, z]) => this.terrain.heightAt(x, z));
      if (hs.length) benches.push({ poly: q, y: r2(hs.reduce((a, b) => a + b, 0) / hs.length) });
    }
    if (!benches.length) return this.fail('paddy', '너무 작음');
    const p = this.design('paddy', benches, plot);
    if (p.ok && p.high > P.maxWall + 0.05) return { ...p, ok: false, reason: `돌단이 너무 높음 (${p.high.toFixed(1)}m > ${P.maxWall}m)` };
    if (p.ok && p.deep > P.maxCut) return { ...p, ok: false, reason: '땅이 울퉁불퉁해 계단을 못 만듦' };
    return p;
  }

  private fail(kind: EarthKind, reason: string): EarthPlan {
    return { kind, benches: [], walls: [], face: 0, high: 0, cut: 0, fill: 0, deep: 0, area: 0, ok: false, reason, stone: 0, clay: 0, labor: 0, days: 0 };
  }

  /** 변마다 1m 간격 점 (바깥으로 out) */
  private ring(poly: P2[], out: number): P2[] {
    const res: P2[] = [], sg = signedArea(poly) > 0 ? 1 : -1;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L));
      const ox = ((b[1] - a[1]) / (L || 1)) * sg * out, oz = (-(b[0] - a[0]) / (L || 1)) * sg * out;
      for (let k = 0; k <= n; k++) res.push([a[0] + ((b[0] - a[0]) * k) / n + ox, a[1] + ((b[1] - a[1]) * k) / n + oz]);
    });
    return res;
  }

  private design(kind: EarthKind, benches: Bench[], plot?: number): EarthPlan {
    const t = this.terrain, stoneKind = kind !== 'grade';
    const out: EarthPlan = { ...this.fail(kind, ''), benches, ok: true };
    const bad = (why: string) => { if (out.ok) { out.ok = false; out.reason = why; } };
    const walls: EarthWall[] = [];
    for (const [bi, b] of benches.entries()) {
      if (selfIntersects(b.poly)) { bad('변이 꼬임'); return out; }
      out.area += polyArea(b.poly);
      for (const [x, z] of samplesIn(b.poly, 1)) {
        if (!t.inBounds(x, z, 6)) { bad('맵 밖'); return out; }
        if (t.isWater(x, z)) bad('물가');
        const d = t.heightAt(x, z) - b.y;
        if (d > 0) { out.cut += d; out.deep = Math.max(out.deep, d); } else out.fill -= d;
      }
      if (stoneKind) {
        // 돌벽: 변 바깥 땅(또는 아랫단)이 터보다 낮은 곳
        const sg = signedArea(b.poly) > 0 ? 1 : -1;
        b.poly.forEach((p0, i) => {
          const p1 = b.poly[(i + 1) % b.poly.length], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          if (L < 0.2) return;
          const n = Math.max(1, Math.round(L)), ox = ((p1[1] - p0[1]) / L) * sg, oz = (-(p1[0] - p0[0]) / L) * sg;
          const pt = (k: number): P2 => [p0[0] + ((p1[0] - p0[0]) * k) / n, p0[1] + ((p1[1] - p0[1]) * k) / n];
          const low = (k: number) => {
            const [x, z] = pt(k), qx = x + ox * 0.4, qz = z + oz * 0.4;
            for (const [oi, o] of benches.entries()) if (oi !== bi && pointInPoly(qx, qz, o.poly)) return o.y;
            return Math.min(t.heightAt(qx, qz), t.heightAt(x, z));
          };
          for (let k = 0; k < n; k++) {
            const ya = low(k), yb = low(k + 1), h = b.y - Math.min(ya, yb);
            if (h < R.wallMin) continue;
            // 바깥이 오른쪽에 오게
            const [A, B, a, c] = sg > 0 ? [pt(k), pt(k + 1), ya, yb] : [pt(k + 1), pt(k), yb, ya];
            walls.push({ a: [r2(A[0]), r2(A[1])], b: [r2(B[0]), r2(B[1])], ya: r2(Math.min(b.y - 0.1, a)), yb: r2(Math.min(b.y - 0.1, c)), y: b.y });
            out.high = Math.max(out.high, h);
            out.face += (L / n) * Math.max(0.2, b.y - (ya + yb) / 2 + R.footing * 0.5);
          }
        });
      }
      this.checkSite(kind, b.poly, plot, bad);
    }
    out.walls = walls;
    // 터 밖 산비탈 다듬기: 흙 양 · 이웃 건물·길을 무너뜨리지 않는가
    const A = t.cell * t.cell;
    this.eachVertex(benches, (_k, x, z) => {
      const h = t.heightAt(x, z);
      if (benches.some((b) => pointInPoly(x, z, b.poly))) return;
      const y = this.limit(kind, benches, x, z, h);
      if (h - y < 0.12) return;
      out.cut += (h - y) * A;
      out.deep = Math.max(out.deep, h - y);
      if (this.occ.blockedNear(x, z, 0.8, ['core', 'eave', 'clear', 'road', 'wall'])) bad('깎이는 비탈 위에 건물이나 길이 있음');
    });
    if (kind === 'terrace' && walls.length) {
      out.stair = this.stairFor(benches[0], walls);
      if (out.stair) out.face += (out.stair.y1 - out.stair.y0) * out.stair.run * 0.6;
    }
    const W = R.work;
    out.stone = stoneKind ? Math.max(1, Math.round(out.face * R.stonePerM2)) : 0;
    out.clay = Math.round((out.cut - out.fill) * R.clayPerM3);
    out.labor = Math.max(W.min, out.cut * W.cut + out.fill * W.fill + out.face * W.stone);
    out.days = out.labor / Math.max(1, this.crewCount() * this.speed() * this.daySec * 0.56);
    return out;
  }

  private checkSite(kind: EarthKind, poly: P2[], plot: number | undefined, bad: (why: string) => void) {
    const bb = bboxOf(poly);
    const s = this.occ.firstHit(poly, ['core', 'clear', 'wall', 'road']);
    if (s) bad(s.kind === 'road' ? '길과 겹침' : s.kind === 'wall' ? '담장·축대와 겹침' : '건물과 겹침');
    const shrunk = offsetPoly(poly, -0.05);
    for (const w of this.list) for (const b of w.benches) if (polysOverlap(shrunk, b.poly, bb, bboxOf(b.poly))) { bad(`다른 ${R[w.kind].name}와 겹침`); return; }
    if (kind !== 'paddy') for (const p of this.plots()) if (p.field && p.id !== plot && polysOverlap(shrunk, p.poly, bb, bboxOf(p.poly))) { bad('논·밭과 겹침'); return; }
  }

  /** 앞 벽의 가운데쯤에 돌계단 (땅이 너무 가파르면 없음 — 옆으로 드나든다) */
  private stairFor(b: Bench, walls: EarthWall[]): EarthStair | undefined {
    const S = R.stair, t = this.terrain;
    let best: { s: EarthStair; score: number } | undefined;
    const c = centroid(b.poly);
    for (const w of walls) {
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, n: P2 = [(w.b[1] - w.a[1]) / L, -(w.b[0] - w.a[0]) / L];
      const p: P2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], h = w.y - (w.ya + w.yb) / 2;
      if (h < S.from) continue;
      // 계단 폭만큼 곧은 벽이 있어야 한다
      const tx = -n[1], tz = n[0], hw = S.width / 2 + 0.4;
      if (![-hw, hw].every((d) => pointInPoly(p[0] + tx * d - n[0] * 0.3, p[1] + tz * d - n[1] * 0.3, b.poly) && !pointInPoly(p[0] + tx * d + n[0] * 0.3, p[1] + tz * d + n[1] * 0.3, b.poly))) continue;
      for (let run = 0.5; run <= S.maxRun; run += 0.25) {
        const x = p[0] + n[0] * run, z = p[1] + n[1] * run, g = t.heightAt(x, z);
        if (w.y - run * S.slope > g) continue;
        const poly: P2[] = [[p[0] + tx * hw + n[0] * 0.5, p[1] + tz * hw + n[1] * 0.5], [p[0] - tx * hw + n[0] * 0.5, p[1] - tz * hw + n[1] * 0.5], [x - tx * hw, z - tz * hw], [x + tx * hw, z + tz * hw]];
        if (run > 0.8 && this.occ.firstHit(poly, ['core', 'clear', 'wall', 'road'])) break;
        if (t.isWater(x, z) || t.slopeAt(x, z) > 0.8) break;
        const score = Math.hypot(p[0] - c[0], p[1] - c[1]) * 0.6 + run + (h < 1 ? 1 : 0);
        if (!best || score < best.score) best = { s: { p: [r2(p[0]), r2(p[1])], n: [n[0], n[1]], run: r2(run), y0: r2(g), y1: w.y }, score };
        break;
      }
    }
    return best?.s;
  }

  // ── 지형 ──────────────────────────

  private eachVertex(benches: Bench[], fn: (k: number, x: number, z: number) => void) {
    const t = this.terrain, B = bboxOf(benches.flatMap((b) => b.poly), R.bankReach);
    const i0 = Math.max(0, Math.floor((B.x0 + t.half) / t.cell)), i1 = Math.min(t.res - 1, Math.ceil((B.x1 + t.half) / t.cell));
    const j0 = Math.max(0, Math.floor((B.z0 + t.half) / t.cell)), j1 = Math.min(t.res - 1, Math.ceil((B.z1 + t.half) / t.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * t.res + i, i * t.cell - t.half, j * t.cell - t.half);
  }

  /** 정점 (x, z)의 끝 높이: 원래 높이 h를 터·비탈에 맞춰 깎는다 (땅 깎기는 메우기도) */
  private limit(kind: EarthKind, benches: Bench[], x: number, z: number, h: number): number {
    const t = this.terrain, flat = kind === 'grade' ? t.cell * 0.5 : t.cell * 1.42;
    let y = h;
    for (const b of benches) {
      const inside = pointInPoly(x, z, b.poly), d = inside ? 0 : distToEdges(x, z, b.poly);
      if (kind === 'grade') {
        if (d <= flat) return b.y;
      } else if (inside) { y = Math.min(y, b.y - 0.2); continue; }
      else if (d <= flat) { y = Math.min(y, b.y - 0.03); continue; }
      if (d <= R.bankReach) y = Math.min(y, b.y + (d - flat) * R.bank);
    }
    return y;
  }

  /** 공사로 땅 높이가 달라지는 자리인가 (나무 치우기) */
  touches(d: EarthDesign, x: number, z: number) {
    if (d.benches.some((b) => pointInPoly(x, z, b.poly) || distToEdges(x, z, b.poly) < 1.2)) return true;
    const s = d.stair;
    if (s) { const u = (x - s.p[0]) * s.n[0] + (z - s.p[1]) * s.n[1], v = Math.abs((x - s.p[0]) * -s.n[1] + (z - s.p[1]) * s.n[0]); if (u > -0.5 && u < s.run + 1 && v < R.stair.width / 2 + 0.8) return true; }
    const h = this.terrain.groundAt(x, z);
    return h - this.limit(d.kind, d.benches, x, z, h) > 0.15;
  }

  /** 단계에 맞춘 지형 정도: 깎기 · 메우기 (0~1, steps번에 나눠) */
  private level(w: Earthwork): [number, number] {
    const q = (v: number) => Math.floor(v * R.steps + 1e-6) / R.steps;
    const cut = w.stage > 0 ? 1 : q(w.work);
    if (w.kind !== 'grade') return [cut, 0];
    return [cut, w.stage > 1 ? 1 : w.stage === 1 ? q(w.work) : 0];
  }

  private apply(w: Earthwork) {
    const B = bboxOf(w.benches.flatMap((b) => b.poly), R.bankReach);
    const near = this.list.filter((o) => { const q = bboxOf(o.benches.flatMap((b) => b.poly), R.bankReach); return q.x0 <= B.x1 && q.x1 >= B.x0 && q.z0 <= B.z1 && q.z1 >= B.z0; });
    this.paint(w, near);
  }
  /** w 둘레 정점을 near의 공사들로 다시 셈 */
  private paint(w: Earthwork, near: Earthwork[]) {
    const t = this.terrain;
    let any = false;
    this.eachVertex(w.benches, (k, x, z) => {
      const orig = t.vertexY(k) + t.dugAt(k);
      let y = orig, soil = 0;
      for (const o of near) {
        const [c, f] = this.level(o), end = this.limit(o.kind, o.benches, x, z, y), d = end - y;
        if (Math.abs(d) < 0.03) continue;
        const v = d * (d < 0 ? c : f);
        if (Math.abs(v) < 0.01) continue;
        y += v;
        soil = Math.max(soil, o.kind === 'grade' ? 0.5 : 0.6);
      }
      const depth = orig - y;
      if (!soil && !this.own.has(k)) return;
      if (Math.abs(depth - t.dugAt(k)) < 1e-4 && soil === t.soilAt(k)) return;
      if (soil) this.own.add(k); else this.own.delete(k);
      t.setDug(k, depth);
      t.setSoil(k, soil);
      any = true;
    });
    if (any) { const b = bboxOf(w.benches.flatMap((q) => q.poly), R.bankReach + 2); this.bus.emit('terrain:changed', { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 }); }
  }

  /** 다 된 흙판을 지형 높이에 얹는다 */
  private patch() {
    const ps: { poly: P2[]; y: number; ramp?: { o: P2; n: P2; run: number; y0: number } }[] = [];
    for (const w of this.list) {
      if (!this.done(w) || w.kind === 'grade') continue;
      for (const b of w.benches) ps.push({ poly: b.poly, y: b.y });
      const s = w.stair;
      if (s) { const tx = -s.n[1] * (R.stair.width / 2), tz = s.n[0] * (R.stair.width / 2), ex = s.p[0] + s.n[0] * s.run, ez = s.p[1] + s.n[1] * s.run; ps.push({ poly: [[s.p[0] + tx, s.p[1] + tz], [s.p[0] - tx, s.p[1] - tz], [ex - tx, ez - tz], [ex + tx, ez + tz]], y: s.y1, ramp: { o: s.p, n: s.n, run: s.run, y0: s.y0 } }); }
    }
    this.terrain.setPatches(ps);
  }

  /** 벽을 점유·길찾기에 (공사 중에는 터 전체를 막아 둔다) */
  private block(w: Earthwork) {
    const id = OWNER + w.id;
    this.occ.releasePoly(id);
    this.occ.clearWalls(id);
    if (w.kind === 'paddy') return;
    if (!this.done(w)) { this.occ.occupyPoly(id, bboxPoly(w)); return; }
    if (w.kind === 'grade') return;
    const s = w.stair, S = R.stair, lines: P2[][] = [];
    for (const q of w.walls) {
      if (q.y - Math.min(q.ya, q.yb) < R.wallBlock) continue;
      const mx = (q.a[0] + q.b[0]) / 2, mz = (q.a[1] + q.b[1]) / 2;
      if (s && Math.abs((mx - s.p[0]) * -s.n[1] + (mz - s.p[1]) * s.n[0]) < S.width / 2 + 0.15 && Math.abs((mx - s.p[0]) * s.n[0] + (mz - s.p[1]) * s.n[1]) < 0.3) continue;
      lines.push([q.a, q.b]);
    }
    if (s && s.run > 1.2) for (const k of [-1, 1]) { const o = (S.width / 2 + 0.15) * k, tx = -s.n[1] * o, tz = s.n[0] * o; lines.push([[s.p[0] + tx, s.p[1] + tz], [s.p[0] + tx + s.n[0] * s.run * 0.7, s.p[1] + tz + s.n[1] * s.run * 0.7]]); }
    this.occ.setWalls(id, lines, 0.15);
  }

  // ── 명령 ──────────────────────────

  commit(plan: EarthPlan, plot?: number): Earthwork {
    const { ok: _o, reason: _r, stone: _s, clay: _c, labor: _l, days: _d, ...d } = plan;
    const w: Earthwork = { ...d, id: this.state.earth.nextId++, stage: 0, work: 0, plot };
    this.list.push(w);
    this.onClear(w);
    this.block(w);
    this.bus.emit('earth:changed', { id: w.id });
    return w;
  }

  /** 허물기 (위에 건물·부지가 있으면 까닭) */
  remove(id: number, force = false): string | null {
    const w = this.get(id);
    if (!w) return '없음';
    if (!force) {
      if (w.plot != null) return '계단식 논밭은 부지를 없애면 함께 헐린다';
      for (const b of w.benches) {
        const s = this.occ.index.query(bboxOf(b.poly), ['core']).find((q) => q.owner !== OWNER + w.id && polysOverlap(b.poly, q.pts));
        if (s) return '위에 있는 건물을 먼저 허물어야 함';
      }
      if (this.plots().some((p) => w.benches.some((b) => polysOverlap(offsetPoly(b.poly, -0.05), p.poly)))) return '위에 있는 부지를 먼저 없애야 함';
    }
    const st = EARTH_STAGES[w.kind].findIndex((q) => q.id === 'courses');
    if (st >= 0 && (w.stage > st || w.paid && w.stage === st)) this.give('stone', this.stoneOf(w) * R.salvage, centroid(w.benches[0].poly), '축대 허물기');
    const at = this.list.indexOf(w);
    const B = bboxOf(w.benches.flatMap((b) => b.poly), R.bankReach);
    this.list.splice(at, 1);
    this.occ.releasePoly(OWNER + id); this.occ.clearWalls(OWNER + id);
    this.patch();
    this.paint(w, this.list.filter((o) => { const q = bboxOf(o.benches.flatMap((b) => b.poly), R.bankReach); return q.x0 <= B.x1 && q.x1 >= B.x0 && q.z0 <= B.z1 && q.z1 >= B.z0; }));
    this.applied.delete(id); this.stalled.delete(id); this.retry.delete(id);
    this.bus.emit('terrain:changed', { x0: B.x0 - 2, z0: B.z0 - 2, x1: B.x1 + 2, z1: B.z1 + 2 });
    this.bus.emit('earth:changed', { id });
    return null;
  }

  /** 새 세상 */
  reset() { this.own.clear(); this.applied.clear(); this.stalled.clear(); this.retry.clear(); this.sites = []; this.terrain.setPatches([]); this.bus.emit('earth:changed', { id: 0 }); }
  /** 불러온 뒤: 지형·흙판·점유를 다시 */
  restore() {
    this.own.clear(); this.applied.clear(); this.stalled.clear(); this.retry.clear(); this.sites = [];
    for (const w of this.list) { this.apply(w); this.applied.set(w.id, this.level(w).join()); this.block(w); }
    this.patch();
    this.bus.emit('earth:changed', { id: 0 });
  }
  /** 바로 완공 (디버그·간추린 지역) */
  finish(w: Earthwork) { w.stage = EARTH_STAGES[w.kind].length; w.work = 0; w.paid = undefined; this.settle(w); }

  stoneOf(w: EarthDesign) { return Math.max(1, Math.round(w.face * R.stonePerM2)); }
  clayOf(w: EarthDesign) { return Math.round((w.cut - w.fill) * R.clayPerM3); }

  /** 단계마다: 노동 · 자재 */
  private need(w: Earthwork): { labor: number; mat: Mat } {
    const W = R.work, st = EARTH_STAGES[w.kind][w.stage], n = EARTH_STAGES[w.kind].length, min = W.min / n;
    if (st.id === 'base') return { labor: Math.max(min, w.cut * W.cut), mat: {} };
    if (st.id === 'courses') return { labor: Math.max(min, w.face * W.stone), mat: { stone: this.stoneOf(w) } };
    const c = this.clayOf(w);
    return { labor: Math.max(min, w.fill * W.fill), mat: c < 0 ? { clay: -c } : {} };
  }
  progress(w: Earthwork) { const n = EARTH_STAGES[w.kind].length; return Math.min(1, (w.stage + w.work) / n); }

  private settle(w: Earthwork) {
    this.apply(w);
    this.applied.set(w.id, this.level(w).join());
    this.block(w);
    this.patch();
    const b = bboxOf(w.benches.flatMap((q) => q.poly), 10);
    this.bus.emit('terrain:changed', { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
    this.bus.emit('earth:changed', { id: w.id });
    this.onDone(w);
  }

  update(dt: number) {
    this.clock += dt;
    this.sites = [];
    if (!this.list.length || !this.working()) return;
    const todo = this.list.filter((w) => !this.done(w)).slice(0, 2);
    const power = (this.crewCount() * this.speed() * dt) / Math.max(1, todo.length);
    for (const w of todo) {
      const st = EARTH_STAGES[w.kind][w.stage], N = this.need(w);
      if (!w.paid) {
        if (Object.keys(N.mat).length) {
          if (this.clock < (this.retry.get(w.id) ?? 0)) continue;
          if (!this.take(N.mat, `${R[w.kind].name} 공사`)) { this.stalled.set(w.id, N.mat); this.retry.set(w.id, this.clock + 3); continue; }
          this.stalled.delete(w.id);
        }
        w.paid = true;
      }
      w.work += power / N.labor;
      this.sites.push({ work: w, act: st.act, frac: Math.min(1, w.work), stage: st.name });
      if (w.work >= 1) {
        w.stage++; w.work = 0; w.paid = undefined;
        // 깎고 남은 흙은 창고로
        if (st.id === 'base') { const c = this.clayOf(w); if (c > 0) this.give('clay', c, centroid(w.benches[0].poly), '땅 깎기'); }
        if (this.done(w)) { this.settle(w); continue; }
      }
      const lv = this.level(w).join();
      if (this.applied.get(w.id) !== lv) { this.applied.set(w.id, lv); this.apply(w); }
      this.bus.emit('earth:progress', { id: w.id });
    }
  }
}

function bboxPoly(w: Earthwork): P2[] { return w.benches[0].poly; }
export const earthOwner = (id: number) => OWNER + id;
