import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameState } from '../core/GameState';
import type { UnitStateData } from '../entities/Unit';
import type { Terrain } from '../world/Terrain';
import { workSpot } from '../systems/GatherSystem';

const MAX = 256;

function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

const C = {
  cloth: 0xd9d3c3, pants: 0xbab3a1, skin: 0xb08766, hat: 0x9c8452, band: 0x3d3a34,
  wood: 0x7a5a3a, iron: 0x4b4b48, stone: 0x9b9a90,
};

// 부위 치수 (m)
const HIP = 0.74, SHOULDER = 1.24, LEG = 0.72, ARM = 0.56;

/** 다리·팔: 위끝이 원점(관절), 아래로 뻗는다 */
const limbGeo = (w: number, len: number, hex: number) => paint(new THREE.BoxGeometry(w, len, w).translate(0, -len / 2, 0), hex);

function bodyGeo() {
  const torso = paint(new THREE.BoxGeometry(0.4, 0.56, 0.26).translate(0, HIP + 0.28, 0), C.cloth);
  // 허리끈
  const belt = paint(new THREE.BoxGeometry(0.42, 0.06, 0.28).translate(0, HIP + 0.06, 0), C.band);
  return mergeGeometries([torso, belt])!;
}

function headGeo() {
  const head = paint(new THREE.IcosahedronGeometry(0.13, 0).translate(0, SHOULDER + 0.2, 0), C.skin);
  const neck = paint(new THREE.CylinderGeometry(0.05, 0.06, 0.08, 5).translate(0, SHOULDER + 0.06, 0), C.skin);
  return mergeGeometries([head, neck])!;
}

/** 패랭이: 낮은 원뿔 + 챙 */
function hatGeo() {
  const brim = paint(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 10).translate(0, SHOULDER + 0.31, 0), C.hat);
  const crown = paint(new THREE.CylinderGeometry(0.1, 0.14, 0.14, 8).translate(0, SHOULDER + 0.39, 0), C.hat);
  return mergeGeometries([brim, crown])!;
}

/** 쇠메: 팔 끝(손)에서 팔 방향으로 뻗는 자루 + 쇠 머리 (팔 좌표계) */
function hammerGeo() {
  const handle = paint(new THREE.BoxGeometry(0.04, 0.7, 0.04).translate(0, -ARM - 0.3, 0), C.wood);
  const head = paint(new THREE.BoxGeometry(0.11, 0.11, 0.26).translate(0, -ARM - 0.65, 0), C.iron);
  return mergeGeometries([handle, head])!;
}

/** 지게: 등 뒤 A자 틀 + 발채(받침) */
function jigeGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const pole = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: number) => {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(t, len, t);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    parts.push(paint(g, C.wood));
  };
  const z = -0.2;
  for (const s of [-1, 1]) {
    pole(s * 0.2, 0.42, z - 0.05, s * 0.1, SHOULDER + 0.32, z - 0.02, 0.045);
    // 가지 (짐을 얹는 뿔)
    pole(s * 0.18, 0.75, z - 0.05, s * 0.18, 0.92, z - 0.42, 0.04);
  }
  for (const y of [0.62, 1.0, 1.35]) pole(-0.17, y, z - 0.04, 0.17, y, z - 0.04, 0.035);
  return mergeGeometries(parts)!;
}

/** 지게에 얹은 돌 */
function loadGeo() {
  const a = paint(new THREE.DodecahedronGeometry(0.22, 0).scale(1.2, 0.8, 1).translate(0, 0.98, -0.42), C.stone);
  const b = paint(new THREE.DodecahedronGeometry(0.15, 0).translate(0.08, 1.2, -0.38), C.stone);
  return mergeGeometries([a, b])!;
}

interface Vis { x: number; z: number; heading: number; phase: number; swing: number }

/**
 * 일꾼 그리기: 부위마다 InstancedMesh 하나 (몸·머리·패랭이·다리·팔·쇠메·지게·짐 = 드로우콜 8개).
 * 시뮬레이션 위치(10Hz)를 매 프레임 부드럽게 따라가고, 상태에 따라 걷기·망치질·지고 가기 자세를 잡는다.
 */
export class UnitRenderer {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private hat: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh;
  private hammer: THREE.InstancedMesh;
  private jige: THREE.InstancedMesh;
  private load: THREE.InstancedMesh;
  private vis = new Map<number, Vis>();
  private t = 0;

  constructor(private terrain: Terrain, private state: GameState) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const mk = (g: THREE.BufferGeometry, per = 1) => {
      const m = new THREE.InstancedMesh(g, mat, MAX * per);
      m.count = 0;
      m.castShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.body = mk(bodyGeo());
    this.head = mk(headGeo());
    this.hat = mk(hatGeo());
    this.legs = mk(limbGeo(0.13, LEG, C.pants), 2);
    this.arms = mk(limbGeo(0.1, ARM, C.cloth), 2);
    this.hammer = mk(hammerGeo());
    this.jige = mk(jigeGeo());
    this.load = mk(loadGeo());
  }

  frame(dt: number) {
    this.t += dt;
    const units = this.state.units;
    const seen = new Set<number>();
    const W = new THREE.Matrix4(), L = new THREE.Matrix4(), M = new THREE.Matrix4();
    const counts = { body: 0, legs: 0, arms: 0, hammer: 0, jige: 0, load: 0 };
    const k = Math.min(1, dt * 10);

    for (const u of units) {
      if (counts.body >= MAX) break;
      seen.add(u.id);
      let v = this.vis.get(u.id);
      if (!v) this.vis.set(u.id, (v = { x: u.x, z: u.z, heading: 0, phase: 0, swing: 0 }));
      const ox = v.x, oz = v.z;
      v.x += (u.x - v.x) * k;
      v.z += (u.z - v.z) * k;
      const moved = Math.hypot(v.x - ox, v.z - oz);
      const working = u.state === 'work';
      // 방향: 걸으면 걷는 쪽, 일하면 바위 쪽
      let face: number | null = null;
      if (moved > 0.002) face = Math.atan2(v.x - ox, v.z - oz);
      else if (working && u.target !== undefined) {
        const n = this.state.node(u.target);
        if (n) face = Math.atan2(n.x - v.x, n.z - v.z);
      }
      if (face !== null) {
        let d = face - v.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.heading += d * Math.min(1, dt * 9);
      }
      const walking = moved > 0.002;
      if (walking) v.phase += moved * 4.2;
      else v.phase *= 0.9;

      const y = this.terrain.heightAt(v.x, v.z) + (walking ? Math.abs(Math.sin(v.phase)) * 0.035 : 0);
      W.makeRotationY(v.heading).setPosition(v.x, y, v.z);

      const i = counts.body++;
      this.body.setMatrixAt(i, W);
      this.head.setMatrixAt(i, W);
      this.hat.setMatrixAt(i, W);

      // 다리
      const legA = walking ? Math.sin(v.phase) * 0.55 : 0;
      for (const s of [-1, 1]) {
        L.makeRotationX(s * legA).setPosition(s * 0.1, HIP, 0);
        this.legs.setMatrixAt(counts.legs++, M.multiplyMatrices(W, L));
      }

      // 팔: 망치질 / 지게 끈 잡기 / 흔들기
      const loaded = !!u.carry;
      let armR: number, armL: number;
      if (working) {
        // 들어 올렸다가 내려친다 (빠르게 내려치고 천천히 든다)
        const ph = ((this.t * 1.15 + u.id * 0.37) % 1);
        const s = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3;
        const ang = -0.85 - s * 1.95;
        armR = armL = ang;
      } else if (loaded) {
        armR = armL = -0.35;
      } else {
        armR = walking ? -Math.sin(v.phase) * 0.4 : 0.05;
        armL = walking ? Math.sin(v.phase) * 0.4 : 0.05;
      }
      const armM = (s: number, a: number) => L.makeRotationX(a).setPosition(s * 0.25, SHOULDER, working ? 0.02 : 0);
      this.arms.setMatrixAt(counts.arms++, M.multiplyMatrices(W, armM(1, armR)));
      if (working) {
        // 쇠메는 두 손으로 — 오른팔 좌표계에 붙이되 가운데로 모은다
        L.makeRotationX(armR).setPosition(0.06, SHOULDER, 0.02);
        this.hammer.setMatrixAt(counts.hammer++, M.multiplyMatrices(W, L));
        this.arms.setMatrixAt(counts.arms++, M.multiplyMatrices(W, L.makeRotationX(armL).setPosition(-0.1, SHOULDER, 0.02)));
      } else {
        this.arms.setMatrixAt(counts.arms++, M.multiplyMatrices(W, armM(-1, armL)));
      }

      // 지게는 늘 등에 (일할 때는 벗어서 옆에 세운다)
      if (!working) this.jige.setMatrixAt(counts.jige++, W);
      else if (u.target !== undefined) {
        const n = this.state.node(u.target);
        if (n) {
          const [jx, jz] = workSpot(n, u.id + 1.3);
          const jy = this.terrain.heightAt(jx, jz);
          L.makeRotationY(Math.atan2(n.x - jx, n.z - jz) + Math.PI).setPosition(jx, jy - 0.35, jz);
          L.multiply(M.makeRotationX(-0.25));
          this.jige.setMatrixAt(counts.jige++, L);
        }
      }
      if (loaded) this.load.setMatrixAt(counts.load++, W);
    }

    for (const id of this.vis.keys()) if (!seen.has(id)) this.vis.delete(id);

    const set = (m: THREE.InstancedMesh, n: number) => { m.count = n; m.instanceMatrix.needsUpdate = true; };
    set(this.body, counts.body);
    set(this.head, counts.body);
    set(this.hat, counts.body);
    set(this.legs, counts.legs);
    set(this.arms, counts.arms);
    set(this.hammer, counts.hammer);
    set(this.jige, counts.jige);
    set(this.load, counts.load);
  }

  /** 지금 화면에 있는 일꾼 수 */
  get count() { return this.body.count; }
}

export type { UnitStateData };
