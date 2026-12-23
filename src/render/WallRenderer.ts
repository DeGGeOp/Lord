import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { WALL_LOOK, wallDef } from '../data/plots';
import { subPerimeter, type P2, type PlotState, type WallSeg } from '../entities/Plot';
import type { PlotSystem } from '../systems/PlotSystem';
import type { WallSystem } from '../systems/WallSystem';
import type { Terrain } from '../world/Terrain';

type Kind = 'post' | 'rail' | 'wattle' | 'base' | 'stone' | 'stoneDark' | 'thatch' | 'tile' | 'gate';

/**
 * 담장 그리기. 반복 부재(말뚝·가로대·싸리 판·돌·담 지붕·문)는 종류마다 InstancedMesh 하나.
 * 구간의 끝난 단계는 다 보이고, 지금 하는 단계는 진행만큼 앞에서부터 보인다.
 * 이어지는 부재(기초·돌담 몸·담 지붕·가로대·싸리 판)는 담장 선을 따라 뽑은 띠 메시 — 곡선·모서리에서도 이음매 없이 굽는다.
 * 아직 시작하지 않은 구간은 바닥에 옅은 줄.
 */
export class WallRenderer {
  readonly group = new THREE.Group();
  private meshes = new Map<Kind, THREE.InstancedMesh>();
  private mats: Record<Kind, THREE.Matrix4[]> = { post: [], rail: [], wattle: [], base: [], stone: [], stoneDark: [], thatch: [], tile: [], gate: [] };
  private planned: THREE.LineSegments;
  /** 띠 메시: 종류마다 하나 */
  private ribbons = new Map<Kind, THREE.Mesh>();
  private rib: Record<Kind, number[]> = { post: [], rail: [], wattle: [], base: [], stone: [], stoneDark: [], thatch: [], tile: [], gate: [] };
  private dirty = true;
  private acc = 0;
  private geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private terrain: Terrain, private plots: PlotSystem, private walls: WallSystem) {
    const C = WALL_LOOK.colors;
    const color: Record<Kind, number> = { post: C.post, rail: C.rail, wattle: C.wattle, base: C.base, stone: C.stone, stoneDark: C.stoneDark, thatch: C.thatch, tile: C.tile, gate: C.gate };
    for (const k of Object.keys(color) as Kind[]) {
      const m = new THREE.InstancedMesh(this.geo, new THREE.MeshLambertMaterial({ color: color[k], flatShading: true }), 1);
      m.count = 0;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.meshes.set(k, m);
      this.group.add(m);
      const r = new THREE.Mesh(new THREE.BufferGeometry(), m.material);
      r.castShadow = r.receiveShadow = true;
      r.frustumCulled = false;
      this.ribbons.set(k, r);
      this.group.add(r);
    }
    this.planned = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: WALL_LOOK.planned, transparent: true, opacity: 0.8 }));
    this.planned.frustumCulled = false;
    this.group.add(this.planned);
  }

  changed() { this.dirty = true; }

  frame(dt: number) {
    this.acc += dt;
    if (!this.dirty || this.acc < 0.25) return;
    this.acc = 0;
    this.dirty = false;
    this.rebuild();
  }

  private put(kind: Kind, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, tilt = 0) {
    this.q.setFromAxisAngle(this.up, yaw);
    if (tilt) this.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, tilt * 0.7)));
    this.mats[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q.clone(), new THREE.Vector3(sx, sy, sz)));
  }

  private rebuild() {
    for (const k of Object.keys(this.mats) as Kind[]) { this.mats[k] = []; this.rib[k] = []; }
    const lines: number[] = [];
    for (const p of this.plots.plots) {
      if (p.wall.type === 'none') continue;
      for (const g of p.wall.segs) {
        if (g.stage === 0 && g.work === 0) {
          // 아직 시작 안 한 구간: 바닥 줄
          const n = Math.max(1, Math.ceil(g.s1 - g.s0));
          for (let i = 0; i < n; i++) {
            const a = this.walls.at(p, g.s0 + ((g.s1 - g.s0) * i) / n), b = this.walls.at(p, g.s0 + ((g.s1 - g.s0) * (i + 1)) / n);
            lines.push(a.x, this.h(a.x, a.z) + 0.08, a.z, b.x, this.h(b.x, b.z) + 0.08, b.z);
          }
          continue;
        }
        if (p.wall.type === 'fence') this.fence(p, g); else this.stoneWall(p, g);
      }
    }
    for (const [k, m] of this.meshes) {
      const list = this.mats[k];
      if (list.length > m.instanceMatrix.count) {
        const cap = Math.ceil(list.length * 1.5);
        const nm = new THREE.InstancedMesh(this.geo, m.material, cap);
        nm.castShadow = nm.receiveShadow = true;
        nm.frustumCulled = false;
        this.group.remove(m);
        m.dispose();
        this.group.add(nm);
        this.meshes.set(k, nm);
      }
      const mm = this.meshes.get(k)!;
      list.forEach((mat, i) => mm.setMatrixAt(i, mat));
      mm.count = list.length;
      mm.instanceMatrix.needsUpdate = true;
    }
    for (const [k, r] of this.ribbons) {
      r.geometry.dispose();
      r.geometry = new THREE.BufferGeometry();
      r.geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.rib[k], 3));
      r.geometry.computeVertexNormals();
    }
    this.planned.geometry.dispose();
    this.planned.geometry = new THREE.BufferGeometry();
    this.planned.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  }

  private h(x: number, z: number) { return this.terrain.heightAt(x, z); }

  /**
   * 담장 선 [s0, s1]을 따라 뽑은 상자 띠 (바닥 = 지형 + y0, 높이 hgt, 두께 th).
   * 꼭짓점에서는 마이터로 꺾고, 1m보다 긴 변은 잘게 나눠 지형을 따른다. 이웃 구간과 끝 법선이 같아 이음매가 없다.
   */
  private ribbon(kind: Kind, p: PlotState, s0: number, s1: number, y0: number, hgt: number, th: number) {
    if (s1 - s0 < 0.02) return;
    const w = this.walls.path(p);
    const raw = subPerimeter(w.pts, w.acc, s0, s1);
    const pts: P2[] = [];
    for (let i = 0; i < raw.length - 1; i++) {
      const a = raw[i], b = raw[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / WALL_LOOK.ribbonStep));
      for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    pts.push(raw[raw.length - 1]);
    if (pts.length < 2) return;
    // 끝 법선은 둘레 위 앞뒤 점으로 (모서리에 걸리면 이등분선)
    const dirAt = (s: number) => { const a = this.walls.at(p, s - 0.05), b = this.walls.at(p, s + 0.05); const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    const off: P2[] = pts.map((q, i) => {
      let dx: number, dz: number;
      if (i === 0) [dx, dz] = dirAt(s0);
      else if (i === pts.length - 1) [dx, dz] = dirAt(s1);
      else {
        const a = pts[i - 1], b = pts[i + 1];
        const l1 = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, l2 = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1;
        dx = (q[0] - a[0]) / l1 + (b[0] - q[0]) / l2; dz = (q[1] - a[1]) / l1 + (b[1] - q[1]) / l2;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        // 마이터: 꺾인 반각만큼 늘린다
        const cos = Math.max(0.35, (dx * (q[0] - a[0])) / l1 + (dz * (q[1] - a[1])) / l1);
        return [(-dz * th) / 2 / cos, (dx * th) / 2 / cos];
      }
      return [(-dz * th) / 2, (dx * th) / 2];
    });
    const out = this.rib[kind];
    const v = (i: number, side: number, top: boolean): number[] => {
      const x = pts[i][0] + off[i][0] * side, z = pts[i][1] + off[i][1] * side;
      const y = this.h(pts[i][0], pts[i][1]) + y0 + (top ? hgt : 0);
      return [x, y, z];
    };
    // 감는 순서: 바깥에서 보아 반시계 → 면·법선이 바깥을 향한다 (재질은 앞면만 그림)
    const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...c, ...b, ...a, ...d, ...c);
    for (let i = 0; i < pts.length - 1; i++) {
      const L0t = v(i, 1, true), L1t = v(i + 1, 1, true), R0t = v(i, -1, true), R1t = v(i + 1, -1, true);
      const L0b = v(i, 1, false), L1b = v(i + 1, 1, false), R0b = v(i, -1, false), R1b = v(i + 1, -1, false);
      quad(L0t, R0t, R1t, L1t);
      quad(L0b, L0t, L1t, L1b);
      quad(R1b, R1t, R0t, R0b);
    }
    const e0 = 0, e1 = pts.length - 1;
    quad(v(e0, -1, false), v(e0, -1, true), v(e0, 1, true), v(e0, 1, false));
    quad(v(e1, 1, false), v(e1, 1, true), v(e1, -1, true), v(e1, -1, false));
  }

  /** 단계 j가 보이는 비율 */
  private shown(p: PlotState, g: WallSeg, j: number) {
    if (j < g.stage) return 1;
    if (j > g.stage) return 0;
    return this.walls.stageFrac(p, g);
  }

  /**
   * 구간을 간격 gap으로 나눈 조각들 (가운데 점·방향·길이). 모서리에서 끊어서 나눈다 → 조각이 모서리를 가로지르지 않고,
   * 말뚝은 모서리마다 하나 서고, 돌은 모서리 쪽 끝을 표시해(c0·c1) 모서리 돌과 겹치지 않게 줄인다.
   */
  private pieces(p: PlotState, g: WallSeg, gap: number) {
    const L = this.walls.path(p).length;
    const cuts: number[] = [];
    for (const c of this.walls.corners(p)) for (let lap = -1; lap <= 2; lap++) { const s = c + lap * L; if (s > g.s0 + 0.05 && s < g.s1 - 0.05) cuts.push(s); }
    cuts.sort((a, b) => a - b);
    const bounds = [g.s0, ...cuts, g.s1];
    const runs: { a: number; b: number; k: number; c0: boolean; c1: boolean }[] = [];
    let total = 0;
    for (let r = 0; r < bounds.length - 1; r++) {
      const k = Math.max(1, Math.round((bounds[r + 1] - bounds[r]) / gap));
      runs.push({ a: bounds[r], b: bounds[r + 1], k, c0: r > 0 || this.isCorner(p, g.s0), c1: r < bounds.length - 2 || this.isCorner(p, g.s1) });
      total += k;
    }
    const out: { x: number; z: number; yaw: number; len: number; i: number; n: number; s0: number; c0: boolean; c1: boolean }[] = [];
    let i = 0;
    for (const r of runs) {
      for (let j = 0; j < r.k; j++, i++) {
        const sa = r.a + ((r.b - r.a) * j) / r.k, sb = r.a + ((r.b - r.a) * (j + 1)) / r.k;
        const a = this.walls.at(p, sa), b = this.walls.at(p, sb);
        const dx = b.x - a.x, dz = b.z - a.z;
        out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(-dz, dx), len: Math.hypot(dx, dz), i, n: total, s0: sa, c0: j === 0 && r.c0, c1: j === r.k - 1 && r.c1 });
      }
    }
    return out;
  }

  /** 둘레 거리 s가 모서리인가 */
  private isCorner(p: PlotState, s: number) {
    const L = this.walls.path(p).length;
    return this.walls.corners(p).some((c) => Math.abs(((s - c) % L + L + L / 2) % L - L / 2) < 0.05);
  }

  /** 구간 [s0, s1] 안의 모서리 (돌담 모서리 돌) */
  private cornersIn(p: PlotState, s0: number, s1: number) {
    const L = this.walls.path(p).length, out: number[] = [];
    for (const c of this.walls.corners(p)) for (let lap = -1; lap <= 2; lap++) { const s = c + lap * L; if (s >= s0 - 1e-6 && s < s1 - 1e-6) out.push(s); }
    return out;
  }

  private fence(p: PlotState, g: WallSeg) {
    const def = wallDef('fence'), H = def.height, L = WALL_LOOK;
    if (g.gate) {
      // 대문 겸 사랑채가 문을 맡으면 담장 문은 세우지 않는다 (건물의 대문간이 문)
      if (g.stage < 1 || p.wall.gateBy != null) return;
      const a = this.walls.at(p, g.s0), b = this.walls.at(p, g.s1);
      for (const e of [a, b]) this.put('post', e.x, this.h(e.x, e.z), e.z, 0, 0.13, H + 0.25, 0.13);
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      this.put('wattle', mx, this.h(mx, mz) + 0.12, mz, yaw, Math.hypot(b.x - a.x, b.z - a.z) * 0.92, H * 0.8, 0.05);
      this.put('gate', mx, this.h(mx, mz) + H * 0.45, mz, yaw, Math.hypot(b.x - a.x, b.z - a.z) * 0.9, 0.06, 0.07);
      return;
    }
    const ps = this.pieces(p, g, L.postGap);
    const fPost = this.shown(p, g, 0), fRail = this.shown(p, g, 1), fWeave = this.shown(p, g, 2);
    for (const c of ps) {
      const t = (c.i + 1) / c.n;
      const a = this.walls.at(p, c.s0);
      if (t <= fPost + 1e-6 || fPost >= 1) this.put('post', a.x, this.h(a.x, a.z) - 0.05, a.z, c.yaw, 0.09, H + 0.05, 0.09);
    }
    const len = g.s1 - g.s0;
    if (fRail > 0) for (const hy of [0.35, 0.8]) this.ribbon('rail', p, g.s0, g.s0 + len * fRail, H * hy, 0.05, 0.05);
    if (fWeave > 0) this.ribbon('wattle', p, g.s0, g.s0 + len * fWeave, 0.08, H * 0.78, 0.06);
    // 구간 끝 말뚝
    if (fPost >= 1) { const e = this.walls.at(p, g.s1); this.put('post', e.x, this.h(e.x, e.z) - 0.05, e.z, 0, 0.09, H + 0.05, 0.09); }
  }

  private stoneWall(p: PlotState, g: WallSeg) {
    const def = wallDef(p.wall.type), H = def.height, T = def.thickness, L = WALL_LOOK;
    const cap = def.gate.sosul ? 'tile' : L.capByPlot[p.type];
    const capH = 0.24, courseH = (H - capH) / 3;
    if (g.gate) {
      // 대문 겸 사랑채가 문을 맡으면 담장 문은 세우지 않는다 (건물의 대문간이 문)
      if (g.stage < 1 || p.wall.gateBy != null) return;
      const a = this.walls.at(p, g.s0), b = this.walls.at(p, g.s1);
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x), w = Math.hypot(b.x - a.x, b.z - a.z);
      if (def.gate.sosul) { this.sosul(a, b, yaw, w, T); return; }
      for (const e of [a, b]) this.put('gate', e.x, this.h(e.x, e.z), e.z, yaw, 0.24, H + 0.45, 0.24);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, y = this.h(mx, mz);
      // 두 짝 문
      for (const side of [-1, 1]) {
        const ox = Math.cos(yaw) * side * w * 0.24, oz = -Math.sin(yaw) * side * w * 0.24;
        this.put('gate', mx + ox, y + 0.05, mz + oz, yaw, w * 0.46, H + 0.1, 0.07);
      }
      this.put(cap, mx, y + H + 0.45, mz, yaw, w + 0.9, 0.22, T + 0.7);
      return;
    }
    const rand = mulberry32(Math.round(g.s0 * 100) + p.id * 977);
    // 기초
    const len = g.s1 - g.s0;
    const fBase = this.shown(p, g, 0);
    if (fBase > 0) this.ribbon('base', p, g.s0, g.s0 + len * fBase, -0.06, 0.16, T + 0.25);
    // 돌 3켜: 이어진 담 몸(띠) + 겉에 돌 조각
    for (let k = 0; k < 3; k++) {
      const f = this.shown(p, g, 1 + k);
      if (f <= 0) continue;
      this.ribbon('stoneDark', p, g.s0, g.s0 + len * f, 0.08 + k * courseH, courseH, T * 0.86);
      const ps = this.pieces(p, g, L.stone * 1.3);
      for (const c of ps) {
        if ((c.i + 1) / c.n > f + 1e-6) break;
        const jit = (rand() - 0.5) * 0.06;
        const sz = 0.85 + rand() * 0.3;
        // 모서리 쪽 끝은 모서리 돌(두께 T 네모) 자리만큼 줄인다 → 안쪽·바깥 모서리 모두 겹치거나 비지 않게
        const cut0 = c.c0 ? T / 2 : 0, cut1 = c.c1 ? T / 2 : 0;
        const len = Math.max(0.05, c.len - cut0 - cut1);
        const sh = (cut0 - cut1) / 2, ux = Math.cos(c.yaw), uz = -Math.sin(c.yaw);
        const x = c.x + ux * sh, z = c.z + uz * sh;
        this.put(rand() < 0.5 ? 'stone' : 'stoneDark', x, this.h(x, z) + 0.08 + k * courseH + jit, z, c.yaw + (c.c0 || c.c1 ? 0 : (rand() - 0.5) * 0.25), len * (c.c0 || c.c1 ? 1 : 1.05 * sz), courseH * (0.9 + rand() * 0.2), T * (0.9 + rand() * 0.15), (rand() - 0.5) * 0.12);
      }
      for (const cs of this.cornersIn(p, g.s0, g.s0 + len * f)) {
        const a = this.walls.at(p, cs - 0.05), b = this.walls.at(p, cs + 0.05), m = this.walls.at(p, cs);
        const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
        this.put(rand() < 0.5 ? 'stone' : 'stoneDark', m.x, this.h(m.x, m.z) + 0.08 + k * courseH, m.z, yaw, T * 1.02, courseH * (0.95 + rand() * 0.1), T * 1.02);
      }
    }
    // 담 지붕
    const fCap = this.shown(p, g, 4);
    if (fCap > 0) {
      // 담 지붕은 담 몸 윗면에서, 용마루는 담 지붕 윗면에서 capLift만큼 띄운다 (같은 높이 면끼리 맞닿지 않게)
      const y = 0.08 + 3 * courseH + L.capLift;
      this.ribbon(cap, p, g.s0, g.s0 + len * fCap, y, capH, T + 0.32);
      if (cap === 'tile') this.ribbon('tile', p, g.s0, g.s0 + len * fCap, y + capH + L.capLift, 0.08, 0.14);
    }
  }

  /** 솟을대문: 담보다 훨씬 높은 기둥 넷 + 두 짝 널문 + 가운데가 솟은 기와지붕 (관청 시설) */
  private sosul(a: { x: number; z: number }, b: { x: number; z: number }, yaw: number, w: number, T: number) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, y = this.h(mx, mz);
    const H = 3.3, ux = Math.cos(yaw), uz = -Math.sin(yaw), nx = Math.sin(yaw), nz = Math.cos(yaw);
    const dep = Math.max(1.6, T + 1.1);
    for (const s of [-1, 1]) for (const f of [-1, 1]) {
      const x = mx + ux * s * (w / 2) + nx * f * dep / 2, z = mz + uz * s * (w / 2) + nz * f * dep / 2;
      this.put('gate', x, this.h(x, z) - 0.05, z, yaw, 0.26, H + 0.1, 0.26);
      // 주춧돌
      this.put('stone', x, this.h(x, z) - 0.05, z, yaw, 0.42, 0.18, 0.42);
    }
    // 문짝 두 장 (가운데 기둥줄)
    for (const s of [-1, 1]) this.put('gate', mx + ux * s * w * 0.24, y + 0.08, mz + uz * s * w * 0.24, yaw, w * 0.46, H - 0.6, 0.08);
    // 문 위 인방·창방
    this.put('gate', mx, y + H - 0.45, mz, yaw, w + 0.4, 0.22, 0.2);
    for (const f of [-1, 1]) this.put('gate', mx + nx * f * dep / 2, y + H - 0.15, mz + nz * f * dep / 2, yaw, w + 0.5, 0.24, 0.22);
    // 기와지붕: 앞뒤 두 물매 판 + 용마루 (처마를 넉넉히)
    const span = w + 1.8, half = dep / 2 + 0.85;
    for (const f of [-1, 1]) {
      const cx = mx + nx * f * half * 0.5, cz = mz + nz * f * half * 0.5;
      this.put('tile', cx, y + H + 0.25, cz, yaw, span, 0.16, half + 0.15, f * 0.42);
    }
    this.put('tile', mx, y + H + 0.62, mz, yaw, span + 0.3, 0.24, 0.32);
  }
}
