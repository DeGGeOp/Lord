import * as THREE from 'three';

interface Batch { mesh: THREE.InstancedMesh; capacity: number; count: number }

/**
 * (지오메트리, 재질)별 InstancedMesh 묶음. 매 프레임 begin → push… → end.
 * 사람 부위와 짐 조각이 같은 묶음 관리자를 쓴다 → 드로우콜 = 조각 종류 수.
 */
export class Instancer {
  private batches = new Map<string, Batch>();

  constructor(readonly group: THREE.Group) {}

  private batch(geo: THREE.BufferGeometry, mat: THREE.Material): Batch {
    const key = geo.uuid + '|' + mat.uuid;
    let b = this.batches.get(key);
    if (!b) {
      b = { mesh: this.makeMesh(geo, mat, 64), capacity: 64, count: 0 };
      this.batches.set(key, b);
    }
    return b;
  }

  private makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    this.group.add(m);
    return m;
  }

  private ensure(b: Batch, need: number) {
    if (need <= b.capacity) return;
    let cap = b.capacity;
    while (cap < need) cap *= 2;
    const old = b.mesh;
    const m = this.makeMesh(old.geometry, old.material as THREE.Material, cap);
    (m.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    (m.instanceColor!.array as Float32Array).set(old.instanceColor!.array as Float32Array);
    old.removeFromParent();
    old.dispose();
    b.mesh = m;
    b.capacity = cap;
  }

  begin() {
    for (const b of this.batches.values()) b.count = 0;
  }

  push(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4, color: THREE.Color) {
    const b = this.batch(geo, mat);
    this.ensure(b, b.count + 1);
    b.mesh.setColorAt(b.count, color);
    b.mesh.setMatrixAt(b.count++, matrix);
  }

  end() {
    for (const b of this.batches.values()) {
      b.mesh.count = b.count;
      if (b.count) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  /** 이번 프레임에 그린 묶음(드로우콜) 수 */
  get active() { let n = 0; for (const b of this.batches.values()) if (b.count) n++; return n; }
}
