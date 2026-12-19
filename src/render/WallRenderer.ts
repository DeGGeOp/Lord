import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { WALL_LOOK, wallDef } from '../data/plots';
import type { PlotState, WallSeg } from '../entities/Plot';
import type { PlotSystem } from '../systems/PlotSystem';
import type { WallSystem } from '../systems/WallSystem';
import type { Terrain } from '../world/Terrain';

type Kind = 'post' | 'rail' | 'wattle' | 'base' | 'stone' | 'stoneDark' | 'thatch' | 'tile' | 'gate';

/**
 * 담장 그리기. 반복 부재(말뚝·가로대·싸리 판·돌·담 지붕·문)는 종류마다 InstancedMesh 하나.
 * 구간의 끝난 단계는 다 보이고, 지금 하는 단계는 진행만큼 앞에서부터 보인다.
 * 아직 시작하지 않은 구간은 바닥에 옅은 줄.
 */
export class WallRenderer {
  readonly group = new THREE.Group();
  private meshes = new Map<Kind, THREE.InstancedMesh>();
  private mats: Record<Kind, THREE.Matrix4[]> = { post: [], rail: [], wattle: [], base: [], stone: [], stoneDark: [], thatch: [], tile: [], gate: [] };
  private planned: THREE.LineSegments;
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
    for (const k of Object.keys(this.mats) as Kind[]) this.mats[k] = [];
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
    this.planned.geometry.dispose();
    this.planned.geometry = new THREE.BufferGeometry();
    this.planned.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  }

  private h(x: number, z: number) { return this.terrain.heightAt(x, z); }

  /** 단계 j가 보이는 비율 */
  private shown(p: PlotState, g: WallSeg, j: number) {
    if (j < g.stage) return 1;
    if (j > g.stage) return 0;
    return this.walls.stageFrac(p, g);
  }

  /** 구간을 간격 gap으로 나눈 조각들 (가운데 점·방향·길이) */
  private pieces(p: PlotState, g: WallSeg, gap: number) {
    const n = Math.max(1, Math.round((g.s1 - g.s0) / gap));
    const out: { x: number; z: number; yaw: number; len: number; i: number; n: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = this.walls.at(p, g.s0 + ((g.s1 - g.s0) * i) / n), b = this.walls.at(p, g.s0 + ((g.s1 - g.s0) * (i + 1)) / n);
      const dx = b.x - a.x, dz = b.z - a.z;
      out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(-dz, dx), len: Math.hypot(dx, dz), i, n });
    }
    return out;
  }

  private fence(p: PlotState, g: WallSeg) {
    const def = wallDef('fence'), H = def.height, L = WALL_LOOK;
    if (g.gate) {
      if (g.stage < 1) return;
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
      const a = this.walls.at(p, g.s0 + (g.s1 - g.s0) * (c.i / c.n));
      if (t <= fPost + 1e-6 || fPost >= 1) this.put('post', a.x, this.h(a.x, a.z) - 0.05, a.z, c.yaw, 0.09, H + 0.05, 0.09);
      const y = this.h(c.x, c.z);
      if (t <= fRail + 1e-6) for (const hy of [0.35, 0.8]) this.put('rail', c.x, y + H * hy, c.z, c.yaw, c.len, 0.05, 0.05);
      if (t <= fWeave + 1e-6) this.put('wattle', c.x, y + 0.08, c.z, c.yaw, c.len * 1.02, H * 0.78, 0.06);
    }
    // 구간 끝 말뚝
    if (fPost >= 1) { const e = this.walls.at(p, g.s1); this.put('post', e.x, this.h(e.x, e.z) - 0.05, e.z, 0, 0.09, H + 0.05, 0.09); }
  }

  private stoneWall(p: PlotState, g: WallSeg) {
    const def = wallDef('stonewall'), H = def.height, T = def.thickness, L = WALL_LOOK;
    const cap = L.capByPlot[p.type];
    const capH = 0.24, courseH = (H - capH) / 3;
    if (g.gate) {
      if (g.stage < 1) return;
      const a = this.walls.at(p, g.s0), b = this.walls.at(p, g.s1);
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x), w = Math.hypot(b.x - a.x, b.z - a.z);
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
    const fBase = this.shown(p, g, 0);
    for (const c of this.pieces(p, g, 1)) if ((c.i + 1) / c.n <= fBase + 1e-6) this.put('base', c.x, this.h(c.x, c.z) - 0.06, c.z, c.yaw, c.len * 1.02, 0.16, T + 0.25);
    // 돌 3켜
    for (let k = 0; k < 3; k++) {
      const f = this.shown(p, g, 1 + k);
      if (f <= 0) continue;
      const ps = this.pieces(p, g, L.stone * 1.3);
      for (const c of ps) {
        if ((c.i + 1) / c.n > f + 1e-6) break;
        const jit = (rand() - 0.5) * 0.06;
        const sz = 0.85 + rand() * 0.3;
        this.put(rand() < 0.5 ? 'stone' : 'stoneDark', c.x, this.h(c.x, c.z) + 0.08 + k * courseH + jit, c.z, c.yaw + (rand() - 0.5) * 0.25, c.len * 1.05 * sz, courseH * (0.9 + rand() * 0.2), T * (0.9 + rand() * 0.15), (rand() - 0.5) * 0.12);
      }
    }
    // 담 지붕
    const fCap = this.shown(p, g, 4);
    for (const c of this.pieces(p, g, 1)) {
      if ((c.i + 1) / c.n > fCap + 1e-6) break;
      const y = this.h(c.x, c.z) + 0.08 + 3 * courseH;
      this.put(cap, c.x, y, c.z, c.yaw, c.len * 1.04, capH, T + 0.32);
      if (cap === 'tile') this.put('tile', c.x, y + capH, c.z, c.yaw, c.len * 1.04, 0.08, 0.14);
    }
  }
}
