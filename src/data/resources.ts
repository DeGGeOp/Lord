/**
 * 자원 정의 — 자원에 관한 값은 모두 여기 한 곳에 둔다. 새 자원은 한 줄 추가하면 HUD·저장·창고 더미에 자동 반영된다.
 *
 * - icon: HUD·패널에 쓰는 한 글자 (먹 도장 모양으로 그린다)
 * - carry: 사람 하나가 한 번에 나르는 기본 양 (건물·수정자가 덮어쓸 수 있다)
 * - carryMale / carryFemale: 운반 방식 (data/carry 레이아웃: jige 지게·바지게, head 머리에 이기, arms 안기)
 * - stored: 창고에 보관하는 자원인가 (물은 가구 물통에 따로 — data/water)
 * - category: 분류 — 창고는 role.accepts에 적은 분류만 받는다 (자재 창고 material / 식량 창고 food)
 * - order: HUD 정렬 순서
 * - source / use: 얻는 곳·쓰는 곳 설명 (HUD 툴팁·점검 보고)
 */
export type ResourceCategory = 'material' | 'food';

/**
 * 자재 포장: 자재 창고 안에서는 자원 구분 없이 포장 모양 구역에 쌓는다 (나중에 자재가 늘어도 포장만 고르면 된다).
 * 포대 = 볏짚으로 짠 가마니 자루 (부슬부슬한 것) · 궤짝 = 나무 상자 (단단하고 깨지기 쉬운 것) · 묶음 = 새끼줄로 묶은 다발 (길거나 말 수 있는 것)
 */
export type Packaging = 'sack' | 'crate' | 'bundle';
export const PACKAGING: Record<Packaging, { name: string; desc: string }> = {
  sack: { name: '포대', desc: '볏짚 가마니 자루' },
  crate: { name: '궤짝', desc: '나무 상자' },
  bundle: { name: '묶음', desc: '새끼줄로 묶은 다발' },
};
export const PACKAGING_ORDER: Packaging[] = ['sack', 'crate', 'bundle'];
/** 포장마다 자원을 알리는 작은 색 띠 (기본 끔) */
export const PACKAGING_MARK = false;
/** 재고 더미 열쇠: 자원 하나, 또는 포장 구역 하나 (그 포장을 쓰는 자원들의 저장량 합) */
/** 재고 열쇠: 자원 · 포장 더미 · 계절 소품 (season:leaf 잎 · fruit 열매 · flower 꽃 · gourd 박 · drying 멍석 위 고추) */
export type StockKey = ResourceId | `pack:${Packaging}` | `season:${'leaf' | 'fruit' | 'flower' | 'gourd' | 'drying'}`;
export const CATEGORY_NAME: Record<ResourceCategory, string> = { material: '건축 자재', food: '식량' };

export interface ResourceDef {
  id: string;
  name: string;
  icon: string;
  carry: number;
  carryMale: 'jige' | 'head' | 'arms';
  carryFemale: 'jige' | 'head' | 'arms';
  stored: boolean;
  order: number;
  source: string;
  use: string;
  /** 분류: material 건축 자재(자재 창고) · food 식량(식량 창고, HUD는 합쳐 한 칸 — data/food) */
  category: ResourceCategory;
  /** 자재 창고에서 담는 포장 (없으면 포장 구역에 쌓지 않는다 — 식량·엽전) */
  packaging?: Packaging;
  /** 썩는 빠르기 (하루에 줄어드는 비율) — 아직 쓰지 않는 자리 (부패는 나중에) */
  spoils?: number;
}

export const RESOURCES = [
  { id: 'wood',  name: '목재', icon: '목', carry: 2,  carryMale: 'jige', carryFemale: 'arms', stored: true, order: 0, source: '벌목장', use: '기둥·뼈대·서까래·마루·울타리', category: 'material', packaging: 'bundle' },
  { id: 'stone', name: '석재', icon: '석', carry: 2,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 1, source: '채석장', use: '기단·주춧돌·돌담·우물', category: 'material', packaging: 'crate' },
  { id: 'clay',  name: '흙',   icon: '흙', carry: 3,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 2, source: '흙채취장', use: '벽 바르기·기와 지붕 홍두깨흙', category: 'material', packaging: 'sack' },
  { id: 'straw', name: '볏짚', icon: '짚', carry: 4,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 3, source: '논 수확 (경제 단계) · 시작 자원', use: '초가 지붕·흙벽 짚', category: 'material', packaging: 'bundle' },
  { id: 'rice',  name: '쌀',   icon: '쌀', carry: 4,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 4, source: '논 수확 (경제 단계) · 시작 자원', use: '식량 (가구 식사)', category: 'food' },
  { id: 'tile',  name: '기와', icon: '와', carry: 6,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 5, source: '기와가마 (경제 단계) · 시작 자원', use: '기와 지붕 (창고·관아)', category: 'material', packaging: 'crate' },
  { id: 'meat',  name: '고기', icon: '고', carry: 6,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 6, source: '사냥막', use: '식량 (가구 식사)', category: 'food' },
  { id: 'fish',  name: '생선', icon: '생', carry: 6,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 7, source: '낚시터', use: '식량 (가구 식사)', category: 'food' },
  { id: 'hide',  name: '가죽', icon: '죽', carry: 4,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 8, source: '사냥막 (짐승 손질 부산물, 사냥막에 쌓아 둠)', use: '아직 없음 (나중에)', category: 'material', packaging: 'bundle' },
  // 가구 곳간 식량 (텃밭·닭장 — 운반하지 않고 그 가구가 먹는다 · 식단 다양성)
  { id: 'veg',   name: '채소', icon: '채', carry: 4,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 13, source: '텃밭 (가구 부지)', use: '식량 (그 가구 식사 · 식단 다양성)', category: 'food' },
  { id: 'egg',   name: '달걀', icon: '알', carry: 6,  carryMale: 'jige', carryFemale: 'head', stored: true, order: 14, source: '닭장 (가구 부지)', use: '식량 (그 가구 식사 · 식단 다양성)', category: 'food' },
  { id: 'coin',  name: '엽전', icon: '전', carry: 10, carryMale: 'jige', carryFemale: 'head', stored: true, order: 12, source: '세금·장터 (경제 단계)', use: '아직 없음', category: 'material' },
  // 광석 (data/ores): 광산에서 캔다. 쓰임(제련·엽전·무기)은 나중에 — 지금은 자원 정의만
  { id: 'ore_copper', name: '구리 광석', icon: '동', carry: 4, carryMale: 'jige', carryFemale: 'head', stored: true, order: 9, source: '광산 (구리 광맥)', use: '아직 없음 (제련은 나중에)', category: 'material', packaging: 'crate' },
  { id: 'ore_iron',   name: '철 광석',   icon: '철', carry: 3, carryMale: 'jige', carryFemale: 'head', stored: true, order: 10, source: '광산 (철 광맥)', use: '아직 없음 (제련은 나중에)', category: 'material', packaging: 'crate' },
  { id: 'ore_gold',   name: '금 광석',   icon: '금', carry: 2, carryMale: 'jige', carryFemale: 'head', stored: true, order: 11, source: '광산 (금 광맥)', use: '아직 없음 (제련은 나중에)', category: 'material', packaging: 'crate' },
] as const satisfies readonly ResourceDef[];

export type ResourceId = (typeof RESOURCES)[number]['id'];

/** 창고 자원이 아닌 것 (가구가 따로 가진다) — 점검·툴팁 설명용 */
export const HOUSEHOLD_GOODS = [
  { id: 'water', name: '물', icon: '물', source: '우물 (물 긷기)', use: '가구 물통 → 만족도' },
] as const;

export const RES_BY_ID = Object.fromEntries(RESOURCES.map((r) => [r.id, r])) as Record<ResourceId, (typeof RESOURCES)[number]>;
export const resName = (id: string) => (RES_BY_ID as Record<string, { name: string }>)[id]?.name ?? id;
/** HUD 순서 */
export const RESOURCE_ORDER: ResourceId[] = [...RESOURCES].sort((a, b) => a.order - b.order).map((r) => r.id);

/** 자원의 분류 */
export const categoryOf = (id: ResourceId): ResourceCategory => RES_BY_ID[id].category;

/** 자원의 포장 (자재 창고) */
export const packagingOf = (id: ResourceId): Packaging | undefined => (RES_BY_ID[id] as ResourceDef).packaging;
/** 이 포장을 쓰는 자원들 */
export const resourcesOfPackaging = (p: Packaging): ResourceId[] => RESOURCES.filter((r) => (r as ResourceDef).packaging === p).map((r) => r.id);
