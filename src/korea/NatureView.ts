import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KOREA } from '../data/koreaWorld';
import { PALETTE } from '../render/palette';
import { broadleafFarGeometry, broadleafGeometry, paint, pineFarGeometry, pineGeometry, rockFarGeometry, rockGeometry } from '../render/NatureMesh';
import type { KoreaTerrain } from './KoreaTerrain';
import type { NatureOut } from './worker';
import type { Workers } from './Workers';

interface Tile { x: number; z: number; size: number; clump: boolean; group: THREE.Group | null; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[]; used: number; asked: boolean; empty: boolean }

/** 숲 덩어리: 우듬지 몇 개를 붙인 낮은 덩이 */
function clumpGeometry(pine: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const spots = [[0, 0, 1.1], [4.2, 0.9, 0.8], [-2.9, 3.1, 0.95], [-4.6, -1.6, 0.7], [1.9, -4.4, 0.9], [2.4, 4.6, 0.62]];
  spots.forEach(([x, z, s], i) => {
    const c = (pine ? PALETTE.pine : PALETTE.leaf).clone().offsetHSL(0, 0, (i - 2) * 0.012);
    const g = pine ? new THREE.ConeGeometry(2.9 * s, 6.4 * s, 5, 1, true).translate(x, 3.2 * s, z) : new THREE.OctahedronGeometry(3 * s, 0).scale(1, 0.85, 1).translate(x, 2.7 * s, z);
    parts.push(paint(g, c));
  });
  return mergeGeometries(parts)!;
}

/**
 * 숲과 바위: 타일마다 InstancedMesh. 가까우면 자세한 나무, 조금 멀면 단순한 나무, 더 멀면 숲 덩어리, 그 너머는 땅 색만.
 * 경계에서 튀지 않게 셰이더가 거리로 크기를 줄여 감춘다.
 */
export class NatureView {
  readonly group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private frame = 0;
  private geoN = [pineGeometry(), broadleafGeometry(), rockGeometry()];
  private geoF = [pineFarGeometry(), broadleafFarGeometry(), rockFarGeometry()];
  private geoC = [clumpGeometry(true), clumpGeometry(false)];
  private basalt = [rockGeometry(new THREE.Color(0x55524d)), rockFarGeometry(new THREE.Color(0x55524d))];
  private mats: THREE.Material[];
  enabled = true;
  /** 이 자리의 나무·바위를 치웠는가 (건물·길이 놓인 곳) */
  hidden: ((x: number, z: number) => boolean) | null = null;
  /** 이 타일은 그리지 않는다 (고을 둘레 — 자원으로 따로 그린다) */
  skip: ((x: number, z: number, size: number) => boolean) | null = null;
  instances = 0;
  constructor(private t: KoreaTerrain, private w: Workers) {
    const N = KOREA.nature;
    // [가까이 사라지기 시작, 다 나타남, 줄기 시작, 다 사라짐] (m)
    const mk = (a: number, b: number, c: number, d: number) => {
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float dd = distance(ip, cameraPosition);
            transformed *= smoothstep(${a.toFixed(1)}, ${b.toFixed(1)}, dd) * (1.0 - smoothstep(${c.toFixed(1)}, ${d.toFixed(1)}, dd)); }`);
      };
      m.customProgramCacheKey = () => `n${a},${b},${c},${d}`;
      return m;
    };
    this.mats = [mk(-2, -1, N.far * 0.86, N.far), mk(N.far * 0.8, N.far * 0.95, N.clumpFar * 0.86, N.clumpFar)];
  }

  private fill(tile: Tile, o: NatureOut | null) {
    tile.asked = false;
    if (!o) { this.tiles.delete(key(tile)); return; }
    const g = new THREE.Group(); g.position.set(tile.x, 0, tile.z);
    const jeju = this.t.regionAt(tile.x + tile.size / 2, tile.z + tile.size / 2) === 9;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const make = (geo: THREE.BufferGeometry, a: Float32Array, mat: THREE.Material, shadow: boolean) => {
      const n = a.length / 6, mesh = new THREE.InstancedMesh(geo, mat, n);
      for (let k = 0; k < n; k++) {
        const i = k * 6;
        m4.compose(p.set(a[i], a[i + 1] - 0.15, a[i + 2]), q.setFromAxisAngle(up, a[i + 4]), s.setScalar(a[i + 3]));
        mesh.setMatrixAt(k, m4); mesh.setColorAt(k, c.setScalar(a[i + 5]));
      }
      const h = tile.size / 2;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(h, (o.lo + o.hi) / 2 + 3, h), Math.hypot(h * 1.5, (o.hi - o.lo) / 2 + 8));
      mesh.castShadow = shadow; mesh.receiveShadow = shadow;
      g.add(mesh);
      return mesh;
    };
    o.kinds.forEach((a, k) => {
      if (!a.length) return;
      if (tile.clump) tile.far.push(make(this.geoC[k], a, this.mats[1], false));
      else {
        tile.near.push(make(k === 2 && jeju ? this.basalt[0] : this.geoN[k], a, this.mats[0], true));
        tile.far.push(make(k === 2 && jeju ? this.basalt[1] : this.geoF[k], a, this.mats[0], false));
      }
    });
    tile.empty = !g.children.length;
    tile.group = g; this.group.add(g);
    if (this.hidden) this.hide(tile);
  }
  private hide(t: Tile, x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) {
    const m4 = new THREE.Matrix4(), e = m4.elements;
    for (const m of [...t.near, ...t.far]) {
      let hit = false;
      for (let k = 0; k < m.count; k++) {
        m.getMatrixAt(k, m4);
        const x = t.x + e[12], z = t.z + e[14];
        if (x < x0 || x > x1 || z < z0 || z > z1 || !e[0] && !e[5] || !this.hidden!(x, z)) continue;
        e[0] = e[1] = e[2] = e[4] = e[5] = e[6] = e[8] = e[9] = e[10] = 0; m.setMatrixAt(k, m4); hit = true;
      }
      if (hit) m.instanceMatrix.needsUpdate = true;
    }
  }
  private over(x0: number, z0: number, x1: number, z1: number) { return [...this.tiles.values()].filter((t) => t.group && t.x < x1 && t.z < z1 && t.x + t.size > x0 && t.z + t.size > z0); }
  /** 이 범위에 새로 놓인 것 아래의 나무·바위를 치운다 */
  rehide(x0: number, z0: number, x1: number, z1: number) { if (this.hidden) for (const t of this.over(x0, z0, x1, z1)) this.hide(t, x0, z0, x1, z1); }
  /** 이 범위의 타일을 다시 만든다 (치운 자리에 나무가 돌아온다) */
  reload(x0 = -Infinity, z0 = -Infinity, x1 = Infinity, z1 = Infinity) { for (const t of this.over(x0, z0, x1, z1)) { this.drop(t); this.tiles.delete(key(t)); } }

  /** cam = 카메라 자리 (지도 좌표) */
  update(cam: THREE.Vector3) {
    this.frame++;
    const N = KOREA.nature;
    this.instances = 0;
    const ring = (size: number, far: number, clump: boolean) => {
      const r = Math.sqrt(Math.max(0, far * far - Math.max(0, cam.y - 60) ** 2));
      if (!this.enabled || !r) return;
      for (let j = Math.floor((cam.z - r) / size); j <= Math.floor((cam.z + r) / size); j++) for (let i = Math.floor((cam.x - r) / size); i <= Math.floor((cam.x + r) / size); i++) {
        const x = i * size, z = j * size;
        const d = Math.hypot(Math.max(x - cam.x, 0, cam.x - x - size), Math.max(z - cam.z, 0, cam.z - z - size));
        if (d > r) continue;
        if (this.skip?.(x, z, size)) continue;
        const k = `${clump ? 'c' : 'n'}${i},${j}`;
        let t = this.tiles.get(k);
        if (!t) {
          if (Math.abs(x) > this.t.halfX || Math.abs(z) > this.t.halfZ) continue;
          t = { x, z, size, clump, group: null, near: [], far: [], used: this.frame, asked: true, empty: false };
          this.tiles.set(k, t);
          const tt = t;
          this.w.ask(clump ? 'clump' : 'nature', x, z, size, () => (this.frame - tt.used > 40 ? -1 : 0.6 + Math.hypot(x + size / 2 - cam.x, z + size / 2 - cam.z) / 260), (o) => this.fill(tt, o as NatureOut | null));
        }
        t.used = this.frame;
        if (!t.group) continue;
        const near = !clump && Math.hypot(d, Math.max(0, cam.y - 40)) < N.near;
        for (const m of t.near) m.visible = near;
        for (const m of t.far) { m.visible = !near; }
        for (const m of near ? t.near : t.far) this.instances += m.count;
      }
    };
    ring(N.tile, N.far, false);
    ring(N.clumpTile, N.clumpFar, true);
    for (const t of this.tiles.values()) if (t.group) t.group.visible = t.used === this.frame;
    if (this.tiles.size > N.cache && this.frame % 30 === 0) for (const [k, t] of this.tiles) if (t.group && this.frame - t.used > 120) { this.drop(t); this.tiles.delete(k); }
  }
  private drop(t: Tile) { this.group.remove(t.group!); for (const m of [...t.near, ...t.far]) m.dispose(); }
  dispose() { for (const t of this.tiles.values()) if (t.group) this.drop(t); this.tiles.clear(); for (const g of [...this.geoN, ...this.geoF, ...this.geoC, ...this.basalt]) g.dispose(); for (const m of this.mats) m.dispose(); }
}
const key = (t: Tile) => `${t.clump ? 'c' : 'n'}${Math.round(t.x / t.size)},${Math.round(t.z / t.size)}`;
