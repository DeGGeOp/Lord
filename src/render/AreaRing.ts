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
  /** 칸 표시 (흙채취 구역): 제외 칸 빗금 · 다 판 칸 옅게 */
  private cellMesh: THREE.Mesh;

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
    const cg = new THREE.BufferGeometry();
    this.cellMesh = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ map: hatchTexture(), vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.cellMesh.frustumCulled = false;
    this.cellMesh.renderOrder = 3;
    this.cellMesh.visible = false;
    this.group.add(this.ring, this.marks, this.cellMesh);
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

  /**
   * 칸 표시: 각 칸(지형 정점 가운데, 한 변 size)을 지형을 따라 덮는다.
   * hatch = 빗금 (제외 칸), plain = 옅은 칠 (다 판 칸). 색은 칸마다.
   */
  cells(list: { x: number; z: number; color: number; hatch: boolean }[], size = 1.8) {
    if (!list.length) { this.cellMesh.visible = false; return; }
    const t = this.terrain, h = size / 2, n = list.length;
    const pos = new Float32Array(n * 6 * 3), uv = new Float32Array(n * 6 * 2), col = new Float32Array(n * 6 * 3);
    const c = new THREE.Color();
    const corner = [[-h, -h], [h, h], [h, -h], [-h, -h], [-h, h], [h, h]];
    list.forEach((e, i) => {
      c.setHex(e.color);
      corner.forEach(([dx, dz], k) => {
        const x = e.x + dx, z = e.z + dz, o = (i * 6 + k);
        pos[o * 3] = x; pos[o * 3 + 1] = t.heightAt(x, z) + 0.09; pos[o * 3 + 2] = z;
        // 빗금이 없는 칸은 무늬 없는 곳(텍스처 가운데 줄 사이)을 쓴다
        uv[o * 2] = e.hatch ? x * 0.5 : 0.02; uv[o * 2 + 1] = e.hatch ? z * 0.5 : 0.02;
        col[o * 3] = c.r; col[o * 3 + 1] = c.g; col[o * 3 + 2] = c.b;
      });
    });
    const g = this.cellMesh.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    this.cellMesh.visible = true;
    this.group.visible = true;
  }

  hide() {
    this.cellMesh.visible = false;
    this.group.visible = false;
  }
}

/** 빗금 무늬 (흰 줄 + 투명 바탕 — 색은 꼭짓점 색으로). 왼쪽 아래 구석은 옅은 칠 (빗금 없는 칸이 쓴다) */
let hatchTex: THREE.Texture | null = null;
function hatchTexture(): THREE.Texture {
  if (hatchTex) return hatchTex;
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 7;
  for (let k = -S; k <= S * 2; k += 21) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke(); }
  // 무늬 없는 칠 자리 (uv 0.02 근처)
  g.clearRect(0, S - 6, 6, 6);
  g.fillStyle = 'rgba(255,255,255,0.4)';
  g.fillRect(0, S - 6, 6, 6);
  hatchTex = new THREE.CanvasTexture(cv);
  hatchTex.wrapS = hatchTex.wrapT = THREE.RepeatWrapping;
  return hatchTex;
}
