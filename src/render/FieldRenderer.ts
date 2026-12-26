import * as THREE from 'three';
import { FIELD_LOOK, plotType } from '../data/plots';
import { offsetPoly, pointInPoly, type P2 } from '../core/geom';
import type { PlotState } from '../entities/Plot';
import type { PlotSystem } from '../systems/PlotSystem';
import type { Terrain } from '../world/Terrain';

/**
 * 논·밭 그리기 (생산은 경제 단계에서).
 * - 밭: 흙빛 바닥 + 가장 긴 변과 나란한 이랑(삼각 단면 띠)
 * - 논: 물빛 바닥 + 둘레 논둑 + 가장 긴 변과 나란한·직각인 논둑으로 다랑이 나누기
 * 부지 다각형을 그대로 쓰므로 곡선 부지에서도 경계를 따라 잘린다.
 */
export class FieldRenderer {
  readonly group = new THREE.Group();
  private ground: THREE.Mesh;
  private ridges: THREE.Mesh;
  private dirty = true;

  constructor(private terrain: Terrain, private plots: PlotSystem) {
    this.ground = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.ground.receiveShadow = true;
    this.ridges = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.ridges.castShadow = this.ridges.receiveShadow = true;
    for (const m of [this.ground, this.ridges]) { m.frustumCulled = false; this.group.add(m); }
  }

  /** 계단식 논밭의 단들 (null = 보통 밭 · 빈 목록 = 아직 돌단을 쌓는 중) */
  benchesOf: (p: PlotState) => P2[][] | null = () => null;
  /** 화전: 불이 번지는 차례 (0 아래 → 1 위) */
  frontOf: (p: PlotState) => (x: number, z: number) => number = () => () => 0;

  changed() { this.dirty = true; }

  frame() {
    if (!this.dirty) return;
    this.dirty = false;
    const gp: number[] = [], gc: number[] = [], rp: number[] = [], rc: number[] = [];
    for (const p of this.plots.plots) {
      const f = plotType(p.type).field;
      if (!f) continue;
      if (p.type === 'hwajeon') { this.swidden(p, gp, gc, rp, rc); continue; }
      const bs = this.benchesOf(p);
      if (!bs) this.build(p, p.poly, f, gp, gc, rp, rc);
      else for (const b of bs) this.build(p, b, f, gp, gc, rp, rc);
    }
    const put = (m: THREE.Mesh, pos: number[], col: number[]) => {
      m.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      m.geometry = g;
    };
    put(this.ground, gp, gc);
    put(this.ridges, rp, rc);
  }

  private h(x: number, z: number) { return Math.max(this.terrain.heightAt(x, z), 0.02); }

  /** 화전: 벤 자리 → 타는 중 → 검은 재 밭 (땅심이 빠지면 누렇게). 이랑 대신 드문 줄 + 타다 남은 둥치 */
  private swidden(p: PlotState, gp: number[], gc: number[], rp: number[], rc: number[]) {
    const S = FIELD_LOOK.swidden, w = p.swid, inner = offsetPoly(p.poly, -0.5), C = (h: number) => new THREE.Color(h);
    const rich = C(S.rich), poor = C(S.poor), green = C(S.green), char = C(S.char), log = C(S.log);
    const rnd = (k: number) => Math.abs(Math.sin(k * 127.1 + p.id * 311.7) * 43758.5453) % 1;
    const ok = w?.s === 'ok', f = this.frontOf(p), t = w?.s === 'burn' ? w.t : 0;
    const soil = rich.clone().lerp(poor, Math.max(0, Math.min(1, 1 - (w?.fert ?? 1))));
    const patchy = (x: number, z: number) => 0.88 + 0.24 * (Math.abs(Math.sin(x * 1.7 + z * 2.3) * 971.3) % 1);
    this.fill(inner, 0.04, (x, z) => (ok ? soil : f(x, z) < t ? char : green).clone().multiplyScalar(patchy(x, z)), gp, gc);
    const g = this.plots.frontDir(p), ux = -g[1], uz = g[0];
    if (ok) {
      const rcol = soil.clone().multiplyScalar(1.5);
      for (const [i, [a, b]] of this.hatch(inner, ux, uz, S.rowGap).entries()) {
        const at = (k: number): P2 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], c = 0.35 + rnd(i) * 0.3;
        this.ridge(at(0), at(c - 0.05), 0.42, 0.12, rcol, rp, rc);
        this.ridge(at(c + 0.05), at(1), 0.42, 0.12, rcol, rp, rc);
      }
    }
    // 벤 나무 (태운 뒤에는 검은 둥치 몇 개)
    const n = Math.round((p.area / 22) * (ok ? 0.45 : 1)), B = { x0: Math.min(...inner.map((q) => q[0])), x1: Math.max(...inner.map((q) => q[0])), z0: Math.min(...inner.map((q) => q[1])), z1: Math.max(...inner.map((q) => q[1])) };
    for (let i = 0; i < n; i++) {
      const x = B.x0 + (B.x1 - B.x0) * rnd(i * 3 + 1), z = B.z0 + (B.z1 - B.z0) * rnd(i * 3 + 2), a = rnd(i * 3 + 3) * Math.PI, l = ok ? 0.7 : 1.5 + rnd(i) * 1.2;
      const e: P2 = [x + Math.cos(a) * l, z + Math.sin(a) * l];
      if (!pointInPoly(x, z, inner) || !pointInPoly(e[0], e[1], inner)) continue;
      this.ridge([x, z], e, 0.34, 0.26, ok || f(x, z) < t ? char : log, rp, rc);
    }
  }

  private build(p: PlotState, poly: P2[], kind: 'furrow' | 'paddy', gp: number[], gc: number[], rp: number[], rc: number[]) {
    const L = FIELD_LOOK, C = L.colors;
    const inner = offsetPoly(poly, -L.edgeInset);
    // 바닥
    const col = new THREE.Color(kind === 'paddy' ? C.water : C.soil);
    this.fill(inner, kind === 'paddy' ? 0.06 : 0.03, col, gp, gc);
    // 가장 긴 변 방향
    let best = 0, ux = 1, uz = 0;
    const vs = poly === p.poly ? p.verts : poly;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > best) { best = l; ux = (b[0] - a[0]) / l; uz = (b[1] - a[1]) / l; }
    }
    if (kind === 'furrow') {
      const rc0 = new THREE.Color(C.ridge);
      for (const [a, b] of this.hatch(inner, ux, uz, L.furrowGap)) this.ridge(a, b, L.ridgeWidth, L.ridgeHeight, rc0, rp, rc);
    } else {
      const lc = new THREE.Color(C.levee);
      // 둘레 논둑
      for (let i = 0; i < inner.length; i++) this.ridge(inner[i], inner[(i + 1) % inner.length], L.leveeWidth, L.leveeHeight, lc, rp, rc);
      for (const [a, b] of this.hatch(inner, ux, uz, L.leveeGap)) this.ridge(a, b, L.leveeWidth, L.leveeHeight, lc, rp, rc);
      for (const [a, b] of this.hatch(inner, -uz, ux, L.leveeGap * 1.5)) this.ridge(a, b, L.leveeWidth, L.leveeHeight, lc, rp, rc);
    }
  }

  /** 방향 (ux, uz)와 나란한 gap 간격 선들을 다각형으로 자른 선분 */
  private hatch(poly: P2[], ux: number, uz: number, gap: number): [P2, P2][] {
    const nx = -uz, nz = ux;
    let lo = Infinity, hi = -Infinity;
    for (const [x, z] of poly) { const d = x * nx + z * nz; lo = Math.min(lo, d); hi = Math.max(hi, d); }
    const out: [P2, P2][] = [];
    for (let d = lo + gap / 2; d < hi; d += gap) {
      // 선 {q: q·n = d}과 변의 교점 → u 방향 위치로 정렬, 짝지어 안쪽 구간
      const ts: number[] = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const da = a[0] * nx + a[1] * nz - d, db = b[0] * nx + b[1] * nz - d;
        if ((da > 0) === (db > 0)) continue;
        const t = da / (da - db);
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
        ts.push(x * ux + z * uz);
      }
      ts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < ts.length; k += 2) {
        const t0 = ts[k] + 0.2, t1 = ts[k + 1] - 0.2;
        if (t1 - t0 < 0.4) continue;
        out.push([[ux * t0 + nx * d, uz * t0 + nz * d], [ux * t1 + nx * d, uz * t1 + nz * d]]);
      }
    }
    return out;
  }

  /** 삼각 단면 띠 (이랑·논둑): 1m마다 지형을 따른다 */
  private ridge(a: P2, b: P2, w: number, hgt: number, col: THREE.Color, pos: number[], cols: number[]) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.05) return;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, ox = (-dz * w) / 2, oz = (dx * w) / 2;
    const n = Math.max(1, Math.ceil(L));
    const pt = (k: number, side: number): number[] => {
      const x = a[0] + (b[0] - a[0]) * (k / n), z = a[1] + (b[1] - a[1]) * (k / n);
      const y = this.h(x, z) + 0.03;
      return side === 0 ? [x, y + hgt, z] : [x + ox * side, y, z + oz * side];
    };
    const tri = (...v: number[][]) => { for (const q of v) { pos.push(...q); cols.push(col.r, col.g, col.b); } };
    for (let k = 0; k < n; k++) {
      const l0 = pt(k, 1), l1 = pt(k + 1, 1), t0 = pt(k, 0), t1 = pt(k + 1, 0), r0 = pt(k, -1), r1 = pt(k + 1, -1);
      tri(l0, l1, t1); tri(l0, t1, t0);
      tri(t0, t1, r1); tri(t0, r1, r0);
    }
  }

  /** 다각형 바닥 (2m 아래로 나눠 지형에 붙임) */
  private fill(poly: P2[], lift: number, col0: THREE.Color | ((x: number, z: number) => THREE.Color), pos: number[], cols: number[]) {
    if (poly.length < 3) return;
    const tris = THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const emit = (a: P2, b: P2, c: P2, d: number) => {
      const l = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
      if (l > 2 && d < 9) {
        const ab: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bc: P2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], ca: P2 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
        emit(a, ab, ca, d + 1); emit(ab, b, bc, d + 1); emit(ca, bc, c, d + 1); emit(ab, bc, ca, d + 1);
        return;
      }
      // 위에서 보아 반시계 → 법선 위로
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const vs = cross > 0 ? [a, c, b] : [a, b, c];
      for (const [x, z] of vs) { const col = typeof col0 === 'function' ? col0(x, z) : col0; pos.push(x, this.h(x, z) + lift, z); cols.push(col.r, col.g, col.b); }
    };
    for (const [i, j, k] of tris) emit(poly[i], poly[j], poly[k], 0);
  }
}
