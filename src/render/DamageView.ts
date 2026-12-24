import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { COMBAT } from '../data/combat';
import type { BuildingState } from '../entities/Building';
import { getLayout } from '../entities/BuildingLayout';
import { mulberry32 } from '../core/rng';
import type { BuildingVisual } from './BuildingVisual';

/**
 * 부서진 건물 겉모습 (systems/CombatSystem 내구도). 피도 불꽃도 없이, 둥근 모양으로:
 * - 벽 구멍: 바깥에서 벽 쪽으로 광선을 쏴 맞은 면에 어두운 구멍 + 드러난 욋가지 테 (몇 개는 내구도가 낮을수록 늘어난다)
 * - 지붕 틈: 위에서 지붕으로 광선을 쏴 맞은 면에 어두운 틈 + 드러난 개판 테
 * - 떨어진 기와 (초가는 짚 뭉치): 처마 아래 땅에 흩어진 조각
 * 단계 (data/combat building.crack · ruin)가 바뀔 때만 다시 만든다. 무너지면 건물째 지워진다.
 */
export class DamageView {
  private items = new Map<number, { tier: number; g: THREE.Group; v: BuildingVisual }>();
  private ray = new THREE.Raycaster();
  private mats = {
    hole: new THREE.MeshStandardMaterial({ color: 0x1f1913, roughness: 1, side: THREE.DoubleSide }),
    lath: new THREE.MeshStandardMaterial({ color: 0x8a6c47, roughness: 1, side: THREE.DoubleSide }),
    board: new THREE.MeshStandardMaterial({ color: 0x6e5538, roughness: 1, side: THREE.DoubleSide }),
    tile: new THREE.MeshStandardMaterial({ color: 0x4c4d52, roughness: 0.9, side: THREE.DoubleSide }),
    straw: new THREE.MeshStandardMaterial({ color: 0xb59a5e, roughness: 1 }),
    clay: new THREE.MeshStandardMaterial({ color: 0x9d8463, roughness: 1 }),
  };
  private tileGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.3, 8, 1, true, 0, Math.PI);
  private strawGeo = new THREE.SphereGeometry(0.16, 7, 5);
  private clayGeo = new THREE.DodecahedronGeometry(0.08, 0);

  constructor(private visual: (uid: number) => BuildingVisual | undefined, private ratio: (b: BuildingState) => number,
    private ground: (x: number, z: number) => number) {}

  /** 0 = 멀쩡 · 1 = 금 감 · 2 = 크게 부서짐 */
  private tier(b: BuildingState) {
    if (b.hp == null) return 0;
    const r = this.ratio(b);
    return r >= COMBAT.building.crack ? 0 : r >= COMBAT.building.ruin ? 1 : 2;
  }

  update(buildings: BuildingState[]) {
    const seen = new Set<number>();
    for (const b of buildings) {
      const t = b.status === 'complete' ? this.tier(b) : 0;
      if (!t) continue;
      const v = this.visual(b.uid);
      if (!v) continue;
      seen.add(b.uid);
      const old = this.items.get(b.uid);
      if (old && old.tier === t && old.v === v) continue;
      if (old) this.drop(old);
      const g = this.build(b, v, t);
      v.group.add(g);
      this.items.set(b.uid, { tier: t, g, v });
    }
    for (const [uid, it] of this.items) if (!seen.has(uid)) { this.drop(it); this.items.delete(uid); }
  }

  private drop(it: { g: THREE.Group }) {
    it.g.removeFromParent();
    it.g.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.userData.own) (o as THREE.Mesh).geometry.dispose(); });
  }

  /** 둥근 테두리가 조금씩 울퉁불퉁한 원판 */
  private blob(r: number, rand: () => number) {
    const n = 11, pts: THREE.Vector2[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, k = r * (0.75 + rand() * 0.4);
      pts.push(new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k * (0.8 + rand() * 0.3)));
    }
    const geo = new THREE.ShapeGeometry(new THREE.Shape(new THREE.SplineCurve([...pts, pts[0]]).getPoints(22)));
    geo.userData.own = true;
    return geo;
  }

  /** 맞은 면 위에 원판 (n 방향으로 조금 띄움) */
  private patch(g: THREE.Group, p: THREE.Vector3, n: THREE.Vector3, r: number, inner: THREE.Material, rim: THREE.Material, rand: () => number) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const spin = new THREE.Quaternion().setFromAxisAngle(n, rand() * Math.PI);
    for (const [geo, m, off] of [[this.blob(r * 1.25, rand), rim, 0.012], [this.blob(r, rand), inner, 0.022]] as const) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.copy(p).addScaledVector(n, off);
      mesh.quaternion.copy(spin).multiply(q);
      g.add(mesh);
    }
  }

  private build(b: BuildingState, v: BuildingVisual, tier: number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'damage';
    const def = Registry.building(b.defId);
    const L = getLayout(def, b.variantId, b.seed ?? b.uid);
    const rand = mulberry32((b.uid * 7919) ^ (tier * 131));
    v.group.updateMatrixWorld(true);
    const targets: THREE.Object3D[] = [];
    v.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) targets.push(o); });
    const inv = new THREE.Matrix4().copy(v.group.matrixWorld).invert();
    const nm = new THREE.Matrix3();
    const hitLocal = (from: THREE.Vector3, dir: THREE.Vector3, far: number) => {
      const wf = from.clone().applyMatrix4(v.group.matrixWorld);
      const wd = dir.clone().transformDirection(v.group.matrixWorld);
      this.ray.set(wf, wd); this.ray.far = far;
      const h = this.ray.intersectObjects(targets, false)[0];
      if (!h?.face) return null;
      const p = h.point.clone().applyMatrix4(inv);
      nm.getNormalMatrix(h.object.matrixWorld);
      const n = h.face.normal.clone().applyMatrix3(nm).normalize().transformDirection(inv);
      if (n.dot(dir) > 0) n.negate();
      return { p, n };
    };
    const r = L.site, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const pillarH = L.spec.pillarHeight ?? 2.8;
    const base = L.maruHeight ?? 0;
    // 벽 구멍: 바깥 둘레에서 가운데 쪽으로
    const holes = tier === 1 ? 2 + Math.floor(rand() * 2) : 4 + Math.floor(rand() * 3);
    for (let i = 0, tries = 0; i < holes && tries < holes * 4; tries++) {
      const a = rand() * Math.PI * 2;
      const from = new THREE.Vector3(cx + Math.cos(a) * 30, base + 0.5 + rand() * pillarH * 0.55, cz + Math.sin(a) * 30);
      const dir = new THREE.Vector3(cx - from.x, 0, cz - from.z).normalize();
      const h = hitLocal(from, dir, 40);
      if (!h || Math.abs(h.n.y) > 0.4) continue;
      this.patch(g, h.p, h.n, 0.22 + rand() * (tier === 2 ? 0.28 : 0.16), this.mats.hole, this.mats.lath, rand);
      i++;
    }
    // 지붕 틈: 몸체 사각형 위에서 아래로
    const thatch = L.spec.roof === 'choga';
    const gaps = tier === 1 ? 1 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 3);
    for (let i = 0, tries = 0; i < gaps && tries < gaps * 4 && L.masses.length; tries++) {
      const m = L.masses[Math.floor(rand() * L.masses.length)].rect;
      const from = new THREE.Vector3(m.x0 + (m.x1 - m.x0) * (0.1 + rand() * 0.8), 40, m.z0 + (m.z1 - m.z0) * (0.1 + rand() * 0.8));
      const h = hitLocal(from, new THREE.Vector3(0, -1, 0), 60);
      if (!h || h.n.y < 0.25) continue;
      this.patch(g, h.p, h.n, 0.3 + rand() * 0.3, this.mats.hole, thatch ? this.mats.straw : this.mats.board, rand);
      i++;
    }
    // 처마 아래 떨어진 조각 (기와 / 짚 뭉치) + 흙덩이
    const pieces = tier === 1 ? 7 : 16;
    const out = L.eave.length ? L.eave : [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]] as [number, number][];
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    for (let i = 0; i < pieces; i++) {
      const k = Math.floor(rand() * out.length), p0 = out[k], p1 = out[(k + 1) % out.length], t = rand();
      let lx = p0[0] + (p1[0] - p0[0]) * t, lz = p0[1] + (p1[1] - p0[1]) * t;
      const dx = lx - cx, dz = lz - cz, dl = Math.hypot(dx, dz) || 1, push = 0.1 + rand() * 0.9;
      lx += (dx / dl) * push; lz += (dz / dl) * push;
      const wx = b.x + lx * c + lz * s, wz = b.z - lx * s + lz * c;
      const y = this.ground(wx, wz) - b.baseY;
      const clay = rand() < 0.3;
      const mesh = new THREE.Mesh(clay ? this.clayGeo : thatch ? this.strawGeo : this.tileGeo, clay ? this.mats.clay : thatch ? this.mats.straw : this.mats.tile);
      mesh.position.set(lx, y + (thatch && !clay ? 0.04 : 0.03), lz);
      if (!clay && !thatch) mesh.rotation.set(Math.PI / 2 + (rand() - 0.5) * 0.5, rand() * Math.PI * 2, rand() < 0.5 ? Math.PI : 0, 'YXZ');
      else mesh.rotation.y = rand() * Math.PI;
      if (thatch && !clay) mesh.scale.set(1.3, 0.35, 0.8);
      g.add(mesh);
    }
    return g;
  }

  /** 디버그: 지금 그린 건물 수 */
  get count() { return this.items.size; }
}
