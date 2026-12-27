import type { Modifier } from '../factions/types';

/**
 * 발전표 (기술·제도). 항목 하나 = 객체 하나 — tech.ts / civic.ts 배열에 객체를 더하면 발전표에 바로 나타난다.
 * - cost: 학식 (× 수정자 research.cost · research.cost.<나무>)
 * - requires: 먼저 마쳐야 하는 항목 id
 * - era: 초기·중기·후기 — 앞 시대 항목을 ERA_UNLOCK만큼 마쳐야 다음 시대가 열린다
 * - effects: modifier(영구 수정자) · unlockBuilding(건물 열기) · unlockMechanic(규칙 열기)
 *   아직 게임에 없는 건물·규칙·수치에 닿는 효과만 있으면 '준비 중' — 연구할 수 없다 (systems/ResearchSystem.ready)
 */
export type TreeId = 'tech' | 'civic';
export type EraId = 'early' | 'mid' | 'late';

export type Effect =
  | ({ kind: 'modifier'; text: string } & Modifier)
  | { kind: 'unlockBuilding'; building: string; text: string }
  | { kind: 'unlockMechanic'; mechanic: string; text: string };

export interface ResearchItem {
  id: string;
  name: string;
  /** 분류 (아이콘) — data/research/types CATEGORIES */
  category: string;
  era: EraId;
  cost: number;
  requires?: string[];
  effects: Effect[];
  /** 한 줄 설명 (카드) */
  desc: string;
}

export const ERAS: { id: EraId; name: string }[] = [
  { id: 'early', name: '초기' },
  { id: 'mid', name: '중기' },
  { id: 'late', name: '후기' },
];

/** 시대 열기: 나무마다 앞 시대 항목을 몇 개 마쳐야 하는가 */
export const ERA_UNLOCK: Record<TreeId, Record<EraId, number>> = {
  tech: { early: 0, mid: 4, late: 4 },
  civic: { early: 0, mid: 3, late: 2 },
};

/** 분류: 이름 · 아이콘 글자 · 색 */
export const CATEGORIES: Record<string, { name: string; icon: string; color: string }> = {
  agri: { name: '농업', icon: '농', color: '#6f8a3c' },
  build: { name: '건축', icon: '건', color: '#8a6a46' },
  craft: { name: '수공업', icon: '공', color: '#7a5a8a' },
  trade: { name: '상업', icon: '상', color: '#b0812c' },
  med: { name: '의술', icon: '의', color: '#3c7a6a' },
  mil: { name: '군사', icon: '군', color: '#9e3328' },
  village: { name: '마을', icon: '촌', color: '#6a7a3c' },
  gov: { name: '다스림', icon: '치', color: '#4a5a7a' },
  learn: { name: '배움', icon: '학', color: '#2f4f6f' },
};

/**
 * 게임에 들어와 있는 수정자 key (이것으로 시작하는 key만 효과가 실제로 난다).
 * 새 계산이 수정자를 거치게 되면 여기에 더한다.
 */
export const LIVE_KEYS = [
  'build.speed', 'farm.speed', 'school.knowledge', 'school.attend.', 'research.cost', 'storage.capacity.food',
  'cart.capacity', 'military.trainTime', 'unit.', 'birth.chance', 'carry.', 'satisfaction.', 'housing.capacity',
  'food.need', 'well.radius', 'labor.',
  'school.capacity', 'school.study', 'exam.pass', 'office.', 'tax.', 'class.', 'squad.',
  'fort.', 'bridge.',
];

/** 규칙 (unlockMechanic): 들어온 것만 ready */
export const MECHANICS: Record<string, { name: string; ready: boolean }> = {
  transplant: { name: '모내기', ready: false },
  furrow: { name: '고랑 파종', ready: false },
  doubleCrop: { name: '두 번 짓기', ready: false },
  cashCrop: { name: '상품 작물', ready: false },
  coin: { name: '엽전', ready: false },
  shipping: { name: '뱃길 세곡 운송', ready: false },
  herbs: { name: '약초 캐기', ready: false },
  vaccine: { name: '마마 예방', ready: false },
  gunpowder: { name: '화약 만들기', ready: false },
  guild: { name: '계 모임', ready: false },
  community: { name: '마을 규약', ready: false },
  fiveHouse: { name: '다섯 집 묶음', ready: false },
  grainLoan: { name: '곡식 꾸어 주기', ready: false },
  taxRice: { name: '쌀로 내는 세금', ready: false },
  marketPermit: { name: '장 서는 날', ready: false },
  militaryCloth: { name: '군포 줄이기', ready: false },
  census: { name: '호패', ready: false },
  clerks: { name: '향리', ready: false },
  mobility: { name: '신분 바뀜', ready: false },
  exam: { name: '과거', ready: false },
  napsok: { name: '곡식 바치고 신분 올리기', ready: false },
  palisadeEarth: { name: '흙 보강 목책', ready: true },
  rammedEarth: { name: '토성 쌓기', ready: true },
  stoneFort: { name: '석축 읍성 쌓기', ready: true },
  stoneBridge: { name: '돌 널다리 놓기', ready: true },
  archBridge: { name: '홍예교 놓기', ready: true },
  boatBridge: { name: '배다리 놓기', ready: true },
  armyBridge: { name: '군대 임시 다리', ready: true },
  ongseong: { name: '옹성 · 치', ready: true },
  moat: { name: '해자 · 목익', ready: true },
  terraceField: { name: '계단식 논밭', ready: true },
  siegeTools: { name: '운제 · 공성탑 · 당차 · 분온차', ready: true },
  catapult: { name: '투석기', ready: true },
};
