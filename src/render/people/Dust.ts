import * as THREE from 'three';
import { DUST, span } from '../../data/fidget';

/** 망치가 닿을 때 튀는 먼지·나뭇조각 (작은 상자, 사람 렌더러의 인스턴스 묶음 하나로 그린다) */
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; c: THREE.Color }

const GEO = new THREE.BoxGeometry(1, 1, 1);
const COLORS = [new THREE.Color(0x8a7458), new THREE.Color(0xb59a6e), new THREE.Color(0x9b8a74)];
/** 도끼 나뭇조각 / 곡괭이 돌가루·돌조각 */
const KIND_COLORS = {
  dust: COLORS,
  wood: [new THREE.Color(0xd8bf8a), new THREE.Color(0xc9a66b), new THREE.Color(0xe6d3a3)],
  stone: [new THREE.Color(0xa9a79c), new THREE.Color(0x8e8c82), new THREE.Color(0xc4c1b5)],
  water: [new THREE.Color(0xdfeaea), new THREE.Color(0xc3d8da), new THREE.Color(0xf2f7f6)],
  clay: [new THREE.Color(0x8a6440), new THREE.Color(0x9b7552), new THREE.Color(0x73512f)],
};

export class Dust {
  private bits: Bit[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  /** 한 번 두드림 */
  burst(x: number, y: number, z: number, kind: keyof typeof KIND_COLORS = 'dust', mul = 1) {
    const n = Math.round(span(DUST.count, Math.random()) * mul);
    const cols = KIND_COLORS[kind];
    for (let i = 0; i < n && this.bits.length < DUST.max; i++) {
      const a = Math.random() * Math.PI * 2, sp = DUST.speed * (0.5 + Math.random() * 0.5);
      this.bits.push({
        x, y, z, vx: Math.cos(a) * sp * 0.6, vy: sp * (0.6 + Math.random() * 0.6), vz: Math.sin(a) * sp * 0.6,
        age: 0, c: cols[(Math.random() * cols.length) | 0],
      });
    }
  }

  get count() { return this.bits.length; }

  /** 움직이고 그리기 */
  draw(dt: number, mat: THREE.Material, push: (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, c: THREE.Color) => void) {
    const h = Math.min(dt, 0.05);
    let w = 0;
    for (const b of this.bits) {
      b.age += dt;
      if (b.age >= DUST.life) continue;
      b.vy -= 6 * h;
      b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
      this.bits[w++] = b;
      const k = 1 - b.age / DUST.life;
      this.p.set(b.x, b.y, b.z);
      this.q.setFromEuler(this.e.set(b.age * 9, b.age * 7, 0));
      this.s.setScalar(DUST.size * (0.4 + 0.6 * k));
      this.m.compose(this.p, this.q, this.s);
      push(GEO, mat, this.m, b.c);
    }
    this.bits.length = w;
  }
}
