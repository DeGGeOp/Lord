/**
 * AI 난이도 · 공격성 · 새 게임 설정 기본값 (campaign/ai · ui/RegionSelect).
 * AI는 플레이어와 같은 시작 조건으로 시작하고 덤을 받지 않는다. 대신 성장 배율 수정자 'ai.growth'가 생산에 곱해진다
 * (사람이 직접 짓고 나르는 플레이어를 간추린 셈이 따라잡기 쉬워서, 1보다 작게 둔다).
 */
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Aggression = 'low' | 'normal' | 'high';

export const AI_LEVELS = {
  difficulty: {
    easy: { name: '쉬움', growth: 0.65 },
    normal: { name: '보통', growth: 0.8 },
    hard: { name: '어려움', growth: 0.95 },
  } as Record<Difficulty, { name: string; growth: number }>,
  aggression: {
    low: { name: '온순', war: 0.6 },
    normal: { name: '보통', war: 1 },
    high: { name: '호전', war: 1.5 },
  } as Record<Aggression, { name: string; war: number }>,
  /** AI 세력 수 (플레이어 빼고, 나머지 지역은 주인 없는 고을) */
  aiCount: { min: 1, max: 8, def: 8 },
  /** 유예 기간 (게임 날): 이 동안은 누구도 플레이어에게 선전포고하지 않는다 */
  graceDays: 120,
};

export interface CampaignSettings {
  aiCount: number;
  difficulty: Difficulty;
  aggression: Aggression;
  graceDays: number;
  bandits: boolean;
  waegu: boolean;
  /** 한반도 한 장 지도의 크기 id (data/worldSizes). 없으면 지역별 지도 */
  world?: string;
  /** false면 크기에 맞춘 전쟁 시기 보정을 끈다 */
  tune?: boolean;
}

export const DEFAULT_SETTINGS: CampaignSettings = {
  aiCount: AI_LEVELS.aiCount.def, difficulty: 'normal', aggression: 'normal', graceDays: AI_LEVELS.graceDays, bandits: true, waegu: true,
};
