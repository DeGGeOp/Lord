import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AppearanceDef, BottomKind, HairKind, ShoesKind, TopKind } from '../../data/appearance/types';
import { MALLET } from '../../data/fidget';
import type { ToolKind } from './anim';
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
    /** 쾌자: 소매 없는 긴 겉옷 — 몸판(앞이 트임) + 허리 아래로 무릎 밑까지 퍼지는 자락 (골반에 붙는다) */
    kwaejaBody: lathe(grow(JEOGORI, 0.03, -0.2, 0.49), 14, 0.9, 0.22, Math.PI * 2 - 0.44),
    kwaejaSkirt: lathe([[0.25, 0.02], [0.262, -0.1], [0.28, -0.3], [0.3, -0.5], [0.318, -0.66]], 16, 0.9, 0.2, Math.PI * 2 - 0.4),
    /** 붉은 허리띠: 허리에 두른 띠 + 앞에 늘어진 두 자락 */
    sash: new THREE.TorusGeometry(0.262, 0.035, 6, 22).rotateX(Math.PI / 2).scale(1, 1.4, 0.9),
    sashTails: mergeGeometries([
      new THREE.BoxGeometry(0.06, 0.34, 0.012).translate(-0.035, -0.17, 0).rotateZ(0.05),
      new THREE.BoxGeometry(0.06, 0.28, 0.012).translate(0.035, -0.14, 0.004).rotateZ(-0.07),
    ])!,
    /** 행전: 정강이를 감싼 흰 천 */
    haengjeon: new THREE.CylinderGeometry(0.1, 0.09, 0.22, 10).translate(0, -0.17, 0),
    /** 가슴 문양: 둥근 바탕 + 테 (글자 없이) */
    emblem: mergeGeometries([new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16).rotateX(Math.PI / 2), new THREE.TorusGeometry(0.075, 0.01, 4, 16)])!,
    /** 전립: 둥근 넓은 챙 + 낮은 모자 꼭대기 + 챙 밑 쪽빛 띠 + 꼭대기 붉은 상모 */
    jeollipBrim: new THREE.CylinderGeometry(0.3, 0.31, 0.022, 22),
    jeollipCrown: lathe([[0.135, 0], [0.14, 0.04], [0.13, 0.1], [0.1, 0.14], [0.04, 0.16], [0, 0.162]], 16, 1),
    jeollipBand: new THREE.TorusGeometry(0.14, 0.022, 5, 20).rotateX(Math.PI / 2),
    sangmo: mergeGeometries([
      new THREE.CylinderGeometry(0.014, 0.014, 0.05, 6).translate(0, 0.025, 0),
      new THREE.SphereGeometry(0.06, 9, 7).scale(1, 0.7, 1).translate(0, 0.075, 0),
      ...[0, 1, 2, 3, 4, 5].map((i) => new THREE.ConeGeometry(0.025, 0.13, 4).rotateZ(Math.PI).translate(0, -0.03, 0.05).rotateY((i / 6) * Math.PI * 2).translate(0, 0.06, 0)),
    ])!,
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
    // 곡괭이·도끼: 멀리서도 알아보게 조금 크게
    pickHandle: new THREE.CylinderGeometry(0.022, 0.025, 0.9, 6).translate(0, -0.37, 0),
    pickHead: mergeGeometries([
      new THREE.ConeGeometry(0.04, 0.36, 6).rotateX(Math.PI / 2).translate(0, 0, 0.18),
      new THREE.ConeGeometry(0.04, 0.28, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.14),
      new THREE.CylinderGeometry(0.045, 0.045, 0.09, 8),
    ])!.translate(0, -0.8, 0),
    hoeHandle: new THREE.CylinderGeometry(0.018, 0.02, 1.0, 6).translate(0, -0.43, 0),
    hoeBlade: new THREE.BoxGeometry(0.17, 0.02, 0.2).translate(0, 0, 0.09).rotateX(0.35).translate(0, -0.92, 0),
    // 삽: 긴 자루 + 넓적한 날 (날 끝이 둥글다)
    shovelHandle: new THREE.CylinderGeometry(0.019, 0.022, 1.05, 6).translate(0, -0.42, 0),
    shovelBlade: mergeGeometries([
      new THREE.BoxGeometry(0.21, 0.24, 0.025).translate(0, -0.12, 0),
      new THREE.CylinderGeometry(0.105, 0.105, 0.025, 10, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, -0.24, 0),
      new THREE.CylinderGeometry(0.028, 0.022, 0.1, 6).translate(0, 0.03, 0),
    ])!.rotateX(0.25).translate(0, -0.97, 0),
    axeHandle: new THREE.CylinderGeometry(0.022, 0.026, 0.8, 6).translate(0, -0.33, 0),
    axeHead: new THREE.BoxGeometry(0.04, 0.2, 0.27).translate(0, 0, 0.1).translate(0, -0.66, 0),
    // 활 (각궁): 손 좌표에서 줌통이 손, 두 끝(고자)이 ±Z로 뻗고 사람 쪽(+Y)으로 휜다 + 시위
    bow: bowGeo(),
    bowString: (() => { const R = 0.5, A = 2.0; const tipY = R - R * Math.cos(A / 2) - 0.06; return new THREE.CylinderGeometry(0.005, 0.005, 2 * R * Math.sin(A / 2), 3).rotateX(Math.PI / 2).translate(0, tipY, 0); })(),
    // 화살통: 가죽 통 + 깃 몇 개 (등 오른쪽에 비스듬히)
    quiver: new THREE.CylinderGeometry(0.055, 0.045, 0.5, 8).translate(0, -0.1, 0),
    // 낚싯대 (어깨에 멜 때 — 낚을 때는 render/FishingView가 그린다) · 다래끼 (허리에 차는 작은 바구니)
    rod: new THREE.CylinderGeometry(0.008, 0.016, 2.3, 5).translate(0, 0.8, 0),
    creel: mergeGeometries([new THREE.CylinderGeometry(0.085, 0.065, 0.16, 8), new THREE.TorusGeometry(0.085, 0.012, 4, 10).rotateX(Math.PI / 2).translate(0, 0.08, 0)])!,
    fletch: mergeGeometries([0, 1, 2].map((i) => new THREE.BoxGeometry(0.03, 0.11, 0.008).translate((i - 1) * 0.025, 0.2, (i % 2) * 0.02 - 0.01)))!,
    // 작은 손망치: 짧은 자루 + 동글동글한 나무 머리 (둥근 통을 양끝 둥글게)
    // 크기는 data/fidget MALLET.scale (머리 가운데 = 손에서 0.2 × scale — anim MALLET_REACH와 같게)
    handMalletHandle: new THREE.CylinderGeometry(0.012, 0.014, 0.24, 6).translate(0, -0.09, 0).scale(MALLET.scale, MALLET.scale, MALLET.scale),
    handMalletHead: new THREE.CapsuleGeometry(0.036, 0.07, 3, 8).rotateX(Math.PI / 2).translate(0, -0.2, 0).scale(MALLET.scale, MALLET.scale, MALLET.scale),
    // 책 (펼친 두 쪽 — 왼손에 받쳐 든다) · 붓
    book: new THREE.BoxGeometry(0.2, 0.012, 0.15).translate(0, -0.05, 0.06),
    bookCover: new THREE.BoxGeometry(0.21, 0.006, 0.155).translate(0, -0.058, 0.06),
    brush: new THREE.CylinderGeometry(0.006, 0.008, 0.2, 5).translate(0, -0.06, 0),
    brushTip: new THREE.ConeGeometry(0.01, 0.04, 5).rotateX(Math.PI).translate(0, -0.18, 0),
    // 당파 (세 갈래 창): 손 좌표 +Y로 날 — 자루 3.0m (손 아래 0.8m · 위 2.2m), 날 밑 붉은 술
    dangpaShaft: new THREE.CylinderGeometry(0.019, 0.022, 3.0, 6).translate(0, 0.7, 0),
    dangpaHead: dangpaHeadGeo(),
    // 몽둥이 (도적): 굵고 짧은 나무, 끝이 조금 더 굵다
    club: new THREE.CylinderGeometry(0.05, 0.03, 1.1, 6).translate(0, 0.35, 0),
    dangpaTassel: new THREE.SphereGeometry(0.075, 7, 5).scale(1, 1.5, 1).translate(0, 2.1, 0),
    // 북채
    drumstick: new THREE.CylinderGeometry(0.014, 0.018, 0.38, 5).translate(0, -0.15, 0),
    // 톱: 손잡이 + 얇은 날 / 자귀: 짧은 자루 + 몸 쪽으로 꺾인 날 / 빗자루: 긴 자루 + 싸리 다발
  };
}

/** 당파 날: 가로대 + 가운데 긴 날 + 양옆으로 휘어 올라가는 짧은 날 (손 좌표 y 2.2에서 위로) */
function dangpaHeadGeo() {
  const y = 2.2;
  const side = (k: number) => [
    new THREE.CylinderGeometry(0.012, 0.014, 0.16, 4).rotateZ(k * 1.25).translate(k * 0.07, y + 0.03, 0),
    new THREE.ConeGeometry(0.018, 0.2, 4).translate(k * 0.135, y + 0.14, 0),
  ];
  return mergeGeometries([
    new THREE.BoxGeometry(0.06, 0.05, 0.05).translate(0, y, 0),
    new THREE.ConeGeometry(0.024, 0.38, 5).translate(0, y + 0.21, 0),
    ...side(-1), ...side(1),
  ])!;
}

/** 활대: 원호를 줌통이 원점에 오게 옮기고, 끝이 +Y(사람 쪽)로 휘게 돌린다 */
function bowGeo() {
  const R = 0.5, A = 2.0;
  const g = new THREE.TorusGeometry(R, 0.014, 4, 14, A).rotateZ(-A / 2).translate(-R, 0, 0);
  // 고자(끝) 쪽으로 가늘게
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const k = 1 - Math.min(1, Math.abs(y) / (R * Math.sin(A / 2))) * 0.5;
    p.setX(i, x * (0.5 + 0.5 * k) + (1 - (0.5 + 0.5 * k)) * x);
  }
  return g.rotateX(Math.PI / 2).rotateZ(-Math.PI / 2).translate(0, -0.06, 0);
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
  if (kind === 'jeollip') {
    // 전립: 정수리 머리카락 위에 얹는다 (챙은 이마 위, 뒤로 조금 젖혀)
    r.add(g.hairCap, smooth, r.head, 'hair', { rot: [-0.3, 0, 0] });
    const o = { pos: [0, H * 0.62, -0.01] as [number, number, number], rot: [-0.1, 0, 0] as [number, number, number] };
    r.add(g.jeollipBrim, smooth, r.head, 'hat', o);
    r.add(g.jeollipCrown, smooth, r.head, 'hat', o);
    r.add(g.jeollipBand, cloth, r.head, 'band', { pos: [0, H * 0.62 - 0.012, -0.01], rot: [-0.1, 0, 0] });
    r.add(g.sangmo, cloth, r.head, 'ribbon', { pos: [0, H * 0.62 + 0.16, -0.027], rot: [-0.1, 0, 0] });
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
  if (look.outer === 'kwaeja') {
    r.add(g.kwaejaBody, cloth, r.torsoBody, 'outer');
    r.add(g.kwaejaSkirt, cloth, r.pelvis, 'outer');
  }
  addBottom(r, look.bottom, cloth);
  addShoes(r, look.shoes, cloth, smooth);
  addHair(r, look.hair, cloth, smooth);
  for (const e of look.extras ?? []) {
    if (e === 'collar') {
      // 왼쪽 여밈: 목 오른쪽에서 가슴 왼쪽 아래로
      const y = 0.37;
      r.add(g.collar, cloth, r.torsoBody, 'band', { pos: [0.035, y, frontZ(y) + 0.008], rot: [-0.32, 0, 0.62], lod: true });
    } else if (e === 'sash') {
      r.add(g.sash, cloth, r.torsoBody, 'sash', { pos: [0, -0.02, 0] });
      r.add(g.sashTails, cloth, r.torsoBody, 'sash', { pos: [0.06, -0.05, frontZ(-0.05) + 0.05], rot: [-0.05, 0, 0], lod: true });
    } else if (e === 'haengjeon') {
      for (const p of r.pairs()) r.add(g.haengjeon, cloth, p.knee, 'wrap');
    } else if (e === 'emblem') {
      const y = 0.25;
      r.add(g.emblem, smooth, r.torsoBody, 'emblem', { pos: [0, y, frontZ(y) + 0.045], rot: [-0.15, 0, 0], lod: true });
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
  if (tool === 'handMallet' || tool === 'handMalletBelt') {
    // 같은 모양을 손 또는 허리춤(오른쪽 허리띠, 머리가 위로)에 — 렌더러는 모양·재질로 묶으므로 한 InstancedMesh
    const belt = tool === 'handMalletBelt';
    const parent = belt ? r.pelvis : r.handR;
    const o = belt ? { pos: [-0.2, -0.2, 0.17] as [number, number, number], rot: [0.25, 0, Math.PI + 0.3] as [number, number, number] } : {};
    r.add(g.handMalletHandle, smooth, parent, 'wood', o);
    r.add(g.handMalletHead, smooth, parent, 'woodDark', o);
    return;
  }
  if (tool === 'shovelBack') {
    // 삽은 등에 비스듬히 멘다 (날이 어깨 위로)
    const o = { pos: [-0.18, -0.35, -0.16] as [number, number, number], rot: [0.15, 0.2, Math.PI * 0.12] as [number, number, number] };
    r.add(g.shovelHandle, smooth, r.pelvis, 'wood', o);
    r.add(g.shovelBlade, smooth, r.pelvis, 'iron', o);
    return;
  }
  if (tool === 'rod' || tool === 'creel') {
    // 다래끼는 늘 오른쪽 허리에. 낚싯대는 오른 어깨에 멘다 (낚을 때는 손에 — FishingView)
    r.add(g.creel, smooth, r.pelvis, 'strawLoad', { pos: [-0.21, -0.06, 0.04], rot: [0, 0, 0.12] });
    if (tool === 'rod') r.add(g.rod, smooth, r.torsoBody, 'wood', { pos: [-0.17, 0.3, 0.02], rot: [-0.95, 0, 0.12] });
    return;
  }
  if (tool === 'bow' || tool === 'bowBack') {
    // 화살통은 늘 등 오른쪽에. 활은 왼손에 들거나 등에 비스듬히 멘다
    const q = { pos: [-0.13, 0.32, -0.17] as [number, number, number], rot: [-0.25, 0, 0.35] as [number, number, number] };
    r.add(g.quiver, smooth, r.torsoBody, 'hide', q);
    r.add(g.fletch, smooth, r.torsoBody, 'feather', { ...q, lod: true });
    if (tool === 'bow') {
      r.add(g.bow, smooth, r.handL, 'woodDark');
      r.add(g.bowString, smooth, r.handL, 'string', { lod: true });
    } else {
      const o = { pos: [0.02, 0.26, -0.2] as [number, number, number], rot: [Math.PI / 2, 0.75, Math.PI / 2] as [number, number, number] };
      r.add(g.bow, smooth, r.torsoBody, 'woodDark', o);
      r.add(g.bowString, smooth, r.torsoBody, 'string', { ...o, lod: true });
    }
    return;
  }
  if (tool === 'book') {
    r.add(g.book, smooth, r.handL, 'paper');
    r.add(g.bookCover, smooth, r.handL, 'ink');
    return;
  }
  if (tool === 'brush') {
    r.add(g.brush, smooth, r.handR, 'woodDark');
    r.add(g.brushTip, smooth, r.handR, 'ink');
    return;
  }
  if (tool === 'drumsticks') {
    r.add(g.drumstick, smooth, r.handR, 'lacquer');
    r.add(g.drumstick, smooth, r.handL, 'lacquer');
    return;
  }
  if (tool === 'dangpa' || tool === 'dangpaThrust' || tool === 'dangpaShoulder') {
    // 세워 들기: 오른손에 날이 위로 / 찌르기: 날이 팔 방향(앞)으로 / 메기: 오른 어깨에 비스듬히 (날이 뒤 위로)
    const parent = tool === 'dangpaShoulder' ? r.torsoBody : r.handR;
    const o = tool === 'dangpaShoulder' ? { pos: [-0.2, 0.32, 0.05] as [number, number, number], rot: [-0.62, 0, 0.1] as [number, number, number] }
      : tool === 'dangpaThrust' ? { rot: [Math.PI, 0, 0] as [number, number, number] } : {};
    r.add(g.dangpaShaft, smooth, parent, 'lacquer', o);
    r.add(g.dangpaHead, smooth, parent, 'iron', o);
    r.add(g.dangpaTassel, smooth, parent, 'tassel', { ...o, lod: true });
    return;
  }
  if (tool === 'club' || tool === 'clubThrust' || tool === 'clubShoulder') {
    // 몽둥이: 세워 들기 / 앞으로 휘두르기 / 어깨에 메기 (당파와 같은 자리)
    const parent = tool === 'clubShoulder' ? r.torsoBody : r.handR;
    const o = tool === 'clubShoulder' ? { pos: [-0.2, 0.3, 0.05] as [number, number, number], rot: [-0.9, 0, 0.1] as [number, number, number] }
      : tool === 'clubThrust' ? { rot: [Math.PI, 0, 0] as [number, number, number] } : {};
    r.add(g.club, smooth, parent, 'wood', o);
    return;
  }
  if (tool === 'axeBack' || tool === 'pickBack') {
    // 허리 뒤 오른쪽에 비스듬히 꽂아 멘다 (지게를 져도 보인다) — 손에 든 것과 같은 모양·재질 (한 InstancedMesh)
    const axe = tool === 'axeBack';
    const o = { pos: [-0.22, -0.5, -0.13] as [number, number, number], rot: [-0.3, axe ? 0.4 : 1.3, Math.PI + 0.35] as [number, number, number] };
    r.add(axe ? g.axeHandle : g.pickHandle, smooth, r.pelvis, 'wood', o);
    r.add(axe ? g.axeHead : g.pickHead, smooth, r.pelvis, 'iron', o);
    return;
  }
  const handle = { mallet: g.malletHandle, pick: g.pickHandle, hoe: g.hoeHandle, axe: g.axeHandle, shovel: g.shovelHandle }[tool];
  const head = { mallet: g.malletHead, pick: g.pickHead, hoe: g.hoeBlade, axe: g.axeHead, shovel: g.shovelBlade }[tool];
  r.add(handle, smooth, r.handR, 'wood');
  r.add(head, smooth, r.handR, tool === 'mallet' ? 'woodDark' : 'iron');
}
