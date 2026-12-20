import * as THREE from 'three';
import { COLLIDE } from '../data/colliders';
import type { ColliderSystem } from '../systems/ColliderSystem';
import type { Terrain } from '../world/Terrain';

/**
 * 디버그: 건물 충돌체 — 막힘(기둥·벽·비계·말뚝·소품) 빨강, 디딤 바닥(기단·마루·디딤돌·방) 노랑,
 * 문(밖 점 → 안 점) 초록, 쉬는 자리 파랑. 화면 가운데 반경 안, 0.4초마다 다시.
 */
export class ColliderDebugView {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private on = false;
  private acc = 1;

  constructor(private terrain: Terrain, private col: ColliderSystem, private radius = 70) {
    const g = new THREE.BufferGeometry();
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }));
    this.lines.renderOrder = 5;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.group.visible = false;
  }

  set(on: boolean) { this.on = on; this.group.visible = on; this.acc = 1; }

  frame(dt: number, cx: number, cz: number) {
    if (!this.on || (this.acc += dt) < 0.4) return;
    this.acc = 0;
    const P: number[] = [], C: number[] = [];
    const c = new THREE.Color();
    const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, hex: number) => {
      P.push(ax, ay, az, bx, by, bz); c.setHex(hex); C.push(c.r, c.g, c.b, c.r, c.g, c.b);
    };
    const h = (x: number, z: number) => this.terrain.heightAt(x, z) + 0.06;
    const ring = (pts: [number, number][], y: number | null, hex: number) => {
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        seg(a[0], y ?? h(a[0], a[1]), a[1], b[0], y ?? h(b[0], b[1]), b[1], hex);
      }
    };
    const K = COLLIDE.debugColors;
    for (const [uid, e] of this.col.all()) {
      const b = e.box;
      if (b.x1 < cx - this.radius || b.x0 > cx + this.radius || b.z1 < cz - this.radius || b.z0 > cz + this.radius) continue;
      for (const s of this.col.shapesOf(uid)) {
        if (s.k === 'circle') {
          const pts: [number, number][] = [];
          for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; pts.push([s.x + Math.cos(a) * s.r, s.z + Math.sin(a) * s.r]); }
          ring(pts, h(s.x, s.z) + 0.3, K.block);
        } else if (s.k === 'seg') {
          const dx = s.bx - s.ax, dz = s.bz - s.az, L = Math.hypot(dx, dz) || 1, nx = (-dz / L) * s.hw, nz = (dx / L) * s.hw;
          const y = h(s.ax, s.az) + 0.3;
          ring([[s.ax + nx, s.az + nz], [s.bx + nx, s.bz + nz], [s.bx - nx, s.bz - nz], [s.ax - nx, s.az - nz]], y, K.block);
        } else ring(s.pts as [number, number][], h(s.pts[0][0], s.pts[0][1]) + 0.3, K.block);
      }
      for (const f of this.col.floorsOf(uid)) ring(f.pts as [number, number][], f.y + 0.03, K.step);
      for (const en of this.col.entriesOf(uid)) {
        const y = this.col.floorAt(en.p[0], en.p[1], h(en.p[0], en.p[1])) + 0.08;
        seg(en.out[0], y, en.out[1], en.p[0], y, en.p[1], K.door);
        seg(en.p[0], y, en.p[1], en.inn[0], y, en.inn[1], K.door);
        const nx = -en.n[1] * en.width / 2, nz = en.n[0] * en.width / 2;
        seg(en.p[0] - nx, y, en.p[1] - nz, en.p[0] + nx, y, en.p[1] + nz, K.door);
      }
      for (const r of this.col.restsOf(uid)) {
        const y = r.y + 0.05;
        seg(r.x - 0.12, y, r.z, r.x + 0.12, y, r.z, K.rest);
        seg(r.x, y, r.z - 0.12, r.x, y, r.z + 0.12, K.rest);
        seg(r.x, y, r.z, r.x + r.bx * 0.3, y, r.z + r.bz * 0.3, K.rest);
      }
    }
    const g = this.lines.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.computeBoundingSphere();
  }
}
