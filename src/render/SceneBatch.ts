import * as THREE from 'three';

interface Item { id: number; geo: number; key: string; seen: number }

/**
 * 조각이 많은 장비(공성 무기·진)를 한 번에 그린다. 조각 나무(Object3D)는 장면에 넣지 않고 움직임만 셈하며,
 * 보이는 조각마다 자리만 묶음(BatchedMesh)에 옮겨 적는다. 단색 재질은 색을 정점에 적어 같은 재질로 합친다.
 */
export class SceneBatch {
  readonly mesh: THREE.BatchedMesh;
  private room = 128;
  private verts = 40000;
  private any = false;
  private items = new Map<THREE.Mesh, Item>();
  private geos = new Map<string, { id: number; users: number }>();
  private turn = 0;

  constructor(mat: THREE.Material) {
    this.mesh = new THREE.BatchedMesh(this.room, this.verts, 0, mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.sortObjects = false;
    this.mesh.visible = false;
  }

  private geometry(m: THREE.Mesh, key: string, color: THREE.Color | null): number {
    const g = this.geos.get(key);
    if (g) { g.users++; return g.id; }
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, n = src.attributes.position.count, out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(src.attributes.position.array), 3));
    const col = new Float32Array(n * 3), own = src.attributes.color;
    for (let i = 0; i < n; i++) { col[i * 3] = color ? color.r : own.getX(i); col[i * 3 + 1] = color ? color.g : own.getY(i); col[i * 3 + 2] = color ? color.b : own.getZ(i); }
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const b = this.mesh;
    if (this.any && b.unusedVertexCount < n) {
      b.optimize();
      if (b.unusedVertexCount < n) { this.verts = Math.ceil(Math.max(this.verts * 1.6, this.verts + n)); b.setGeometrySize(this.verts, 0); }
    }
    this.any = true;
    const id = b.addGeometry(out);
    this.geos.set(key, { id, users: 1 });
    return id;
  }
  private drop(key: string) {
    const g = this.geos.get(key);
    if (g && --g.users <= 0) { this.mesh.deleteGeometry(g.id); this.geos.delete(key); }
  }

  /** 지금 있는 조각 나무들에 맞춘다 (매 장) */
  sync(roots: Iterable<THREE.Object3D>) {
    const turn = ++this.turn, b = this.mesh;
    let shown = 0;
    const walk = (o: THREE.Object3D, vis: boolean) => {
      vis = vis && o.visible;
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mat = m.material as THREE.MeshStandardMaterial, flat = !mat.vertexColors, key = flat ? `${m.geometry.uuid}|${mat.color.getHex()}` : m.geometry.uuid;
        let it = this.items.get(m);
        if (it && it.key !== key) { b.deleteInstance(it.id); this.items.delete(m); this.drop(it.key); it = undefined; }
        if (!it && vis) {
          const geo = this.geometry(m, key, flat ? mat.color : null);
          if (b.instanceCount >= this.room) { this.room *= 2; b.setInstanceCount(this.room); }
          it = { id: b.addInstance(geo), geo, key, seen: turn };
          this.items.set(m, it);
        }
        if (it) { it.seen = turn; b.setVisibleAt(it.id, vis); if (vis) { b.setMatrixAt(it.id, m.matrixWorld); shown++; } }
      }
      for (const c of o.children) walk(c, vis);
    };
    for (const r of roots) { r.updateMatrixWorld(); walk(r, true); }
    // 치운 장비: 자리부터 지우고 형상을 지운다
    for (const [m, it] of this.items) if (it.seen !== turn) { b.deleteInstance(it.id); this.items.delete(m); this.drop(it.key); }
    b.visible = shown > 0;
  }
}

/**
 * 조각마다 다시 만들 수 있는 붙박이 형상들을 한 번에 그린다 (성벽 묶음).
 * 자리를 넉넉히 잡아 두고, 다시 만든 것이 그 안에 들면 덮어쓴다 (공사가 나아갈 때마다 자리를 옮기지 않게).
 */
export class ChunkBatch {
  readonly mesh: THREE.BatchedMesh;
  private room = 32;
  private verts = 60000;
  private any = false;
  private parts = new Map<string, { geo: number; inst: number; cap: number }>();

  constructor(mat: THREE.Material, cast: boolean) {
    this.mesh = new THREE.BatchedMesh(this.room, this.verts, 0, mat);
    this.mesh.castShadow = cast; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.sortObjects = false;
    this.mesh.visible = false;
  }

  set(key: string, pos: Float32Array, col: Float32Array) {
    const n = pos.length / 3, b = this.mesh, was = this.parts.get(key);
    if (!n) { this.drop(key); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (was && was.cap >= n) { b.setGeometryAt(was.geo, g); return; }
    if (was) this.drop(key);
    const cap = Math.ceil((n * 1.4) / 3) * 3;
    if (this.any && b.unusedVertexCount < cap) {
      b.optimize();
      if (b.unusedVertexCount < cap) { this.verts = Math.ceil(Math.max(this.verts * 1.8, this.verts + cap)); b.setGeometrySize(this.verts, 0); }
    } else if (!this.any && cap > this.verts) { this.verts = cap * 2; b.setGeometrySize(this.verts, 0); }
    this.any = true;
    if (b.instanceCount >= this.room) { this.room *= 2; b.setInstanceCount(this.room); }
    const geo = b.addGeometry(g, cap);
    this.parts.set(key, { geo, inst: b.addInstance(geo), cap });
    b.visible = true;
  }
  drop(key: string) {
    const p = this.parts.get(key);
    if (!p) return;
    this.mesh.deleteInstance(p.inst); this.mesh.deleteGeometry(p.geo);
    this.parts.delete(key);
    this.mesh.visible = this.parts.size > 0;
  }
}
