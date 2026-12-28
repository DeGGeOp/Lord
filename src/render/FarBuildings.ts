import * as THREE from 'three';
import type { Tris } from './hanok/farShape';
import { bakedMaterial, farTileMaterial } from './hanok/materials';

/** 먼 모양 하나: 몸체와 기와 지붕 (번호는 Heap의 뼈대 번호) */
export interface FarShape { body: number; tile: number }
export type FarTris = { body: Tris; tile: (Tris & { uv: Float32Array }) | null };

/**
 * 여러 모양을 한 번에 그리는 묶음 (THREE.BatchedMesh). 자리가 모자라면 늘리고, 버린 자리는 모아서 다시 쓴다.
 * 자리·색·법선은 작은 숫자로 줄여 담는다.
 */
class Heap {
  readonly mesh: THREE.BatchedMesh;
  private verts = 3 * 60000;
  private room = 256;
  constructor(mat: THREE.Material, private uv: boolean) {
    this.mesh = new THREE.BatchedMesh(this.room, this.verts, 0, mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;       // 낱개로 거른다 (화면은 카메라, 그림자는 빛 쪽에서)
    this.mesh.perObjectFrustumCulled = true;
    this.mesh.sortObjects = false;
    this.mesh.matrixAutoUpdate = false;
  }
  add(t: Tris & { uv?: Float32Array }): number {
    const n = t.pos.length / 3, g = new THREE.BufferGeometry(), nor = new Int8Array(n * 4), col = new Uint16Array(n * 4);
    for (let i = 0; i < t.pos.length; i += 9) {
      const p = t.pos, ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
      for (let k = 0; k < 3; k++) {
        const o = (i / 3 + k) * 4;
        nor[o] = Math.round((x / l) * 127); nor[o + 1] = Math.round((y / l) * 127); nor[o + 2] = Math.round((z / l) * 127);
        for (let c = 0; c < 3; c++) col[o + c] = Math.round(Math.min(1, t.col[i + k * 3 + c]) * 65535);
        col[o + 3] = 65535;
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    if (this.uv) g.setAttribute('uv', new THREE.BufferAttribute(t.uv!, 2));
    const m = this.mesh;
    if (this.used && m.unusedVertexCount < n) {
      m.optimize();
      if (m.unusedVertexCount < n) { this.verts = Math.ceil(Math.max(this.verts * 1.6, this.verts + n)); m.setGeometrySize(this.verts, 0); }
    }
    this.used = true;
    return m.addGeometry(g);
  }
  private used = false;
  drop(id: number) { this.mesh.deleteGeometry(id); }
  put(shape: number, at: THREE.Matrix4): number {
    if (this.mesh.instanceCount >= this.room) { this.room *= 2; this.mesh.setInstanceCount(this.room); }
    const i = this.mesh.addInstance(shape);
    this.mesh.setMatrixAt(i, at);
    return i;
  }
}

/** 건물 한 채의 먼 모습 */
interface Slot { body: number; tile: number; far: FarShape; very: FarShape; level: 0 | 1 | 2; soft: boolean }

/**
 * 먼 건물들. 건물이 몇 채든 몸체 한 번, 기와 지붕 한 번만 그린다.
 * level 0 = 가까움(BuildingVisual이 그린다) · 1 = 간단한 모양 · 2 = 아주 먼 모양. 그림자에는 1·2 모두 아주 먼 모양을 쓴다.
 */
export class FarBuildings {
  readonly group = new THREE.Group();
  private body = new Heap(bakedMaterial(), false);
  private tile = new Heap(farTileMaterial(), true);
  private slots = new Map<number, Slot>();

  constructor() {
    this.body.mesh.name = 'far'; this.tile.mesh.name = 'farTile';
    this.group.add(this.body.mesh, this.tile.mesh);
    this.group.visible = false;
  }

  shape(t: FarTris): FarShape { return { body: this.body.add(t.body), tile: t.tile ? this.tile.add(t.tile) : -1 }; }
  dropShape(s: FarShape) { this.body.drop(s.body); if (s.tile >= 0) this.tile.drop(s.tile); }

  add(uid: number, far: FarShape, very: FarShape, at: THREE.Matrix4) {
    const s: Slot = { far, very, level: 0, soft: false, body: this.body.put(far.body, at), tile: far.tile >= 0 ? this.tile.put(far.tile, at) : -1 };
    this.slots.set(uid, s);
    this.show(s, 0);
    this.group.visible = true;
  }
  has(uid: number) { return this.slots.has(uid); }
  remove(uid: number) {
    const s = this.slots.get(uid);
    if (!s) return;
    this.body.mesh.deleteInstance(s.body);
    if (s.tile >= 0) this.tile.mesh.deleteInstance(s.tile);
    this.slots.delete(uid);
  }
  level(uid: number) { return this.slots.get(uid)?.level ?? 0; }
  setLevel(uid: number, level: 0 | 1 | 2) {
    const s = this.slots.get(uid);
    if (!s || s.level === level) return;
    s.level = level;
    this.show(s, level);
  }
  /** 가까운 건물의 그림자를 간단한 모양이 대신 드리울지 */
  setSoft(uid: number, on: boolean) { const s = this.slots.get(uid); if (s) s.soft = on; }
  private show(s: Slot, level: number) {
    const q = level === 2 ? s.very : s.far;
    this.body.mesh.setGeometryIdAt(s.body, q.body); this.body.mesh.setVisibleAt(s.body, level > 0);
    if (s.tile < 0) return;
    if (q.tile >= 0) this.tile.mesh.setGeometryIdAt(s.tile, q.tile);
    this.tile.mesh.setVisibleAt(s.tile, level > 0 && q.tile >= 0);
  }

  /** 그림자를 그리기 앞뒤로 (render/ShadowPass) */
  shadowOn() { for (const s of this.slots.values()) if (s.level === 1) this.show(s, 2); else if (!s.level && s.soft) this.show(s, 1); }
  shadowOff() { for (const s of this.slots.values()) if (s.level === 1) this.show(s, 1); else if (!s.level && s.soft) this.show(s, 0); }

  get count() { let n = 0; for (const s of this.slots.values()) if (s.level) n++; return n; }
}
