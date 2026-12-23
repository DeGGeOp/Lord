import { ORES } from '../../data/ores';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PieceKind, V3 } from '../../data/carry/types';
import { lathe } from './Rig';

/**
 * 지게·그릇·짐 조각 지오메트리 (모든 사람이 공유, 조각마다 InstancedMesh 하나).
 * 지게 좌표: 원점 = 새장 사이 가지 윗면, +Z 등 쪽, −Z 짐 쪽.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 두 점을 잇는 원기둥 */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6) {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
}

/** 새장(A자 기둥)의 높이 y에서 반폭 */
export const JIGE = {
  bottom: -0.42, top: 0.8,
  halfW: (y: number) => 0.21 + ((0.12 - 0.21) * (y + 0.42)) / 1.22,
  /** 몸통 관절 기준 지게 원점 */
  mount: V(0, -0.12, -0.27),
  /** 흔들림 회전 중심 (멜빵 거는 곳) */
  pivot: V(0, 0.62, 0),
};

function jigeFrame() {
  const parts: THREE.BufferGeometry[] = [];
  // 새장: 위는 좁고 아래는 벌어진 기둥 둘
  for (const s of [-1, 1]) parts.push(rod(V(s * JIGE.halfW(JIGE.bottom), JIGE.bottom, 0), V(s * JIGE.halfW(JIGE.top), JIGE.top, 0.01), 0.027, 7));
  // 세장: 가로대 넷
  for (const y of [-0.24, 0.12, 0.42, 0.7]) {
    const w = JIGE.halfW(y) + 0.02;
    parts.push(rod(V(-w, y, -0.01), V(w, y, -0.01), 0.019));
  }
  // 가지: 기둥 아래쪽에서 뒤로 비스듬히, 끝이 살짝 들린다
  for (const s of [-1, 1]) {
    const x = JIGE.halfW(-0.14);
    parts.push(rod(V(s * x, -0.14, -0.01), V(s * (x - 0.01), -0.02, -0.44), 0.024));
    parts.push(rod(V(s * (x - 0.01), -0.02, -0.44), V(s * (x - 0.01), 0.05, -0.49), 0.02));
  }
  return mergeGeometries(parts)!;
}

/** 등태: 등에 닿는 짚 방석 */
function deungtae() {
  return new THREE.SphereGeometry(1, 10, 7).scale(0.16, 0.2, 0.045).translate(0, 0.24, 0.055);
}

/** 밀삐: 어깨에 거는 새끼줄 멜빵 둘 (등 위 세장 → 어깨 너머 → 가슴 앞 → 겨드랑이 → 새장 아래) */
function milppi() {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const pts = [V(0.11, 0.7, 0.0), V(0.15, 0.68, 0.17), V(0.17, 0.63, 0.3), V(0.19, 0.45, 0.45), V(0.24, 0.24, 0.38), V(0.25, 0.1, 0.18), V(0.2, -0.12, 0.01)]
      .map((p) => V(p.x * s, p.y, p.z));
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.014, 4, false));
  }
  return mergeGeometries(parts)!;
}

/** 지겟작대기: 원점 = 아래 끝, +Y로 1m, 위끝 가지 */
function stick() {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.017, 0.02, 1, 6).translate(0, 0.5, 0),
    rod(V(0, 0.96, 0), V(0.05, 1.07, 0), 0.014, 5),
    rod(V(0, 0.96, 0), V(-0.05, 1.06, 0), 0.014, 5),
  ])!;
}

/** 바지게: 싸리 바구니, 등 쪽은 높고 앞(짐 쪽)은 낮은 조개 모양. 원점 = 바닥 가운데 */
function bajige() {
  const g = lathe([[0, 0], [0.17, 0.0], [0.24, 0.05], [0.27, 0.13], [0.28, 0.2]], 16, 0.8);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), y = p.getY(i);
    p.setY(i, y * Math.max(0.5, 1 + z * 4.2));
  }
  g.computeVertexNormals();
  return g;
}

/** 함지: 넓고 얕은 나무 그릇 (두께 있음). 원점 = 바닥 */
const hamji = () => lathe([[0, 0], [0.15, 0], [0.22, 0.04], [0.25, 0.1], [0.235, 0.105], [0.205, 0.055], [0.14, 0.014], [0, 0.014]], 18, 1);
/** 삼태기: 싸리로 엮은 키 모양 — 한쪽(앞, +x)이 트이고 뒤가 높다. 원점 = 바닥 */
function samtaegi() {
  const g = lathe([[0, 0], [0.16, 0], [0.22, 0.06], [0.24, 0.14]], 14, 1).scale(1, 1, 0.85);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    // 앞쪽으로 갈수록 테두리가 낮아진다 (흙을 쏟는 입)
    p.setY(i, y * Math.min(1.2, Math.max(0.12, 0.7 - x * 3.2)));
  }
  g.computeVertexNormals();
  return g;
}
/** 광주리: 깊은 바구니 */
const gwangju = () => lathe([[0, 0], [0.13, 0], [0.2, 0.07], [0.23, 0.16]], 16, 1);
/** 똬리: 짚 고리 */
const ttwari = () => new THREE.TorusGeometry(0.085, 0.028, 5, 12).rotateX(Math.PI / 2).translate(0, 0.02, 0);

/** 볏단: 아래 묶고 위는 벌어진 다발 (원점 = 밑동) */
const sheaf = () => lathe([[0, 0], [0.075, 0], [0.068, 0.14], [0.056, 0.22], [0.07, 0.36], [0.095, 0.52], [0.1, 0.6], [0.05, 0.63], [0, 0.63]], 9, 1);

/** 기와 묶음: 세운 암키와 8장을 겹쳐 x로 늘어놓는다 (원점 = 밑면 가운데) */
function tileRow() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    // 세로로 선 반원통 (볼록한 쪽이 +x) → x로 겹친다
    parts.push(new THREE.CylinderGeometry(0.1, 0.1, 0.27, 7, 1, true, 0, Math.PI).translate((i - 3.5) * 0.045 - 0.05, 0.135, 0));
  }
  return mergeGeometries(parts)!;
}

/** 조각별 지오메트리 */
let cache: Record<string, THREE.BufferGeometry> | null = null;
export function P() {
  if (cache) return cache;
  cache = {
    jigeFrame: jigeFrame(), deungtae: deungtae(), milppi: milppi(), stick: stick(),
    bajige: bajige(), hamji: hamji(), gwangju: gwangju(), ttwari: ttwari(), samtaegi: samtaegi(),
    log: new THREE.CylinderGeometry(0.055, 0.058, 0.74, 8).rotateZ(Math.PI / 2),
    stoneL: new THREE.DodecahedronGeometry(0.1, 0).scale(1.25, 0.8, 1),
    stoneM: new THREE.IcosahedronGeometry(0.075, 0).scale(1.1, 0.85, 1),
    stoneS: new THREE.DodecahedronGeometry(0.05, 0),
    sheaf: sheaf(),
    clayLump: new THREE.SphereGeometry(0.07, 8, 6).scale(1, 0.75, 1),
    /** 흙 봉우리 (반구, y 스케일로 높이) */
    clayMound: new THREE.SphereGeometry(0.21, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 0.85),
    tileRow: tileRow(),
    strawPad: new THREE.SphereGeometry(1, 8, 6).scale(0.18, 0.13, 0.03).translate(0, 0.13, 0),
    sack: new THREE.CapsuleGeometry(0.1, 0.32, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.85, 0.85),
    /** 고기: 짚에 싼 둥근 덩이 */
    meat: new THREE.SphereGeometry(0.11, 10, 8).scale(1.35, 0.85, 1),
    // 생선: 길쭉한 몸 + 꼬리 (앞 = +X)
    fish: mergeGeometries([new THREE.SphereGeometry(0.05, 8, 6).scale(2.6, 0.9, 0.55), new THREE.ConeGeometry(0.045, 0.08, 4).rotateZ(Math.PI / 2).scale(1, 1, 0.3).translate(-0.16, 0, 0)])!,
    // 광석 덩이 (data/ores 색 — 큰 덩이 아래·작은 덩이 위)
    oreCuL: new THREE.DodecahedronGeometry(0.095, 0).scale(1.2, 0.8, 1), oreCuS: new THREE.IcosahedronGeometry(0.06, 0),
    oreFeL: new THREE.DodecahedronGeometry(0.095, 0).scale(1.2, 0.8, 1), oreFeS: new THREE.IcosahedronGeometry(0.06, 0),
    oreAuL: new THREE.DodecahedronGeometry(0.095, 0).scale(1.2, 0.8, 1), oreAuS: new THREE.IcosahedronGeometry(0.06, 0),
    /** 새끼줄 마디: 길이 1, 가운데 원점 (y축) */
    rope: new THREE.CylinderGeometry(0.011, 0.011, 1, 4, 1),
  };
  return cache;
}

/** 조각 대략 크기 (밧줄 둘레·경계 검사용, 원점 기준 최소·최대) */
export const PIECE_BOX: Record<PieceKind, [V3, V3]> = {
  log: [[-0.37, -0.058, -0.058], [0.37, 0.058, 0.058]],
  stoneL: [[-0.125, -0.08, -0.1], [0.125, 0.08, 0.1]],
  stoneM: [[-0.083, -0.064, -0.075], [0.083, 0.064, 0.075]],
  stoneS: [[-0.05, -0.05, -0.05], [0.05, 0.05, 0.05]],
  sheaf: [[-0.1, 0, -0.1], [0.1, 0.63, 0.1]],
  clayLump: [[-0.07, -0.05, -0.07], [0.07, 0.05, 0.07]],
  tileRow: [[-0.2, 0, -0.1], [0.2, 0.27, 0.1]],
  strawPad: [[-0.18, 0, -0.03], [0.18, 0.26, 0.03]],
  sack: [[-0.26, -0.085, -0.085], [0.26, 0.085, 0.085]],
  meat: [[-0.15, -0.094, -0.11], [0.15, 0.094, 0.11]],
  fish: [[-0.2, -0.045, -0.03], [0.13, 0.045, 0.03]],
  oreCuL: [[-0.115, -0.076, -0.095], [0.115, 0.076, 0.095]], oreCuS: [[-0.06, -0.06, -0.06], [0.06, 0.06, 0.06]],
  oreFeL: [[-0.115, -0.076, -0.095], [0.115, 0.076, 0.095]], oreFeS: [[-0.06, -0.06, -0.06], [0.06, 0.06, 0.06]],
  oreAuL: [[-0.115, -0.076, -0.095], [0.115, 0.076, 0.095]], oreAuS: [[-0.06, -0.06, -0.06], [0.06, 0.06, 0.06]],
};

/** 슬롯 하나가 차지하는 상자 (회전·크기 반영, 레이아웃 좌표) */
export function slotBox(s: { piece: PieceKind; pos: V3; rot?: V3; scale?: number }): [V3, V3] {
  const [a, b] = PIECE_BOX[s.piece];
  const k = s.scale ?? 1;
  const r = s.rot ?? [0, 0, 0];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2]));
  const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]).multiplyScalar(k).applyQuaternion(q);
    const p = [v.x + s.pos[0], v.y + s.pos[1], v.z + s.pos[2]];
    for (let d = 0; d < 3; d++) { mn[d] = Math.min(mn[d], p[d]); mx[d] = Math.max(mx[d], p[d]); }
  }
  return [mn, mx];
}

/** 조각 색 */
export const PIECE_COLOR: Record<string, number> = {
  jigeFrame: 0x8a6a46, deungtae: 0xc2a465, milppi: 0xb09a6e, stick: 0x7d5f3f,
  bajige: 0xb59660, hamji: 0x8d6a45, samtaegi: 0xa88b58, gwangju: 0xb39a6b, ttwari: 0xc2a465,
  log: 0x9a7650, stoneL: 0xa3a197, stoneM: 0x9c9a90, stoneS: 0xaaa89e,
  sheaf: 0xd0b36d, clayLump: 0x9b7552, clayMound: 0x9b7552, tileRow: 0x6c6f75,
  strawPad: 0xc9b07a, sack: 0xc8b27c, rope: 0xa89466, meat: 0x9a4a3a, fish: 0x8e9aa0,
  oreCuL: ORES.copper.lump[0], oreCuS: ORES.copper.lump[1],
  oreFeL: ORES.iron.lump[0], oreFeS: ORES.iron.lump[1],
  oreAuL: ORES.gold.lump[0], oreAuS: ORES.gold.lump[1],
};
