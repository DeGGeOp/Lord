import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AppearanceDef, BottomKind, HairKind, ShoesKind, TopKind } from '../../data/appearance/types';
import type { ResourceId } from '../../data/resources';
import type { CarryStyle, ToolKind } from './anim';
import { peopleMaterials } from './fabric';
import { BODY as B, lathe, limb, type Rig } from './Rig';

/**
 * 옷·머리·연장·짐 생성기. 외형 데이터(AppearanceDef)의 조각 이름 → 골격에 부위를 붙이는 함수.
 * 지오메트리는 모두 한 번만 만들어 모든 사람이 공유한다 (InstancedMesh 묶음 단위).
 * 옷은 맨몸 부위를 대신해 그린다 (저고리가 곧 몸통, 소매가 곧 팔) → 삼각형이 늘지 않는다.
 */

/** 몸통 단면 [반지름, 높이] (골반 기준) — 아래가 넓은 서양배 */
const TORSO: [number, number][] = [
  [0.0, -0.13], [0.1, -0.125], [0.165, -0.095], [0.205, -0.04], [0.222, 0.04], [0.218, 0.13],
  [0.2, 0.23], [0.178, 0.32], [0.155, 0.4], [0.115, 0.47], [0.05, 0.505], [0.0, 0.51],
];
/** 저고리 단면: 몸통보다 조금 크고 엉덩이까지 */
const JEOGORI: [number, number][] = [
  [0.0, -0.2], [0.19, -0.2], [0.236, -0.15], [0.243, -0.04], [0.246, 0.04], [0.241, 0.13],
  [0.222, 0.23], [0.2, 0.32], [0.176, 0.4], [0.132, 0.47], [0.06, 0.51], [0.0, 0.52],
];

function profileR(prof: [number, number][], y: number) {
  for (let i = 1; i < prof.length; i++) {
    const [r0, y0] = prof[i - 1], [r1, y1] = prof[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || 1);
  }
  return prof[prof.length - 1][0];
}
const grow = (prof: [number, number][], d: number, from = -9, to = 9) =>
  prof.filter(([, y]) => y >= from && y <= to).map(([r, y]) => [r > 0 ? r + d : 0, y] as [number, number]);

/** 앞여밈 높이 y에서의 저고리 앞면 z */
const frontZ = (y: number) => profileR(JEOGORI, y) * 0.88;

let cache: ReturnType<typeof build> | null = null;
const G = () => (cache ??= build());

function build() {
  const ARM = B.ARM_R, LEG = B.LEG_R;
  const foot = new THREE.SphereGeometry(0.1, 10, 6).scale(0.9, 0.62, 1.35).translate(0, -0.05, 0.045);
  return {
    head: new THREE.SphereGeometry(B.HEAD_R, 18, 12),
    hand: new THREE.SphereGeometry(B.HAND_R, 9, 7).scale(0.95, 1.05, 1),
    // ── 웃옷 ──
    torso: lathe(TORSO, 14, 0.86),
    jeogori: lathe(JEOGORI, 16),
    jeogoriShort: lathe([[0, 0.08], [0.205, 0.08], [0.236, 0.13], ...JEOGORI.slice(6)], 16),
    tabard: lathe([[0.26, -0.215], [0.25, -0.12], [0.241, -0.03], [0.243, 0.06], [0.237, 0.15], [0.219, 0.25], [0.197, 0.33], [0.166, 0.41], [0.124, 0.468], [0.075, 0.5], [0, 0.514]], 16),
    /** 배자: 저고리 위 소매 없는 조끼, 앞이 트였다 */
    baeja: lathe(grow(JEOGORI, 0.022, -0.17, 0.48), 14, 0.88, 0.34, Math.PI * 2 - 0.68),
    /** 저고리 소매: 어깨 · 위팔 · 넓어지는 배래 */
    sleeveCap: new THREE.SphereGeometry(ARM * 1.55, 10, 7),
    sleeveUpper: limb(ARM * 1.5, ARM * 1.55, B.UPPER_ARM, 10),
    sleeveFore: lathe([[ARM * 2.05, -B.FOREARM - 0.02], [ARM * 2.1, -B.FOREARM + 0.02], [ARM * 1.85, -B.FOREARM * 0.55], [ARM * 1.6, -0.03], [ARM * 1.3, 0.04], [0, ARM * 1.4]], 10, 1),
    /** 맨팔 (병사 비교용) */
    armCap: new THREE.SphereGeometry(ARM * 1.12, 10, 8),
    armUpper: limb(ARM, ARM * 0.95, B.UPPER_ARM),
    armFore: limb(ARM * 0.93, ARM * 1.02, B.FOREARM),
    /** 깃: 목에서 비스듬히 내려오는 흰 동정 띠 */
    collar: new THREE.BoxGeometry(0.04, 0.24, 0.014),
    /** 옷고름: 매듭 + 늘어진 두 가닥 */
    goreum: mergeGeometries([
      new THREE.SphereGeometry(0.03, 8, 6).scale(1.3, 1, 0.6),
      new THREE.BoxGeometry(0.03, 0.2, 0.01).translate(-0.012, -0.1, 0).rotateZ(0.08),
      new THREE.BoxGeometry(0.03, 0.16, 0.01).translate(0.018, -0.08, 0.002).rotateZ(-0.12),
    ])!,
    // ── 아래옷 ──
    /** 바지 엉덩이 (골반) */
    bajiSeat: lathe([[0, -0.25], [0.15, -0.25], [0.226, -0.18], [0.25, -0.06], [0.245, 0.06], [0, 0.06]], 14),
    bajiThigh: limb(LEG * 1.75, LEG * 1.65, B.THIGH, 10),
    /** 바지 정강이: 부풀었다가 발목(대님)에서 조인다 */
    bajiShin: lathe([[0, -0.3], [0.075, -0.3], [0.086, -0.265], [0.132, -0.21], [0.156, -0.13], [0.152, -0.05], [0.142, 0.02], [0.1, 0.07], [0, 0.08]], 10, 1),
    daenim: new THREE.TorusGeometry(0.086, 0.017, 5, 14).rotateX(Math.PI / 2).translate(0, -0.262, 0),
    /** 치마 속 다리 */
    legThigh: limb(LEG * 1.05, LEG * 0.95, B.THIGH),
    legShin: limb(LEG * 0.92, LEG * 0.85, B.SHIN),
    /** 긴 치마: 가슴 바로 아래부터 발목까지 종처럼 퍼진다 (골반 기준) */
    chima: lathe(chimaProfile(-B.PELVIS_H + 0.06), 18, 0.92),
    chimaShort: lathe(chimaProfile(-B.PELVIS_H * 0.62), 16, 0.92),
    /** 치마 말기: 가슴~허리 (몸통에 붙어 함께 숙인다) */
    chimaBand: lathe([[0, 0.3], [0.17, 0.3], [0.196, 0.25], [0.2, 0.13], [0.222, 0.055], [0.232, -0.02], [0, -0.02]], 16, 0.88),
    trouser: limb(LEG * 1.1, LEG * 1.0, B.THIGH),
    trouserShin: limb(LEG * 0.98, LEG * 0.95, B.SHIN),
    // ── 신 ──
    jipsin: foot.clone().scale(1, 0.85, 1),
    /** 짚신 코 둘레 새끼 (멀리서 생략) */
    jipsinRim: new THREE.TorusGeometry(0.07, 0.012, 4, 12).scale(1, 1, 1.6).rotateX(Math.PI / 2).translate(0, -0.06, 0.06),
    boot: foot,
    bootTop: new THREE.CylinderGeometry(LEG * 1.2, LEG * 1.12, 0.09, 10).translate(0, 0.02, 0),
    // ── 머리 ──
    /** 정수리를 덮는 머리카락 (뒤로 조금 더) */
    hairCap: new THREE.SphereGeometry(B.HEAD_R * 1.035, 18, 7, 0, Math.PI * 2, 0, Math.PI * 0.44),
    hairBack: new THREE.SphereGeometry(B.HEAD_R * 1.03, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
    sangtu: mergeGeometries([
      new THREE.SphereGeometry(0.072, 12, 9).scale(1, 1.1, 1).translate(0, 0.05, 0),
      new THREE.CylinderGeometry(0.05, 0.06, 0.05, 10),
    ])!,
    headband: new THREE.TorusGeometry(B.HEAD_R * 1.04, 0.028, 6, 26).rotateX(Math.PI / 2),
    /** 머리띠 뒤 매듭 자락 */
    bandTails: mergeGeometries([
      new THREE.BoxGeometry(0.035, 0.16, 0.01).translate(0.02, -0.08, 0).rotateZ(0.15),
      new THREE.BoxGeometry(0.035, 0.13, 0.01).translate(-0.02, -0.065, 0).rotateZ(-0.2),
      new THREE.SphereGeometry(0.03, 6, 5),
    ])!,
    jjok: new THREE.SphereGeometry(0.09, 14, 10).scale(1.15, 0.85, 0.9),
    binyeo: new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6).rotateZ(Math.PI / 2),
    braid: mergeGeometries([0, 1, 2, 3, 4].map((i) => new THREE.SphereGeometry(0.058 - i * 0.006, 8, 6).scale(1, 1.25, 1).translate(0, -i * 0.085, 0)))!,
    daenggi: mergeGeometries([
      new THREE.BoxGeometry(0.08, 0.035, 0.02),
      new THREE.BoxGeometry(0.05, 0.13, 0.008).translate(0, -0.075, 0),
    ])!,
    partLine: new THREE.BoxGeometry(0.014, 0.01, 0.17).translate(0, 0, 0.05),
    helm: mergeGeometries([
      new THREE.SphereGeometry(B.HEAD_R * 1.08, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.TorusGeometry(B.HEAD_R * 1.09, 0.02, 4, 18).rotateX(Math.PI / 2),
    ])!,
    // ── 연장 (손 좌표: 손에서 팔 방향(−Y)으로 자루가 뻗는다) ──
    malletHandle: new THREE.CylinderGeometry(0.018, 0.02, 0.62, 6).translate(0, -0.25, 0),
    malletHead: new THREE.CylinderGeometry(0.075, 0.075, 0.25, 10).rotateX(Math.PI / 2).translate(0, -0.56, 0),
    pickHandle: new THREE.CylinderGeometry(0.018, 0.02, 0.82, 6).translate(0, -0.34, 0),
    pickHead: mergeGeometries([
      new THREE.ConeGeometry(0.03, 0.28, 6).rotateX(Math.PI / 2).translate(0, 0, 0.14),
      new THREE.ConeGeometry(0.03, 0.22, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.11),
      new THREE.CylinderGeometry(0.036, 0.036, 0.07, 8),
    ])!.translate(0, -0.74, 0),
    hoeHandle: new THREE.CylinderGeometry(0.018, 0.02, 1.0, 6).translate(0, -0.43, 0),
    hoeBlade: new THREE.BoxGeometry(0.17, 0.02, 0.2).translate(0, 0, 0.09).rotateX(0.35).translate(0, -0.92, 0),
    axeHandle: new THREE.CylinderGeometry(0.018, 0.022, 0.66, 6).translate(0, -0.27, 0),
    axeHead: new THREE.BoxGeometry(0.03, 0.15, 0.2).translate(0, 0, 0.07).translate(0, -0.56, 0),
    // ── 지게 (몸통 등 뒤) ──
    jige: jigeGeometry(),
    // ── 짐 ──
    loadStone: mergeGeometries([
      new THREE.DodecahedronGeometry(0.13, 0).scale(1.2, 0.8, 1).translate(0.05, 0, 0),
      new THREE.DodecahedronGeometry(0.1, 0).translate(-0.1, 0.02, 0.03),
      new THREE.DodecahedronGeometry(0.09, 0).translate(0.0, 0.13, -0.02),
    ])!,
    loadLogs: mergeGeometries([[-0.07, 0], [0.07, 0], [0, 0.11]].map(([x, y]) => new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8).rotateZ(Math.PI / 2).translate(0, y, x)))!,
    loadStraw: new THREE.CylinderGeometry(0.13, 0.15, 0.55, 10).rotateZ(Math.PI / 2),
    loadClay: new THREE.SphereGeometry(0.15, 10, 8).scale(1.1, 0.75, 1),
    /** 머리에 이는 광주리 + 똬리 */
    basket: lathe([[0, 0.0], [0.15, 0.0], [0.2, 0.1], [0.19, 0.11], [0.14, 0.012], [0, 0.012]], 14, 1),
    ttwari: new THREE.TorusGeometry(0.09, 0.03, 5, 12).rotateX(Math.PI / 2),
  };
}

/** 치마폭 (허리 아래, 골반에 붙는다). 위의 말기(chimaBand)와 이어져 가슴부터 종 모양으로 퍼진다 */
function chimaProfile(bottom: number): [number, number][] {
  const top = 0.33, waist = 0.08;
  const span = top - bottom;
  const pts: [number, number][] = [[0.0, waist], [0.222, waist]];
  const n = 6;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const y = top - 0.05 - (span - 0.05) * t;
    if (y < waist) pts.push([0.214 + 0.15 * Math.pow(t, 0.8), y]);
  }
  return pts;
}

function jigeGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const pole = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    parts.push(g);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const z = -0.22;
  for (const s of [-1, 1]) {
    pole(V(s * 0.2, -0.42, z - 0.06), V(s * 0.11, 0.72, z - 0.02), 0.024);
    // 가지 (짐을 얹는 뿔)
    pole(V(s * 0.17, -0.05, z - 0.04), V(s * 0.18, 0.1, z - 0.4), 0.022);
    // 멜빵
    pole(V(s * 0.12, 0.45, z + 0.02), V(s * 0.12, -0.05, z + 0.03), 0.012);
  }
  for (const y of [-0.22, 0.15, 0.48]) pole(V(-0.18, y, z - 0.04), V(0.18, y, z - 0.04), 0.018);
  return mergeGeometries(parts)!;
}

// ─────────────────────────────────────────────

type Mat = THREE.Material;

function addTop(r: Rig, kind: TopKind, cloth: Mat, smooth: Mat) {
  const g = G();
  if (kind === 'tabard') {
    r.add(g.tabard, cloth, r.torsoBody, 'top');
    for (const p of r.pairs()) {
      r.add(g.armCap, smooth, p.shoulder, 'skin');
      r.add(g.armUpper, smooth, p.shoulder, 'skin');
      r.add(g.armFore, smooth, p.elbow, 'skin');
    }
    return;
  }
  r.add(kind === 'jeogori' ? g.jeogori : g.jeogoriShort, cloth, r.torsoBody, 'top');
  for (const p of r.pairs()) {
    r.add(g.sleeveCap, cloth, p.shoulder, 'top');
    r.add(g.sleeveUpper, cloth, p.shoulder, 'top');
    r.add(g.sleeveFore, cloth, p.elbow, 'top');
  }
}

function addBottom(r: Rig, kind: BottomKind, cloth: Mat) {
  const g = G();
  if (kind === 'baji') {
    r.add(g.bajiSeat, cloth, r.pelvis, 'bottom');
    for (const p of r.pairs()) {
      r.add(g.bajiThigh, cloth, p.hip, 'bottom');
      r.add(g.bajiShin, cloth, p.knee, 'bottom');
      r.add(g.daenim, cloth, p.knee, 'band', { lod: true });
    }
  } else if (kind === 'trousers') {
    for (const p of r.pairs()) {
      r.add(g.trouser, cloth, p.hip, 'bottom');
      r.add(g.trouserShin, cloth, p.knee, 'bottom');
    }
  } else {
    // 치마 속 다리는 흰 속바지
    for (const p of r.pairs()) {
      r.add(g.legThigh, cloth, p.hip, 'band');
      r.add(g.legShin, cloth, p.knee, 'band');
    }
    r.add(kind === 'chima' ? g.chima : g.chimaShort, cloth, r.pelvis, 'bottom');
    r.add(g.chimaBand, cloth, r.torsoBody, 'bottom');
  }
}

function addShoes(r: Rig, kind: ShoesKind, cloth: Mat, smooth: Mat) {
  const g = G();
  for (const p of r.pairs()) {
    if (kind === 'jipsin') {
      r.add(g.jipsin, cloth, p.foot, 'shoes');
      r.add(g.jipsinRim, cloth, p.foot, 'shoes', { lod: true });
    } else {
      r.add(g.boot, smooth, p.foot, 'shoes');
      r.add(g.bootTop, smooth, p.knee, 'shoes', { pos: [0, -B.SHIN * 0.45, 0] });
    }
  }
}

function addHair(r: Rig, kind: HairKind, cloth: Mat, smooth: Mat) {
  const g = G(), H = B.HEAD_R;
  if (kind === 'helmet') {
    r.add(g.helm, smooth, r.head, 'metal', { pos: [0, H * 0.05, -0.005], rot: [-0.12, 0, 0] });
    return;
  }
  // 머리카락: 상투는 정수리만, 쪽머리·댕기머리는 뒤통수까지 덮는다
  const back = kind !== 'sangtu';
  r.add(back ? g.hairBack : g.hairCap, smooth, r.head, 'hair', { rot: [back ? -0.62 : -0.3, 0, 0] });
  if (kind === 'sangtu') {
    r.add(g.sangtu, smooth, r.head, 'hair', { pos: [0, H * 1.0, -0.04], rot: [-0.15, 0, 0] });
    r.add(g.headband, cloth, r.head, 'band', { pos: [0, H * 0.3, -0.01], rot: [-0.22, 0, 0] });
    r.add(g.bandTails, cloth, r.head, 'band', { pos: [0, H * 0.22, -H * 1.02], rot: [0.25, 0, 0], lod: true });
  } else if (kind === 'jjok') {
    r.add(g.jjok, smooth, r.head, 'hair', { pos: [0, -H * 0.3, -H * 0.95] });
    r.add(g.binyeo, smooth, r.head, 'pin', { pos: [0, -H * 0.28, -H * 1.0] });
  } else {
    // 댕기머리: 뒤로 땋아 내린 한 갈래 + 끝에 댕기
    r.add(g.braid, smooth, r.head, 'hair', { pos: [0, -H * 0.42, -H * 0.86], rot: [0.12, 0, 0] });
    r.add(g.daenggi, cloth, r.head, 'ribbon', { pos: [0, -H * 0.42 - 0.4, -H * 0.86 - 0.05], rot: [0.12, 0, 0] });
    if (kind === 'braidPart') r.add(g.partLine, smooth, r.head, 'skin', { pos: [0, H * 1.03, 0], lod: true });
  }
}

/** 외형 데이터대로 골격에 옷·머리를 입힌다 */
export function dress(r: Rig, look: AppearanceDef) {
  const { cloth, smooth } = peopleMaterials();
  const g = G();
  r.add(g.head, smooth, r.head, 'skin');
  for (const p of r.pairs()) r.add(g.hand, smooth, p.hand, 'skin');
  addTop(r, look.top, cloth, smooth);
  if (look.outer === 'baeja') r.add(g.baeja, cloth, r.torsoBody, 'outer');
  addBottom(r, look.bottom, cloth);
  addShoes(r, look.shoes, cloth, smooth);
  addHair(r, look.hair, cloth, smooth);
  for (const e of look.extras ?? []) {
    if (e === 'collar') {
      // 왼쪽 여밈: 목 오른쪽에서 가슴 왼쪽 아래로
      const y = 0.37;
      r.add(g.collar, cloth, r.torsoBody, 'band', { pos: [0.035, y, frontZ(y) + 0.008], rot: [-0.32, 0, 0.62], lod: true });
    } else if (e === 'goreum') {
      const y = 0.26;
      r.add(g.goreum, cloth, r.torsoBody, 'ribbon', { pos: [0.07, y, frontZ(y) + 0.02], rot: [-0.12, 0, 0], lod: true });
    }
  }
  r.headScale = look.headScale ?? 1;
}

/** 손에 드는 연장 */
export function addTool(r: Rig, tool: ToolKind) {
  const { smooth } = peopleMaterials();
  const g = G();
  const handle = { mallet: g.malletHandle, pick: g.pickHandle, hoe: g.hoeHandle, axe: g.axeHandle }[tool];
  const head = { mallet: g.malletHead, pick: g.pickHead, hoe: g.hoeBlade, axe: g.axeHead }[tool];
  r.add(handle, smooth, r.handR, 'wood');
  r.add(head, smooth, r.handR, tool === 'mallet' ? 'woodDark' : 'iron');
}

/** 등에 진 지게 */
export function addJige(r: Rig) {
  r.add(G().jige, peopleMaterials().smooth, r.torso, 'wood');
}

const LOAD_SLOT = { stone: 'stone', wood: 'log', straw: 'strawLoad', clay: 'clay' } as const;
export type LoadKind = keyof typeof LOAD_SLOT;
export const loadKindOf = (res: ResourceId): LoadKind => (res in LOAD_SLOT ? (res as LoadKind) : 'stone');

/** 짐: 지게 위 / 머리 위 광주리 / 앞으로 안기 */
export function addLoad(r: Rig, load: LoadKind, style: CarryStyle) {
  const { smooth } = peopleMaterials();
  const g = G();
  const geo = { stone: g.loadStone, wood: g.loadLogs, straw: g.loadStraw, clay: g.loadClay }[load];
  const slot = LOAD_SLOT[load];
  if (style === 'jige') {
    r.add(geo, smooth, r.torso, slot, { pos: [0, 0.2, -0.5] });
  } else if (style === 'head') {
    const top = B.HEAD_R * 0.98;
    r.add(g.ttwari, smooth, r.head, 'rope', { pos: [0, top, 0] });
    r.add(g.basket, smooth, r.head, 'strawLoad', { pos: [0, top + 0.02, 0] });
    r.add(geo, smooth, r.head, slot, { pos: [0, top + 0.1, 0], rot: [0, 0.4, 0] });
  } else {
    r.add(geo, smooth, r.torso, slot, { pos: [0, 0.22, 0.34] });
  }
}
