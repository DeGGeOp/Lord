import * as THREE from 'three';
import { carryItems, carryLayout } from '../data/carry';
import type { GameState } from '../core/GameState';
import { actDuration, actPhase } from '../systems/Carry';
import type { Terrain } from '../world/Terrain';
import { CarryRenderer } from './people/CarryRenderer';
import { peopleMaterials } from './people/fabric';
import { Instancer } from './people/Instancer';
import { PIECE_COLOR } from './people/carryPieces';
import type { PeopleView } from './people/PeopleView';

/** 소 (장난감처럼 둥글게) — 원점 = 몸 아래 땅, +Z 앞 */
const OX = {
  /** 수레 가운데에서 소 원점까지 (앞으로) */
  ahead: 2.35,
  hip: 0.62,
  legs: [[-0.27, 0.5, 0], [0.27, 0.5, Math.PI], [-0.27, -0.5, Math.PI], [0.27, -0.5, 0]] as [number, number, number][],
  stride: 1.2,
  swing: 0.42,
};
const WHEEL_R = 0.55;
const COL = { ox: 0x8a5a36, muzzle: 0xcaa480, horn: 0xe6dcc2, hoof: 0x3e3128, wood: 0x8a6a46, woodDark: 0x6e5236, yoke: 0x7a5a3a, tail: 0x4b3424 };

/**
 * 소달구지 그리기: 둥근 소(다리 걸음·꼬리·고개 끄덕임) + 짐칸 수레(바퀴가 굴러간 거리만큼 돈다).
 * 짐칸은 지게와 같은 슬롯 규칙(data/carry/cart.ts)으로 아래부터 채운다. 모든 부품은 공유 InstancedMesh.
 * 위치·방향은 PeopleView의 수레 기준점(모는 사람과 같은 값)을 쓴다.
 */
export class VehicleRenderer {
  readonly group = new THREE.Group();
  private inst = new Instancer(this.group);
  private carry = new CarryRenderer();
  private geo: Record<string, THREE.BufferGeometry>;
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private fr = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private e = new THREE.Euler();
  private c = new THREE.Color();
  private t = 0;
  private actT = new Map<number, number>();
  drawn = 0;

  constructor(private terrain: Terrain, private state: GameState, private people: PeopleView) {
    const sph = (r: number) => new THREE.SphereGeometry(r, 14, 10);
    this.geo = {
      body: sph(1).scale(0.55, 0.5, 0.88),
      head: sph(0.3).scale(0.85, 0.85, 1.05),
      muzzle: sph(0.17).scale(1.1, 0.8, 0.9),
      horn: new THREE.ConeGeometry(0.05, 0.24, 6).translate(0, 0.12, 0),
      ear: sph(0.09).scale(1.4, 0.45, 0.8),
      leg: new THREE.CylinderGeometry(0.095, 0.08, OX.hip - 0.08, 8).translate(0, -(OX.hip - 0.08) / 2, 0),
      hoof: new THREE.CylinderGeometry(0.085, 0.09, 0.08, 8).translate(0, 0.04, 0),
      tail: new THREE.CylinderGeometry(0.025, 0.02, 0.6, 5).translate(0, -0.3, 0),
      box: new THREE.BoxGeometry(1, 1, 1),
      wheel: wheelGeometry(),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
    };
  }

  frame(dt: number, camera: THREE.Camera) {
    this.t += dt;
    const { smooth } = peopleMaterials();
    this.inst.begin();
    this.drawn = 0;
    const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string, _mat?: THREE.Material, shade = 1) =>
      this.inst.push(geo, smooth, m, this.c.setHex(PIECE_COLOR[key] ?? (COL as Record<string, number>)[key] ?? 0xffffff).multiplyScalar(shade));
    const cam = camera.position;
    for (const u of this.state.units) {
      if (!u.vehicle) continue;
      const b = this.people.vehicleBase(u.id);
      if (!b) continue;
      this.drawn++;
      const far = Math.hypot(b.x - cam.x, b.z - cam.z) > 70;
      const sn = Math.sin(b.heading), cs = Math.cos(b.heading);
      // 수레: 앞뒤 높이로 기울기
      const Y = (x: number, z: number) => this.people.cartY(u.id, x, z, this.terrain.heightAt(x, z));
      const fy = Y(b.x + sn * 0.9, b.z + cs * 0.9), by = Y(b.x - sn * 0.9, b.z - cs * 0.9);
      const pitch = -Math.atan2(fy - by, 1.8);
      const cy = (fy + by) / 2;
      this.fr.compose(this.p.set(b.x, cy, b.z), this.q.setFromEuler(this.e.set(pitch, b.heading, 0, 'YXZ')), this.s.set(1, 1, 1));
      this.cart(b.dist, put);

      // 짐칸
      if (u.carry || u.act) {
        const res = u.act?.res ?? u.carry!.res;
        const l = carryLayout('cart', res);
        let filled = u.carry ? carryItems('cart', res, u.carry.amt) : 0;
        if (u.act) {
          let at = this.actT.get(u.id) ?? 0;
          at = u.timer < at - 0.5 ? u.timer : at + (u.timer - at) * Math.min(1, dt * 12);
          this.actT.set(u.id, at);
          const ph = actPhase(u.act, Math.min(at, actDuration(u.act)));
          const n = u.act.items;
          const k = ph.phase === 'items' ? ph.item + (ph.itemF > 0.5 ? 1 : 0) : ph.phase === 'lift' ? n : 0;
          filled = u.act.kind === 'load' ? k : n - k;
        } else this.actT.delete(u.id);
        const bed = this.m2.copy(this.fr).multiply(this.m.makeTranslation(0, 0.8, 0));
        this.carry.addLoad(l, filled, bed.clone(), far, u.seed ?? u.id, put);
      }

      // 소
      const ox = b.x + sn * OX.ahead, oz = b.z + cs * OX.ahead;
      const oy = Y(ox, oz);
      this.fr.compose(this.p.set(ox, oy, oz), this.q.setFromAxisAngle(this.p2.set(0, 1, 0), b.heading), this.s.set(1, 1, 1));
      const phase = (b.dist / OX.stride) * Math.PI * 2;
      this.ox(phase, u.id, put);
    }
    this.inst.end();
  }
  private p2 = new THREE.Vector3();

  /** 수레 기준 행렬 × 부분 행렬 */
  private part(geo: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, key: string, put: Put, rx = 0, ry = 0, rz = 0) {
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    put(this.geo[geo], this.m2.multiplyMatrices(this.fr, this.m), key);
  }

  private cart(dist: number, put: Put) {
    // 짐칸 바닥·옆널
    this.part('box', 0, 0.76, 0, 1.32, 0.08, 1.9, 'wood', put);
    for (const sx of [-1, 1]) this.part('box', sx * 0.64, 0.95, 0, 0.05, 0.3, 1.9, 'woodDark', put);
    for (const sz of [-1, 1]) this.part('box', 0, 0.95, sz * 0.93, 1.32, 0.3, 0.05, 'woodDark', put);
    // 굴대·바퀴 (굴러간 거리 / 반지름 만큼 돈다)
    this.part('cyl', 0, WHEEL_R, -0.1, 0.045, 1.7, 0.045, 'woodDark', put, 0, 0, Math.PI / 2);
    const ang = dist / WHEEL_R;
    for (const sx of [-1, 1]) this.part('wheel', sx * 0.8, WHEEL_R, -0.1, 1, 1, 1, 'wood', put, ang, 0, 0);
    // 끌채: 짐칸 앞에서 소 멍에까지
    for (const sx of [-1, 1]) {
      const a = [sx * 0.45, 0.8, 0.9], bb = [sx * 0.42, 1.18, OX.ahead + 0.62];
      const dz = bb[2] - a[2], dy = bb[1] - a[1];
      const len = Math.hypot(dz, dy);
      this.part('box', (a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2, (a[2] + bb[2]) / 2, 0.06, 0.06, len, 'woodDark', put, -Math.atan2(dy, dz));
    }
  }

  private ox(phase: number, id: number, put: Put) {
    const bob = Math.abs(Math.sin(phase)) * 0.025;
    this.part('body', 0, 0.98 + bob, 0, 1, 1, 1, 'ox', put);
    // 머리: 걸음에 맞춰 살짝 끄덕
    const nod = Math.sin(phase * 2) * 0.05;
    this.part('head', 0, 1.13 + bob + nod, 0.95, 1, 1, 1, 'ox', put, 0.25);
    this.part('muzzle', 0, 1.02 + bob + nod, 1.2, 1, 1, 1, 'muzzle', put);
    for (const sx of [-1, 1]) {
      this.part('horn', sx * 0.19, 1.36 + bob + nod, 0.9, 1, 1, 1, 'horn', put, 0, 0, -sx * 0.9);
      this.part('ear', sx * 0.3, 1.25 + bob + nod, 0.84, 1, 1, 1, 'ox', put, 0, 0, -sx * 0.3);
    }
    // 멍에
    this.part('box', 0, 1.3 + bob, 0.62, 0.95, 0.09, 0.11, 'yoke', put);
    // 다리: 대각선 짝이 같이 (앞왼·뒤오 / 앞오·뒤왼)
    for (const [lx, lz, off] of OX.legs) {
      const sw = Math.sin(phase + off) * OX.swing;
      this.part('leg', lx, OX.hip, lz, 1, 1, 1, 'ox', put, sw);
      const fx = lx, fz = lz + Math.sin(sw) * (OX.hip - 0.08), fy = OX.hip - Math.cos(sw) * (OX.hip - 0.08) - 0.04;
      this.part('hoof', fx, Math.max(0, fy), fz, 1, 1, 1, 'hoof', put);
    }
    // 꼬리
    const wag = Math.sin(this.t * 2.3 + id) * 0.35;
    this.part('tail', 0, 1.18, -0.84, 1, 1, 1, 'tail', put, 0.25, 0, wag);
  }
}

type Put = (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string) => void;

/** 나무 바퀴: 테 + 바퀴통 + 살 6개 (YZ 평면, x축으로 돈다) */
function wheelGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const rim = new THREE.TorusGeometry(WHEEL_R - 0.04, 0.045, 5, 18).rotateY(Math.PI / 2);
  parts.push(rim);
  parts.push(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 8).rotateZ(Math.PI / 2));
  for (let k = 0; k < 6; k++) {
    parts.push(new THREE.BoxGeometry(0.04, WHEEL_R - 0.06, 0.04).translate(0, (WHEEL_R - 0.06) / 2, 0).rotateX((k / 6) * Math.PI * 2));
  }
  return mergeAll(parts);
}

function mergeAll(parts: THREE.BufferGeometry[]) {
  const nonIdx = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of nonIdx) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of nonIdx) {
    g.computeVertexNormals();
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
