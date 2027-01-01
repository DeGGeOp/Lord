import * as THREE from 'three';
import { FERRY, type BoatDef, type BoatId } from '../data/ferries';
import type { BuildingState } from '../entities/Building';
import type { BridgeShape, P3, Part } from '../entities/BridgeGeom';
import type { FerryPlan, FerryShape, FerrySystem } from '../systems/FerrySystem';
import type { Terrain } from '../world/Terrain';
import { partsGeometry } from './BridgeRenderer';

const D = FERRY.dock, C = FERRY.look, IDLE = 2;
/** 선착장과 배가 만들어지는 건물 공정 (data/buildings/ferry stages의 차례) */
const STAGE = { pile: 3, beam: 4, plank: 5, hull: 7 };
type Bit = Part extends infer P ? P extends Part ? Omit<P, 'n'> : never : never;

/** 양쪽 선착장의 부재, 짓는 차례대로 (나루 좌표: s 앞뒤, y 높이, v 옆) */
export function dockParts(S: FerryShape, ground: (s: number, v: number) => number): Part[] {
  const out: Bit[] = [], w = S.boat.dock / 2;
  for (const e of S.ends) {
    const L = Math.abs(e.s1 - e.s0), at = (f: number) => e.s0 + (e.s1 - e.s0) * f, y = (f: number) => e.y0 + (e.y1 - e.y0) * f, n = Math.max(2, Math.round(L / D.pile));
    for (let i = 0; i <= n; i++) {
      const f = i / n * 0.96 + 0.02, s = at(f);
      for (const g of [-1, 1]) { const v = g * (w - 0.12), up = i === n ? 0.55 : -0.08; out.push({ t: 'log', p: [s, ground(s, v) - 0.6, v], q: [s, y(f) + up, v], r: 0.085, c: C.pile, g: STAGE.pile }); }
      out.push({ t: 'log', p: [s, y(f) - 0.12, -w], q: [s, y(f) - 0.12, w], r: 0.075, c: C.beam, g: STAGE.beam });
    }
    const m = Math.max(4, Math.round(L / D.plank));
    for (let i = 0; i < m; i++) { const a = i / m, b = (i + 0.93) / m; out.push({ t: 'beam', p: [at(a), y(a) + 0.03, 0], q: [at(b), y(b) + 0.03, 0], w: S.boat.dock - (i % 3) * 0.05, h: 0.06, c: C.plank, g: STAGE.plank }); }
  }
  out.sort((a, b) => a.g - b.g);
  return out.map((p, n) => ({ ...p, n }) as Part);
}

/** 나룻배: 바닥이 넓고 평평하고 이물·고물이 들린 배. 앞뒤가 +x, 물낯이 y = 0 */
export function hullParts(B: BoatDef): Part[] {
  const out: Part[] = [], add = (p: Bit) => out.push({ ...p, n: out.length } as Part), h = B.len / 2, w = B.width / 2, large = B.cart;
  // [앞뒤, 바닥 높이, 바닥 반폭]
  const rib: [number, number, number][] = [[-1, 0.3, 0.7], [-0.72, 0.08, 0.9], [-0.3, 0.06, 1], [0.3, 0.06, 1], [0.72, 0.08, 0.86], [1, 0.36, 0.6]].map(([a, y, k]) => [a * h, y, k * (w - 0.14)]);
  const cols = large ? 6 : 4;
  for (let i = 0; i + 1 < rib.length; i++) {
    const [s0, y0, w0] = rib[i], [s1, y1, w1] = rib[i + 1], ww = (Math.max(w0, w1) * 2) / cols;
    for (let c = 0; c < cols; c++) { const k = (c + 0.5) / cols * 2 - 1; add({ t: 'beam', p: [s0, y0 + 0.05, k * w0], q: [s1, y1 + 0.05, k * w1], w: ww + 0.03, h: 0.16, c: c % 2 ? C.plank : 0x8c6d4b, g: STAGE.hull }); }
  }
  // 옆널 두 겹 (위로 갈수록 벌어진다)
  for (const [o, y, r] of [[0.03, 0.16, 0.1], [0.09, 0.32, 0.1], [0.15, 0.47, 0.085]] as const) for (const g of [-1, 1]) for (let i = 0; i + 1 < rib.length; i++) {
    const [s0, y0, w0] = rib[i], [s1, y1, w1] = rib[i + 1];
    add({ t: 'log', p: [s0, y0 + y, g * (w0 + o)], q: [s1, y1 + y, g * (w1 + o)], r, c: C.hull, g: STAGE.hull });
  }
  // 이물비우·고물 막이널: 드나들기 쉽게 낮다 · 바닥 가로대
  for (const i of [0, rib.length - 1]) { const [s, y, ww] = rib[i]; add({ t: 'log', p: [s, y + 0.06, -ww - 0.1], q: [s, y + 0.06, ww + 0.1], r: 0.11, c: C.hull, g: STAGE.hull }); }
  for (const f of large ? [-0.5, -0.17, 0.17, 0.5] : [-0.35, 0, 0.35]) add({ t: 'beam', p: [f * h - 0.06, 0.15, 0], q: [f * h + 0.06, 0.15, 0], w: (w - 0.16) * 1.9, h: 0.05, c: C.rib, g: STAGE.hull });
  return out;
}
/** 노: 놋좆에 걸고 고물 뒤로 비스듬히 (놋좆이 원점) */
function oarParts(B: BoatDef): Part[] {
  const L = B.len * 0.42, log = (p: P3, q: P3, r: number): Part => ({ t: 'log', p, q, r, c: C.oar, g: 0, n: 0 });
  return [log([L * 0.42, 0.62, 0], [-L * 0.5, -0.42, 0], 0.045), { t: 'beam', p: [-L, -0.98, 0], q: [-L * 0.42, -0.33, 0], w: 0.2, h: 0.05, c: C.oar, g: 0, n: 0 }];
}
/** 감춘 배를 덮는 솔가지: 옆에서 옆으로 겹겹이 */
function coverParts(B: BoatDef): Part[] {
  const out: Part[] = [], n = Math.round(B.len * 2.2), w = B.width / 2 + 0.25;
  for (let i = 0; i < n; i++) {
    const s = ((i + 0.5) / n - 0.5) * B.len * 0.94, g = i % 2 ? 1 : -1, tilt = ((i * 7) % 5) * 0.09 - 0.18;
    out.push({ t: 'log', p: [s - tilt, 0.5 + (i % 3) * 0.05, -w * g], q: [s + tilt, 0.72 - (i % 3) * 0.05, w * g], r: 0.17 + (i % 4) * 0.025, c: C.pine[i % C.pine.length], g: 0, n: i });
  }
  return out;
}
const FLAT = { a: [0, 0], dir: [1, 0] } as unknown as BridgeShape;

/** 나루 그리기: 선착장은 나루마다 메시 하나(짓는 만큼만), 배와 노는 크기마다 InstancedMesh */
/** 배 한 척 (건물 카드 그림용) */
export const boatMesh = (B: BoatDef) => new THREE.Mesh(partsGeometry(FLAT, [...hullParts(B), ...oarParts(B)], 3), new THREE.MeshLambertMaterial({ vertexColors: true }));

export class FerryRenderer {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private docks = new Map<number, { mesh: THREE.Mesh; S: FerryShape; gs: number[]; parts: Part[] }>();
  private boats = new Map<BoatId, { hull: THREE.InstancedMesh; oar: THREE.InstancedMesh; cover: THREE.InstancedMesh; parts: Part[] }>();
  private half: THREE.Mesh | null = null;
  private halfKey = '';
  private ghost = new THREE.Group();
  private ghostSig = '';
  private okMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72 });
  private badMat = new THREE.MeshBasicMaterial({ color: 0xc0392b, transparent: true, opacity: 0.5 });
  private t = 0;
  private wake = 0;
  onWake: (x: number, z: number, size: number) => void = () => {};
  fraction: (b: BuildingState) => number = () => 0;

  constructor(private sys: FerrySystem, private terrain: Terrain) { this.group.add(this.ghost); }

  private parts(S: FerryShape) { return dockParts(S, (s, v) => this.terrain.groundAt(S.a[0] + S.dir[0] * s - S.dir[1] * v, S.a[1] + S.dir[1] * s + S.dir[0] * v)); }
  private kind(B: BoatDef) {
    let k = this.boats.get(B.id);
    if (!k) {
      const parts = hullParts(B), mk = (p: Part[]) => { const m = new THREE.InstancedMesh(partsGeometry(FLAT, p, 3), this.mat, 64); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.group.add(m); return m; };
      this.boats.set(B.id, (k = { hull: mk(parts), oar: mk(oarParts(B)), cover: mk(coverParts(B)), parts }));
    }
    return k;
  }

  private m = new THREE.Matrix4(); private m2 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  /** 매 프레임 (dt = 게임 초) */
  frame(dt: number) {
    this.t += dt; this.wake += dt;
    const list = this.sys.list(), wake = this.wake > 0.5;
    if (wake) this.wake = 0;
    for (const k of this.boats.values()) k.hull.count = k.oar.count = k.cover.count = 0;
    let making = '';
    for (const b of list) {
      const S = this.sys.shape(b)!;
      let d = this.docks.get(b.uid);
      if (!d || d.S !== S) {
        if (d) { this.group.remove(d.mesh); d.mesh.geometry.dispose(); }
        const parts = this.parts(S), mesh = new THREE.Mesh(partsGeometry(S as unknown as BridgeShape, parts, b.uid), this.mat);
        mesh.castShadow = mesh.receiveShadow = true;
        this.docks.set(b.uid, (d = { mesh, S, parts, gs: parts.map((x) => x.g) }));
        this.group.add(mesh);
      }
      const done = b.status === 'complete' || !!b.repair, f = done ? 1 : this.fraction(b), g = done ? 99 : b.stageIndex;
      // 지금 공정의 부재는 진행만큼
      const in0 = d.gs.filter((x) => x < g).length, now = d.gs.filter((x) => x === g).length, n = in0 + Math.floor(now * f), starts = d.mesh.geometry.userData.starts as number[];
      d.mesh.visible = n > 0; d.mesh.geometry.setDrawRange(0, starts[n]);
      const c = done ? this.sys.boatS(b) : S.ends[0].berth, x = S.a[0] + S.dir[0] * c, z = S.a[1] + S.dir[1] * c, rot = Math.atan2(-S.dir[1], S.dir[0]);
      if (!done && g < STAGE.hull) continue;
      const k = this.kind(S.boat), go = done ? this.sys.moving(b) : 0, bob = Math.sin(this.t * 1.3 + b.uid) * 0.02;
      this.m.compose(this.p.set(x, S.water + this.sys.rise(S) + 0.04 + bob, z), this.q.setFromEuler(this.e.set(Math.sin(this.t * 1.1 + b.uid * 2) * 0.012, rot, bob * 0.3)), this.one);
      if (!done) {
        // 배를 짓는 중: 바닥널부터 붙여 나간다 (한 번에 하나만 따로 그린다)
        if (making) continue;
        making = `${S.boat.id}`;
        if (this.halfKey !== making) { if (this.half) { this.group.remove(this.half); this.half.geometry.dispose(); } this.half = new THREE.Mesh(partsGeometry(FLAT, k.parts, 3), this.mat); this.half.matrixAutoUpdate = false; this.half.castShadow = true; this.group.add(this.half); this.halfKey = making; }
        const st = this.half!.geometry.userData.starts as number[];
        this.half!.geometry.setDrawRange(0, st[Math.floor(k.parts.length * f)]); this.half!.matrix.copy(this.m); this.half!.matrixWorldNeedsUpdate = true;
        continue;
      }
      if (k.hull.count >= 64) continue;
      k.hull.setMatrixAt(k.hull.count++, this.m);
      // 감춘 배: 솔가지로 덮고 노를 거둔다
      if (b.ferry!.hide !== undefined && !go) { k.cover.setMatrixAt(k.cover.count++, this.m); continue; }
      const sway = go ? Math.sin(this.t * IDLE * 1.6) * 0.42 : 0.12;
      this.m2.makeTranslation(-S.boat.len * 0.47, 0.42, -S.boat.width * 0.12).multiply(new THREE.Matrix4().makeRotationFromEuler(this.e.set(go ? Math.cos(this.t * IDLE * 1.6) * 0.25 : 0, sway, 0)));
      k.oar.setMatrixAt(k.oar.count++, this.m2.premultiply(this.m));
      if (go && wake) { const o = -go * S.boat.len * 0.5; this.onWake(x + S.dir[0] * o, z + S.dir[1] * o, S.boat.width * 0.7); this.onWake(x - S.dir[0] * o * 0.9, z - S.dir[1] * o * 0.9, 0.7); }
    }
    if (this.half) this.half.visible = !!making;
    for (const k of this.boats.values()) { k.hull.instanceMatrix.needsUpdate = k.oar.instanceMatrix.needsUpdate = k.cover.instanceMatrix.needsUpdate = true; }
    if (this.docks.size > list.length) for (const [id, d] of this.docks) if (!list.some((b) => b.uid === id)) { this.group.remove(d.mesh); d.mesh.geometry.dispose(); this.docks.delete(id); }
  }

  /** 놓기 미리보기: 선착장 둘과 배 (움막은 건물 고스트가 그린다) */
  preview(p: FerryPlan | null) {
    const S = p?.shape, sig = S ? `${p.boat}|${p.ok}|${S.a.map((v) => v.toFixed(2))}|${S.b.map((v) => v.toFixed(2))}` : '';
    if (sig === this.ghostSig) return;
    this.ghostSig = sig;
    for (const m of [...this.ghost.children] as THREE.Mesh[]) { this.ghost.remove(m); m.geometry.dispose(); }
    if (!S) return;
    const mat = p.ok ? this.okMat : this.badMat, dock = new THREE.Mesh(partsGeometry(S as unknown as BridgeShape, this.parts(S), 1), mat), boat = new THREE.Mesh(partsGeometry(FLAT, hullParts(S.boat), 1), mat), c = S.ends[0].berth;
    boat.position.set(S.a[0] + S.dir[0] * c, S.water + 0.04, S.a[1] + S.dir[1] * c); boat.rotation.y = Math.atan2(-S.dir[1], S.dir[0]);
    this.ghost.add(dock, boat);
  }
  stats() { let tris = 0; for (const d of this.docks.values()) tris += d.mesh.geometry.getAttribute('position').count / 3; return { docks: this.docks.size, boats: [...this.boats.values()].reduce((n, k) => n + k.hull.count, 0), tris }; }
}
