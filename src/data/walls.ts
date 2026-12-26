import type { ResourceId } from './resources';

/**
 * 성벽 (읍성 성곽). 고증 근거: docs/reference/fortress.md §4 "게임 기본값".
 * 부지 담장(data/plots WALLS — 울타리·돌담)과 다르다: 이것은 마을을 두르는 성벽으로, 길처럼 선을 그려 짓는다.
 * 높이·두께는 미터. 내구도는 1m당. 자재·노동도 1m당 (구간 길이를 곱한다).
 */
export type FortId = 'mokchaek' | 'mokchaekEarth' | 'toseong' | 'seokseong';

export interface FortStage {
  id: string;
  name: string;
  /** 이 단계가 전체 노동에서 차지하는 몫 (합 1) */
  share: number;
  /** 이 단계를 시작할 때 쓰는 자재 몫 (합 1) — 없으면 0 */
  mat?: number;
  /** 일꾼 동작 (렌더): 말뚝 박기 · 파기 · 달구질 · 나르기(들것) · 쌓기 */
  act: 'stake' | 'dig' | 'ram' | 'haul' | 'lay';
}

export interface FortDef {
  id: FortId;
  name: string;
  /** 연구 (data/research) — 없으면 처음부터 */
  tech?: string;
  /** 체성 높이 (땅에서 윗면까지, 여장 빼고) */
  height: number;
  /** 아랫너비 · 윗면(통로) 너비 — 통로가 0이면 올라설 수 없다 (목책) */
  baseW: number;
  topW: number;
  /** 바깥 면이 위로 갈수록 들어가는 거리 (들여쌓기 · 비탈) */
  batter: number;
  /** 여장: 높이 · 한 첩 길이 · 총안 수 (없으면 null) */
  parapet: { h: number; len: number; holes: number; thick: number } | null;
  /** 1m당 내구도 */
  hpPerM: number;
  /** 불: 불이 붙을 확률 배율 (0 = 타지 않음) · 타는 동안 초당 내구도 몫 */
  fire: { catch: number; burnPerSec: number };
  /** 썩음·비에 깎임: 하루에 잃는 내구도 몫 (지어진 뒤) */
  decayPerDay: number;
  /**
   * 1m당 자재 · 노동(일꾼 초). 게임 1년 = 120일 × 720초. 석축 600m를 인부 10명이 = 600×1400/10 = 84000초 ≈ 1년
   * (면천읍성 1439년 2월~11월). 목책은 같은 길이를 닷새쯤.
   */
  mat: Partial<Record<ResourceId, number>>;
  labor: number;
  stages: FortStage[];
  /** 공격 종류별 피해 배율: catapult 투석기 · ram 당차 · hand 병사 무기 (없으면 1) */
  dmg: Record<string, number>;
  /** 개축할 수 있는 종류 (목책 → 흙 보강·토성 → 석축) */
  upgradeTo?: FortId[];
  /** 성문 (이 성벽에 다는 문): 문루가 있나 · 내구도 · 자재 · 노동 */
  gate: { tower: boolean; hp: number; mat: Partial<Record<ResourceId, number>>; labor: number };
  /** 색 (렌더) */
  color: number;
}

export const FORTS: Record<FortId, FortDef> = {
  /** 목책: 말뚝을 잇대어 박고 가로대로 엮는다. 사람 키보다 높게(몽촌 복원 2m 이상) · 불과 썩음에 약하다 */
  mokchaek: {
    id: 'mokchaek', name: '목책', height: 2.6, baseW: 0.5, topW: 0, batter: 0, parapet: null,
    hpPerM: 110, fire: { catch: 1, burnPerSec: 0.012 }, decayPerDay: 0.0012,
    mat: { wood: 1.4 }, labor: 60,
    stages: [
      { id: 'mark', name: '말뚝 자리 표시', share: 0.05, act: 'dig' },
      { id: 'pit', name: '구덩이 파기', share: 0.25, act: 'dig' },
      { id: 'stake', name: '말뚝 세우기', share: 0.45, mat: 0.8, act: 'stake' },
      { id: 'rail', name: '가로대 엮기', share: 0.25, mat: 0.2, act: 'stake' },
    ],
    dmg: { catapult: 1.6, ram: 1.2, hand: 1 }, upgradeTo: ['mokchaekEarth', 'toseong'],
    gate: { tower: false, hp: 500, mat: { wood: 10 }, labor: 400 }, color: 0x7a5a3a,
  },
  /** 목책 + 흙: 두 줄 목책 사이에 흙을 채우고 바깥에 진흙을 바른다 — 불에 덜 약하다 */
  mokchaekEarth: {
    id: 'mokchaekEarth', name: '흙 보강 목책', tech: 'palisade_earth', height: 2.6, baseW: 1.3, topW: 0, batter: 0, parapet: null,
    hpPerM: 220, fire: { catch: 0.3, burnPerSec: 0.006 }, decayPerDay: 0.0007,
    mat: { wood: 2.2, clay: 1.6 }, labor: 110,
    stages: [
      { id: 'mark', name: '말뚝 자리 표시', share: 0.04, act: 'dig' },
      { id: 'pit', name: '구덩이 파기', share: 0.2, act: 'dig' },
      { id: 'stake', name: '두 줄 말뚝 세우기', share: 0.36, mat: 0.6, act: 'stake' },
      { id: 'rail', name: '가로대 엮기', share: 0.12, mat: 0.15, act: 'stake' },
      { id: 'earth', name: '흙 채우고 바르기', share: 0.28, mat: 0.25, act: 'ram' },
    ],
    dmg: { catapult: 1.3, ram: 1, hand: 0.5 }, upgradeTo: ['toseong'],
    gate: { tower: false, hp: 700, mat: { wood: 14, clay: 4 }, labor: 700 }, color: 0x7d6046,
  },
  /** 판축 토성: 판자 틀에 흙을 한 켜씩 붓고 공이로 다진다. 단면은 사다리꼴 (추정 값 — fortress.md) */
  toseong: {
    id: 'toseong', name: '토성', tech: 'rammed_earth', height: 3.5, baseW: 9, topW: 2.5, batter: 2.2,
    parapet: { h: 0.8, len: 3, holes: 1, thick: 0.5 },
    hpPerM: 650, fire: { catch: 0, burnPerSec: 0 }, decayPerDay: 0.0003,
    mat: { clay: 7, wood: 0.4 }, labor: 480,
    stages: [
      { id: 'base', name: '기초 다지기', share: 0.1, mat: 0.15, act: 'ram' },
      { id: 'frame', name: '판자 틀 세우기', share: 0.1, act: 'stake' },
      { id: 'layers', name: '흙 켜 다지기', share: 0.62, mat: 0.75, act: 'ram' },
      { id: 'strip', name: '틀 걷기', share: 0.06, act: 'stake' },
      { id: 'top', name: '윗면 다지기', share: 0.12, mat: 0.1, act: 'ram' },
    ],
    dmg: { catapult: 0.7, ram: 0.8, hand: 0.04 }, upgradeTo: ['seokseong'],
    gate: { tower: true, hp: 1400, mat: { wood: 24, clay: 10, tile: 10 }, labor: 3200 }, color: 0x9a7a52,
  },
  /**
   * 석축 읍성: 체성 높이 5.1m = 포백척 11척 (면천·홍주·제주 기록), 여장 0.95m = 2척 (홍주·보령, 화성 약 1m),
   * 아랫너비 6m (언양 발굴), 윗통로 3.5m (추정). 바깥 면은 큰 돌을 아래에 놓고 위로 갈수록 작게 들여쌓는다.
   */
  seokseong: {
    id: 'seokseong', name: '석축 읍성', tech: 'fortress', height: 5.1, baseW: 6, topW: 3.5, batter: 0.4,
    parapet: { h: 0.95, len: 3, holes: 2, thick: 0.6 },
    hpPerM: 1800, fire: { catch: 0, burnPerSec: 0 }, decayPerDay: 0,
    mat: { stone: 4, clay: 2 }, labor: 1400,
    stages: [
      { id: 'footing', name: '터파기 · 지대석', share: 0.1, mat: 0.15, act: 'dig' },
      { id: 'face', name: '바깥 면 들여쌓기', share: 0.5, mat: 0.55, act: 'lay' },
      { id: 'fill', name: '안쪽 뒤채움', share: 0.18, mat: 0.15, act: 'haul' },
      { id: 'walk', name: '윗면 통로 다지기', share: 0.08, act: 'ram' },
      { id: 'parapet', name: '여장 쌓기', share: 0.14, mat: 0.15, act: 'lay' },
    ],
    dmg: { catapult: 0.25, ram: 0.5, hand: 0 },
    gate: { tower: true, hp: 2600, mat: { stone: 40, wood: 30, tile: 16 }, labor: 9000 }, color: 0xb0a898,
  },
};
export const FORT_ORDER: FortId[] = ['mokchaek', 'mokchaekEarth', 'toseong', 'seokseong'];
export const fortDef = (id: FortId) => FORTS[id] ?? FORTS.mokchaek;

/** 성문 공정 (모든 성벽 공통 — 문루가 없는 성벽은 문루 단계를 건너뛴다) */
export const GATE_STAGES: FortStage[] = [
  { id: 'base', name: '문 기초', share: 0.15, mat: 0.2, act: 'dig' },
  { id: 'frame', name: '문틀 (평거식)', share: 0.3, mat: 0.3, act: 'lay' },
  { id: 'doors', name: '나무 성문 달기', share: 0.2, mat: 0.2, act: 'stake' },
  { id: 'tower', name: '문루', share: 0.35, mat: 0.3, act: 'stake' },
];

/** 부대 시설: 치 · 옹성 · 해자 · 목익 · 녹각 · 등성 계단 (fortress.md §2) */
export const FORT_PARTS = {
  /** 치(적대): 성벽 밖으로 튀어나온 네모 — 세종조 규식 17×20척 ≈ 8×9m, 150척 ≈ 70m마다 */
  chi: { name: '치', tech: 'ongseong', w: 8, d: 7, spacing: 70, mat: { stone: 90, clay: 30 } as Partial<Record<ResourceId, number>>, labor: 9000, hp: 14000,
    /** 치 가까이(반경) 성벽에 붙은 적은 옆에서도 맞는다 — 피해 배율 */
    flankR: 40, flankMul: 1.4 },
  /** 옹성: 성문 바깥을 반원으로 감싼다 (석축만) */
  ongseong: { name: '옹성', tech: 'ongseong', r: 9, mat: { stone: 120, clay: 40 } as Partial<Record<ResourceId, number>>, labor: 14000,
    /** 옹성 안에 든 적은 사방에서 맞는다 */
    insideMul: 1.5 },
  /** 해자: 언양 — 성벽 기단에서 6.6~6.9m, 윗너비 5.1m, 깊이 1.7m */
  moat: { name: '해자', tech: 'moat', width: 5, depth: 1.7, offset: 7, laborPerM: 260, stakesLabor: 30, stakeWood: 0.3,
    /** 메우기: 1m를 메우는 데 드는 흙 짐(사람 한 번) 수 */
    fillLoads: 18 },
  /** 녹각: 가시 나무 장애물 (지나가는 사람 느려짐) */
  nokgak: { name: '녹각', mat: { wood: 0.8 } as Partial<Record<ResourceId, number>>, laborPerM: 20, slow: 0.35 },
  /** 망루: 성벽 안쪽에 세우는 나무 대 — 둘레 수비병의 활 사거리가 는다 */
  mangru: { name: '망루', w: 2.6, h: 4.2, back: 3.2, mat: { wood: 22 } as Partial<Record<ResourceId, number>>, labor: 700, hp: 900, r: 30, rangeMul: 1.25 },
  /** 등성 계단: 성벽 안쪽에 붙여 오르내린다 (성문 곁에는 저절로 둘) */
  stair: { name: '등성 계단', width: 1.6, run: 1.35, gateOff: 9, mat: { stone: 10 } as Partial<Record<ResourceId, number>>, labor: 900 },
};

/** 점유 칸에서 성벽 주인 번호가 시작하는 값 (부지 담장 번호와 겹치지 않게) */
export const FORT_OWNER = 1_000_000;

export const FORT_RULES = {
  /** 구간 길이 (공정·내구도 단위) */
  segLen: 4,
  /** 그리는 점 사이 최소 간격 · 스플라인 표본 간격 */
  minPointGap: 3,
  sampleStep: 1,
  /** 이 경사를 넘는 구간은 짓지 못한다 (빨간색) */
  maxSlope: 0.55,
  /** 닫힌 성: 끝점이 시작점에 이만큼 가까우면 닫는다 */
  closeDist: 4,
  /** 성문 통로 너비 — 기장읍성 실측 3.5m */
  gateWidth: 3.5,
  /** 길이 성벽을 지나는 곳에 성문을 제안 (길 반폭 + 이만큼) */
  gateRoadPad: 1,
  /** 성벽은 관아 둘레 이 반경 안에서만 · 성 안에 관아가 있으면 읍성 */
  hallRadius: 260,
  /** 공사 인부 (가상 · 성벽마다) — 수정자 fort.crew */
  crew: 10,
  /** 인부 한 명의 초당 노동 */
  workRate: 1,
  /** 공사 시각 (하루 0~1) — 밤에는 쉰다. 도르래·거중기 빠르기는 발전표 수정자 fort.speed.<종류> */
  workFrom: 0.24,
  workTo: 0.8,
  /** 인부가 어른 몇에 하나인가 (작은 마을은 인부도 적다) · 최소 인부 */
  adultsPerCrew: 3,
  minCrew: 3,
  /** 한 번에 공사하는 구간 수 (인부를 나눈다) */
  jobs: 2,
  /** 자재가 없으면 이만큼(초) 뒤 다시 본다 */
  matRetry: 3,
  /** 읍성 안 가구 만족도 덤 */
  insideSatisfaction: 0.06,
  /** 읍성 안에서 싸우는 지키는 쪽 방어 배율 */
  insideDefense: 1.1,
  /** 성문: 아군이 이 거리 안이면 열리고, 적이 이 거리 안이면 닫힌다 (m) */
  gateOpenR: 8,
  gateCloseR: 24,
  /** 개축 중 구간의 내구도 배율 */
  upgradeWeak: 0.5,
  /** 수리: 잃은 몫 1당 노동·자재 (처음 지을 때의 몫) · 적이 물러나고 이만큼(초) 지나면 시작 */
  repairShare: 0.4,
  repairWait: 20,
  /** 이 비율 아래로 떨어져야 수리를 시작한다 */
  repairAt: 0.92,
  /** 내구도가 이 비율 아래면 통로를 걸을 수 없다 */
  walkMin: 0.12,
  /** 통로: 여장에서 떨어져 서는 거리 · 안쪽 가장자리 여유 · 부대원 간격 */
  laneIn: 0.42,
  laneBack: 0.35,
  postSpacing: 1.15,
  /** 통로에서 한 사람에게 붙을 수 있는 적 수 (좁아서) */
  topAttackers: 2,
  /** 여장 뒤에 숨은 사람: 화살이 맞을 확률을 이만큼 뺀다 */
  cover: 0.28,
  /** 타구(여장 사이 틈) 너비 — 사다리는 여기에 건다 */
  notch: 0.7,
};

/** 수비 (systems/SiegeSystem): 활 · 돌 · 사다리 밀기 */
export const FORT_DEFENSE = {
  /** 판정 간격 (초) */
  tick: 0.35,
  /** 활: 성벽 수비는 누구나 활을 쏜다 (병종 활이 없을 때의 공통 수비 활) — 사거리 · 높이 1m당 사거리 덤 · 공격력 · 주기 · 높은 곳 명중 덤 */
  bow: { weapon: 'gakgung', range: 26, perHeight: 2, attack: 5.5, interval: 4.2, draw: 0.9, hitBonus: 0.08, mul: 2.4, fire: 0.09 },
  /** 돌: 성벽 바깥 면에서 이 거리 안의 적에게 던진다. 돌무더기(line.stones)를 쓴다 · 석재 1 = perStone개 */
  stone: { range: 6.5, attack: 8, interval: 3.6, mul: 4, perStone: 4, max: 400, start: 60 },
  /** 사다리 밀기: 꼭대기 곁(near m)의 수비병이 every초마다 한 번 (확률은 data/siege push) */
  push: { near: 2.4, every: 3.2 },
  /** 통로 한 줄 너비 · 계단 오르는 빠르기 (m/s, 부대 속도 배율에 곱) */
  laneW: 0.85,
  stairSpeed: 1.15,
  /** 성벽에 선 부대: 수에 밀려도 덜 흔들린다 (수에 밀림 배율) */
  steady: 0.35,
  /** 밀려 떨어진 사람 피해 (높이 1m당) */
  fallPerM: 12,
  /** 나가서 태우기: 공성 무기가 이 거리 안에 오면 · 하루 최대 횟수 · 나갈 사람 비율 */
  sortie: { r: 60, minMen: 8, frac: 0.4, cool: 240 },
};

/** 겉모습 (render/FortRenderer) */
export const FORT_LOOK = {
  /** 목책 말뚝: 지름 0.22m, 0.24m 간격 (추정) · 땅속 깊이 · 가로대 높이 (성벽 높이의 몫) */
  stake: { d: 0.22, gap: 0.24, rails: [0.32, 0.72] },
  /** 두 줄 목책 사이 */
  doubleGap: 0.9,
  /** 석축 켜 높이: 아래 켜 → 위 켜 · 돌 길이 = 켜 높이 × [작게, 크게] · 돌 깊이 · 지대석이 밖으로 나온 정도 */
  course: { bottom: 0.76, top: 0.32, len: [1.25, 2.1] as [number, number], depth: 0.42, footOut: 0.16 },
  /** 판축 켜 높이 · 판자 틀 */
  layer: 0.35,
  /** 문루: 정면 칸 너비 · 기둥 높이 · 처마 내밀기 · 지붕 높이 */
  tower: { w: 6.6, d: 3.1, post: 2.1, eave: 0.95, roof: 1.5 },
  /** 성문 통로 높이 (성벽 높이의 몫) */
  gateH: 0.64,
  chunk: 8,
  colors: {
    wood: 0x7a5a3a, woodDark: 0x5c4531, woodNew: 0x9a7650, plank: 0x8a6844, rope: 0xb59a68,
    stone: 0xa9a497, stoneDark: 0x8b867b, stoneWarm: 0xb0a48c, mortar: 0x5d5749,
    earth: 0xa08258, earthDark: 0x856a47, earthTop: 0xb09468, trench: 0x4e3d2a, clay: 0xb89a6c,
    grass: 0x8c9364, tile: 0x4f5458, tileRidge: 0x3f4447, red: 0x8f3a2c, green: 0x4f6f5c,
    char: 0x241f1b, thatch: 0xb09764,
  },
};

/** 성벽의 불: 초당 옆 구간으로 번질 확률 · 성문이 타는 속도 (초당 내구도 몫) / 성벽 위에서 싸우러 갈 때의 걸음 배수 */
export const FORT_FIRE = { spread: 0.02, gateBurn: 0.01 };
export const WALL_TOP_RUN = 2.2;
