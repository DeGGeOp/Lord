import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { BRIDGE_LOOK } from '../data/bridges';
import { ROAD_LOOK } from '../data/roads';
import { bridgeParts, shapeOf, type BridgeShape, type P2, type P3, type Part } from '../entities/BridgeGeom';
import type { BridgeId } from '../data/bridges';
import type { BridgeSystem } from '../systems/BridgeSystem';
import type { Terrain } from '../world/Terrain';

const ICO = new THREE.IcosahedronGeometry(1, 1);

/** 부재들을 한 메시로 (다리마다 하나 — 그리는 횟수 = 다리 수) */
export function partsGeometry(S: BridgeShape, parts: Part[], seed: number): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], rnd = mulberry32(seed + 5), c = new THREE.Color();
  const [ax, az] = S.a, [dx, dz] = S.dir;
  // 다리 좌표 [s, y, v] → 세상
  const W = (p: THREE.Vector3) => new THREE.Vector3(ax + dx * p.x - dz * p.z, p.y, az + dz * p.x + dx * p.z);
  const u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    n.crossVectors(u.subVectors(b, a), v.subVectors(d, a)).normalize();
    for (const p of [a, b, d]) { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
  };
  const V = (p: P3) => new THREE.Vector3(...p);
  const up = new THREE.Vector3(0, 1, 0), alt = new THREE.Vector3(1, 0, 0);
  for (const P of parts) {
    c.setHex(P.c).multiplyScalar(1 + (rnd() - 0.5) * 2 * BRIDGE_LOOK.vary);
    if (P.t === 'rock') {
      const g = ICO.getAttribute('position'), r = mulberry32(P.seed ?? 1), jit = new Map<string, number>(), pt: THREE.Vector3[] = [];
      for (let i = 0; i < g.count; i++) {
        const x = g.getX(i), y = g.getY(i), z = g.getZ(i), k = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
        let q = jit.get(k); if (q === undefined) jit.set(k, (q = 0.88 + r() * 0.2));
        // 윗면은 디디기 좋게 납작하다
        pt.push(W(new THREE.Vector3(P.p[0] + (x * q * P.w) / 1.7, P.p[1] + (Math.min(y, 0.62) / 0.62) * (y > 0 ? P.h / 2 : P.h * 0.31), P.p[2] + (z * q * P.d) / 1.7)));
      }
      for (let i = 0; i < pt.length; i += 3) tri(pt[i], pt[i + 1], pt[i + 2]);
      continue;
    }
    // 각재는 늘 s가 커지는 쪽으로 (뒤집히면 면이 안을 본다)
    const flip = P.t === 'beam' && P.p[0] > P.q[0], a = V(flip ? P.q : P.p), b = V(flip ? P.p : P.q), axis = b.clone().sub(a), L = axis.length();
    if (L < 1e-4) continue;
    axis.divideScalar(L);
    if (P.t === 'log') {
      const e1 = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? alt : up).normalize(), e2 = new THREE.Vector3().crossVectors(axis, e1), N = 6;
      const ring = (o: THREE.Vector3, r: number) => Array.from({ length: N }, (_, k) => W(o.clone().addScaledVector(e1, Math.cos((k / N) * Math.PI * 2) * r).addScaledVector(e2, Math.sin((k / N) * Math.PI * 2) * r)));
      const A = ring(a, P.r), B = ring(b, P.r * 0.9), ca = W(a), cb = W(b);
      for (let k = 0; k < N; k++) { const q = (k + 1) % N; tri(A[k], A[q], B[q]); tri(A[k], B[q], B[k]); tri(ca, A[q], A[k]); tri(cb, B[k], B[q]); }
    } else {
      // 윗면이 p–q 높이인 각재
      const side = new THREE.Vector3(0, 0, 1), dn = new THREE.Vector3().crossVectors(axis, side).normalize(); if (dn.y > 0) dn.negate();
      const cor = (o: THREE.Vector3) => [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([g, h]) => W(o.clone().addScaledVector(side, (g * P.w) / 2).addScaledVector(dn, h * P.h)));
      const A = cor(a), B = cor(b), quad = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3) => { tri(p, q, r); tri(p, r, s); };
      quad(A[0], A[1], B[1], B[0]); quad(A[2], A[3], B[3], B[2]); quad(A[1], A[2], B[2], B[1]); quad(A[3], A[0], B[0], B[3]); quad(A[0], A[3], A[2], A[1]); quad(B[0], B[1], B[2], B[3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** 다리 그리기: 다 놓인 다리는 메시 하나, 놓기 미리보기는 비치는 모습 */
export class BridgeRenderer {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private meshes = new Map<number, THREE.Mesh>();
  private ghosts: { mesh: THREE.Mesh; sig: string }[] = [];
  private okMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: true });
  private badMat = new THREE.MeshBasicMaterial({ color: ROAD_LOOK.previewBad, transparent: true, opacity: 0.5 });
  private hot = new THREE.MeshBasicMaterial({ color: ROAD_LOOK.previewBad, transparent: true, opacity: 0.4, depthTest: false });
  private marked: THREE.Mesh | null = null;

  constructor(private sys: BridgeSystem, private terrain: Terrain) {}

  changed(ids: number[]) {
    for (const id of ids) {
      const S = this.sys.shape(id), m = this.meshes.get(id);
      if (!S) { if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(id); } continue; }
      const g = partsGeometry(S, bridgeParts(S, id), id);
      if (m) { m.geometry.dispose(); m.geometry = g; continue; }
      const mesh = new THREE.Mesh(g, this.mat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh); this.meshes.set(id, mesh);
    }
  }

  /** 미리보기 (ok가 거짓이면 붉게) */
  preview(list: { kind: BridgeId; a: P2; b: P2; ok: boolean }[]) {
    list.forEach((p, i) => {
      const sig = `${p.kind}|${[...p.a, ...p.b].map((v) => v.toFixed(2)).join()}`;
      let g = this.ghosts[i];
      if (!g) { g = { mesh: new THREE.Mesh(new THREE.BufferGeometry(), this.okMat), sig: '' }; this.ghosts.push(g); this.group.add(g.mesh); }
      if (g.sig !== sig) { g.sig = sig; g.mesh.geometry.dispose(); const S = shapeOf(this.terrain, p.kind, p.a, p.b); g.mesh.geometry = partsGeometry(S, bridgeParts(S, 1), 1); }
      g.mesh.material = p.ok ? this.okMat : this.badMat;
      g.mesh.visible = true;
    });
    for (let i = list.length; i < this.ghosts.length; i++) this.ghosts[i].mesh.visible = false;
  }
  /** 허물 다리를 붉게 */
  mark(id: number | null) {
    if (this.marked) { this.group.remove(this.marked); this.marked = null; }
    const m = id === null ? undefined : this.meshes.get(id);
    if (m) { this.marked = new THREE.Mesh(m.geometry, this.hot); this.marked.renderOrder = 6; this.group.add(this.marked); }
  }
  stats() { let tris = 0; for (const m of this.meshes.values()) tris += m.geometry.getAttribute('position').count / 3; return { bridges: this.meshes.size, tris }; }
}
