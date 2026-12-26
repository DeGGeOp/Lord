import * as THREE from 'three';
import { bboxOf, pointInPoly } from '../core/geom';
import type { PlotState } from '../entities/Plot';
import { frontOf } from '../systems/SwiddenSystem';
import type { Terrain } from '../world/Terrain';
import { Smoke } from './Smoke';

const MAX = 240;
/** 화전 태우기: 불길이 비탈 아래에서 위로 번지고 연기가 오른다 (묶음 하나씩) */
export class SwiddenFx {
  readonly group = new THREE.Group();
  private flame: THREE.InstancedMesh;
  private smoke = new Smoke(5.5, 0.62);
  private t = 0;
  private spots = new Map<number, { x: number; z: number; k: number; r: number }[]>();

  constructor(private terrain: Terrain, private uphill: (p: PlotState) => { ux: number; uz: number }) {
    this.flame = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0).scale(0.7, 1.5, 0.7).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }), MAX);
    this.flame.frustumCulled = false;
    for (let i = 0; i < MAX; i++) this.flame.setColorAt(i, new THREE.Color([0xf08a2c, 0xf5b048, 0xd9582a][i % 3]));
    this.flame.count = 0;
    this.group.add(this.flame, this.smoke.points);
  }

  frame(dt: number, plots: readonly PlotState[]) {
    this.t += dt;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
    let n = 0;
    for (const p of plots) {
      if (p.swid?.s !== 'burn') { if (this.spots.size) this.spots.delete(p.id); continue; }
      let sp = this.spots.get(p.id);
      if (!sp) {
        sp = [];
        const { ux, uz } = this.uphill(p), f = frontOf(p.poly, ux, uz), B = bboxOf(p.poly);
        for (let x = B.x0; x < B.x1; x += 1.3) for (let z = B.z0; z < B.z1; z += 1.3) {
          const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, qx = x + h, qz = z + ((h * 7) % 1);
          if (pointInPoly(qx, qz, p.poly)) sp.push({ x: qx, z: qz, k: f(qx, qz) + (h - 0.5) * 0.12, r: h });
        }
        this.spots.set(p.id, sp);
      }
      const front = p.swid.t * 1.15;
      for (const [i, q] of sp.entries()) {
        const a = front - q.k;
        if (a < 0 || a > 0.22) continue;
        const life = Math.sin((a / 0.22) * Math.PI), w = this.t * (5 + q.r * 4) + i;
        if (n < MAX && life > 0.05) {
          const s = 0.5 + life * (0.9 + q.r * 0.9);
          P.set(q.x, this.terrain.heightAt(q.x, q.z), q.z); Q.setFromEuler(new THREE.Euler(Math.sin(w) * 0.12, w * 0.1, Math.cos(w * 0.8) * 0.12));
          this.flame.setMatrixAt(n++, M.compose(P, Q, S.set(s * (0.8 + Math.sin(w) * 0.12), s * (0.9 + Math.sin(w * 1.3) * 0.28), s * 0.8)));
        }
        if (i % 5 === 0) this.smoke.emit(p.id * 1000 + i, P.set(q.x, this.terrain.heightAt(q.x, q.z) + 1.2, q.z), dt * 0.4);
      }
    }
    this.flame.count = n;
    this.flame.instanceMatrix.needsUpdate = true;
    this.smoke.update(dt);
  }
}
