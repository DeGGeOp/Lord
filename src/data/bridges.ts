import { CROSSINGS } from './crossings';
import type { ResourceId } from './resources';
import type { RoadGradeId } from './roads';

/**
 * 다리 (놓기 규칙과 모습의 크기). 근거와 '추정' 표시는 docs/reference/bridges.md.
 * 길이는 게임 m. 놓기는 systems/BridgeSystem, 모습은 entities/BridgeGeom.
 */
export type BridgeId = 'jing' | 'seop' | 'namu' | 'dolssak' | 'dolneol' | 'hongye' | 'bae';
/** 큰물에: 잠김 · 떠내려감 · 확률로 다침 · 거의 없음 (비율은 data/bridgeWear) */
export type FloodKind = 'sink' | 'wash' | 'damage' | 'rare';

export interface BridgeDef {
  id: BridgeId; name: string; desc: string;
  /** 필요한 연구 (없으면 처음부터) */
  tech?: string;
  /** 기둥(돌·배) 사이 · 건널 수 있는 물 폭 · 물 깊이 (m) */
  span: number; maxLen: number; maxDepth: number;
  /** 물이 이보다는 깊어야 (배다리) */
  minDepth?: number;
  /** 바닥 폭 (m) · 엇갈려 지날 수 있는가 */
  width: number; twoLane: boolean;
  /** 수레 · 군대가 건너는가 (사람과 지게는 늘) */
  cart: boolean; army: boolean;
  /** 이을 수 있는 가장 넓은 길 */
  grade: RoadGradeId;
  /** 걷는 빠르기 배율 (길 빠르기에 곱한다) */
  speed: number;
  /** 큰물이면 못 건넌다 */
  floodShut: boolean;
  /** 물낯에서 바닥까지 (m) · 물가에서 다리머리까지 (m) */
  clear: number; head: number;
  /** 물낯 높이에 떠 있는가 (배다리·징검다리: 물가가 높아도 내려온다) */
  low?: boolean;
  /** 홍예 한 칸의 솟음 (칸 너비의 배수) */
  rise?: number;
  rail: boolean;
  /** 가까이에 여울이 있으면 못 놓는다 (배 바닥이 닿는다) */
  noFord?: boolean;
  /** 자재: 길이 1m당 · 기둥(배) 하나당. 품(인일)도 같다 */
  perM: Partial<Record<ResourceId, number>>; perPier: Partial<Record<ResourceId, number>>;
  workM: number; workPier: number;
  /** 튼튼함 · 큰물 · 불에 타는 정도(0~1) · 한 해에 썩는 정도(0~1) · 헐어 끊는 데 드는 품 (지을 때의 몫) */
  hp: number; flood: FloodKind; fire: number; rot: number; cut: number;
}

export const BRIDGES: BridgeDef[] = [
  { id: 'jing', name: '징검다리', desc: '얕은 개울에 디딤돌을 놓는다. 느리고 큰물에는 잠긴다',
    span: 0.65, maxLen: 8, maxDepth: 0.75, width: 0.9, twoLane: false, cart: false, army: false, grade: 'small', speed: CROSSINGS.bridge.jing, floodShut: true,
    clear: 0.16, head: 0.2, low: true, rail: false, perM: { stone: 0.6 }, perPier: {}, workM: 0.3, workPier: 0, hp: 200, flood: 'sink', fire: 0, rot: 0, cut: 0.4 },
  { id: 'seop', name: '섶다리', desc: '통나무에 솔가지와 흙을 덮는다. 값싸지만 여름 큰물에 떠내려간다',
    span: 3.2, maxLen: 30, maxDepth: 1.0, width: 1.8, twoLane: false, cart: false, army: false, grade: 'small', speed: CROSSINGS.bridge.seop, floodShut: false,
    clear: 0.85, head: 0.8, rail: false, perM: { wood: 0.6, clay: 0.4 }, perPier: { wood: 1 }, workM: 0.35, workPier: 0.6, hp: 80, flood: 'wash', fire: 0.9, rot: 0.5, cut: 0.12 },
  { id: 'namu', name: '나무 널다리', desc: '말뚝 위에 널을 깐다. 소달구지가 지나지만 한 줄이다',
    span: 4, maxLen: 36, maxDepth: 1.6, width: 3, twoLane: false, cart: true, army: true, grade: 'medium', speed: CROSSINGS.bridge.namu, floodShut: false,
    clear: 1.0, head: 1, rail: true, perM: { wood: 2 }, perPier: { wood: 3 }, workM: 0.8, workPier: 1.5, hp: 160, flood: 'damage', fire: 0.7, rot: 0.2, cut: 0.12 },
  { id: 'dolssak', name: '돌쌓은다리', desc: '막돌을 쌓아 디딤을 놓는다. 큰물에 칸이 빠지기도 한다',
    span: 3.3, maxLen: 30, maxDepth: 0.9, width: 2.4, twoLane: false, cart: false, army: false, grade: 'small', speed: CROSSINGS.bridge.dolssak, floodShut: false,
    clear: 0.6, head: 0.6, rail: false, perM: { stone: 1.6 }, perPier: { stone: 4 }, workM: 0.8, workPier: 2.5, hp: 220, flood: 'damage', fire: 0, rot: 0, cut: 0.35 },
  { id: 'dolneol', name: '돌 널다리', desc: '다듬은 돌기둥에 돌판을 얹는다. 두 줄로 지나고 오래간다', tech: 'masonry',
    span: 3.4, maxLen: 40, maxDepth: 1.6, width: 4.5, twoLane: true, cart: true, army: true, grade: 'large', speed: CROSSINGS.bridge.dolneol, floodShut: false,
    clear: 1.0, head: 1, rail: false, perM: { stone: 4 }, perPier: { stone: 7 }, workM: 2.2, workPier: 5, hp: 420, flood: 'rare', fire: 0, rot: 0, cut: 0.4 },
  { id: 'hongye', name: '홍예교', desc: '돌을 무지개처럼 쌓는다. 비싸고 오래 걸리지만 거의 무너지지 않는다', tech: 'arch_bridge',
    span: 9, maxLen: 27, maxDepth: 1.6, width: 4.5, twoLane: true, cart: true, army: true, grade: 'large', speed: CROSSINGS.bridge.hongye, floodShut: false,
    clear: 0.3, head: 3, rise: 0.22, rail: true, perM: { stone: 8, wood: 1 }, perPier: { stone: 14, wood: 3 }, workM: 6, workPier: 14, hp: 700, flood: 'rare', fire: 0, rot: 0, cut: 0.8 },
  { id: 'bae', name: '배다리', desc: '배를 나란히 띄워 널을 깐다. 넓고 깊은 강도 건넌다', tech: 'ferry',
    span: 5, maxLen: 110, maxDepth: Infinity, minDepth: 0.7, width: 4.5, twoLane: true, cart: true, army: true, grade: 'large', speed: CROSSINGS.bridge.bae, floodShut: false,
    clear: 0.95, head: 2, low: true, rail: true, noFord: true, perM: { wood: 2.2 }, perPier: { wood: 6 }, workM: 1, workPier: 4, hp: 200, flood: 'damage', fire: 0.8, rot: 0.25, cut: 0.05 },
];
export const bridgeDef = (id: BridgeId) => BRIDGES.find((b) => b.id === id)!;
export const isBridgeId = (id: unknown): id is BridgeId => BRIDGES.some((b) => b.id === id);

export const BRIDGE_RULES = {
  /** 물을 훑는 간격 (m) · 이보다 좁은 뭍은 물 가운데 모래톱으로 보고 한 번에 건넌다 */
  step: 0.5, islet: 3,
  /** 직각 맞춤: 돌려 보는 각도의 한계와 간격 (도) */
  snapMax: 60, snapStep: 4,
  /** 물가에서 마른 땅을 찾는 거리 (m) */
  bankReach: 9,
  /** 물 위에서 끝나는 줄을 건너편까지 늘려 보는 거리 (m) */
  reach: 120,
  /** 양쪽 물가를 잇는 바닥의 기울기 한계 · 오르내리는 비탈의 기울기 */
  maxTilt: 0.2, ramp: 0.24,
  /** 이웃 다리와의 사이 (m) */
  gap: 3,
  /** 길을 다리 방향으로 곧게 대는 거리 (m) · 이보다 가까운 길 끝에는 다리머리를 맞춘다 · 이보다 가까운 길과 잇는다 */
  lead: 3.5, snapNode: 2.6, join: 8,
  /** 여울에서 이만큼은 떨어져야 배다리를 놓는다 (m, 여울 끝에서) */
  fordGap: 6,
  /** 허물 때 되찾는 자재 */
  refund: 0.5,
  /** 짓는 날 어림: 일꾼 수 */
  crew: 5,
  /** 사람이 디디는 가장 좁은 반폭 (m, 길찾기 칸 0.5m가 끊기지 않게) */
  minHalf: 0.6,
};

export const BRIDGE_LOOK = {
  log: 0x7a5f43, logDark: 0x5f4a35, plank: 0x9b7d58, plankDark: 0x866a49, pine: 0x55683f, earth: 0x9c8460,
  stone: 0xa3a197, stoneDark: 0x86857c, rock: 0x8f8f86, rope: 0xa8926a, hull: 0x6d5239, hullIn: 0x8a6c4b,
  /** 부재마다 밝기를 이만큼 흔든다 */
  vary: 0.12,
};
