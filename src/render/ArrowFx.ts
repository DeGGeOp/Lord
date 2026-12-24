import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface Flight { ax: number; ay: number; az: number; bx: number; by: number; bz: number; t: number; dur: number; arc: number; stuck: number }

/**
 * 날아가는 화살 (활잡이가 쏠 때). 포물선으로 날아가 맞은 자리에 잠깐 꽂혀 있다가 사라진다.
 * 한 InstancedMesh (화살대 + 촉 + 깃).
 */
export class ArrowFx {
  readonly mesh: THREE.InstancedMesh;
  private list: Flight[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private d = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private fwd = new THREE.Vector3(0, 0, 1);

  constructor(max = 128) {
    const g = mergeGeometries([
      new THREE.CylinderGeometry(0.008, 0.008, 0.8, 4).rotateX(Math.PI / 2),
      new THREE.ConeGeometry(0.016, 0.06, 4).rotateX(Math.PI / 2).translate(0, 0, 0.42),
      new THREE.BoxGeometry(0.002, 0.04, 0.12).translate(0, 0, -0.34),
    ])!;
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.9 }), max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** 쏘기: 시작 → 맞을 자리, 빠르기 m/s */
  shoot(ax: number, ay: number, az: number, bx: number, by: number, bz: number, speed: number) {
    const dist = Math.hypot(bx - ax, bz - az);
    if (this.list.length >= this.mesh.instanceMatrix.count) this.list.shift();
    this.list.push({ ax, ay, az, bx, by, bz, t: 0, dur: Math.max(0.12, dist / speed), arc: dist * 0.08, stuck: 2.5 });
  }

  frame(dt: number) {
    let n = 0;
    this.list = this.list.filter((f) => (f.t += dt) < f.dur + f.stuck);
    for (const f of this.list) {
      const k = Math.min(1, f.t / f.dur), k2 = Math.min(1, (f.t + 0.02) / f.dur);
      const at = (s: number, out: THREE.Vector3) => out.set(f.ax + (f.bx - f.ax) * s, f.ay + (f.by - f.ay) * s + Math.sin(s * Math.PI) * f.arc, f.az + (f.bz - f.az) * s);
      at(k, this.p);
      if (k < 1) at(k2, this.d).sub(this.p).normalize();
      else at(0.98, this.d).negate().add(at(1, new THREE.Vector3())).normalize();
      this.q.setFromUnitVectors(this.fwd, this.d);
      this.m.compose(this.p, this.q, this.one);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
