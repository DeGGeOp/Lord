import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pointInPoly } from '../core/geom';
import { ECOLOGY, SPECIES, speciesOf, type AnimalModel } from '../data/species';
import type { HabitatZone } from '../entities/Habitat';
import type { ResourceNode } from '../entities/ResourceNode';
import type { Terrain } from '../world/Terrain';

/**
 * 사냥감 한 마리 (사냥꾼마다 최대 하나, 저장 안 함).
 * enter 나무 뒤에서 걸어 나옴 → idle/graze 그 자리에서 두리번·풀 뜯기 → (alert 고개 듦)
 *  → fall 쓰러짐 → down 누워 있음 → gone 손질이 끝나 가라앉으며 사라짐
 *  → flee 놀라 숲 쪽으로 달아나다 멀어지면 사라짐
 */
export interface HuntTarget {
  /** 지난 틱의 자리 (그릴 때 사이를 잇는다) */
  ox?: number; oz?: number;
  hunter: number;
  zone: number;
  sp: string;
  x: number;
  z: number;
  heading: number;
  mode: 'enter' | 'idle' | 'graze' | 'fall' | 'down' | 'gone' | 'flee';
  t: number;
  dur: number;
  tx: number;
  tz: number;
  /** 크기 (나타나기·사라지기 0~1) */
  life: number;
  /** 쓰러짐 0~1 */
  fall: number;
  phase: number;
  seed: number;
  /** 사냥꾼이 쫓고 있다 (고개를 들고 귀를 세운다) */
  alert: boolean;
}

interface Arrow { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; t: number; dur: number; stuck: number }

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

const MAX = 64;
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

/**
 * 사냥감 그리기: 평소 숲에는 짐승이 보이지 않는다 (개체 수는 생태 오버레이로).
 * 사냥꾼이 짐승을 찾기 시작하면 그 앞에 한 마리를 만들어(spawn) 나무 뒤에서 걸어 나오게 하고,
 * 맞으면 쓰러지고(hit) 손질이 끝나면 사라지며(remove), 빗나가면 달아나 사라진다(miss).
 * 종마다 InstancedMesh (몸·머리·다리) + 화살.
 */
export class AnimalRenderer {
  readonly group = new THREE.Group();
  readonly targets = new Map<number, HuntTarget>();
  private meshes = new Map<string, { set: ModelSet; body: THREE.InstancedMesh; head: THREE.InstancedMesh; leg?: THREE.InstancedMesh }>();
  private arrows: Arrow[] = [];
  private arrowMesh: THREE.InstancedMesh;
  private seedN = 1;
  /** 놀이 결과에 닿는 난수 (사냥감이 서는 자리): 화면 장수나 배속과 상관없이 같은 차례로 나온다 */
  private rs = 1;
  private rnd() { this.rs = (this.rs * 48271) % 2147483647; return this.rs / 2147483647; }
  /** 이 점이 건물·충돌체에 막혔는가 (main이 잇는다) */
  blocked: (x: number, z: number) => boolean = () => false;

  constructor(private terrain: Terrain, private nodes: () => ResourceNode[], private zoneOf: (id: number) => HabitatZone | undefined) {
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
    // 화살: 대 + 촉 + 깃 (+z 쪽이 촉)
    const arrow = colored([
      { geo: new THREE.CylinderGeometry(0.008, 0.008, 0.8, 4).rotateX(Math.PI / 2), color: 0xb08a5a },
      { geo: new THREE.ConeGeometry(0.018, 0.07, 5).rotateX(Math.PI / 2).translate(0, 0, 0.43), color: 0x3c3a38 },
      { geo: new THREE.BoxGeometry(0.05, 0.005, 0.12).translate(0, 0, -0.34), color: 0xeee6d4 },
      { geo: new THREE.BoxGeometry(0.005, 0.05, 0.12).translate(0, 0, -0.34), color: 0xeee6d4 },
    ]);
    this.arrowMesh = new THREE.InstancedMesh(arrow, mat, 32);
    this.arrowMesh.count = 0; this.arrowMesh.frustumCulled = false;
    this.group.add(this.arrowMesh);
  }

  /** 짐승이 설 수 있는 자리 (구역 안, 물·급경사·건물 아님) */
  private standable(z: HabitatZone, x: number, zz: number) {
    return pointInPoly(x, zz, z.poly) && !this.terrain.isWater(x, zz) && this.terrain.slopeAt(x, zz) < 1.0 && !this.blocked(x, zz);
  }

  /**
   * 사냥꾼(hx, hz) 앞에 짐승 한 마리를 만든다: 구역 안쪽을 향해 targetDist 거리의 빈 자리.
   * 가까운 나무 뒤(사냥꾼 반대쪽)에서 walkOut만큼 걸어 나온다. 자리를 못 찾으면 null.
   */
  spawn(hunter: number, zoneId: number, sp: string, hx: number, hz: number): HuntTarget | null {
    const z = this.zoneOf(zoneId);
    if (!z) return null;
    this.targets.delete(hunter);
    const E = ECOLOGY;
    const toward = Math.atan2(z.cz - hz, z.cx - hx);
    for (let k = 0; k < 40; k++) {
      const a = toward + (this.rnd() * 2 - 1) * (0.5 + k * 0.04);
      const d = E.targetDist[0] + this.rnd() * (E.targetDist[1] - E.targetDist[0]);
      const x = hx + Math.cos(a) * d, zz = hz + Math.sin(a) * d;
      if (!this.standable(z, x, zz)) continue;
      // 나무 뒤에서: 짐승 자리 가까운 나무 중 사냥꾼보다 먼 쪽 → 그 나무 뒤 1m에서 출발
      let sx = x + Math.cos(a) * E.walkOut, sz = zz + Math.sin(a) * E.walkOut;
      let best = 9;
      for (const n of this.nodes()) {
        if (n.kind !== 'tree' || n.state === 'stump' || n.state === 'felled') continue;
        const dd = Math.hypot(n.x - x, n.z - zz);
        if (dd < 2 || dd > best) continue;
        if (Math.hypot(n.x - hx, n.z - hz) < d) continue;
        const bx = n.x + (n.x - hx) / Math.hypot(n.x - hx, n.z - hz), bz = n.z + (n.z - hz) / Math.hypot(n.x - hx, n.z - hz);
        if (!this.standable(z, bx, bz)) continue;
        best = dd; sx = bx; sz = bz;
      }
      if (!this.standable(z, sx, sz)) { sx = x; sz = zz; }
      const t: HuntTarget = {
        hunter, zone: zoneId, sp, x: sx, z: sz, heading: Math.atan2(x - sx, zz - sz), mode: 'enter', t: 0, dur: 0,
        tx: x, tz: zz, life: 0, fall: 0, phase: 0, seed: this.seedN++, alert: false,
      };
      this.targets.set(hunter, t);
      return t;
    }
    return null;
  }

  target(hunter: number) { return this.targets.get(hunter); }

  /** 맞았다: 쓰러진다 */
  hit(hunter: number) {
    const t = this.targets.get(hunter);
    if (t) { t.mode = 'fall'; t.t = 0; }
  }

  /** 빗나갔다: 사냥꾼 반대쪽(숲 안쪽)으로 달아나다 사라진다 */
  miss(hunter: number, hx: number, hz: number) {
    const t = this.targets.get(hunter);
    if (!t) return;
    const z = this.zoneOf(t.zone);
    let a = Math.atan2(t.z - hz, t.x - hx);
    if (z) a = Math.atan2((t.z - hz) * 0.6 + (z.cz - t.z) * 0.4, (t.x - hx) * 0.6 + (z.cx - t.x) * 0.4);
    t.mode = 'flee'; t.t = 0;
    t.tx = t.x + Math.cos(a) * ECOLOGY.fleeDist; t.tz = t.z + Math.sin(a) * ECOLOGY.fleeDist;
  }

  /** 손질이 끝나 사라진다 (쓰러진 자리에서 가라앉으며) / 그냥 치운다 */
  remove(hunter: number, now = false) {
    const t = this.targets.get(hunter);
    if (!t) return;
    if (now || t.mode !== 'down') { this.targets.delete(hunter); return; }
    t.mode = 'gone'; t.t = 0;
  }

  /** 화살을 쏜다: from → to, 맞으면 그 자리에 꽂힌다 (빗나가면 지나쳐 땅에) */
  shoot(from: THREE.Vector3, to: THREE.Vector3, speed: number, hit: boolean) {
    let x1 = to.x, y1 = to.y, z1 = to.z;
    if (!hit) {
      // 옆으로 비껴 지나가 땅에 꽂힌다
      const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
      const side = (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.6);
      x1 = to.x + (dx / d) * 4 - (dz / d) * side; z1 = to.z + (dz / d) * 4 + (dx / d) * side;
      y1 = this.terrain.heightAt(x1, z1) + 0.05;
    }
    const dist = Math.hypot(x1 - from.x, y1 - from.y, z1 - from.z);
    this.arrows.push({ x0: from.x, y0: from.y, z0: from.z, x1, y1, z1, t: 0, dur: Math.max(0.15, dist / speed), stuck: 0 });
    if (this.arrows.length > 32) this.arrows.shift();
  }

  /** 누운 짐승 가운데 (손질 자리) */
  bodyAt(hunter: number): [number, number] | undefined {
    const t = this.targets.get(hunter);
    return t ? [t.x, t.z] : undefined;
  }

  /** 다 지운다 (불러오기·새 장면) */
  reset() { this.targets.clear(); this.arrows.length = 0; this.rs = 1; this.seedN = 1; }

  /** 사냥감의 한 틱 (사냥꾼이 보고 쏘는 자리라 놀이의 틱마다). hunterPos: 사냥꾼 위치 (alert 짐승이 그쪽을 본다) */
  step(dt: number, hunterPos: (id: number) => [number, number] | undefined) {
    const E = ECOLOGY;
    for (const [id, a] of [...this.targets]) {
      const s = speciesOf(a.sp);
      a.t += dt; a.ox = a.x; a.oz = a.z;
      const z = this.zoneOf(a.zone);
      switch (a.mode) {
        case 'enter': {
          a.life = Math.min(1, a.life + dt / E.fade);
          const done = this.stepTo(a, a.tx, a.tz, (s.walkSpeed ?? 0.8) * 1.2, dt, 3);
          if (done) { a.mode = 'graze'; a.t = 0; a.dur = 2 + this.rnd() * 3; }
          break;
        }
        case 'idle': case 'graze': {
          a.life = Math.min(1, a.life + dt / E.fade);
          // 쫓기면 사냥꾼 쪽을 흘끔
          const h = hunterPos(id);
          if (a.alert && h && a.mode === 'idle') {
            const want = Math.atan2(h[0] - a.x, h[1] - a.z);
            let d = want - a.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
            a.heading += d * Math.min(1, dt * 1.5) * 0.4;
          }
          if (a.t > a.dur) {
            // 제자리 근처에서 한두 걸음
            a.mode = a.mode === 'graze' ? 'idle' : 'graze';
            a.t = 0; a.dur = 1.5 + this.rnd() * 3.5;
            if (z && this.rnd() < 0.35) {
              const nx = a.x + (this.rnd() * 2 - 1) * 1.2, nz = a.z + (this.rnd() * 2 - 1) * 1.2;
              if (this.standable(z, nx, nz)) { a.tx = nx; a.tz = nz; }
            }
          }
          if (Math.hypot(a.tx - a.x, a.tz - a.z) > 0.05) this.stepTo(a, a.tx, a.tz, (s.walkSpeed ?? 0.8) * 0.6, dt, 2);
          break;
        }
        case 'fall':
          a.fall = Math.min(1, a.t / 0.6);
          if (a.fall >= 1) { a.mode = 'down'; a.t = 0; }
          break;
        case 'down':
          break;
        case 'gone':
          a.life = Math.max(0, 1 - a.t / E.sink);
          if (a.life <= 0) this.targets.delete(id);
          break;
        case 'flee': {
          const done = this.stepTo(a, a.tx, a.tz, s.fleeSpeed ?? 5, dt, 10);
          // 멀어지면 흐려지며 사라진다
          if (done || a.t > 6) a.life = Math.max(0, a.life - dt / E.fade);
          if (a.life <= 0) this.targets.delete(id);
          break;
        }
      }
    }
  }

  /** 화면 한 장: 화살을 날리고 그린다 (alpha = 다음 틱까지 지난 정도) */
  frame(dt: number, alpha: number) {
    for (const r of this.arrows) {
      if (r.t < r.dur) r.t += dt; else r.stuck += dt;
    }
    this.arrows = this.arrows.filter((r) => r.stuck < 6);
    this.draw(alpha);
  }

  /** 직선 걸음 (방향을 틀며). 닿으면 true */
  private stepTo(a: HuntTarget, tx: number, tz: number, speed: number, dt: number, turn: number) {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const want = Math.atan2(dx, dz);
    let dh = want - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    a.heading += dh * Math.min(1, dt * turn);
    const step = Math.min(d, speed * dt * (Math.abs(dh) > 1.2 ? 0.4 : 1));
    a.x += Math.sin(a.heading) * step; a.z += Math.cos(a.heading) * step;
    const s = speciesOf(a.sp);
    a.phase += step * (s.model === 'hare' ? 4.5 : s.model === 'pheasant' ? 9 : 5.5);
    return d - step < 0.05;
  }

  private draw(alpha: number) {
    const counts = new Map<string, number>();
    for (const a of this.targets.values()) {
      const M = this.meshes.get(a.sp), ax = (a.ox ?? a.x) + (a.x - (a.ox ?? a.x)) * alpha, az = (a.oz ?? a.z) + (a.z - (a.oz ?? a.z)) * alpha;
      if (!M) continue;
      const k = counts.get(a.sp) ?? 0;
      if (k >= MAX) continue;
      counts.set(a.sp, k + 1);
      const s = speciesOf(a.sp), set = M.set;
      const sc = ECOLOGY.modelScale * (s.scale ?? 1) * (0.15 + 0.85 * a.life) * (0.92 + (a.seed % 7) * 0.025);
      const moving = a.mode === 'enter' || a.mode === 'flee' || ((a.mode === 'idle' || a.mode === 'graze') && Math.hypot(a.tx - a.x, a.tz - a.z) > 0.05);
      const run = a.mode === 'flee';
      let bob = 0, pitch = 0;
      if (set.hop && moving) { const h = Math.abs(Math.sin(a.phase * 0.5)); bob = h * (run ? 0.22 : 0.1); pitch = Math.cos(a.phase * 0.5) * 0.2; }
      else if (moving) bob = Math.abs(Math.sin(a.phase)) * (run ? 0.06 : 0.02);
      // 쓰러짐: 옆으로 눕는다 (몸통 축으로 굴림) · 가라앉기
      const roll = (a.mode === 'fall' || a.mode === 'down' || a.mode === 'gone' ? Math.sin((a.mode === 'fall' ? a.fall : 1) * Math.PI / 2) : 0) * 1.45;
      const sink = a.mode === 'gone' ? (1 - a.life) * 0.25 : 0;
      const y = this.terrain.heightAt(ax, az) - sink;
      _q.setFromEuler(_e.set(pitch, a.heading, roll, 'YXZ'));
      _s.set(sc, sc, sc);
      _m.compose(_p.set(ax, y + bob * sc + (roll > 0 ? 0.12 * sc * (roll / 1.45) : 0), az), _q, _s);
      M.body.setMatrixAt(k, _m);
      const t = a.t + a.seed;
      const down = a.mode === 'fall' || a.mode === 'down' || a.mode === 'gone';
      const graze = a.mode === 'graze' && !moving ? 0.9 + Math.sin(t * 1.6) * 0.15 * (Math.sin(t * 0.37) > 0 ? 1 : 0.2) : down ? 0.5 : 0;
      const look = a.mode === 'idle' ? Math.sin(t * 0.7) * (a.alert ? 0.25 : 0.5) : 0;
      const up = a.alert && a.mode === 'idle' ? -0.2 : 0;
      _m2.makeRotationFromEuler(_e.set(graze + up, look, 0, 'YXZ'));
      _m2.setPosition(set.headAt);
      M.head.setMatrixAt(k, _m2.premultiply(_m));
      if (M.leg) {
        set.legs.forEach((lp, li) => {
          const sw = moving ? Math.sin(a.phase + (li === 0 || li === 3 ? 0 : Math.PI)) * (run ? 0.7 : 0.35) : down ? (li < 2 ? 0.5 : -0.4) : 0;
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
    // 화살: 포물선 (조금 솟았다 내려온다)
    let n = 0;
    for (const r of this.arrows) {
      const f = Math.min(1, r.t / r.dur);
      const arc = Math.sin(f * Math.PI) * Math.min(0.6, r.dur * 0.6);
      _a.set(r.x0 + (r.x1 - r.x0) * f, r.y0 + (r.y1 - r.y0) * f + arc, r.z0 + (r.z1 - r.z0) * f);
      const f2 = Math.min(1, f + 0.02);
      _b.set(r.x0 + (r.x1 - r.x0) * f2, r.y0 + (r.y1 - r.y0) * f2 + Math.sin(f2 * Math.PI) * Math.min(0.6, r.dur * 0.6), r.z0 + (r.z1 - r.z0) * f2);
      if (f >= 1) _b.set(r.x1 + (r.x1 - r.x0) * 0.01, r.y1 + (r.y1 - r.y0) * 0.01 - 0.004, r.z1 + (r.z1 - r.z0) * 0.01);
      _m.lookAt(_b, _a, _up);
      _m.setPosition(f >= 1 ? _a.set(r.x1, r.y1, r.z1) : _a);
      this.arrowMesh.setMatrixAt(n++, _m);
    }
    this.arrowMesh.count = n;
    this.arrowMesh.instanceMatrix.needsUpdate = true;
  }
}
