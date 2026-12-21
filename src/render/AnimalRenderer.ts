import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameState } from '../core/GameState';
import { pointInPoly } from '../core/geom';
import { ECOLOGY, SPECIES, speciesOf, type AnimalModel } from '../data/species';
import type { HabitatZone } from '../entities/Habitat';
import type { EcologySystem } from '../systems/EcologySystem';
import type { Terrain } from '../world/Terrain';

/** 보이는 동물 하나 (저장 안 함) */
export interface AnimalVis {
  zone: number;
  sp: string;
  x: number;
  z: number;
  heading: number;
  mode: 'walk' | 'rest' | 'graze' | 'flee';
  t: number;
  dur: number;
  tx: number;
  tz: number;
  /** 나타나기·사라지기 (0~1) */
  life: number;
  leaving: boolean;
  phase: number;
  seed: number;
}

// ── 모델: 둥근 장난감 동물 (원점 = 몸 아래 땅, +z = 앞) ──
type Part = { geo: THREE.BufferGeometry; color: number };
const sph = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, w = 12, h = 8) =>
  new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz).translate(x, y, z);
const cyl = (r0: number, r1: number, len: number) => new THREE.CylinderGeometry(r1, r0, len, 6).translate(0, len / 2, 0);
/** a에서 b로 가는 막대 */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const d = b.clone().sub(a), len = d.length();
  const g = cyl(r, r * 0.85, len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return g.applyQuaternion(q).translate(a.x, a.y, a.z);
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function colored(parts: Part[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  const list = parts.map(({ geo, color }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    c.setHex(color);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const m = mergeGeometries(list)!;
  m.computeVertexNormals();
  return m;
}

interface ModelSet {
  /** 몸 (다리·머리 빼고) */
  body: THREE.BufferGeometry;
  /** 머리·목 (목 밑동 = 원점, 풀 뜯을 때 숙인다) */
  head: THREE.BufferGeometry;
  headAt: THREE.Vector3;
  /** 다리 하나 (엉덩이 = 원점, 아래로) · 다리 자리 */
  leg?: THREE.BufferGeometry;
  legs: THREE.Vector3[];
  /** 깡충 뛰는 동물 (다리 대신 몸이 튄다) */
  hop?: boolean;
}

function quadruped(o: { len: number; w: number; h: number; legH: number; body: number; belly: number; neck: number; headC: number; snout?: number; antler?: 'small' | 'big'; tusk?: boolean; ears?: number; spots?: boolean; tail: number }): ModelSet {
  const y = o.legH + o.h * 0.85;
  const body: Part[] = [
    { geo: sph(1, o.w, o.h, o.len, 0, y, 0, 14, 10), color: o.body },
    { geo: sph(1, o.w * 0.8, o.h * 0.6, o.len * 0.8, 0, y - o.h * 0.35, 0.02, 12, 8), color: o.belly },
    { geo: sph(0.07, 1, 1, 1, 0, y + o.h * 0.25, -o.len * 0.98), color: o.tail },
  ];
  if (o.spots) for (const [sx, sz] of [[0.6, 0.2], [-0.6, -0.1], [0.5, -0.45], [-0.55, 0.35], [0.1, -0.2]]) body.push({ geo: sph(0.035, 1, 0.5, 1, sx * o.w, y + o.h * 0.78, sz * o.len), color: 0xf1e6cf });
  // 머리: 목 밑동에서 앞위로
  const head: Part[] = [];
  const nb = V(0, 0, 0), nt = V(0, o.h * 0.9, o.len * 0.35);
  head.push({ geo: rod(nb, nt, o.w * 0.35), color: o.body });
  const hc = nt.clone().add(V(0, 0.02, 0.06));
  head.push({ geo: sph(1, o.w * 0.55, o.w * 0.55, o.w * 0.75, hc.x, hc.y, hc.z), color: o.headC });
  head.push({ geo: sph(1, o.w * 0.32, o.w * 0.3, o.w * 0.45, hc.x, hc.y - o.w * 0.12, hc.z + o.w * 0.55), color: o.snout ?? o.headC });
  head.push({ geo: sph(0.022, 1, 1, 1, hc.x, hc.y - o.w * 0.1, hc.z + o.w * 0.98), color: 0x2a211c });
  for (const s of [-1, 1]) {
    head.push({ geo: sph(0.022, 1, 1, 1, hc.x + s * o.w * 0.33, hc.y + o.w * 0.12, hc.z + o.w * 0.35), color: 0x221b17 });
    if (o.ears) head.push({ geo: new THREE.ConeGeometry(o.ears * 0.4, o.ears, 6).rotateZ(-s * 0.7).translate(hc.x + s * o.w * 0.45, hc.y + o.w * 0.45, hc.z - o.w * 0.15), color: o.headC });
    if (o.antler) {
      const base = V(hc.x + s * o.w * 0.22, hc.y + o.w * 0.45, hc.z - o.w * 0.1);
      const top = base.clone().add(V(s * 0.08, o.antler === 'big' ? 0.32 : 0.16, -0.04));
      head.push({ geo: rod(base, top, 0.018), color: 0xd8c39a });
      if (o.antler === 'big') {
        head.push({ geo: rod(base.clone().lerp(top, 0.45), base.clone().lerp(top, 0.45).add(V(s * 0.04, 0.1, 0.1)), 0.014), color: 0xd8c39a });
        head.push({ geo: rod(top, top.clone().add(V(s * 0.08, 0.06, -0.06)), 0.013), color: 0xd8c39a });
      }
    }
    if (o.tusk) head.push({ geo: new THREE.ConeGeometry(0.018, 0.08, 5).rotateX(-0.6).translate(hc.x + s * o.w * 0.2, hc.y - o.w * 0.15, hc.z + o.w * 0.85), color: 0xf0ead8 });
  }
  const leg = new THREE.CylinderGeometry(0.042 * (o.w / 0.2), 0.03 * (o.w / 0.2), o.legH + 0.05, 6).translate(0, -(o.legH + 0.05) / 2, 0);
  const hoof = new THREE.SphereGeometry(0.03 * (o.w / 0.2), 6, 4).scale(1, 0.6, 1.2).translate(0, -o.legH - 0.02, 0.01);
  return {
    body: colored(body), head: colored(head), headAt: V(0, y + o.h * 0.25, o.len * 0.75),
    leg: colored([{ geo: leg, color: o.body }, { geo: hoof, color: 0x2b211b }]),
    legs: [V(o.w * 0.55, o.legH + 0.02, o.len * 0.55), V(-o.w * 0.55, o.legH + 0.02, o.len * 0.55), V(o.w * 0.55, o.legH + 0.02, -o.len * 0.55), V(-o.w * 0.55, o.legH + 0.02, -o.len * 0.55)],
  };
}

function buildModel(m: AnimalModel): ModelSet {
  switch (m) {
    case 'roe': return quadruped({ len: 0.4, w: 0.18, h: 0.2, legH: 0.34, body: 0xa86f3e, belly: 0xd9b88e, neck: 0, headC: 0xa86f3e, snout: 0x7a5233, antler: 'small', ears: 0.09, tail: 0xf2ead8 });
    case 'deer': return quadruped({ len: 0.46, w: 0.2, h: 0.23, legH: 0.42, body: 0xb57844, belly: 0xe3c79f, neck: 0, headC: 0xae7341, snout: 0x7d5434, antler: 'big', ears: 0.1, spots: true, tail: 0xf2ead8 });
    case 'boar': return quadruped({ len: 0.46, w: 0.26, h: 0.25, legH: 0.2, body: 0x4d3d30, belly: 0x5f4c3c, neck: 0, headC: 0x4a3a2e, snout: 0x6d5545, tusk: true, ears: 0.08, tail: 0x3b2f26 });
    case 'pheasant': {
      const body = colored([
        { geo: sph(1, 0.12, 0.12, 0.17, 0, 0.24, 0), color: 0xa45a2a },
        { geo: sph(1, 0.1, 0.08, 0.13, 0, 0.2, 0.01), color: 0x8a4a24 },
        // 긴 꼬리 (뒤로 비스듬히)
        { geo: new THREE.ConeGeometry(0.035, 0.5, 5).rotateX(-Math.PI / 2 - 0.35).translate(0, 0.3, -0.36), color: 0x8c6a3e },
        { geo: rod(V(0.03, 0.14, 0.02), V(0.03, 0, 0.03), 0.01), color: 0x8a7a5a },
        { geo: rod(V(-0.03, 0.14, 0.02), V(-0.03, 0, 0.03), 0.01), color: 0x8a7a5a },
      ]);
      const head = colored([
        { geo: rod(V(0, 0, 0), V(0, 0.1, 0.06), 0.04), color: 0x2e6b4a },
        { geo: sph(1, 0.05, 0.05, 0.06, 0, 0.12, 0.08), color: 0x2e6b4a },
        { geo: sph(1, 0.03, 0.03, 0.03, 0.02, 0.13, 0.1), color: 0xc33a2c },
        { geo: sph(1, 0.03, 0.03, 0.03, -0.02, 0.13, 0.1), color: 0xc33a2c },
        { geo: new THREE.ConeGeometry(0.015, 0.05, 5).rotateX(Math.PI / 2).translate(0, 0.115, 0.15), color: 0xd8c38a },
        { geo: new THREE.TorusGeometry(0.04, 0.008, 4, 10).rotateX(Math.PI / 2 - 0.3).translate(0, 0.04, 0.02), color: 0xf1ece0 },
      ]);
      return { body, head, headAt: V(0, 0.3, 0.13), legs: [], hop: false };
    }
    case 'hare': {
      const body = colored([
        { geo: sph(1, 0.13, 0.13, 0.17, 0, 0.15, 0), color: 0x9b8466 },
        { geo: sph(0.05, 1, 1, 1, 0, 0.18, -0.17), color: 0xf2ece2 },
        { geo: sph(1, 0.05, 0.04, 0.09, 0.07, 0.05, -0.04), color: 0x8d775b },
        { geo: sph(1, 0.05, 0.04, 0.09, -0.07, 0.05, -0.04), color: 0x8d775b },
      ]);
      const head = colored([
        { geo: sph(1, 0.08, 0.08, 0.09, 0, 0.06, 0.05), color: 0x9b8466 },
        { geo: sph(0.016, 1, 1, 1, 0.045, 0.08, 0.1), color: 0x221b17 },
        { geo: sph(0.016, 1, 1, 1, -0.045, 0.08, 0.1), color: 0x221b17 },
        { geo: sph(1, 0.025, 0.11, 0.03, 0.03, 0.2, 0.0).rotateX(-0.25), color: 0x8f785b },
        { geo: sph(1, 0.025, 0.11, 0.03, -0.03, 0.2, 0.0).rotateX(-0.25), color: 0x8f785b },
      ]);
      return { body, head, headAt: V(0, 0.2, 0.12), legs: [], hop: true };
    }
  }
}

const MAX = 160;
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/**
 * 보이는 동물: 서식 구역마다 개체 수 비율만큼 (최대 ECOLOGY.showMax) 몇 마리를 띄워 돌아다니게 한다.
 * 종별 InstancedMesh (몸·머리·다리). 사람이 경계 거리 안에 오면 반대쪽으로 달아나되 구역 밖으로는 나가지 않는다.
 * 카메라에서 먼 구역(ECOLOGY.activeDist)은 움직임을 멈춘다.
 */
export class AnimalRenderer {
  readonly group = new THREE.Group();
  readonly list: AnimalVis[] = [];
  private meshes = new Map<string, { set: ModelSet; body: THREE.InstancedMesh; head: THREE.InstancedMesh; leg?: THREE.InstancedMesh }>();
  private syncT = 0;
  private seedN = 1;

  constructor(private terrain: Terrain, private state: GameState, private eco: EcologySystem) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const s of SPECIES) {
      if (!s.model) continue;
      const set = buildModel(s.model);
      const mk = (g: THREE.BufferGeometry, n: number) => {
        const m = new THREE.InstancedMesh(g, mat, n);
        m.count = 0; m.castShadow = true; m.frustumCulled = false;
        this.group.add(m);
        return m;
      };
      this.meshes.set(s.id, { set, body: mk(set.body, MAX), head: mk(set.head, MAX), leg: set.leg ? mk(set.leg, MAX * 4) : undefined });
    }
  }

  /** 구역 안 임의의 점 (물·급경사 제외) */
  private pointIn(z: HabitatZone, near?: [number, number], r = 18): [number, number] | null {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, zz] of z.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, zz); z1 = Math.max(z1, zz); }
    for (let k = 0; k < 24; k++) {
      const x = near ? near[0] + (Math.random() * 2 - 1) * r : x0 + Math.random() * (x1 - x0);
      const zz = near ? near[1] + (Math.random() * 2 - 1) * r : z0 + Math.random() * (z1 - z0);
      if (!pointInPoly(x, zz, z.poly) || this.terrain.isWater(x, zz) || this.terrain.slopeAt(x, zz) > 1.1) continue;
      return [x, zz];
    }
    return null;
  }

  /** 개체 수에 맞춰 보이는 수를 맞춘다 (늘면 나타나고, 줄면 하나씩 사라진다) */
  private sync() {
    const E = ECOLOGY;
    for (const z of this.eco.zones) {
      if (z.kind !== 'land') continue;
      const living = Object.entries(z.pop).filter(([, p]) => p.extinctAt === undefined && p.n >= 1);
      const capSum = Object.values(z.pop).reduce((a, p) => a + p.cap, 0) || 1;
      // 종별 목표: showMax × (종 개체 수 / 구역 수용력 합), 살아 있으면 최소 1
      const want: Record<string, number> = {};
      for (const [sp, p] of living) want[sp] = Math.max(1, Math.round((E.showMax * p.n) / capSum));
      for (const sp of Object.keys(z.pop)) {
        const mine = this.list.filter((a) => a.zone === z.id && a.sp === sp && !a.leaving);
        const w = want[sp] ?? 0;
        for (let i = mine.length; i < w; i++) {
          const pt = this.pointIn(z);
          if (!pt) break;
          this.list.push({ zone: z.id, sp, x: pt[0], z: pt[1], heading: Math.random() * Math.PI * 2, mode: 'rest', t: 0, dur: 1 + Math.random() * 3, tx: pt[0], tz: pt[1], life: 0, leaving: false, phase: 0, seed: this.seedN++ });
        }
        for (let i = w; i < mine.length; i++) mine[i].leaving = true;
      }
    }
    // 없어진 구역
    for (const a of this.list) if (!this.eco.zone(a.zone)) a.leaving = true;
  }

  /** 다 지우고 다시 (불러오기·새 장면) */
  reset() { this.list.length = 0; this.syncT = 0; }

  update(dt: number, cam: THREE.Vector3) {
    const E = ECOLOGY;
    this.syncT -= dt;
    if (this.syncT <= 0) { this.sync(); this.syncT = 1; }
    const units = this.state.units;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      a.life = Math.max(0, Math.min(1, a.life + (a.leaving ? -dt : dt) / E.fade));
      if (a.leaving && a.life <= 0) { this.list.splice(i, 1); continue; }
      const z = this.eco.zone(a.zone);
      if (!z) continue;
      if (Math.hypot(a.x - cam.x, a.z - cam.z) > E.activeDist) continue;
      const s = speciesOf(a.sp);
      // 사람이 가까우면 달아난다
      let px = 0, pz = 0, near = Infinity;
      for (const u of units) {
        const d = Math.hypot(u.x - a.x, u.z - a.z);
        if (d < near) { near = d; px = u.x; pz = u.z; }
      }
      if (near < (s.alertDist ?? 10) && a.mode !== 'flee') {
        const away = Math.atan2(a.z - pz, a.x - px);
        let ok: [number, number] | null = null;
        for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
          const tx = a.x + Math.cos(away + da) * E.wander.fleeAhead, tz = a.z + Math.sin(away + da) * E.wander.fleeAhead;
          if (pointInPoly(tx, tz, z.poly) && !this.terrain.isWater(tx, tz)) { ok = [tx, tz]; break; }
        }
        ok ??= this.pointIn(z);
        if (ok) { a.mode = 'flee'; a.tx = ok[0]; a.tz = ok[1]; a.t = 0; }
      }
      a.t += dt;
      if (a.mode === 'walk' || a.mode === 'flee') {
        const sp = a.mode === 'flee' ? s.fleeSpeed ?? 5 : s.walkSpeed ?? 0.8;
        const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        let dh = want - a.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        a.heading += dh * Math.min(1, dt * (a.mode === 'flee' ? 8 : 3));
        const step = Math.min(d, sp * dt * (Math.abs(dh) > 1.2 ? 0.3 : 1));
        const nx = a.x + Math.sin(a.heading) * step, nz = a.z + Math.cos(a.heading) * step;
        if (pointInPoly(nx, nz, z.poly) && !this.terrain.isWater(nx, nz)) { a.x = nx; a.z = nz; } else a.tx = a.x, a.tz = a.z;
        a.phase += step * (s.model === 'hare' ? 4.5 : s.model === 'pheasant' ? 9 : 5.5);
        if (d < 0.3 || a.t > 25) { a.mode = Math.random() < E.wander.graze ? 'graze' : 'rest'; a.t = 0; a.dur = E.wander.rest[0] + Math.random() * (E.wander.rest[1] - E.wander.rest[0]); }
      } else if (a.t > a.dur) {
        const pt = this.pointIn(z, [a.x, a.z]);
        if (pt) { a.mode = 'walk'; a.tx = pt[0]; a.tz = pt[1]; a.t = 0; a.dur = E.wander.walk[1]; } else a.t = 0;
      }
    }
    this.draw();
  }

  private draw() {
    const counts = new Map<string, number>();
    for (const a of this.list) {
      const M = this.meshes.get(a.sp);
      if (!M) continue;
      const k = counts.get(a.sp) ?? 0;
      if (k >= MAX) continue;
      counts.set(a.sp, k + 1);
      const s = speciesOf(a.sp), set = M.set;
      const sc = ECOLOGY.modelScale * (s.scale ?? 1) * (0.3 + 0.7 * a.life) * (0.92 + (a.seed % 7) * 0.025);
      const moving = a.mode === 'walk' || a.mode === 'flee';
      const run = a.mode === 'flee';
      // 몸: 걸을 때 살짝 들썩, 토끼는 깡충
      let bob = 0, pitch = 0;
      if (set.hop && moving) { const h = Math.abs(Math.sin(a.phase * 0.5)); bob = h * (run ? 0.22 : 0.1); pitch = Math.cos(a.phase * 0.5) * 0.2; }
      else if (moving) bob = Math.abs(Math.sin(a.phase)) * (run ? 0.06 : 0.02);
      const y = this.terrain.heightAt(a.x, a.z);
      _q.setFromEuler(_e.set(pitch, a.heading, 0, 'YXZ'));
      _s.set(sc, sc, sc);
      _m.compose(_p.set(a.x, y + bob * sc, a.z), _q, _s);
      M.body.setMatrixAt(k, _m);
      // 머리: 풀 뜯을 때 숙였다 들었다, 쉴 때 두리번
      const t = a.t + a.seed;
      const graze = a.mode === 'graze' ? 0.9 + Math.sin(t * 1.6) * 0.15 * (Math.sin(t * 0.37) > 0 ? 1 : 0.2) : 0;
      const look = a.mode === 'rest' ? Math.sin(t * 0.7) * 0.5 : 0;
      _m2.makeRotationFromEuler(_e.set(graze, look, 0, 'YXZ'));
      _m2.setPosition(set.headAt);
      M.head.setMatrixAt(k, _m2.premultiply(_m));
      if (M.leg) {
        set.legs.forEach((lp, li) => {
          const sw = moving ? Math.sin(a.phase + (li === 0 || li === 3 ? 0 : Math.PI)) * (run ? 0.7 : 0.35) : 0;
          _m2.makeRotationX(sw);
          _m2.setPosition(lp);
          M.leg!.setMatrixAt(k * 4 + li, _m2.premultiply(_m));
        });
      }
    }
    for (const [sp, M] of this.meshes) {
      const n = counts.get(sp) ?? 0;
      M.body.count = n; M.head.count = n;
      M.body.instanceMatrix.needsUpdate = true; M.head.instanceMatrix.needsUpdate = true;
      if (M.leg) { M.leg.count = n * 4; M.leg.instanceMatrix.needsUpdate = true; }
    }
  }
}
