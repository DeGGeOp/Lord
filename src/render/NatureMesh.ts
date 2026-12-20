import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ResourceNode } from '../entities/ResourceNode';
import { Terrain } from '../world/Terrain';
import { PALETTE } from './palette';
import { ECONOMY } from '../data/economy';
import { FOREST } from '../data/forestry';
import { cutsOf, trunkLen } from '../systems/Forest';

/** 지오메트리에 단색 정점색을 입힌다 (병합 후에도 부위별 색 유지). */
function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

/** 저폴리 소나무: 굽은 줄기 + 층층이 얹힌 원뿔 */
function pineGeometry(): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.12, 0.22, 3.2, 5).translate(0, 1.6, 0), PALETTE.trunk);
  const parts = [trunk];
  const layers = [
    { y: 2.4, r: 1.5, h: 1.6 },
    { y: 3.3, r: 1.15, h: 1.4 },
    { y: 4.1, r: 0.75, h: 1.2 },
  ];
  layers.forEach((l, i) => {
    const c = PALETTE.pine.clone().offsetHSL(0, 0, i * 0.02);
    const cone = new THREE.ConeGeometry(l.r, l.h, 6);
    cone.translate(0, l.y, 0);
    cone.scale(1, 0.85, 1);
    parts.push(paint(cone, c));
  });
  return mergeGeometries(parts)!;
}

/** 저폴리 활엽수: 줄기 + 뭉게 수관 두 덩이 */
function broadleafGeometry(): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.14, 0.22, 2.2, 5).translate(0, 1.1, 0), PALETTE.trunk);
  const a = paint(new THREE.IcosahedronGeometry(1.35, 0).translate(0, 2.9, 0), PALETTE.leaf);
  const b = paint(new THREE.IcosahedronGeometry(0.9, 0).translate(0.6, 3.5, 0.3), PALETTE.leaf.clone().offsetHSL(0, 0, 0.04));
  return mergeGeometries([trunk, a, b])!;
}

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.8, 0);
  const pos = g.attributes.position;
  // 납작하고 불규칙하게
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + Math.sin(x * 7.1 + z * 3.3) * 0.18;
    pos.setXYZ(i, x * k * 1.2, y * 0.62 * k + 0.25, z * k);
  }
  return paint(g, PALETTE.stone);
}

/** 그루터기: 짧은 원기둥 + 밝은 자른 면 */
function stumpGeometry(): THREE.BufferGeometry {
  const S = FOREST.stump;
  const side = paint(new THREE.CylinderGeometry(S.r * 0.92, S.r * 1.15, S.h, 7).translate(0, S.h / 2 - 0.08, 0), PALETTE.trunk);
  const top = paint(new THREE.CylinderGeometry(S.r * 0.9, S.r * 0.9, 0.02, 7).translate(0, S.h - 0.07, 0), new THREE.Color(0xc9ab78));
  return mergeGeometries([side, top])!;
}

// 쓰러진 나무 조각 (밑동 기준 세운 꼴 — 그룹을 눕혀 쓰러뜨린다)
const LOG_GEO = paint(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0), PALETTE.trunk);
const LOG_END = paint(new THREE.CylinderGeometry(0.96, 0.96, 0.02, 6).translate(0, 1, 0), new THREE.Color(0xc9ab78));
const LOG_FULL = mergeGeometries([LOG_GEO, LOG_END, LOG_END.clone().translate(0, -1, 0)])!;
const CONE_GEO = paint(new THREE.ConeGeometry(1, 1, 6), PALETTE.pine);
const BLOB_GEO = paint(new THREE.IcosahedronGeometry(1, 0), PALETTE.leaf);
const STICK_GEO = paint(new THREE.CylinderGeometry(0.03, 0.05, 1, 4).translate(0, 0.5, 0), PALETTE.trunk);

const ease = (t: number) => t * t;

/** 쓰러진 나무 하나 (임시 개별 메시 — 다 가져가면 지우고 그루터기 인스턴스만 남는다) */
class Felled {
  readonly g = new THREE.Group();
  private segs: THREE.Mesh[] = [];
  private crowns: { m: THREE.Object3D; drop: number }[] = [];
  /** 쓰러짐 진행 (0 → 1) */
  t: number;
  private cuts = -1;
  private logs = -1;
  private split = 0;
  private landed: boolean;
  private yaw: THREE.Quaternion;
  private tilt: number;

  constructor(private n: ResourceNode, mat: THREE.Material, base: THREE.Vector3, animate: boolean, private onLand: (x: number, y: number, z: number) => void) {
    const L = trunkLen(n), N = cutsOf(n), r = FOREST.trunkR[n.variant] * n.scale;
    this.g.position.copy(base);
    // 쓰러질 쪽: 세운 줄기(+y)를 fall 방향으로 눕힌다 — 끝이 땅에 닿게 살짝 더 기운다
    const a = n.fall ?? 0;
    this.yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
    this.tilt = Math.PI / 2 + Math.atan2(FOREST.stump.h * n.scale * 0.8, L);
    for (let k = 0; k < N; k++) {
      const m = new THREE.Mesh(LOG_FULL, mat);
      const len = L / N;
      m.scale.set(r * (1 - k * 0.06), len * 0.98, r * (1 - k * 0.06));
      m.position.y = k * len;
      m.castShadow = true;
      this.segs.push(m);
      this.g.add(m);
    }
    // 가지·수관: 위쪽 절반에 층층이 (하나씩 떨어져 사라진다)
    const B = FOREST.branches;
    for (let i = 0; i < B; i++) {
      const f = 0.45 + (i / Math.max(1, B - 1)) * 0.55;
      const y = L * f;
      let o: THREE.Object3D;
      if (n.variant === 0) {
        const c = new THREE.Mesh(CONE_GEO, mat);
        const rr = (1.5 - f * 0.9) * n.scale;
        c.scale.set(rr, rr * 0.9, rr);
        c.position.y = y + 0.4 * n.scale;
        o = c;
      } else if (i % 2 === 0) {
        const c = new THREE.Mesh(BLOB_GEO, mat);
        const rr = (1.2 - f * 0.4) * n.scale;
        c.scale.setScalar(rr);
        c.position.set(Math.cos(i * 2.3) * 0.4, y + 0.6 * n.scale, Math.sin(i * 2.3) * 0.4);
        o = c;
      } else {
        const c = new THREE.Mesh(STICK_GEO, mat);
        c.scale.set(1, 1.4 * n.scale, 1);
        c.position.y = y;
        c.rotation.set(Math.cos(i * 1.7) * 0.9, 0, Math.sin(i * 1.7) * 0.9);
        o = c;
      }
      o.castShadow = true;
      this.crowns.push({ m: o, drop: -1 });
      this.g.add(o);
    }
    this.t = animate ? 0 : 1;
    this.landed = !animate;
    this.pose();
  }

  private pose() {
    const F = FOREST.fall;
    const t = Math.min(1, this.t);
    // 처음엔 천천히, 점점 빨라지며 넘어간다 + 닿은 뒤 살짝 튀었다 멈춘다
    let th = this.tilt * ease(Math.min(1, t / 0.82));
    if (t > 0.82) {
      const b = (t - 0.82) / 0.18;
      th = this.tilt - Math.sin(b * Math.PI) * F.bounce * (1 - b * 0.4);
    }
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), th);
    this.g.quaternion.copy(this.yaw).multiply(q);
  }

  /** 상태에 맞춰 조각을 고친다 (자른 곳 수 / 남은 토막) */
  sync() {
    const n = this.n, N = this.segs.length;
    const cuts = n.cuts ?? 0;
    if (cuts !== this.cuts) {
      // 자를 때마다 가지가 하나씩 이상 떨어진다 (끝 쪽부터)
      const B = this.crowns.length;
      const keep = Math.round(B * Math.max(0, 1 - cuts / Math.max(1, N - 1)));
      for (let i = B - 1; i >= keep; i--) if (this.crowns[i].drop < 0) this.crowns[i].drop = 0;
      this.cuts = cuts;
      // 자른 마디가 살짝 벌어진다
      for (let k = 0; k < N; k++) this.segs[k].position.x = 0;
    }
    if (cuts >= N && this.split === 0) this.split = 0.001;
    const logs = n.logs ?? 0;
    if (cuts >= N && logs !== this.logs) {
      this.logs = logs;
      // 집어 간 토막은 끝 쪽부터 없어진다
      for (let k = 0; k < N; k++) this.segs[k].visible = k < logs;
    }
  }

  /** 애니메이션 — 끝났으면 false (더 움직일 것 없음) */
  update(dt: number): boolean {
    let busy = false;
    if (this.t < 1) {
      this.t += dt / FOREST.fall.dur;
      if (!this.landed && this.t >= 0.82) {
        this.landed = true;
        const tip = new THREE.Vector3(0, trunkLen(this.n) * 0.85, 0).applyQuaternion(this.g.quaternion).add(this.g.position);
        this.onLand(tip.x, tip.y, tip.z);
      }
      this.pose();
      busy = true;
    }
    for (const c of this.crowns) {
      if (c.drop < 0 || c.drop >= 1) continue;
      c.drop = Math.min(1, c.drop + dt / 0.9);
      // 땅으로 떨어지며 작아져 사라진다 (그룹 좌표 x가 위쪽 — 눕힌 줄기 기준)
      c.m.position.x += dt * 1.6 * c.drop;
      c.m.scale.multiplyScalar(1 - Math.min(0.5, dt * 2.2 * c.drop));
      if (c.drop >= 1) c.m.visible = false;
      busy = true;
    }
    // 다 자른 뒤: 토막이 벌어져 땅에 나란히 놓인다
    if (this.split > 0 && this.split < 1) {
      this.split = Math.min(1, this.split + dt / 0.6);
      const N = this.segs.length;
      for (let k = 0; k < N; k++) {
        const s = this.segs[k];
        s.position.x = this.split * 0.18; // 땅 쪽으로 내려앉음
        s.position.z = ((k % 2) ? 1 : -1) * this.split * 0.12;
        s.position.y = k * (trunkLen(this.n) / N) + k * this.split * 0.12;
      }
      busy = true;
    }
    return busy;
  }

  dispose() {
    this.g.removeFromParent();
  }
}

/**
 * 자원 노드를 InstancedMesh로 그린다 (종류별 드로우콜 1개 + 그루터기 1개).
 * 노드 id → 인스턴스 인덱스 매핑을 유지해 벌목 시 개별 제거가 가능하다.
 * 쓰러진 나무(쓰러짐·가지치기·토막)만 잠깐 개별 메시로 그리고, 다 가져가면 지운다.
 */
export class NatureMesh {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private index = new Map<number, { mesh: THREE.InstancedMesh; i: number; base: THREE.Matrix4; max: number; step: number }>();
  private stumps: THREE.InstancedMesh;
  private stumpIdx = new Map<number, number>();
  private felled = new Map<number, Felled>();
  private moving = new Set<Felled>();
  private mat: THREE.MeshLambertMaterial;
  private hl: THREE.InstancedMesh;
  /** 나무가 땅에 닿음 (먼지) */
  onLand: (x: number, y: number, z: number) => void = () => {};

  constructor(private terrain: Terrain, private nodes: ResourceNode[]) {
    const mat = (this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const kinds: { geo: THREE.BufferGeometry; filter: (n: ResourceNode) => boolean }[] = [
      { geo: pineGeometry(), filter: (n) => n.kind === 'tree' && n.variant === 0 },
      { geo: broadleafGeometry(), filter: (n) => n.kind === 'tree' && n.variant === 1 },
      { geo: rockGeometry(), filter: (n) => n.kind === 'rock' },
    ];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();

    for (const k of kinds) {
      const list = nodes.filter(k.filter);
      const mesh = new THREE.InstancedMesh(k.geo, mat, Math.max(1, list.length));
      mesh.count = list.length;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      list.forEach((n, i) => {
        p.set(n.x, terrain.heightAt(n.x, n.z) - 0.1, n.z);
        q.setFromAxisAngle(up, n.rot);
        const sy = n.kind === 'tree' ? n.scale * (0.9 + ((n.id * 37) % 10) / 40) : n.scale;
        s.set(n.scale, sy, n.scale);
        m.compose(p, q, s);
        mesh.setMatrixAt(i, m);
        const e = { mesh, i, base: m.clone(), max: n.max ?? n.amount, step: -1 };
        this.index.set(n.id, e);
        const v = 0.88 + ((n.id * 53) % 25) / 100;
        mesh.setColorAt(i, tint.setRGB(v, v, v * 0.97));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    // 그루터기 (나무마다 자리 하나 — 보이지 않을 땐 크기 0)
    const trees = nodes.filter((n) => n.kind === 'tree');
    this.stumps = new THREE.InstancedMesh(stumpGeometry(), mat, Math.max(1, trees.length));
    this.stumps.castShadow = true;
    this.stumps.receiveShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    trees.forEach((n, i) => { this.stumpIdx.set(n.id, i); this.stumps.setMatrixAt(i, zero); });
    this.stumps.frustumCulled = false;
    this.group.add(this.stumps);
    // 벌목 구역 편집 중 벨 수 있는 나무 강조 (밝은 고리)
    const ring = new THREE.TorusGeometry(0.75, 0.07, 4, 14).rotateX(Math.PI / 2);
    this.hl = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.85, depthWrite: false }), Math.max(1, trees.length));
    this.hl.count = 0;
    this.hl.frustumCulled = false;
    this.hl.renderOrder = 4;
    this.group.add(this.hl);
    for (const n of nodes) this.refresh(n, false);
  }

  /** 노드 상태(나무 상태·남은 양)에 맞춰 다시 그린다 */
  refresh(n: ResourceNode, animate = true) {
    if (n.kind !== 'tree') { this.setAmount(n.id, n.amount); return; }
    const st = n.state ?? (n.amount > 0 ? 'stand' : 'gone');
    const e = this.index.get(n.id);
    // 서 있는 나무 / 묘목
    if (e) {
      if (st === 'stand' || st === 'sapling') {
        const f = st === 'sapling' ? FOREST.regrow.saplingScale : 1;
        const mm = f === 1 ? e.base : e.base.clone().multiply(new THREE.Matrix4().makeScale(f, f, f));
        e.mesh.setMatrixAt(e.i, mm);
        e.step = -1;
      } else e.mesh.setMatrixAt(e.i, new THREE.Matrix4().makeScale(0, 0, 0));
      e.mesh.instanceMatrix.needsUpdate = true;
    }
    // 그루터기 (쓰러진 뒤부터)
    const si = this.stumpIdx.get(n.id);
    if (si !== undefined) {
      const show = st === 'felled' || st === 'stump';
      const y = this.terrain.heightAt(n.x, n.z);
      const m = show ? new THREE.Matrix4().compose(new THREE.Vector3(n.x, y, n.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), n.rot), new THREE.Vector3(n.scale, n.scale, n.scale)) : new THREE.Matrix4().makeScale(0, 0, 0);
      this.stumps.setMatrixAt(si, m);
      this.stumps.instanceMatrix.needsUpdate = true;
    }
    // 쓰러진 나무 (개별 메시)
    let f = this.felled.get(n.id);
    if (st === 'felled') {
      if (!f) {
        const base = new THREE.Vector3(n.x, this.terrain.heightAt(n.x, n.z) + FOREST.stump.h * n.scale * 0.8, n.z);
        f = new Felled(n, this.mat, base, animate, (x, y, z) => this.onLand(x, y, z));
        this.felled.set(n.id, f);
        this.group.add(f.g);
      }
      f.sync();
      this.moving.add(f);
    } else if (f) {
      f.dispose();
      this.felled.delete(n.id);
      this.moving.delete(f);
    }
  }

  /** 쓰러지는·가지 떨어지는 움직임 */
  update(dt: number) {
    for (const f of this.moving) if (!f.update(dt)) this.moving.delete(f);
  }

  get felledCount() { return this.felled.size; }

  /** 벌목 구역 편집: 벨 수 있는 나무 강조 */
  highlight(list: ResourceNode[] | null) {
    if (!list) { this.hl.count = 0; return; }
    const m = new THREE.Matrix4();
    let k = 0;
    for (const n of list) {
      if (k >= this.hl.instanceMatrix.count) break;
      m.makeTranslation(n.x, this.terrain.heightAt(n.x, n.z) + 0.12, n.z);
      this.hl.setMatrixAt(k++, m);
    }
    this.hl.count = k;
    this.hl.instanceMatrix.needsUpdate = true;
  }

  /**
   * 남은 양에 따라 크기를 단계적으로 줄인다 (ECONOMY.nodeShrinkSteps 단계, 0이면 숨김).
   * 바위는 아래가 땅에 묻힌 채 납작해지며 작아진다.
   */
  setAmount(nodeId: number, amount: number) {
    const e = this.index.get(nodeId);
    if (!e) return;
    const N = ECONOMY.nodeShrinkSteps;
    const step = amount <= 0 ? 0 : Math.ceil((amount / Math.max(1e-6, e.max)) * N);
    if (step === e.step) return;
    e.step = step;
    if (step === 0) { this.hide(nodeId); return; }
    const f = 0.4 + 0.6 * (step / N);
    const m = e.base.clone().multiply(new THREE.Matrix4().makeScale(f, f * (0.75 + 0.25 * f), f));
    e.mesh.setMatrixAt(e.i, m);
    e.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 노드를 화면에서 숨긴다 (치움). 나무는 refresh로 상태에 맞춘다. */
  hide(nodeId: number) {
    const n = this.nodes.find((x) => x.id === nodeId);
    if (n && n.kind === 'tree') { this.refresh(n); return; }
    const e = this.index.get(nodeId);
    if (!e) return;
    e.step = 0;
    e.mesh.setMatrixAt(e.i, new THREE.Matrix4().makeScale(0, 0, 0));
    e.mesh.instanceMatrix.needsUpdate = true;
  }
}
