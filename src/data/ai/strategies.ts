/**
 * 지역별 AI 성장 전략 (campaign/ai). 같은 시작 조건 · 치트 없음 — 고르는 무게만 다르다.
 * 새 판마다 무게에 ±jitter 비율로 흔들어 같은 지역이라도 조금씩 다르게 자란다 (세력 시드).
 *
 * build: 짓기 무게 (건물 id · 'field:paddy' · 'field:dryfield' · 'house' = 초가집)
 * labor: 일꾼 나누기 무게 (먹을 것이 넉넉할 때 — 모자라면 먹을거리 일이 먼저)
 * research: 배우는 차례 (data/research id — 앞의 것부터, 갖춘 조건을 따라)
 * military: 태세 · 사람 가운데 병사 비율 목표 · 전쟁 생각 배율
 * wall: 고을 성벽 우선순위 (1 보통) — 클수록 사람이 적을 때 일찍 시작하고 더 많은 사람을 보낸다 (해안 고을은 data/siegeWar coast배)
 * diplomacy: 성향 — 믿음(관계가 오르는 속도), 의리(약속 깨기를 싫어함), 확장욕(땅 욕심), 고립(제주: 남 일에 덜 끼어든다)
 */
export type Stance = 'defensive' | 'balanced' | 'aggressive';
export interface Strategy {
  focus: string;
  build: Record<string, number>;
  labor: Record<string, number>;
  research: string[];
  wall: number;
  military: { stance: Stance; soldierFrac: number; warLust: number };
  diplomacy: { trust: number; honor: number; expansion: number; isolation?: number };
}

const S = (s: Strategy) => s;

export const STRATEGIES: Record<string, Strategy> = {
  honam: S({
    focus: '농업 — 논밭을 넓혀 곡식을 쌓는다',
    build: { 'field:paddy': 5, 'field:dryfield': 2, house: 3, granary: 2, lumber_camp: 1.5, fishing_hut: 1.5, quarry: 1, yeonmujang: 0.6, seodang: 0.6 },
    labor: { 'field:paddy': 3, 'field:dryfield': 1.5, fishing_hut: 1, lumber_camp: 1, quarry: 0.6 },
    research: ['compost', 'farm_tools', 'irrigation', 'transplant', 'double_crop', 'tools', 'militia_drill', 'palisade_earth', 'rammed_earth', 'siege_tools', 'masonry', 'ferry', 'moat', 'fortress', 'arch_bridge'],
    wall: 0.45,
    military: { stance: 'defensive', soldierFrac: 0.1, warLust: 0.7 },
    diplomacy: { trust: 1.1, honor: 1, expansion: 0.7 },
  }),
  yeongnam: S({
    focus: '의병·방어 — 병사를 일찍 기르고 지킨다',
    build: { yeonmujang: 2.5, house: 3, 'field:paddy': 2.5, lumber_camp: 1.5, quarry: 1.5, granary: 1, hunting_lodge: 1 },
    labor: { 'field:paddy': 2, lumber_camp: 1, quarry: 1, hunting_lodge: 1 },
    research: ['militia_drill', 'tools', 'palisade_earth', 'rammed_earth', 'bow_shop', 'masonry', 'fortress', 'moat', 'ongseong', 'ferry', 'compost', 'siege_tools', 'beacon'],
    wall: 1.8,
    military: { stance: 'defensive', soldierFrac: 0.2, warLust: 0.9 },
    diplomacy: { trust: 0.9, honor: 1.3, expansion: 0.8 },
  }),
  gyeonggi: S({
    focus: '상업·학문 — 장시와 서당',
    build: { seodang: 1.5, house: 3.5, 'field:paddy': 3, 'field:dryfield': 2, fishing_hut: 2, storehouse: 1, lumber_camp: 1.2, quarry: 1, granary: 1, yeonmujang: 0.8 },
    labor: { 'field:paddy': 2.5, 'field:dryfield': 1.5, fishing_hut: 1.5, lumber_camp: 1, quarry: 1 },
    research: ['cheonjamun', 'cart', 'market', 'hopae', 'seodang_expand', 'coin', 'ferry', 'hyanggyo', 'militia_drill', 'palisade_earth', 'rammed_earth', 'tools', 'siege_tools', 'masonry', 'fortress', 'ongseong', 'arch_bridge'],
    wall: 0.55,
    military: { stance: 'balanced', soldierFrac: 0.12, warLust: 1 },
    diplomacy: { trust: 1.2, honor: 1, expansion: 1 },
  }),
  haeseo: S({
    focus: '광업·공예 — 광산과 채석장',
    build: { mine: 2, quarry: 2, lumber_camp: 1.5, house: 3, 'field:dryfield': 3.5, 'field:paddy': 2, fishing_hut: 1.5, storehouse: 1.2, yeonmujang: 0.8 },
    labor: { mine: 1, quarry: 1, lumber_camp: 1, 'field:dryfield': 2.5, 'field:paddy': 1.5, fishing_hut: 1.5 },
    research: ['tools', 'smithy', 'masonry', 'palisade_earth', 'smelter', 'rammed_earth', 'militia_drill', 'compost', 'siege_tools', 'pulley', 'fortress', 'ferry', 'catapult', 'crane', 'arch_bridge'],
    wall: 1,
    military: { stance: 'balanced', soldierFrac: 0.12, warLust: 1 },
    diplomacy: { trust: 1, honor: 1, expansion: 1 },
  }),
  gwanbuk: S({
    focus: '변경·사냥 — 사냥막과 굳센 병사',
    build: { hunting_lodge: 2.5, lumber_camp: 1.5, yeonmujang: 1.8, house: 3, 'field:dryfield': 2.5, 'field:hwajeon': 1.2, quarry: 1, granary: 1 },
    labor: { hunting_lodge: 2, 'field:dryfield': 1.5, 'field:hwajeon': 1.2, lumber_camp: 1.2 },
    research: ['militia_drill', 'palisade_earth', 'herbs', 'farm_tools', 'terrace_field', 'rammed_earth', 'siege_tools', 'ferry', 'tools', 'bow_shop', 'masonry', 'fortress', 'moat', 'catapult', 'ondol', 'beacon'],
    wall: 2,
    military: { stance: 'aggressive', soldierFrac: 0.15, warLust: 0.8 },
    diplomacy: { trust: 0.8, honor: 1, expansion: 1 },
  }),
  gwanseo: S({
    focus: '교역·길 — 수레와 장시',
    build: { house: 3.2, 'field:paddy': 2.5, lumber_camp: 1.5, storehouse: 1.5, quarry: 1.2, fishing_hut: 1, yeonmujang: 1 },
    labor: { 'field:paddy': 2, lumber_camp: 1.2, quarry: 1, fishing_hut: 1 },
    research: ['cart', 'tools', 'market', 'palisade_earth', 'rammed_earth', 'militia_drill', 'ferry', 'siege_tools', 'compost', 'masonry', 'fortress', 'inn'],
    wall: 1,
    military: { stance: 'balanced', soldierFrac: 0.13, warLust: 1.1 },
    diplomacy: { trust: 1.1, honor: 0.9, expansion: 1.1 },
  }),
  gwandong: S({
    focus: '임업·어업 — 벌목장과 낚시터',
    build: { lumber_camp: 2.5, fishing_hut: 2, house: 3, 'field:dryfield': 2, 'field:hwajeon': 1.6, quarry: 1.2, hunting_lodge: 1, yeonmujang: 0.8 },
    labor: { lumber_camp: 2, fishing_hut: 1.5, 'field:dryfield': 1.2, 'field:hwajeon': 1, hunting_lodge: 0.8 },
    research: ['tools', 'palisade_earth', 'rammed_earth', 'straw_craft', 'masonry', 'militia_drill', 'farm_tools', 'terrace_field', 'fortress', 'compost', 'ongseong', 'ferry', 'siege_tools'],
    wall: 1.5,
    military: { stance: 'defensive', soldierFrac: 0.11, warLust: 0.8 },
    diplomacy: { trust: 1, honor: 1.1, expansion: 0.8 },
  }),
  hoseo: S({
    focus: '학문·양반 — 서당과 기와집',
    build: { seodang: 1.6, house: 3.5, 'field:paddy': 3, 'field:dryfield': 2, fishing_hut: 1.5, hunting_lodge: 1.2, lumber_camp: 1.2, quarry: 1, granary: 1, yeonmujang: 0.7 },
    labor: { 'field:paddy': 2.5, 'field:dryfield': 1.5, fishing_hut: 1.2, hunting_lodge: 1, lumber_camp: 1, quarry: 0.8 },
    research: ['cheonjamun', 'compost', 'seodang_expand', 'palisade_earth', 'hyanggyo', 'rammed_earth', 'tile_kiln', 'hopae', 'seowon', 'militia_drill', 'siege_tools', 'tools', 'masonry', 'arch_bridge', 'fortress', 'ferry'],
    wall: 0.8,
    military: { stance: 'defensive', soldierFrac: 0.1, warLust: 0.8 },
    diplomacy: { trust: 1.2, honor: 1.2, expansion: 0.7 },
  }),
  jeju: S({
    focus: '어업·목축·고립 — 바다를 지키며 홀로 자란다',
    build: { fishing_hut: 3, house: 3, 'field:dryfield': 2.5, hunting_lodge: 1.2, lumber_camp: 1, quarry: 1.2, yeonmujang: 0.8 },
    labor: { fishing_hut: 2.5, 'field:dryfield': 1.5, hunting_lodge: 1 },
    research: ['herbs', 'straw_craft', 'ferry', 'compost', 'palisade_earth', 'rammed_earth', 'shipping', 'militia_drill', 'tools', 'masonry', 'fortress', 'siege_tools'],
    wall: 1,
    military: { stance: 'defensive', soldierFrac: 0.12, warLust: 0.5 },
    diplomacy: { trust: 0.8, honor: 1, expansion: 0.4, isolation: 0.5 },
  }),
};

/** 무게 흔들기 (±비율) */
export const STRATEGY_JITTER = 0.25;
