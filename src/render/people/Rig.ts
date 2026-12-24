import * as THREE from 'three';
import type { ColorSlot } from '../../data/appearance/types';
import type { Pose } from './Pose';
import type { WeaponDef } from '../../data/weapons';
import type { FlapRig } from './flaps';

/**
 * 사람 골격 (Group 계층) — 둥글통통한 장난감 마네킹 비율. 모든 사람이 같은 골격을 쓴다.
 *
 * root (위치·방향·크기)
 *  └ pelvis (골반 높이)
 *     ├ torso ─ torsoBody(늘었다 줄었다) · head
 *     │   ├ shoulderL ─ elbowL ─ handL
 *     │   └ shoulderR ─ elbowR ─ handR
 *     ├ hipL ─ kneeL ─ footL
 *     └ hipR ─ kneeR ─ footR
 * 정면 = 로컬 +Z, 왼쪽 = +X.
 */
export const BODY = (() => {
  const THIGH = 0.3, SHIN = 0.28, FOOT_H = 0.085;
  const TORSO_TOP = 0.5, HEAD_R = 0.23;
  return {
    THIGH, SHIN, FOOT_H,
    LEG_R: 0.09,
    /** 골반 높이 ≈ 0.685 → 키 ≈ 1.6m, 머리 지름 ≈ 키의 29% */
    PELVIS_H: THIGH + SHIN + FOOT_H + 0.02,
    TORSO_TOP,
    HEAD_R,
    /** 목 없이 몸통에 바로 붙은 머리 중심 높이 (골반 기준) */
    HEAD_Y: TORSO_TOP + HEAD_R * 0.78,
    UPPER_ARM: 0.235,
    FOREARM: 0.215,
    ARM_R: 0.072,
    HAND_R: 0.088,
    SHOULDER_W: 0.205,
    SHOULDER_Y: 0.36,
    HIP_W: 0.1,
  };
})();

/** 짐·연장처럼 사람마다 바뀌지 않는 색 */
export type FixedSlot = 'wood' | 'woodDark' | 'iron' | 'stone' | 'log' | 'strawLoad' | 'clay' | 'rope' | 'hide' | 'feather' | 'string' | 'lacquer' | 'tassel' | 'paper' | 'ink' | 'skin' | 'steel';
export type PartSlot = ColorSlot | FixedSlot;

export const FIXED_COLORS: Record<FixedSlot, number> = {
  wood: 0x8a6a46, woodDark: 0x6a4e34, iron: 0x6e6f6c, stone: 0xa3a197,
  log: 0x9a7650, strawLoad: 0xc7ab6b, clay: 0x9b7552, rope: 0xb09a6e,
  hide: 0x8a6440, feather: 0xece4d2, string: 0xd9cfb4,
  lacquer: 0x9e3328, tassel: 0xc23a2c, paper: 0xefe6cf, ink: 0x2a2622, skin: 0xd9c49a, steel: 0xb9bdc0,
};

export interface RigPart {
  mesh: THREE.Mesh;
  slot: PartSlot;
  /** 멀리서 생략하는 작은 장식 */
  lod: boolean;
}

/** 회전체 (prof: [반지름, 높이] 아래→위) */
export function lathe(prof: [number, number][], seg = 18, zScale = 0.88, phiStart = 0, phiLength = Math.PI * 2): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLength);
  return g.scale(1, 1, zScale);
}

/** 양끝이 둥근 팔다리 (관절 y=0에서 아래로 len, 반지름 r0 → r1) */
export function limb(r0: number, r1: number, len: number, seg = 10): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 5;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * r0, Math.cos(a) * r0));
  }
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 + (i / n) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * r1, -len + Math.cos(a) * r1));
  }
  pts.reverse();
  return new THREE.LatheGeometry(pts, seg);
}

function joint(name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export class Rig {
  readonly root = new THREE.Group();
  readonly pelvis: THREE.Group;
  readonly torso: THREE.Group;
  /** 몸통 늘었다 줄었다 대상 (웃옷이 여기에 붙는다) */
  readonly torsoBody: THREE.Group;
  readonly head: THREE.Group;
  readonly shoulderL: THREE.Group;
  readonly shoulderR: THREE.Group;
  readonly elbowL: THREE.Group;
  readonly elbowR: THREE.Group;
  readonly handL: THREE.Group;
  readonly handR: THREE.Group;
  readonly hipL: THREE.Group;
  readonly hipR: THREE.Group;
  readonly kneeL: THREE.Group;
  readonly kneeR: THREE.Group;
  readonly footL: THREE.Group;
  readonly footR: THREE.Group;
  readonly parts: RigPart[] = [];
  /** 어린이 머리 비율 */
  headScale = 1;
  /** 손에 든 무기 무리 (render/people/weapons) — 자세의 무기 채널로 놓는다 */
  weapon?: THREE.Group;
  weaponDef?: WeaponDef;
  weaponSub: Partial<Record<'tassel' | 'stringT' | 'stringB' | 'arrow', THREE.Group>> = {};
  /** 옷자락 (render/people/flaps) */
  flaps: FlapRig[] = [];

  constructor() {
    const B = BODY;
    this.pelvis = joint('pelvis', this.root, 0, B.PELVIS_H, 0);
    this.torso = joint('torso', this.pelvis);
    this.torsoBody = joint('torsoBody', this.torso);
    this.head = joint('head', this.torso, 0, B.HEAD_Y, 0);
    this.shoulderL = joint('shoulderL', this.torso, B.SHOULDER_W, B.SHOULDER_Y, 0);
    this.shoulderR = joint('shoulderR', this.torso, -B.SHOULDER_W, B.SHOULDER_Y, 0);
    this.elbowL = joint('elbowL', this.shoulderL, 0, -B.UPPER_ARM, 0);
    this.elbowR = joint('elbowR', this.shoulderR, 0, -B.UPPER_ARM, 0);
    this.handL = joint('handL', this.elbowL, 0, -B.FOREARM - 0.03, 0);
    this.handR = joint('handR', this.elbowR, 0, -B.FOREARM - 0.03, 0);
    this.hipL = joint('hipL', this.pelvis, B.HIP_W, -0.02, 0);
    this.hipR = joint('hipR', this.pelvis, -B.HIP_W, -0.02, 0);
    this.kneeL = joint('kneeL', this.hipL, 0, -B.THIGH, 0);
    this.kneeR = joint('kneeR', this.hipR, 0, -B.THIGH, 0);
    this.footL = joint('footL', this.kneeL, 0, -B.SHIN, 0);
    this.footR = joint('footR', this.kneeR, 0, -B.SHIN, 0);
  }

  /** 부위 하나 붙이기 */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, slot: PartSlot,
    o: { lod?: boolean; pos?: [number, number, number]; rot?: [number, number, number] } = {}): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    if (o.pos) m.position.set(...o.pos);
    if (o.rot) m.rotation.set(...o.rot);
    parent.add(m);
    this.parts.push({ mesh: m, slot, lod: !!o.lod });
    return m;
  }

  /** 좌우 대칭 관절 쌍 */
  pairs() {
    return [
      { s: 1, shoulder: this.shoulderL, elbow: this.elbowL, hand: this.handL, hip: this.hipL, knee: this.kneeL, foot: this.footL },
      { s: -1, shoulder: this.shoulderR, elbow: this.elbowR, hand: this.handR, hip: this.hipR, knee: this.kneeR, foot: this.footR },
    ];
  }

  applyPose(p: Pose) {
    const sq = p.squash;
    // 세로로 늘면 가로로 줄어 부피 유지
    this.torsoBody.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    this.pelvis.position.y = BODY.PELVIS_H + p.pelvisY;
    this.pelvis.position.z = p.pelvisZ;
    this.pelvis.rotation.y = p.bodyYaw;
    this.torso.rotation.set(p.torsoPitch, p.torsoYaw, p.torsoRoll, 'YXZ');
    this.head.rotation.set(p.headPitch - p.torsoPitch * 0.5, p.headYaw, p.headRoll, 'YXZ');
    this.head.position.y = BODY.HEAD_Y * (1 + sq * 0.8);
    this.head.scale.setScalar(this.headScale);
    // 어깨: X = 앞뒤(앞이 음수), Z = 벌리기, Y = 비틀기
    this.shoulderL.rotation.set(-p.shoulderL, -p.shoulderTwistL, p.shoulderAbdL, 'ZYX');
    this.shoulderR.rotation.set(-p.shoulderR, p.shoulderTwistR, -p.shoulderAbdR, 'ZYX');
    this.elbowL.rotation.x = -p.elbowL;
    this.elbowR.rotation.x = -p.elbowR;
    this.hipL.rotation.set(-p.hipL, 0, p.hipAbdL, 'ZYX');
    this.hipR.rotation.set(-p.hipR, 0, -p.hipAbdR, 'ZYX');
    this.kneeL.rotation.x = p.kneeL;
    this.kneeR.rotation.x = p.kneeR;
    // 발은 대략 수평
    this.footL.rotation.x = p.hipL - p.kneeL;
    this.footR.rotation.x = p.hipR - p.kneeR;
  }
}
