import * as THREE from 'three';
import type { Vessel } from '../../data/water';
import { WATER } from '../../data/water';
import { peopleMaterials } from './fabric';
import { BODY, lathe, type Rig } from './Rig';

/**
 * 물 그릇 (동글동글): 물동이(옹기)·작은 동이(아이)·똬리·물지게(막대 + 나무 물통 둘)·두레박·줄·물줄기·물방울·물독.
 * 모두 공유 InstancedMesh(사람 렌더러 Instancer)로 그린다 — 사람·우물마다 메쉬를 만들지 않는다.
 * 물 표면은 일렁이는 물 재질 하나 (waterMaterial — 시간 uniform).
 */

/** 사람에 붙는 물 그릇 그리기 입력 (render/people/PeopleView가 채운다) */
export interface WaterView {
  vessel: Vessel;
  /** 그릇에 든 물 0~1 */
  fill: number;
  /**
   * 그릇 자리: side 옆구리 / head 머리 위(똬리) / yoke 물지게 어깨 / hands 두 손 앞 / ground 땅(받침돌·물독 옆)
   * blend: ground와 몸 자리 사이 (0 = 땅, 1 = 몸) — 내려놓고 들어 올리는 중
   */
  at: 'side' | 'head' | 'yoke' | 'hands' | 'ground';
  blend: number;
  /** 땅에 놓는 자리 (월드, 높이 포함), 방향 */
  ground?: { x: number; y: number; z: number; heading: number };
  /** 그릇 기울기 (붓기, 라디안) */
  tilt: number;
  /** 똬리를 머리에 얹었나 */
  ttari: boolean;
  /** 걸을 때 출렁임 (라디안) · 물지게 물통 흔들림 */
  slosh: number;
  swing: number;
  /** 손에 든 두레박 (hands = 두 손 사이, 붓기 기울기·물) */
  bucket?: { tilt: number; fill: number };
  /** 우물 안 두레박 (월드) — 줄이 도르래 → 두레박 */
  wellBucket?: THREE.Vector3;
  /** 도르래 (월드) — 줄: 손 → 도르래 → 두레박 */
  pulley?: THREE.Vector3;
  /** 물줄기 (두레박 → 그릇 / 그릇 → 물독) 목표 (월드) */
  stream?: THREE.Vector3;
  /** 줄·물줄기·물방울까지 그릴 만큼 가까운가 */
  detail: boolean;
  time: number;
  /** 두레박이 물에 닿는 순간 0~1 (튀는 물) · 끌어올리는 두레박에서 떨어지는 물방울 */
  splash?: number;
  drip?: boolean;
}

const COL = {
  dongi: 0x8a5a2c, dongiDark: 0x6e4422, ttari: 0xc2a465, pail: 0x8a6a46, band: 0x4a4744,
  pole: 0x7a5a3a, rope: 0xa89466, water: 0x4d7684, wellWater: 0x2c4b55, jar: 0x5a3a24, lid: 0x4b3220, drop: 0x9cc4d0,
};

let G: Record<string, THREE.BufferGeometry> | null = null;

/** 그릇 모양 (원점 = 바닥 가운데, +Y 위) */
export function waterGeoms() {
  if (G) return G;
  // 물동이: 배가 볼록하고 입이 좁은 옹기 (높이 ≈ 0.34)
  const dongi = lathe([[0, 0], [0.09, 0], [0.13, 0.04], [0.165, 0.12], [0.17, 0.17], [0.155, 0.24], [0.11, 0.3], [0.085, 0.32], [0.09, 0.345], [0.075, 0.35], [0.07, 0.33], [0, 0.33]], 16, 1);
  const handle = new THREE.TorusGeometry(0.032, 0.012, 5, 8, Math.PI).rotateY(Math.PI / 2);
  // 나무 물통 (물지게): 살짝 오므라든 통 + 쇠테
  const pail = lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.145, 0.28], [0.15, 0.3], [0.138, 0.3], [0.13, 0.03], [0, 0.03]], 14, 1);
  const band = new THREE.TorusGeometry(0.142, 0.009, 4, 16).rotateX(Math.PI / 2);
  // 두레박: 작은 나무 통 + 쇠테 + 손잡이 줄걸이
  const B = WATER_BUCKET;
  const bucket = lathe([[0, 0], [B.r * 0.85, 0], [B.r * 0.9, 0.015], [B.r, B.h], [B.r * 0.9, B.h], [B.r * 0.78, 0.02], [0, 0.02]], 12, 1);
  const bucketBand = new THREE.TorusGeometry(B.r * 0.97, 0.008, 4, 14).rotateX(Math.PI / 2).translate(0, B.h * 0.72, 0);
  const bail = new THREE.TorusGeometry(B.r * 0.92, 0.007, 4, 10, Math.PI).translate(0, B.h, 0);
  // 물독: 큰 옹기 (높이 0.78)
  const jar = lathe([[0, 0], [0.2, 0], [0.28, 0.08], [0.34, 0.28], [0.345, 0.4], [0.32, 0.56], [0.25, 0.7], [0.2, 0.74], [0.21, 0.78], [0.19, 0.79], [0.18, 0.76], [0, 0.76]], 18, 1);
  const lid = lathe([[0, 0], [0.24, 0], [0.235, 0.025], [0.15, 0.06], [0.05, 0.075], [0.05, 0.1], [0, 0.1]], 16, 1);
  G = {
    dongi, handle, pail, band, bucket, bucketBand, bail, jar, lid,
    ttari: new THREE.TorusGeometry(0.085, 0.028, 5, 12).rotateX(Math.PI / 2).translate(0, 0.02, 0),
    pole: new THREE.CylinderGeometry(0.022, 0.022, 1, 6),
    rope: new THREE.CylinderGeometry(0.006, 0.006, 1, 4).translate(0, 0.5, 0),
    stream: new THREE.CylinderGeometry(0.018, 0.012, 1, 6, 1, true).translate(0, 0.5, 0),
    disk: new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2),
    drop: new THREE.IcosahedronGeometry(0.018, 0),
  };
  return G;
}

/** 두레박 크기 (data/water WELL.bucket) */
export const WATER_BUCKET = { r: 0.13, h: 0.2 };

let waterMat: THREE.MeshPhongMaterial | null = null;
const uTime = { value: 0 };

/** 일렁이는 물 재질 (인스턴스 색 × 짙은 물빛, 시간에 따라 법선이 흔들려 반짝임이 움직인다) */
export function waterMaterial(): THREE.MeshPhongMaterial {
  if (waterMat) return waterMat;
  const m = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 70, specular: 0x6f8a90 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
        #endif
        vWPos = (modelMatrix * wp4).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float wa = sin(vWPos.x * 13.0 + uTime * 2.3) + sin(vWPos.z * 11.0 - uTime * 1.9) + sin((vWPos.x + vWPos.z) * 7.0 + uTime * 1.3);
        float wb = cos(vWPos.z * 12.0 + uTime * 2.1) + cos(vWPos.x * 9.0 - uTime * 1.6);
        normal = normalize(normal + vec3(wa * 0.06, 0.0, wb * 0.06));`);
  };
  waterMat = m;
  return m;
}

/** 물 재질 시간 (매 프레임) */
export function tickWater(dt: number) { uTime.value += dt; }

export const WATER_COLORS = COL;

type Push = (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, col: THREE.Color) => void;

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
const _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3(), _hl = new THREE.Vector3(), _hr = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** a → b 를 잇는 막대·줄 행렬 (단위 원통 y 0~1) */
export function spanMatrix(a: THREE.Vector3, b: THREE.Vector3, thick: number, out: THREE.Matrix4): THREE.Matrix4 {
  _p3.subVectors(b, a);
  const len = _p3.length() || 1e-4;
  _q2.setFromUnitVectors(UP, _p3.divideScalar(len));
  return out.compose(a, _q2, _s.set(thick, len, thick));
}

/** 그릇 하나 (물동이 / 작은 동이 / 물통) + 수면 */
export function drawVessel(push: Push, kind: 'dongi' | 'small' | 'pail', frame: THREE.Matrix4, fill: number, slosh: number, far: boolean) {
  const g = waterGeoms(), { smooth } = peopleMaterials();
  const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4, col: number, mat: THREE.Material = smooth) => push(geo, mat, m, _c.setHex(col));
  if (kind === 'pail') {
    put(g.pail, frame, COL.pail);
    if (!far) { put(g.band, _m2.copy(frame).multiply(_m3.makeTranslation(0, 0.06, 0)), COL.band); put(g.band, _m2.copy(frame).multiply(_m3.makeTranslation(0, 0.24, 0)), COL.band); }
    if (fill > 0.02) {
      const y = 0.03 + 0.25 * fill;
      _m2.copy(frame).multiply(_m3.makeRotationFromEuler(_e.set(slosh, 0, slosh * 0.6))).multiply(_m3.makeTranslation(0, y, 0)).multiply(_m3.makeScale(0.135, 1, 0.135));
      push(g.disk, waterMaterial(), _m2, _c.setHex(COL.water));
    }
    return;
  }
  const k = kind === 'small' ? WATER.vessel.small.scale : 1;
  const f = k === 1 ? frame : _m.copy(frame).multiply(_m3.makeScale(k, k, k));
  put(g.dongi, f, COL.dongi);
  if (!far) {
    put(g.handle, _m2.copy(f).multiply(_m3.makeTranslation(0.165, 0.2, 0)), COL.dongiDark);
    put(g.handle, _m2.copy(f).multiply(_m3.makeTranslation(-0.165, 0.2, 0)).multiply(_m3.makeRotationY(Math.PI)), COL.dongiDark);
  }
  // 수면: 입 안에서만 보인다 (찼을 때)
  if (fill > 0.5) {
    const y = 0.3 + 0.03 * Math.min(1, (fill - 0.5) * 2);
    _m2.copy(f).multiply(_m3.makeRotationFromEuler(_e.set(slosh, 0, slosh * 0.6))).multiply(_m3.makeTranslation(0, y, 0)).multiply(_m3.makeScale(0.074, 1, 0.074));
    push(g.disk, waterMaterial(), _m2, _c.setHex(COL.water));
  }
}

/** 두레박 (frame = 바닥 가운데) + 물 */
export function drawBucket(push: Push, frame: THREE.Matrix4, fill: number, far: boolean) {
  const g = waterGeoms(), { smooth } = peopleMaterials();
  push(g.bucket, smooth, frame, _c.setHex(COL.pail));
  if (!far) { push(g.bucketBand, smooth, frame, _c.setHex(COL.band)); push(g.bail, smooth, frame, _c.setHex(COL.rope)); }
  if (fill > 0.05) {
    _m2.copy(frame).multiply(_m3.makeTranslation(0, WATER_BUCKET.h * (0.3 + 0.55 * fill), 0)).multiply(_m3.makeScale(WATER_BUCKET.r * 0.92, 1, WATER_BUCKET.r * 0.92));
    push(g.disk, waterMaterial(), _m2, _c.setHex(COL.water));
  }
}

export function drawRope(push: Push, a: THREE.Vector3, b: THREE.Vector3) {
  push(waterGeoms().rope, peopleMaterials().smooth, spanMatrix(a, b, 1, _m), _c.setHex(COL.rope));
}

/** 물줄기 a(위) → b(아래) */
export function drawStream(push: Push, a: THREE.Vector3, b: THREE.Vector3) {
  push(waterGeoms().stream, waterMaterial(), spanMatrix(b, a, 1, _m), _c.setHex(COL.drop));
}

export function drawDrop(push: Push, p: THREE.Vector3, k = 1) {
  push(waterGeoms().drop, waterMaterial(), _m.compose(p, _q.identity(), _s.set(k, k * 1.3, k)), _c.setHex(COL.drop));
}

/**
 * 사람에 붙는 물 그릇: 골격에 자세를 적용한 직후 (PeopleRenderer) — 그릇·똬리·물지게·손 두레박·줄·물줄기.
 * 손 위치는 rig.handL/handR, 머리 위는 rig.head, 옆구리·어깨는 rig.torso 행렬로.
 */
export function drawWaterGear(w: WaterView, rig: Rig, far: boolean, push: Push) {
  const g = waterGeoms(), { smooth, cloth } = peopleMaterials();
  rig.handL.getWorldPosition(_hl);
  rig.handR.getWorldPosition(_hr);
  const sc = rig.root.scale.x;
  const kind: 'dongi' | 'small' | 'pail' = w.vessel === 'jige' ? 'pail' : w.vessel;
  // 똬리
  if (w.ttari) push(g.ttari, cloth, _m.copy(rig.head.matrixWorld).multiply(_m2.makeTranslation(0, BODY.HEAD_R * 0.97, 0)), _c.setHex(COL.ttari));

  if (w.vessel === 'jige') {
    // 물지게: 어깨에 가로로 멘 막대, 양 끝 줄에 물통 (늘 아래로 매달려 흔들린다)
    const onBody = w.at === 'yoke' ? w.blend : 0;
    rig.root.getWorldQuaternion(_q);
    const half = 0.72 * sc;
    _p.set(0, BODY.SHOULDER_Y + 0.1, -0.06).applyMatrix4(rig.torso.matrixWorld);
    const right = _p2.set(1, 0, 0).applyQuaternion(_q);
    const gy = w.ground?.y ?? 0;
    for (const s of [-1, 1]) {
      const end = new THREE.Vector3().copy(_p).addScaledVector(right, s * half);
      // 땅에 내린 물통: 사람 앞 양옆
      let base: THREE.Vector3;
      if (onBody >= 1) base = end.clone().add(new THREE.Vector3(Math.sin(w.swing * s) * 0.05, -0.62 * sc, 0));
      else {
        const gp = w.ground ? new THREE.Vector3(w.ground.x, gy, w.ground.z).addScaledVector(right, s * 0.42) : end.clone().setY(gy);
        const hang = end.clone().add(new THREE.Vector3(0, -0.62 * sc, 0));
        base = gp.lerp(hang, onBody);
      }
      if (onBody > 0.05 && w.detail) drawRope(push, base.clone().add(new THREE.Vector3(0, 0.3, 0)), end);
      _m.compose(base, _q, _s.set(1, 1, 1));
      if (w.at === 'hands' || w.tilt) _m.multiply(_m2.makeRotationX(w.tilt));
      drawVessel(push, 'pail', _m, w.fill, w.slosh * (s > 0 ? 1 : -0.8), far);
    }
    if (onBody > 0.05) {
      _m.compose(_p, _q.multiply(_q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)), _s.set(1, half * 2.1, 1));
      push(g.pole, smooth, _m, _c.setHex(COL.pole));
    } else if (w.ground) {
      // 내려놓은 막대: 물통 사이 땅 위
      const gp = new THREE.Vector3(w.ground.x, gy + 0.04, w.ground.z);
      rig.root.getWorldQuaternion(_q);
      _m.compose(gp, _q.multiply(_q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)), _s.set(1, half * 2.1, 1));
      push(g.pole, smooth, _m, _c.setHex(COL.pole));
    }
  } else if (w.at !== 'ground' || w.blend > 0 || w.ground) {
    // 물동이: 몸 자리 행렬
    const body = vesselFrame(w, rig, _m3.identity());
    let frame: THREE.Matrix4;
    if (w.ground && w.blend < 1) {
      const placed = new THREE.Matrix4().compose(new THREE.Vector3(w.ground.x, w.ground.y, w.ground.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, w.ground.heading, 0)), new THREE.Vector3(1, 1, 1));
      const a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), s = new THREE.Vector3();
      body.decompose(a, qa, s); placed.decompose(b, qb, s);
      b.lerp(a, w.blend); qb.slerp(qa, w.blend);
      frame = new THREE.Matrix4().compose(b, qb, new THREE.Vector3(1, 1, 1));
    } else frame = body.clone();
    if (w.tilt) frame.multiply(_m2.makeRotationX(w.tilt));
    drawVessel(push, kind, frame, w.fill, w.slosh, far);
    if (w.stream && w.detail && w.fill > 0.02) {
      const lip = new THREE.Vector3(0, 0.34, 0.08).applyMatrix4(frame);
      drawStream(push, lip, w.stream);
    }
  }

  // 손에 든 두레박
  if (w.bucket) {
    const mid = _p.copy(_hl).add(_hr).multiplyScalar(0.5);
    rig.root.getWorldQuaternion(_q);
    _m.compose(mid.add(new THREE.Vector3(0, -WATER_BUCKET.h * 0.55, 0)), _q, _s.set(1, 1, 1));
    // 붓기: 앞으로 기운다 (입이 그릇 쪽으로)
    if (w.bucket.tilt) _m.multiply(_m2.makeTranslation(0, WATER_BUCKET.h * 0.5, 0)).multiply(_m3.makeRotationX(w.bucket.tilt)).multiply(_m2.makeTranslation(0, -WATER_BUCKET.h * 0.5, 0));
    drawBucket(push, _m, w.bucket.fill, far);
    if (w.detail && w.pulley) drawRope(push, new THREE.Vector3(0, WATER_BUCKET.h, 0).applyMatrix4(_m), w.pulley);
    if (w.detail && w.stream && w.bucket.tilt > 0.6) {
      const lip = new THREE.Vector3(0, WATER_BUCKET.h, WATER_BUCKET.r).applyMatrix4(_m);
      drawStream(push, lip, w.stream);
    }
  }
  // 우물 안 두레박: 줄 = 손 → 도르래 → 두레박
  if (w.wellBucket && w.detail && w.pulley) {
    const hand = _p.copy(_hl).add(_hr).multiplyScalar(0.5);
    drawRope(push, hand, w.pulley);
    drawRope(push, w.wellBucket.clone().add(new THREE.Vector3(0, WATER_BUCKET.h, 0)), w.pulley);
    drawBucket(push, _m.makeTranslation(w.wellBucket.x, w.wellBucket.y, w.wellBucket.z), w.drip ? 1 : 0, far);
    if (w.drip) for (let i = 0; i < 3; i++) {
      const k = (w.time * 1.7 + i / 3) % 1;
      const a = i * 2.1 + Math.floor(w.time * 1.7 + i / 3) * 1.3;
      drawDrop(push, _p.set(w.wellBucket.x + Math.cos(a) * 0.1, w.wellBucket.y - k * k * 0.5, w.wellBucket.z + Math.sin(a) * 0.1), 0.8);
    }
    if (w.splash !== undefined && w.splash > 0) {
      const k = w.splash;
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + 0.3, r = 0.08 + k * 0.22;
        drawDrop(push, _p.set(w.wellBucket.x + Math.cos(a) * r, w.wellBucket.y + 0.05 + Math.sin(k * Math.PI) * 0.18, w.wellBucket.z + Math.sin(a) * r), 1 - k * 0.5);
      }
    }
  }
}

/** 몸에 붙은 물동이 자리 (옆구리 / 머리 위 똬리 / 두 손 앞) */
function vesselFrame(w: WaterView, rig: Rig, out: THREE.Matrix4): THREE.Matrix4 {
  if (w.at === 'head') {
    out.copy(rig.head.matrixWorld).multiply(_m2.makeTranslation(0, BODY.HEAD_R * 0.97 + 0.035, 0));
    // 머리 기울기는 반만 따른다 (이고 걸을 때 동이는 거의 수평)
    out.decompose(_p, _q, _s);
    rig.root.getWorldQuaternion(_q2);
    _q.slerp(_q2, 0.6);
    return out.compose(_p, _q, _s.set(1, 1, 1));
  }
  if (w.at === 'hands') {
    rig.handL.getWorldPosition(_hl); rig.handR.getWorldPosition(_hr);
    _p.copy(_hl).add(_hr).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.12, 0));
    rig.root.getWorldQuaternion(_q);
    return out.compose(_p, _q, _s.set(1, 1, 1));
  }
  // 옆구리: 오른쪽 허리에 끼고 (조금 기울여)
  out.copy(rig.torso.matrixWorld).multiply(_m2.makeTranslation(-0.27, -0.2, 0.06)).multiply(_m2.makeRotationZ(0.35));
  out.decompose(_p, _q, _s);
  return out.compose(_p, _q, _s.set(1, 1, 1));
}
