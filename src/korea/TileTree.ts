import * as THREE from 'three';
import { KOREA } from '../data/koreaWorld';
import type { KoreaTerrain } from './KoreaTerrain';
import type { WorldTerrain } from '../world/WorldTerrain';
import type { TileOut } from './worker';
import type { Workers } from './Workers';

interface Node {
  x: number; z: number; size: number; level: number;
  kids: Node[] | null;
  mesh: THREE.Mesh | null;
  asked: boolean;
  used: number;
  lo: number; hi: number;
}

/** 치마 정점 k가 매달린 가장자리 정점 (작업자가 만든 차례: 북·남·서·동) */
const edge = (k: number): number => { const q = KOREA.tile.quads, m = q + 1, e = Math.floor((k - m * m) / m), i = (k - m * m) % m; return e === 0 ? i : e === 1 ? q * m + i : e === 2 ? i * m : i * m + q; };

/**
 * 지형 쿼드트리: 가까우면 잘게, 멀면 성기게. 필요한 타일만 작업자가 만들고 오래 안 쓴 타일은 버린다.
 * 아이 넷이 다 준비될 때까지는 부모를 그린다 (빈 곳이 보이지 않게). 단계 사이 틈은 타일 둘레 치마가 가린다.
 */
export class TileTree {
  readonly group = new THREE.Group();
  private roots: Node[] = [];
  private index: THREE.BufferAttribute;
  private frame = 0;
  private all = new Set<Node>();
  private shown: Node[] = [];
  private cam = new THREE.Vector3();
  splitK = KOREA.tile.splitK;
  /** 고친 땅 (world/WorldTerrain) — 타일이 오면 그 위에 얹고, 고칠 때마다 정점을 옮긴다 */
  ground: WorldTerrain | null = null;
  constructor(private t: KoreaTerrain, private w: Workers, private mat: THREE.Material) {
    const q = KOREA.tile.quads, n = q + 1, ix: number[] = [];
    for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const a = j * n + i; ix.push(a, a + n + 1, a + 1, a, a + n, a + n + 1); }
    const skirt = (edge: (k: number) => number, from: number, flip: boolean) => {
      for (let k = 0; k < q; k++) { const a = edge(k), b = edge(k + 1), c = from + k, d = from + k + 1; if (flip) ix.push(a, b, c, b, d, c); else ix.push(a, c, b, b, c, d); }
    };
    const s = n * n;
    skirt((k) => k, s, true); skirt((k) => (n - 1) * n + k, s + n, false); skirt((k) => k * n, s + 2 * n, false); skirt((k) => k * n + n - 1, s + 3 * n, true);
    this.index = new THREE.BufferAttribute(new Uint16Array(ix), 1);
    // 뿌리: 지도를 덮는 가장 큰 타일들
    let size = KOREA.tile.leaf, level = 0;
    while (size * 2 < Math.min(t.halfX, t.halfZ) * 1.2) { size *= 2; level++; }
    const nx = Math.ceil((t.halfX * 2) / size), nz = Math.ceil((t.halfZ * 2) / size);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.roots.push(this.node((i - nx / 2) * size, (j - nz / 2) * size, size, level));
  }
  private node(x: number, z: number, size: number, level: number): Node { return { x, z, size, level, kids: null, mesh: null, asked: false, used: 0, lo: -10, hi: 60 }; }

  private dist(n: Node) {
    const dx = Math.max(n.x - this.cam.x, 0, this.cam.x - n.x - n.size), dz = Math.max(n.z - this.cam.z, 0, this.cam.z - n.z - n.size), dy = Math.max(0, this.cam.y - n.hi);
    return Math.hypot(dx, dy, dz);
  }
  private request(n: Node) {
    if (n.mesh || n.asked) return;
    n.asked = true;
    this.w.ask('tile', n.x, n.z, n.size, () => (this.frame - n.used > 90 && n.level !== this.roots[0].level ? -1 : Math.max(0, 8 + this.dist(n) / n.size - n.level * 0.4)), (o) => {
      n.asked = false;
      if (!o) return;
      const d = o as TileOut, g = new THREE.BufferGeometry(), G = this.ground;
      if (G && n.level === 0) G.adopt(n.x - G.ox, n.z - G.oz, d.pos);
      if (G?.edited(n.x - G.ox, n.z - G.oz, n.x + n.size - G.ox, n.z + n.size - G.oz)) this.shift(n, d.pos, (x, z) => G.deltaAt(x - G.ox, z - G.oz));
      g.setIndex(this.index);
      g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(d.col, 3, true));
      // 법선은 셰이더가 면마다 구한다 (flatShading)
      const m = new THREE.Vector3(n.size / 2, (d.lo + d.hi) / 2, n.size / 2);
      g.boundingSphere = new THREE.Sphere(m, Math.hypot(n.size * 0.7072, (d.hi - d.lo) / 2));
      n.mesh = new THREE.Mesh(g, this.mat);
      n.mesh.position.set(n.x, 0, n.z);
      n.mesh.receiveShadow = true;
      n.mesh.visible = false;
      n.mesh.matrixAutoUpdate = false; n.mesh.updateMatrix();
      n.lo = d.lo; n.hi = d.hi;
      this.group.add(n.mesh); this.all.add(n);
    });
  }
  private visit(n: Node): boolean {
    n.used = this.frame;
    const split = n.level > 0 && this.dist(n) < n.size * this.splitK;
    if (split) {
      if (!n.kids) { const s = n.size / 2; n.kids = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => this.node(n.x + a * s, n.z + b * s, s, n.level - 1)); }
      let ok = true;
      for (const k of n.kids) { k.used = this.frame; if (!k.mesh) { this.request(k); ok = false; } }
      if (ok) { for (const k of n.kids) this.visit(k); return true; }
    }
    if (n.mesh) this.shown.push(n); else this.request(n);
    return !!n.mesh;
  }
  update(cam: THREE.Vector3) {
    this.frame++;
    this.cam.copy(cam);
    for (const n of this.shown) if (n.mesh) n.mesh.visible = false;
    this.shown = [];
    for (const r of this.roots) this.visit(r);
    for (const n of this.shown) n.mesh!.visible = true;
    if (this.all.size > KOREA.tile.cache && this.frame % 20 === 0) {
      const old = [...this.all].filter((n) => this.frame - n.used > 30 && n.level !== this.roots[0].level).sort((a, b) => a.used - b.used);
      for (const n of old.slice(0, this.all.size - KOREA.tile.cache)) { this.group.remove(n.mesh!); n.mesh!.geometry.dispose(); n.mesh = null; this.all.delete(n); }
    }
  }
  /** 정점마다 높이를 더한다 (치마도 제 가장자리를 따라) */
  private shift(n: Node, pos: Float32Array, add: (x: number, z: number, y: number) => number) {
    const q = KOREA.tile.quads, m = q + 1, s = n.size / q;
    for (let k = 0; k < pos.length / 3; k++) {
      const a = k < m * m ? k : edge(k), i = a % m, j = (a - i) / m, y = pos[k * 3 + 1];
      pos[k * 3 + 1] = y + add(n.x + i * s, n.z + j * s, y);
    }
  }
  /** 땅이 바뀐 범위 (지도 좌표): 걸친 타일의 정점을 새 높이로 */
  changed(x0: number, z0: number, x1: number, z1: number) {
    const G = this.ground; if (!G) return;
    const q = KOREA.tile.quads, m = q + 1;
    for (const n of this.all) {
      if (n.x > x1 || n.z > z1 || n.x + n.size < x0 || n.z + n.size < z0) continue;
      const at = n.mesh!.geometry.attributes.position as THREE.BufferAttribute, pos = at.array as Float32Array, s = n.size / q, drop = Math.max(2, s * 1.6);
      for (let k = 0; k < pos.length / 3; k++) {
        const skirt = k >= m * m, a = skirt ? edge(k) : k, i = a % m, j = (a - i) / m, x = n.x + i * s, z = n.z + j * s;
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        pos[k * 3 + 1] = G.vertexY(G.vertexOf(x - G.ox, z - G.oz)) - (skirt ? drop : 0);
      }
      at.needsUpdate = true;
    }
  }
  get ready() { return this.roots.every((r) => r.mesh); }
  get stats() { return { shown: this.shown.length, kept: this.all.size }; }
  /** 들고 있는 타일 메모리 (MB) */
  get memoryMB() { const n = (KOREA.tile.quads + 1) ** 2 + 4 * (KOREA.tile.quads + 1); return (this.all.size * n * 15) / 1e6; }
  dispose() { for (const n of this.all) n.mesh!.geometry.dispose(); this.all.clear(); this.group.clear(); void this.t; }
}
