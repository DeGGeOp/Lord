import type { BridgeId } from './bridges';
import type { ResourceId } from './resources';

/**
 * 다리를 짓는 차례 (docs/reference/bridges.md). 부재는 entities/BridgeGeom이 단계 이름(id)을 달아 내놓고,
 * systems/BridgeSystem이 품을 쌓아 차례대로 하나씩 들인다.
 */
export interface BridgeStage {
  id: string; name: string;
  /** 다리 전체 품 가운데 이 단계의 몫 (한 다리의 합 = 1, 빠진 단계가 있으면 나머지로 나눈다) */
  share: number;
  /** 자재 가운데 이 단계의 몫 (자원마다 합 = 1). 단계를 시작할 때 한꺼번에 쓴다 */
  mats?: Partial<Record<ResourceId, number>>;
  /** 배를 타고 하므로 깊어도 품이 더 들지 않는다 */
  afloat?: boolean;
  /** 물속 기둥이 하나도 없으면 건너뛴다 */
  pier?: boolean;
  /** 이 단계에서 디딜 바닥이 앞에서부터 깔린다 */
  deck?: boolean;
  /** 일꾼이 서는 곳 (water = 물일: 품이 더 들고 큰물에 멈춘다) · 하는 짓 (render/people/fortPoses) */
  at: 'bank' | 'water' | 'deck';
  acts: string[];
  /** 나르는 것 */
  load?: 'stone' | 'earth';
  /** 부재가 들어오는 모습: 내려앉음 · 물에 풍덩 · 박힘 · 물가에서 밀려 나옴 · 배가 떠 옴 · 솟아 쌓임 */
  move: 'drop' | 'sink' | 'drive' | 'slide' | 'float' | 'heap';
  /** 무거운 돌: 도르래나 거중기를 익혔으면 장치로 든다 */
  lift?: boolean;
  /** 임시 틀(tmp 부재)을 걷는다 */
  strike?: boolean;
}

const HEAD: BridgeStage = { id: 'head', name: '다리머리 쌓기', share: 0.15, at: 'bank', acts: ['dig', 'mallet', 'dig', 'tap'], load: 'earth', move: 'drop' };

export const BRIDGE_STAGES: Record<BridgeId, BridgeStage[]> = {
  jing: [
    { id: 'lay', name: '디딤돌 놓기', share: 1, mats: { stone: 1 }, at: 'water', acts: ['set', 'set', 'tap'], load: 'stone', move: 'sink' },
  ],
  seop: [
    { ...HEAD, mats: { wood: 0.15, clay: 0.3 } },
    { id: 'post', name: '와이 꼴 기둥 세우기', share: 0.3, mats: { wood: 0.3 }, pier: true, at: 'water', acts: ['raise', 'mallet', 'raise'], move: 'drive' },
    { id: 'cross', name: '가로 통나무 얹기', share: 0.1, mats: { wood: 0.1 }, pier: true, at: 'water', acts: ['raise', 'raise', 'tap'], move: 'drop' },
    { id: 'long', name: '세로 통나무 걸기', share: 0.2, mats: { wood: 0.35 }, at: 'water', acts: ['raise', 'raise', 'set'], move: 'slide' },
    { id: 'pine', name: '솔가지 덮기', share: 0.1, mats: { wood: 0.1 }, deck: true, at: 'deck', acts: ['set', 'set', 'set'], move: 'drop' },
    { id: 'earth', name: '흙 덮고 다지기', share: 0.15, mats: { clay: 0.7 }, at: 'deck', acts: ['ram', 'dig', 'ram'], load: 'earth', move: 'heap' },
  ],
  namu: [
    { ...HEAD, share: 0.12, mats: { wood: 0.1 } },
    { id: 'pile', name: '말뚝 박기', share: 0.26, mats: { wood: 0.25 }, pier: true, at: 'water', acts: ['raise', 'mallet', 'raise'], move: 'drive' },
    { id: 'cap', name: '멍에 얹기', share: 0.08, mats: { wood: 0.05 }, pier: true, at: 'water', acts: ['raise', 'raise', 'tap'], move: 'drop' },
    { id: 'beam', name: '귀틀 걸기', share: 0.18, mats: { wood: 0.2 }, at: 'water', acts: ['raise', 'raise', 'tap'], move: 'slide' },
    { id: 'plank', name: '널판 깔기', share: 0.26, mats: { wood: 0.3 }, deck: true, at: 'deck', acts: ['set', 'tap', 'set'], move: 'drop' },
    { id: 'rail', name: '난간 달기', share: 0.1, mats: { wood: 0.1 }, at: 'deck', acts: ['tap', 'raise', 'tap'], move: 'drop' },
  ],
  dolssak: [
    { ...HEAD, mats: { stone: 0.15 }, load: 'stone', acts: ['set', 'tap', 'set', 'dig'] },
    { id: 'pier', name: '교각 쌓기', share: 0.45, mats: { stone: 0.45 }, pier: true, at: 'water', acts: ['set', 'tap', 'set'], load: 'stone', move: 'sink' },
    { id: 'slab', name: '돌판 얹기', share: 0.4, mats: { stone: 0.4 }, deck: true, lift: true, at: 'deck', acts: ['set', 'tap', 'set'], load: 'stone', move: 'drop' },
  ],
  dolneol: [
    { ...HEAD, mats: { stone: 0.15 }, load: 'stone', acts: ['set', 'tap', 'set', 'dig'] },
    { id: 'pier', name: '교각 쌓기', share: 0.35, mats: { stone: 0.35 }, pier: true, at: 'water', acts: ['set', 'tap', 'set'], load: 'stone', move: 'sink' },
    { id: 'cap', name: '멍엣돌과 귀틀돌 얹기', share: 0.15, mats: { stone: 0.15 }, lift: true, at: 'water', acts: ['raise', 'raise', 'tap'], move: 'drop' },
    { id: 'slab', name: '돌판 깔기', share: 0.29, mats: { stone: 0.3 }, deck: true, lift: true, at: 'deck', acts: ['set', 'tap', 'set'], load: 'stone', move: 'drop' },
    { id: 'rail', name: '난간석 놓기', share: 0.06, mats: { stone: 0.05 }, at: 'deck', acts: ['set', 'tap', 'set'], move: 'drop' },
  ],
  hongye: [
    { id: 'head', name: '기초와 다리머리', share: 0.15, mats: { stone: 0.15 }, at: 'water', acts: ['set', 'tap', 'set'], load: 'stone', move: 'sink' },
    { id: 'frame', name: '홍예틀 짜기', share: 0.1, mats: { wood: 1 }, at: 'water', acts: ['raise', 'mallet', 'raise'], move: 'drop' },
    { id: 'ring', name: '홍예석 쌓기', share: 0.28, mats: { stone: 0.3 }, lift: true, at: 'water', acts: ['set', 'tap', 'raise'], load: 'stone', move: 'drop' },
    { id: 'key', name: '이맛돌 끼우기', share: 0.04, mats: { stone: 0.02 }, lift: true, at: 'water', acts: ['raise', 'mallet', 'raise'], move: 'drop' },
    { id: 'fill', name: '채우고 바닥돌 깔기', share: 0.3, mats: { stone: 0.45 }, deck: true, at: 'deck', acts: ['set', 'ram', 'tap'], load: 'stone', move: 'drop' },
    { id: 'rail', name: '난간석 세우기', share: 0.07, mats: { stone: 0.08 }, at: 'deck', acts: ['set', 'tap', 'raise'], move: 'drop' },
    { id: 'strike', name: '홍예틀 걷기', share: 0.06, at: 'water', acts: ['mallet', 'mallet', 'raise'], move: 'drop', strike: true },
  ],
  bae: [
    { id: 'boat', name: '배를 띄워 닻 내리기', share: 0.3, mats: { wood: 0.45 }, afloat: true, pier: true, at: 'water', acts: ['pull', 'raise'], move: 'float' },
    { id: 'beam', name: '들보로 묶기', share: 0.2, mats: { wood: 0.15 }, afloat: true, at: 'water', acts: ['raise', 'tap', 'raise'], move: 'slide' },
    { id: 'plank', name: '널판 깔기', share: 0.3, mats: { wood: 0.25 }, deck: true, at: 'deck', acts: ['set', 'tap', 'set'], move: 'drop' },
    { id: 'rail', name: '난간 달기', share: 0.1, mats: { wood: 0.05 }, at: 'deck', acts: ['tap', 'raise', 'tap'], move: 'drop' },
    { id: 'head', name: '선창 놓기', share: 0.1, mats: { wood: 0.1 }, at: 'bank', acts: ['mallet', 'dig', 'tap', 'dig'], load: 'earth', move: 'drop' },
  ],
};

/** 다 된 다리에 하는 일: 걷어 두기 · 헐어 끊기 · 수리 (품은 data/bridgeWear와 data/bridges cut) */
export const BRIDGE_TASKS: Record<'stow' | 'cut' | 'fix', BridgeStage> = {
  stow: { id: 'stow', name: '걷어 내기', share: 1, at: 'water', acts: ['raise', 'raise', 'tap'], move: 'drop', strike: true },
  cut: { id: 'cut', name: '헐기', share: 1, at: 'water', acts: ['mallet', 'raise', 'mallet'], move: 'drop', strike: true },
  fix: { id: 'fix', name: '수리', share: 1, at: 'deck', acts: ['tap', 'set', 'mallet'], move: 'drop' },
};

export const BRIDGE_WORK = {
  /** 물일의 품 배수: 걸어 들어갈 수 있는 깊이 · 배를 띄워야 하는 깊이 */
  shallow: 1.3, deep: 1.8,
  /** 이보다 깊으면 배를 타고 일한다 (m) */
  wade: 0.95,
  /** 일꾼이 잠기는 깊이의 끝 (m) — 옷은 젖어도 머리는 나와 있다 */
  sink: 0.62,
  /** 다리 공사에 쓰는 장치의 크기 (성벽 것의 배수) */
  liftScale: 0.7,
  /** 겨울에는 이만큼 느리다 (배수) */
  winter: 0.6,
  /** 한꺼번에 하는 공사 수 */
  sites: 2,
  /** 자재가 모자라면 이만큼 뒤에 다시 본다 (초) */
  retry: 3,
  /** 화면에 보이는 일꾼 (공사 하나) */
  men: 5,
  /** 한꺼번에 움직여 보이는 부재 수 · 부재 하나가 들어오는 시간 (초) */
  movers: 5, moveSec: { drop: 0.9, sink: 0.8, drive: 1.6, slide: 1.5, float: 6, heap: 1.1 },
  /** 배가 떠 오는 거리 · 통나무가 밀려 나오는 거리 · 내려앉는 높이 (m) */
  floatFrom: 26, slideFrom: 4, dropFrom: 1.1,
};
