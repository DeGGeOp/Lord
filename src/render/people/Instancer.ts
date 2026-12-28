import * as THREE from 'three';

interface Batch { mesh: THREE.InstancedMesh; capacity: number; count: number }

/**
 * (지오메트리, 재질)별 InstancedMesh 묶음. 매 프레임 begin → push… → end.
 * 사람 부위와 짐 조각이 같은 묶음 관리자를 쓴다 → 드로우콜 = 조각 종류 수.
 */
export class Instancer {
  private batches = new Set<Batch>();
  /** 형상 → 재질 → 묶음 (부위마다 매 프레임 찾으므로 글자 열쇠를 만들지 않는다) */
  private byGeo = new Map<THREE.BufferGeometry, Map<THREE.Material, Batch>>();

  constructor(readonly group: THREE.Group) {}

  private batch(geo: THREE.BufferGeometry, mat: THREE.Material): Batch {
    let m = this.byGeo.get(geo);
    if (!m) this.byGeo.set(geo, (m = new Map()));
    let b = m.get(mat);
    if (!b) {
      b = { mesh: this.makeMesh(geo, mat, 64), capacity: 64, count: 0 };
      m.set(mat, b);
      this.batches.add(b);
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
    m.matrixAutoUpdate = false;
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
    for (const b of this.batches) b.count = 0;
  }

  push(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4, color: THREE.Color) {
    const b = this.batch(geo, mat);
    this.ensure(b, b.count + 1);
    b.mesh.setColorAt(b.count, color);
    b.mesh.setMatrixAt(b.count++, matrix);
  }

  /** 적어 둔 행렬(arr[o..o+16])을 (dx,dy,dz)만큼 옮겨 넣는다 */
  pushRaw(geo: THREE.BufferGeometry, mat: THREE.Material, arr: Float32Array, o: number, dx: number, dy: number, dz: number, color: THREE.Color) {
    const b = this.batch(geo, mat);
    this.ensure(b, b.count + 1);
    const out = b.mesh.instanceMatrix.array as Float32Array, k = b.count * 16;
    for (let i = 0; i < 16; i++) out[k + i] = arr[o + i];
    out[k + 12] += dx; out[k + 13] += dy; out[k + 14] += dz;
    const col = b.mesh.instanceColor!.array as Float32Array, q = b.count++ * 3;
    col[q] = color.r; col[q + 1] = color.g; col[q + 2] = color.b;
  }

  end() {
    for (const b of this.batches) {
      b.mesh.count = b.count;
      if (b.count) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  /** 이번 프레임에 그린 묶음(드로우콜) 수 */
  get active() { let n = 0; for (const b of this.batches) if (b.count) n++; return n; }
}
