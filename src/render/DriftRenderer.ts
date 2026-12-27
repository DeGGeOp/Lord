import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { BRIDGE_WEAR } from '../data/bridgeWear';
import type { BridgeShape, Part } from '../entities/BridgeGeom';
import type { WorldTerrain } from '../world/WorldTerrain';
import type { Terrain } from '../world/Terrain';

const D = BRIDGE_WEAR.drift;
type Kind = Part['t'];
interface Bit {
  k: Kind; x: number; y: number; z: number; vy: number;
  /** 옆으로 누운 방향 (라디안) · 기울기 · 도는 빠르기 */
  yaw: number; tilt: number; spin: number;
  sx: number; sy: number; sz: number; c: number;
  t: number; life: number; delay: number; wet: boolean; heavy: boolean;
  /** 물이 미는 쪽 (0.4초마다 다시 본다) */
  dx: number; dz: number; look: number; v: number;
}

/**
 * 무너지거나 떠내려간 다리의 부재: 통나무와 널은 물에 떨어져 물길을 따라 흘러가고, 돌은 가라앉는다.
 * 그림만 — 저장하지 않는다. 종류마다 InstancedMesh 하나.
 */
export class DriftRenderer {
  readonly group = new THREE.Group();
  private bits: Bit[] = [];
  private mesh: Record<Kind, THREE.InstancedMesh>;
  /** 물에 떨어짐 (물결·소리) */
  onSplash: (x: number, y: number, z: number, heavy: boolean) => void = () => {};
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private col = new THREE.Color();

  constructor(private terrain: Terrain) {
    const mk = (g: THREE.BufferGeometry) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ flatShading: true }), D.cap); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.visible = false; this.group.add(m); return m; };
    // 길이가 x축, 크기 1
    this.mesh = { log: mk(new THREE.CylinderGeometry(1, 0.9, 1, 6).rotateZ(Math.PI / 2)), beam: mk(new THREE.BoxGeometry(1, 1, 1)), rock: mk(new THREE.IcosahedronGeometry(0.55, 0)) };
  }
  get count() { return this.bits.length; }

  /** 이 부재들이 무너져 내린다 (gone = 이미 떼어 낸 몫). stone이면 가라앉는다 */
  spawn(S: BridgeShape, parts: Part[], seed: number, stone: boolean, charred = false) {
    const r = mulberry32(seed * 31 + 7), wet = parts.filter((p) => { const q = p.t === 'rock' ? p.p : p.q, s = (p.p[0] + q[0]) / 2; return s > S.s0 - 0.5 && s < S.s1 + 0.5 && Math.max(p.p[1], q[1]) > S.water - 0.4; });
    const n = Math.min(D.max, wet.length, D.cap - this.bits.length), list = wet.map((p) => ({ p, k: r() })).sort((a, b) => a.k - b.k).slice(0, n);
    for (const { p } of list) {
      const q = p.t === 'rock' ? p.p : p.q, s = (p.p[0] + q[0]) / 2, v = (p.p[2] + q[2]) / 2, L = p.t === 'rock' ? p.w : Math.hypot(q[0] - p.p[0], q[1] - p.p[1], q[2] - p.p[2]);
      // 다리 좌표의 방향 → 세상 방향
      const ds = q[0] - p.p[0], dv = q[2] - p.p[2], wx = S.dir[0] * ds - S.dir[1] * dv, wz = S.dir[1] * ds + S.dir[0] * dv, flat = Math.hypot(wx, wz);
      this.bits.push({
        k: p.t, x: S.a[0] + S.dir[0] * s - S.dir[1] * v, z: S.a[1] + S.dir[1] * s + S.dir[0] * v, y: (p.p[1] + q[1]) / 2, vy: 0,
        yaw: flat > 1e-3 ? Math.atan2(-wz, wx) : r() * 6, tilt: Math.atan2(q[1] - p.p[1], flat || 1e-3), spin: (r() - 0.5) * 0.5,
        sx: Math.min(L, 4.2), sy: p.t === 'log' ? p.r : p.t === 'beam' ? p.h : p.h, sz: p.t === 'log' ? p.r : p.t === 'beam' ? Math.min(p.w, 2.4) : p.d, c: charred ? 0x2b2521 : p.c,
        // 가운데부터 차례로 무너진다
        t: 0, delay: Math.abs(s / S.len - 0.5) * 2.4 + r() * 0.7, life: stone ? 3 + r() * 2 : D.life * (0.55 + r() * 0.45), wet: false, heavy: stone, dx: 0, dz: 0, look: 0, v: 0.75 + r() * 0.5,
      });
    }
  }

  clear() { this.bits = []; this.draw(); }

  /** dt = 게임 초 */
  frame(dt: number) {
    if (!this.bits.length) { if (this.mesh.log.visible || this.mesh.beam.visible || this.mesh.rock.visible) this.draw(); return; }
    const t = this.terrain, flow = 'flowDir' in t ? (x: number, z: number) => (t as WorldTerrain).flowDir(x, z) : () => null, step = Math.min(dt, 0.25);
    for (const b of this.bits) {
      if ((b.delay -= dt) > 0) continue;
      b.t += dt;
      const top = t.waterY(b.x, b.z) + t.waterRise(b.x, b.z), bed = t.groundAt(b.x, b.z), wet = t.isWater(b.x, b.z, true) || t.swell > 0.3, rest = b.heavy || !wet ? bed + b.sy * 0.5 : Math.max(bed + b.sy, top - b.sy * 0.35);
      if (!b.wet && b.y > rest + 0.02) {
        // 떨어진다: 물속에서는 천천히
        const under = wet && b.y < top;
        b.vy = under ? Math.max(b.vy, -1.1) : b.vy - 9.8 * step;
        const y = b.y + b.vy * step;
        if (wet && b.y >= top && y < top) this.onSplash(b.x, top, b.z, b.heavy);
        b.y = Math.max(rest, y);
        b.tilt *= Math.exp(-1.6 * step); b.yaw += b.spin * step;
        if (b.y > rest) continue;
        b.vy = 0; b.wet = true;
      }
      if (b.heavy || !wet) continue;
      b.y += (rest + Math.sin(b.t * 2.2 + b.x) * 0.03 - b.y) * Math.min(1, step * 6);
      b.tilt *= Math.exp(-2 * step);
      if ((b.look -= dt) <= 0) { b.look = 0.4; const f = flow(b.x, b.z); b.dx = f?.[0] ?? 0; b.dz = f?.[1] ?? 0; }
      const v = b.v * (1 + t.swell * 0.8) * Math.min(1, b.t * 0.5), nx = b.x + b.dx * v * dt, nz = b.z + b.dz * v * dt;
      // 물가에 걸리면 그 자리에 머문다
      if (t.isWater(nx, nz, true)) { b.x = nx; b.z = nz; }
      // 천천히 물길 방향으로 눕는다
      const want = Math.atan2(-b.dz, b.dx) + b.spin * 0.8; let d = want - b.yaw; d = Math.atan2(Math.sin(2 * d), Math.cos(2 * d)) / 2;
      b.yaw += d * Math.min(1, dt * 0.35);
    }
    this.bits = this.bits.filter((b) => b.t < b.life);
    this.draw();
  }

  private draw() {
    const n: Record<Kind, number> = { log: 0, beam: 0, rock: 0 };
    for (const b of this.bits) {
      const m = this.mesh[b.k], i = n[b.k]++;
      // 끝날 때쯤 가라앉는다
      const down = Math.max(0, b.t - (b.life - D.sink)) / D.sink;
      this.m.compose(this.p.set(b.x, b.y - (b.heavy ? 0 : down * down * 1.6), b.z), this.q.setFromEuler(this.e.set(0, b.yaw, b.tilt)), this.s.set(b.sx, b.sy, b.sz));
      m.setMatrixAt(i, this.m); m.setColorAt(i, this.col.setHex(b.c));
    }
    for (const k of ['log', 'beam', 'rock'] as const) { const m = this.mesh[k]; m.count = n[k]; m.visible = n[k] > 0; if (n[k]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
  }
}
