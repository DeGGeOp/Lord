import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng';
import { PALETTE } from '../render/palette';
import type { KoreaTerrain } from './KoreaTerrain';

const CHUNK = 1024;

/** 여울 모습: 얕은 물에 이는 흰 물결과, 건너는 자리 위아래에 드러난 냇돌. 지도 조각마다 한 덩어리로 합친다 */
export class FordView {
  readonly group = new THREE.Group();
  private foam = new THREE.MeshBasicMaterial({ color: 0xf4f6ef, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private rock = new THREE.MeshLambertMaterial({ color: PALETTE.rock, flatShading: true });
  constructor(t: KoreaTerrain) {
    const parts = new Map<string, { foam: THREE.BufferGeometry[]; rock: THREE.BufferGeometry[] }>();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    const lens = new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2), stone = new THREE.IcosahedronGeometry(1, 0);
    for (const f of t.p.fords) {
      const key = `${Math.floor(f.x / CHUNK)},${Math.floor(f.z / CHUNK)}`, r = mulberry32(Math.round(f.x * 31 + f.z * 17) >>> 0);
      let c = parts.get(key); if (!c) parts.set(key, (c = { foam: [], rock: [] }));
      const put = (g: THREE.BufferGeometry, along: number, across: number, y: number, rot: number, sx: number, sy: number, sz: number) => {
        p.set(f.x + f.dx * along - f.dz * across, y, f.z + f.dz * along + f.dx * across);
        if (t.river(p.x, p.z).edge > -0.3) return null;
        return g.clone().applyMatrix4(m.compose(p, q.setFromAxisAngle(up, rot), s.set(sx, sy, sz)));
      };
      const flow = Math.atan2(-f.dz, f.dx), n = Math.min(60, Math.round(f.w * 2.2));
      for (let i = 0; i < n; i++) {
        const g = put(lens, (r() * 2 - 1) * f.half, (r() - 0.5) * f.w, f.y + 0.05, flow + (r() - 0.5) * 0.5, 0.5 + r() * 0.9, 1, 0.06 + r() * 0.08);
        if (g) c.foam.push(g);
      }
      for (let i = 0; i < Math.min(22, f.w * 1.1); i++) {
        const k = 0.22 + r() * 0.34, g = put(stone, (f.half + 0.8 + r() * 3) * (r() < 0.5 ? -1 : 1), (r() - 0.5) * f.w, f.y - k * 0.15, r() * 6, k * (1 + r() * 0.5), k * 0.6, k);
        if (g) c.rock.push(g);
      }
    }
    for (const c of parts.values()) for (const [list, mat] of [[c.foam, this.foam], [c.rock, this.rock]] as const) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list)!, mat);
      mesh.renderOrder = mat === this.foam ? 4 : 0; mesh.receiveShadow = mat === this.rock;
      for (const g of list) g.dispose();
      this.group.add(mesh);
    }
    lens.dispose(); stone.dispose();
  }
  /** 큰물이 들면 여울 물결이 묻힌다 (돌은 불어난 물에 잠긴다) */
  flood(k: number) { this.foam.opacity = 0.55 * (1 - k); }
  dispose() { for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose(); this.foam.dispose(); this.rock.dispose(); }
}
