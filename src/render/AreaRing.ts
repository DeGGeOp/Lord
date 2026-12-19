import * as THREE from 'three';
import type { ResourceNode } from '../entities/ResourceNode';
import type { Terrain } from '../world/Terrain';

const SEG = 128;
const MAX_MARK = 240;

/**
 * 채집 구역 표시: 지형을 따라 그린 옅은 원 + 구역 안 노드 위 작은 표식.
 * 배치 고스트와 선택한 채집 건물에 쓴다.
 */
export class AreaRing {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh;
  private pos: Float32Array;
  private marks: THREE.InstancedMesh;

  constructor(private terrain: Terrain, color = 0xf3e3a2) {
    this.pos = new Float32Array((SEG + 1) * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let i = 0; i < SEG; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    this.ring = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 3;
    // 표식: 바위 위에 뜬 작은 역삼각 (옅게)
    const cone = new THREE.ConeGeometry(0.32, 0.55, 4).rotateX(Math.PI);
    this.marks = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }), MAX_MARK);
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 3;
    this.group.add(this.ring, this.marks);
    this.group.visible = false;
  }

  show(cx: number, cz: number, r: number, nodes: ResourceNode[]) {
    const t = this.terrain, w = 0.22;
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < 2; k++) {
        const rr = r + (k ? w : -w);
        const x = cx + c * rr, z = cz + s * rr;
        const o = (i * 2 + k) * 3;
        this.pos[o] = x;
        this.pos[o + 1] = t.heightAt(x, z) + 0.25;
        this.pos[o + 2] = z;
      }
    }
    this.ring.geometry.attributes.position.needsUpdate = true;
    const m = new THREE.Matrix4();
    let k = 0;
    for (const n of nodes) {
      if (k >= MAX_MARK) break;
      m.makeTranslation(n.x, t.heightAt(n.x, n.z) + 1.0 + n.scale * 1.0, n.z);
      this.marks.setMatrixAt(k++, m);
    }
    this.marks.count = k;
    this.marks.instanceMatrix.needsUpdate = true;
    this.group.visible = true;
  }

  hide() {
    this.group.visible = false;
  }
}
