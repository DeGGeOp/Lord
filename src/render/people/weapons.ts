import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPONS, type WeaponDef, type WeaponModel } from '../../data/weapons';
import { POSE_SETS, type ArmRig } from '../../data/weaponPoses';
import { peopleMaterials } from './fabric';
import { TORSO_R, TORSO_Y, TORSO_ZSCALE, torsoOuterR } from './garments';
import { armIK, armIKPole, type ArmLimits } from './ik';
import { copyPose, createPose, type Pose } from './Pose';
import { BODY, type Rig } from './Rig';

/**
 * 손에 붙는 무기.
 * 무기는 골격의 root 아래 따로 매단 무리(rig.weapon)이고, 자세의 무기 채널(Pose.w*)로 놓는다:
 *  1) 주 손을 무기 채널의 손 자리로 IK → 2) 그 손의 실제 자리(FK)에 손잡이(wMain)가 오게 무기를 놓는다
 *  3) 보조 손을 자루 위 wOff 자리(활은 시위)로 IK.
 * → 주 손은 늘 자루를 쥐고(손 공 가운데를 자루가 지난다), 보조 손은 닿지 못할 때만 떨어진다 (검사 weaponCheck).
 * 지오메트리는 밑동(물미·손잡이 끝)을 원점으로 +Y로 만든다.
 */

/** 단면이 마름모인 쓸기 (날·곁날·활대): pts를 따라 폭 w(판 방향 n)·두께 t */
function sweep(pts: THREE.Vector3[], w: number[], t: number[], n: THREE.Vector3): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const tan = new THREE.Vector3(), side = new THREE.Vector3(), thick = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    tan.subVectors(b, a).normalize();
    // 판 안에서 진행 방향에 수직 = 폭 방향, 판에 수직 = 두께 방향
    thick.copy(n).addScaledVector(tan, -n.dot(tan)).normalize();
    side.crossVectors(tan, thick).normalize();
    const p = pts[i];
    for (const [s, k] of [[side, w[i]], [thick, t[i]], [side, -w[i]], [thick, -t[i]]] as [THREE.Vector3, number][]) {
      pos.push(p.x + s.x * k, p.y + s.y * k, p.z + s.z * k);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j, b = i * 4 + ((j + 1) % 4), c = a + 4, d = b + 4;
      idx.push(a, c, b, b, c, d);
    }
  }
  // 양 끝 막기
  const last = (pts.length - 1) * 4;
  idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 곡선 (2차 베지어) 위 n+1점 */
function curve(a: [number, number, number], c: [number, number, number], b: [number, number, number], n: number) {
  const A = new THREE.Vector3(...a), C = new THREE.Vector3(...c), B = new THREE.Vector3(...b);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return new THREE.Vector3().addScaledVector(A, (1 - t) ** 2).addScaledVector(C, 2 * t * (1 - t)).addScaledVector(B, t * t);
  });
}

const cyl = (r0: number, r1: number, y0: number, y1: number, seg = 6) =>
  new THREE.CylinderGeometry(r1, r0, y1 - y0, seg).translate(0, (y0 + y1) / 2, 0);
const lin = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
const Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0);

/** 한 무기 모양의 조각들: [지오메트리, 색, 작은 장식?] — 술은 따로 (흔들린다) */
interface Piece { geo: THREE.BufferGeometry; slot: 'lacquer' | 'iron' | 'steel' | 'wood' | 'woodDark' | 'tassel' | 'string' | 'ink' | 'feather'; lod?: boolean; to?: 'tassel' | 'stringT' | 'stringB' | 'arrow' }

function dangpa(): Piece[] {
  // 날 쪽 길이(고리부터 0.44m)는 그대로, 전체 길이는 data/weapons
  const L = WEAPONS.dangpa.length, collar = L - 0.44;
  // 가운데 날: 곧고 길다 (마름모 단면, 밑동이 조금 넓다)
  const ys = lin(7, collar + 0.08, L);
  const mid = sweep(ys.map((y) => new THREE.Vector3(0, y, 0)), ys.map((y, i) => i === ys.length - 1 ? 0.001 : 0.021 - (y - ys[0]) * 0.03), ys.map((_, i) => i === ys.length - 1 ? 0.001 : 0.007), Z);
  // 곁날: 가운데 날 밑동에서 갈라져 바깥으로 나갔다가 위로 휘어 오른다 (6마디)
  const side = (k: number) => {
    const pts = curve([0.012 * k, collar + 0.09, 0], [0.13 * k, collar + 0.1, 0], [0.125 * k, collar + 0.33, 0], 6);
    return sweep(pts, pts.map((_, i) => i === pts.length - 1 ? 0.001 : 0.016 - i * 0.0018), pts.map(() => 0.006), Z);
  };
  // 가로 받침 (곁날 밑동을 잇는 쇠)
  const bar = new THREE.CylinderGeometry(0.016, 0.016, 0.07, 6).rotateZ(Math.PI / 2).translate(0, collar + 0.088, 0);
  return [
    { geo: cyl(0.02, 0.017, 0.06, collar, 7), slot: 'lacquer' },
    { geo: mergeGeometries([cyl(0.012, 0.022, 0, 0.07, 6), cyl(0.026, 0.026, collar - 0.01, collar + 0.08, 8), bar])!, slot: 'iron' },
    { geo: mergeGeometries([mid, side(1), side(-1)])!, slot: 'steel' },
    // 술: 고리 밑에 매단다 (술 마디 자리 원점에서 아래로)
    { geo: mergeGeometries([new THREE.SphereGeometry(0.045, 7, 5).scale(1, 0.7, 1), new THREE.ConeGeometry(0.06, 0.16, 8, 1, true).rotateX(Math.PI).translate(0, -0.09, 0)])!, slot: 'tassel', lod: true, to: 'tassel' },
  ];
}

function chang(): Piece[] {
  const L = 2.2, collar = 1.92;
  const ys = lin(7, collar + 0.06, L);
  const leaf = sweep(ys.map((y) => new THREE.Vector3(0, y, 0)), ys.map((y) => { const t = (y - ys[0]) / (L - ys[0]); return Math.max(0.001, 0.03 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.62) * (1 - t * 0.85)); }), ys.map((_, i) => i === ys.length - 1 ? 0.001 : 0.008), Z);
  return [
    { geo: cyl(0.019, 0.016, 0.05, collar, 7), slot: 'woodDark' },
    { geo: mergeGeometries([cyl(0.012, 0.02, 0, 0.06, 6), cyl(0.022, 0.018, collar - 0.02, collar + 0.07, 8)])!, slot: 'iron' },
    { geo: leaf, slot: 'steel' },
  ];
}

function club(): Piece[] {
  // 손잡이 쪽이 가늘고 끝으로 갈수록 굵어지는 옹이진 나무
  const prof: [number, number][] = [[0, 0], [0.024, 0.005], [0.027, 0.15], [0.033, 0.4], [0.046, 0.68], [0.05, 0.8], [0.03, 0.85], [0, 0.852]];
  return [{ geo: new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 7), slot: 'wood' }];
}

function nat(): Piece[] {
  // 자루 끝에서 앞(+Z)으로 꺾여 안쪽으로 휜 날
  const pts = curve([0, 0.36, 0.01], [0, 0.45, 0.17], [0, 0.32, 0.28], 6);
  const blade = sweep(pts, pts.map((_, i) => i === pts.length - 1 ? 0.002 : 0.022 - i * 0.002), pts.map(() => 0.004), X);
  return [
    { geo: cyl(0.018, 0.016, 0, 0.37, 6), slot: 'wood' },
    { geo: blade, slot: 'steel' },
    { geo: cyl(0.02, 0.02, 0.34, 0.38, 6), slot: 'iron' },
  ];
}

function waegeom(): Piece[] {
  // 손잡이(감은 끈) · 둥근 날밑 · 등이 뒤(-Z)로 조금 휜 날
  const pts = curve([0, 0.29, 0], [0, 0.65, 0.0], [0, 1.0, -0.045], 8);
  const blade = sweep(pts, pts.map((_, i) => i === pts.length - 1 ? 0.001 : 0.016 - i * 0.0008), pts.map((_, i) => i === pts.length - 1 ? 0.001 : 0.0045), X);
  return [
    { geo: cyl(0.017, 0.017, 0, 0.27, 6), slot: 'ink' },
    { geo: new THREE.CylinderGeometry(0.048, 0.048, 0.012, 10).translate(0, 0.275, 0), slot: 'iron' },
    { geo: blade, slot: 'steel' },
  ];
}

/** 활 끝(고자)이 줌통보다 뒤로 들어간 거리 = 쉴 때 시위 자리 */
export const BOW_REST = 0.2;

function yumi(): Piece[] {
  // 긴 활: 줌통(0.65) 아래 0.65m · 위 1.25m, 양 끝이 사람 쪽(-Z)으로 휜다. 시위 두 가닥은 당기는 손 따라 움직인다
  const g = 0.65, L = 1.9;
  const ys = lin(13, 0, L);
  const pts = ys.map((y) => { const u = (y - g) / (y < g ? g : L - g); return new THREE.Vector3(0, y, -BOW_REST * u * u); });
  const limb = sweep(pts, ys.map((y) => (Math.abs(y - g) < 0.08 ? 0.018 : 0.013 - Math.abs(y - g) * 0.004)), ys.map(() => 0.009), X);
  return [
    { geo: limb, slot: 'woodDark' },
    { geo: cyl(0.0035, 0.0035, 0, 1, 3), slot: 'string', lod: true, to: 'stringT' },
    { geo: cyl(0.0035, 0.0035, 0, 1, 3), slot: 'string', lod: true, to: 'stringB' },
    // 시위에 건 화살 (당기는 동안만 — 화살 마디 크기로 끈다)
    { geo: cyl(0.006, 0.006, 0, 0.8, 4).rotateX(Math.PI / 2).translate(0, 0, 0.4), slot: 'wood', to: 'arrow' },
    { geo: new THREE.ConeGeometry(0.012, 0.05, 4).rotateX(Math.PI / 2).translate(0, 0, 0.82), slot: 'iron', to: 'arrow' },
  ];
}

/** 각궁: 줌통이 가운데, 고자가 앞으로 되휜 짧은 활 */
function gakgung(): Piece[] {
  const g = 0.65, L = 1.3, ys = lin(15, 0, L);
  const pts = ys.map((y) => { const u = Math.abs((y - g) / g); return new THREE.Vector3(0, y, -BOW_REST * (1.95 * u * u - 0.95 * u ** 4)); });
  const limb = sweep(pts, ys.map((y) => (Math.abs(y - g) < 0.07 ? 0.017 : 0.019 - Math.abs(y - g) * 0.012)), ys.map(() => 0.008), X);
  return [
    { geo: limb, slot: 'wood' },
    { geo: cyl(0.02, 0.02, g - 0.06, 0.12, 6), slot: 'ink' },
    { geo: cyl(0.0035, 0.0035, 0, 1, 3), slot: 'string', lod: true, to: 'stringT' },
    { geo: cyl(0.0035, 0.0035, 0, 1, 3), slot: 'string', lod: true, to: 'stringB' },
    { geo: cyl(0.006, 0.006, 0, 0.8, 4).rotateX(Math.PI / 2).translate(0, 0, 0.4), slot: 'wood', to: 'arrow' },
    { geo: new THREE.ConeGeometry(0.012, 0.05, 4).rotateX(Math.PI / 2).translate(0, 0, 0.82), slot: 'iron', to: 'arrow' },
  ];
}
/** 달굿대: 긴 손잡이 + 굵은 통나무 끝 */
function dalgu(): Piece[] {
  return [
    { geo: cyl(0.022, 0.026, 0.12, 0.95, 6), slot: 'wood' },
    { geo: cyl(0.09, 0.105, 1.0, 0.5, 9), slot: 'woodDark' },
    { geo: cyl(0.112, 0.112, 1.12, 0.05, 9), slot: 'ink', lod: true },
  ];
}

const MODELS: Record<WeaponModel, () => Piece[]> = { dangpa, chang, club, nat, waegeom, yumi, gakgung, dalgu };
const cache = new Map<WeaponModel, Piece[]>();
const pieces = (m: WeaponModel) => { let p = cache.get(m); if (!p) cache.set(m, (p = MODELS[m]())); return p; };

/** 골격에 무기를 매단다 (견본 골격마다 한 번) */
export function addWeapon(r: Rig, def: WeaponDef) {
  const { smooth } = peopleMaterials();
  const w = new THREE.Group();
  w.name = 'weapon';
  r.root.add(w);
  r.weapon = w;
  r.weaponDef = def;
  const sub = (name: 'tassel' | 'stringT' | 'stringB' | 'arrow') => {
    let g = r.weaponSub[name];
    if (!g) { g = new THREE.Group(); g.name = name; w.add(g); r.weaponSub[name] = g; }
    return g;
  };
  if (def.tassel) sub('tassel').position.set(0, def.tassel.at, 0);
  if (def.kind === 'bow') {
    sub('stringT').position.set(0, def.length, -BOW_REST);
    sub('stringB').position.set(0, 0, -BOW_REST);
    sub('arrow').position.set(0, def.grip.ready.main, 0);
  }
  for (const p of pieces(def.model)) r.add(p.geo, smooth, p.to ? sub(p.to) : w, p.slot, { lod: p.lod });
}

/** 사람마다 무기 2차 흔들림 상태 (PersonView에 붙는다) */
export interface WeaponFx {
  /** 술 각도·각속도 (앞뒤 x, 좌우 z) */
  ax: number; az: number; vx: number; vz: number;
  /** 직전 술 고리 월드 자리 */
  px: number; py: number; pz: number; init: boolean;
}
export const newWeaponFx = (): WeaponFx => ({ ax: 0, az: 0, vx: 0, vz: 0, px: 0, py: 0, pz: 0, init: false });

/** 검사 결과 (디버그 '무기 자세 확인' · window.weaponCheck) */
/**
 * 무기 자세 검사 (디버그 "무기 자세 확인"에서 켠다). 경고마다 콘솔에 남긴다.
 *  warns: 손이 자루에서 떨어짐 · armWarns: 팔(팔꿈치·아래팔·손)이 몸통 안 · shaftWarns: 자루가 몸통을 지남
 *  jointWarns: 팔꿈치가 굽힘 한계 밖이거나 뒷팔 팔꿈치가 들림 · turn: 앞손이 닿도록 허리를 더 돌린 최대값
 */
export const weaponCheck = {
  on: false, frames: 0, worst: 0, warns: 0, flapWarns: 0, flapWorst: 0, last: '',
  armWarns: 0, shaftWarns: 0, jointWarns: 0, armWorst: 0, shaftWorst: 0, turn: 0, turnAt: '', polearmFrames: 0,
};

const tmp = createPose(), work = createPose();
const ARM_KEYS: Record<'L' | 'R', (keyof Pose)[]> = {
  L: ['shoulderL', 'shoulderAbdL', 'shoulderTwistL', 'elbowL'],
  R: ['shoulderR', 'shoulderAbdR', 'shoulderTwistR', 'elbowR'],
};
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _b = new THREE.Vector3(), _o = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qx = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const AX_Y = new THREE.Vector3(0, 1, 0), AX_X = new THREE.Vector3(1, 0, 0), DOWN = new THREE.Vector3(0, -1, 0);

function ik(p: Pose, side: 'L' | 'R', x: number, y: number, z: number, g: number, lim?: ArmLimits): number {
  if (g <= 0.001) return 0;
  copyPose(p, tmp);
  const miss = lim ? armIKPole(tmp, side, x, y, z, lim) : armIK(tmp, side, x, y, z);
  for (const k of ARM_KEYS[side]) p[k] += (tmp[k] - p[k]) * Math.min(1, g);
  return miss;
}

/** 손 마디의 사람 로컬 자리 (root 기준, 크기 1) */
function handLocal(r: Rig, side: 'L' | 'R', out: THREE.Vector3) {
  (side === 'L' ? r.handL : r.handR).getWorldPosition(out);
  return r.root.worldToLocal(out);
}

/**
 * 자세 → 손이 무기를 쥔 자세 (렌더러가 applyPose 대신 부른다). 무기 무리를 놓고 술을 흔든다.
 * 반환: 이번에 쓴 자세 (골격에 이미 적용됨, matrixWorld 갱신됨)
 */
export function poseWithWeapon(r: Rig, pose: Pose, fx: WeaponFx | undefined, dt: number, far: boolean): Pose {
  const def = r.weaponDef!, w = r.weapon!;
  const p = copyPose(pose, work);
  const main = def.main, off: 'L' | 'R' = main === 'R' ? 'L' : 'R';
  const A = POSE_SETS[def.poseSet].arms;
  if (A) {
    polearm(r, p, A, main, off);
  } else {
    // 1) 주 손
    ik(p, main, p.wX, p.wY, p.wZ, p.gM);
    r.applyPose(p);
    r.root.updateMatrixWorld(true);
    place(r, p);
  }
  // 활: 시위 두 가닥을 당기는 자리로, 화살은 당길 때만
  const S = r.weaponSub;
  if (def.kind === 'bow') {
    const g = def.grip.ready.main, L = def.length, nock = _o.set(0, g, -Math.max(BOW_REST, p.wDraw));
    for (const [k, y] of [['stringT', L], ['stringB', 0]] as const) {
      const s = S[k]!;
      _f.set(0, nock.y - y, nock.z + BOW_REST);
      const len = _f.length();
      s.quaternion.setFromUnitVectors(AX_Y, _f.normalize());
      s.scale.set(1, len, 1);
    }
    const a = S.arrow!;
    const on = p.wDraw > BOW_REST + 0.01 && p.gO > 0.5;
    a.position.set(0, g, -Math.max(BOW_REST, p.wDraw));
    a.scale.setScalar(on ? 1 : 1e-4);
  }
  // 3) 보조 손: 자루 위 wOff (활은 줌통에서 뒤로 wDraw — 시위 자리) — 장병기는 polearm()에서 이미
  if (!A && p.gO > 0.001) {
    _f.set(0, -Math.cos(p.wPitch), Math.sin(p.wPitch)).applyAxisAngle(AX_Y, p.wYaw); // 무기 앞(+Z)
    _o.copy(_b).addScaledVector(_d, p.wOff).addScaledVector(_f, -p.wDraw);
    ik(p, off, _o.x, _o.y, _o.z, p.gO);
    r.applyPose(p);
  }
  // 술: 고리 자리의 움직임에 끌려 늦게 흔들린다 (멀면 생략)
  const ts = S.tassel;
  if (ts && def.tassel) {
    if (!fx || far) ts.quaternion.identity();
    else {
      w.updateMatrixWorld(true);
      ts.getWorldPosition(_o);
      const T = def.tassel, h = Math.min(0.05, Math.max(1e-3, dt));
      if (!fx.init) { fx.px = _o.x; fx.py = _o.y; fx.pz = _o.z; fx.init = true; }
      // 월드 속도 → 무기 로컬 방향 (앞뒤·좌우로 밀린다)
      _f.set(_o.x - fx.px, _o.y - fx.py, _o.z - fx.pz).divideScalar(h);
      fx.px = _o.x; fx.py = _o.y; fx.pz = _o.z;
      _q.copy(w.getWorldQuaternion(_qr)).invert();
      _f.applyQuaternion(_q);
      // 무게(아래로 매달림)는 무기 기울기와 무관하게 늘 땅 쪽 + 움직임 반대쪽으로 끌린다
      _v.set(0, -1, 0).applyQuaternion(_q);
      const tx = _v.x - _f.x * T.drag, tz = _v.z - _f.z * T.drag;
      fx.vx += ((tx - fx.ax) * T.stiff - fx.vx * T.damp) * h; fx.ax += fx.vx * h;
      fx.vz += ((tz - fx.az) * T.stiff - fx.vz * T.damp) * h; fx.az += fx.vz * h;
      const m = Math.hypot(fx.ax, fx.az);
      if (m > 0.97) { fx.ax *= 0.97 / m; fx.az *= 0.97 / m; }
      _v.set(fx.ax, -Math.sqrt(Math.max(0.0009, 1 - fx.ax * fx.ax - fx.az * fx.az)), fx.az).normalize();
      ts.quaternion.setFromUnitVectors(DOWN, _v);
    }
  }
  r.root.updateMatrixWorld(true);
  if (weaponCheck.on) { check(r, p, main, off); if (A) checkBody(r, p, A, main, off); }
  return p;
}

/** 무기 놓기: 주 손 실제 자리(쥔 정도만큼) − 방향 × 손잡이 거리. _v = 쥔 자리, _d = 방향, _b = 밑동 */
function place(r: Rig, p: Pose) {
  const w = r.weapon!, main = r.weaponDef!.main;
  handLocal(r, main, _v);
  const gm = Math.min(1, p.gM);
  _v.set(p.wX + (_v.x - p.wX) * gm, p.wY + (_v.y - p.wY) * gm, p.wZ + (_v.z - p.wZ) * gm);
  const cp = Math.cos(p.wPitch);
  _d.set(cp * Math.sin(p.wYaw), Math.sin(p.wPitch), cp * Math.cos(p.wYaw));
  _b.copy(_v).addScaledVector(_d, -p.wMain);
  w.position.copy(_b);
  _q.setFromAxisAngle(AX_Y, p.wYaw);
  _qx.setFromAxisAngle(AX_X, Math.PI / 2 - p.wPitch);
  _qr.setFromAxisAngle(AX_Y, p.wRoll);
  w.quaternion.copy(_q).multiply(_qx).multiply(_qr);
}

const ARM_REACH = BODY.UPPER_ARM + BODY.FOREARM + 0.03;
const _s = new THREE.Vector3(), _w = new THREE.Vector3();
/**
 * 두 손 장병기 (data/weaponPoses ArmRig):
 *  1) 뒷손(주 손)을 몸통 겉 바깥으로, 자루 선도 몸통과 띄운다 (사람 로컬 수평면, 몸통 축 = 골반 자리)
 *  2) 뒷손 IK (팔꿈치 뒤아래) → 무기 놓기
 *  3) 앞손: 자루 위에서 왼 어깨로부터 팔 길이 × frontReach인 자리 (자루가 앞손 안에서 미끄러진다).
 *     닿지 않으면 허리를 turnStep씩 더 옆으로 돌려 다시 (최대 turnMax)
 */
function polearm(r: Rig, p: Pose, A: ArmRig, main: 'L' | 'R', off: 'L' | 'R') {
  const sg = main === 'R' ? -1 : 1;
  // 1) 뒷손 · 자루를 몸통 밖으로
  const cz = p.pelvisZ;
  let hx = p.wX, hz = p.wZ - cz;
  const needH = TORSO_R + A.handClear, rad = Math.hypot(hx, hz);
  if (rad < needH) {
    if (rad < 1e-4) { hx = sg * needH; hz = 0; } else { hx *= needH / rad; hz *= needH / rad; }
  }
  const dx = Math.sin(p.wYaw), dz = Math.cos(p.wYaw);
  const cross = hx * dz - hz * dx, needS = TORSO_R + A.shaftClear;
  if (Math.abs(cross) < needS) {
    const side = cross === 0 ? sg : Math.sign(cross);
    const push = side * needS - cross;
    hx += push * dz; hz -= push * dx;
  }
  p.wX = hx; p.wZ = hz + cz;
  let turned = 0;
  for (let it = 0; ; it++) {
    // 2) 뒷손
    ik(p, main, p.wX, p.wY, p.wZ, p.gM, A.main);
    r.applyPose(p);
    r.root.updateMatrixWorld(true);
    place(r, p);
    if (p.gO <= 0.001) return;
    // 3) 앞손: |G + s·d − S| = 팔 길이 × frontReach 인 앞쪽 s
    (off === 'L' ? r.shoulderL : r.shoulderR).getWorldPosition(_s);
    r.root.worldToLocal(_s);
    _w.subVectors(_v, _s);
    const L = ARM_REACH * A.frontReach, b = _d.dot(_w), c = _w.lengthSq() - L * L, disc = b * b - c;
    if (disc < 0 && turned < A.turnMax - 1e-6) {
      // 닿지 않는다 → 허리를 더 옆으로 (왼 어깨가 자루 쪽으로)
      const st = Math.min(A.turnStep, A.turnMax - turned);
      p.torsoYaw += sg * st; p.headYaw -= sg * st;
      turned += st;
      continue;
    }
    const sep = Math.max(A.sepMin, Math.min(A.sepMax, disc >= 0 ? -b + Math.sqrt(disc) : -b));
    p.wOff = p.wMain + sep;
    _o.copy(_v).addScaledVector(_d, sep);
    ik(p, off, _o.x, _o.y, _o.z, p.gO, A.off);
    r.applyPose(p);
    break;
  }
  if (weaponCheck.on && p.gM >= 0.98 && p.gO >= 0.98 && turned > weaponCheck.turn) {
    weaponCheck.turn = turned;
    weaponCheck.turnAt = `${r.weaponDef!.id} 손(${p.wX.toFixed(2)}, ${p.wY.toFixed(2)}, ${p.wZ.toFixed(2)}) 몸 ${p.bodyYaw.toFixed(2)}/${p.torsoYaw.toFixed(2)} 높이 ${p.wPitch.toFixed(2)}`;
  }
}

const _c = new THREE.Vector3(), _e2 = new THREE.Vector3(), _h2 = new THREE.Vector3(), _s2 = new THREE.Vector3();
/** 몸통 겉 안쪽 깊이 (m, + = 안으로 파고듦). y가 몸통 높이 밖이면 −1 */
function inside(pt: THREE.Vector3) {
  if (pt.y < TORSO_Y[0] || pt.y > TORSO_Y[1]) return -1;
  const R = torsoOuterR(pt.y);
  const q = Math.hypot(pt.x / R, pt.z / (R * TORSO_ZSCALE));
  return (1 - q) * R;
}
const warn = (key: 'armWarns' | 'shaftWarns' | 'jointWarns', msg: string) => {
  weaponCheck[key]++;
  weaponCheck.last = msg;
  if (weaponCheck[key] <= 12) console.warn(`[무기] ${msg}`);
};
/** 장병기 자세 검사: 팔·자루가 몸통 안에 들어가는지, 팔꿈치가 한계 밖인지 (두 손으로 쥐었을 때만) */
function checkBody(r: Rig, p: Pose, A: ArmRig, main: 'L' | 'R', off: 'L' | 'R') {
  if (p.gM < 0.98 || p.gO < 0.98) return;
  weaponCheck.polearmFrames++;
  const def = r.weaponDef!;
  const tl = (o: THREE.Object3D, out: THREE.Vector3) => r.torso.worldToLocal(o.getWorldPosition(out));
  for (const side of [main, off]) {
    const L = side === 'L';
    const S = tl(L ? r.shoulderL : r.shoulderR, _s2), E = tl(L ? r.elbowL : r.elbowR, _e2), H = tl(L ? r.handL : r.handR, _h2);
    const who = `${def.name} ${L ? '왼' : '오른'}팔`;
    // 팔꿈치·아래팔 가운데는 팔 굵기 절반까지, 손 중심은 몸통 겉 밖
    const pts: [THREE.Vector3, number, string][] = [
      [E, BODY.ARM_R * 0.5, '팔꿈치'], [_c.addVectors(E, H).multiplyScalar(0.5).clone(), BODY.ARM_R * 0.5, '아래팔'], [H, 0, '손'],
    ];
    for (const [pt, tol, name] of pts) {
      const d = inside(pt);
      weaponCheck.armWorst = Math.max(weaponCheck.armWorst, d - tol);
      if (d > tol + 1e-3) warn('armWarns', `${who}: ${name}이 몸통 안 ${(d * 100).toFixed(1)}cm`);
    }
    const lim = side === main ? A.main : A.off, bend = L ? p.elbowL : p.elbowR;
    if (bend < lim.elbowMin - 0.02 || bend > lim.elbowMax + 0.02) warn('jointWarns', `${who}: 팔꿈치 굽힘 ${(bend * 57.3).toFixed(0)}° (한계 ${(lim.elbowMin * 57.3).toFixed(0)}~${(lim.elbowMax * 57.3).toFixed(0)}°)`);
    // 뒷팔: 팔꿈치가 어깨보다 아래, 손보다 뒤 (바깥 위로 들리거나 앞으로 꺾이지 않는다)
    if (side === main && (E.y > S.y - 0.03 || E.z > H.z + 0.02)) warn('jointWarns', `${who}: 팔꿈치가 들리거나 앞으로 꺾임 (높이 ${((E.y - S.y) * 100).toFixed(0)}cm, 손보다 앞 ${((E.z - H.z) * 100).toFixed(0)}cm)`);
  }
  // 자루: 밑동~앞손 사이를 몸통 좌표로 훑는다 (자루 반지름만큼 띄움)
  const w = r.weapon!, sc = r.root.scale.x;
  const base = w.getWorldPosition(_b), axis = _d.set(0, 1, 0).applyQuaternion(w.getWorldQuaternion(_q));
  const end = Math.min(def.length, p.wOff + 0.3);
  for (let t = 0; t <= end; t += 0.05) {
    _c.copy(base).addScaledVector(axis, t * sc);
    r.torso.worldToLocal(_c);
    const d = inside(_c) + 0.02;
    weaponCheck.shaftWorst = Math.max(weaponCheck.shaftWorst, d);
    if (d > 1e-3) { warn('shaftWarns', `${def.name}: 자루가 몸통을 지남 (밑동에서 ${t.toFixed(2)}m, ${(d * 100).toFixed(1)}cm)`); break; }
  }
}

/** 손과 자루 사이 (손 공 가운데에서 자루 축까지) — 쥔 손은 자루가 손 안을 지나야 한다 */
function check(r: Rig, p: Pose, main: 'L' | 'R', off: 'L' | 'R') {
  weaponCheck.frames++;
  const w = r.weapon!, def = r.weaponDef!;
  const base = w.getWorldPosition(_b), axis = _d.set(0, 1, 0).applyQuaternion(w.getWorldQuaternion(_q));
  const sc = r.root.scale.x;
  const gap = (side: 'L' | 'R', at: number, draw: number) => {
    const h = (side === 'L' ? r.handL : r.handR).getWorldPosition(_v);
    if (draw > 0) {
      _f.set(0, 0, 1).applyQuaternion(_q);
      _o.copy(base).addScaledVector(axis, at * sc).addScaledVector(_f, -draw * sc);
      return h.distanceTo(_o) / sc;
    }
    _o.subVectors(h, base);
    const t = _o.dot(axis);
    return _o.addScaledVector(axis, -t).length() / sc;
  };
  const lim = BODY.HAND_R * 0.45;
  const test = (side: 'L' | 'R', g: number, at: number, draw: number) => {
    if (g < 0.98) return;
    const d = gap(side, at, draw);
    weaponCheck.worst = Math.max(weaponCheck.worst, d);
    if (d > lim) {
      weaponCheck.warns++;
      weaponCheck.last = `${def.id} ${side}손 ${(d * 100).toFixed(1)}cm`;
      if (weaponCheck.warns <= 20) console.warn(`[무기] ${def.name}: ${side === 'L' ? '왼' : '오른'}손이 자루에서 ${(d * 100).toFixed(1)}cm 떨어짐`);
    }
  };
  test(main, p.gM, p.wMain, 0);
  test(off, p.gO, def.kind === 'bow' ? p.wMain : p.wOff, def.kind === 'bow' ? p.wDraw : 0);
}
