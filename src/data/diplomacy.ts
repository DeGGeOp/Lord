/**
 * 외교 (campaign/diplomacy · ui/DiplomacyPanel). 도적·왜구는 여기 들지 않는다 (data/ai diplomacy: false).
 * 관계 점수 −100 ~ 100. 하루에 한 번 아래 요인을 더해 목표 점수를 만들고, 점수는 목표 쪽으로 drift만큼 움직인다.
 */
export type DipState = 'peace' | 'war' | 'truce';

export const DIP_STATES: Record<DipState, { name: string; color: string }> = {
  peace: { name: '평화', color: '#5b7d4a' },
  war: { name: '전쟁', color: '#a32d22' },
  truce: { name: '화친(휴전)', color: '#7a6a3a' },
};

export const DIPLOMACY = {
  /** 관계 점수 범위 · 처음 점수 · 하루에 목표로 다가가는 몫 */
  range: [-100, 100] as [number, number],
  start: 10,
  drift: 0.06,
  /** 관계 요인 (목표 점수에 더한다) */
  factors: {
    /** 땅이 맞닿음 (길로 이어짐) — 국경 다툼 */
    border: -12,
    /** 그 세력이 최근 땅을 넓힘 (지역 하나마다, recentDays 안) */
    expansion: -10,
    recentDays: 240,
    /** 힘 차이: (내 힘 / 그 힘 − 1) × 이 값 — 강한 쪽은 약한 쪽을 얕본다 (음수), 약한 쪽은 강한 쪽을 두려워해 좋게 굴려 한다 */
    power: -14,
    /** 묵은 원한 (전쟁 한 번마다 쌓이고, 하루에 decay씩 잊는다) */
    grudgePerWar: -25,
    grudgeDecay: 0.05,
    /** 같은 적과 싸우는 중 */
    commonEnemy: 20,
    /** 도발 (이유 없는 선전포고·약속 깨기 — 당한 쪽과 지켜본 모두에게) */
    provocation: -30,
    provocationDecay: 0.08,
    /** 성향 (믿음 trust × 이 값) */
    trait: 8,
    /** 오래 평화: 평화 일수 × 이 값 (최대 longPeaceMax) */
    longPeace: 0.05,
    longPeaceMax: 20,
  },
  /**
   * 전쟁 생각 점수 = (−관계) × relW + 힘 차이(내 힘/그 힘 − 1) × powerW + 이웃 보너스 − 이미 하는 전쟁 수 × busyW,
   * × 전략 warLust × 설정 공격성. threshold를 넘으면 (이유를 하나 골라) 선전포고.
   */
  war: { relW: 0.6, powerW: 30, neighbor: 10, busyW: 35, threshold: 40, checkDays: 5, minPeaceDays: 30,
    /** 새 판이 시작되고 이 날까지는 AI끼리도 전쟁을 걸지 않는다 (사람 스무 명 남짓한 고을이 병사 셋에 무너지지 않게) */
    openingDays: 270,
    /** 땅 욕심: 맞닿은 이웃과 평화로운 하루마다 쌓이는 전쟁 생각 · 한도 (힘이 비슷해도 언젠가는 다툰다) */
    restless: 0.08, restlessMax: 45,
    /** 멀수록 덜 친다 (한반도 한 장 지도에서만): 1/50 기준 행군 일수가 nearDays를 넘는 하루마다 뺀다 */
    nearDays: 6, dayW: 2 },
  /** 선전포고 이유 (조건을 만족하는 첫 이유) — 플레이어는 이유 없이도 할 수 있지만 벌점 */
  reasons: [
    { id: 'border', name: '국경 다툼', text: '경계를 두고 다툰 땅을 되찾겠다' },
    { id: 'grudge', name: '묵은 원한', text: '지난 전쟁의 원한을 갚겠다' },
    { id: 'expansion', name: '세력 견제', text: '날로 커지는 세력을 그냥 둘 수 없다' },
    { id: 'insult', name: '모욕', text: '보낸 사신을 욕보였다' },
    { id: 'claim', name: '옛 땅 회복', text: '본디 우리 고을이던 땅을 돌려받겠다' },
  ],
  /** 이유 없는 선전포고 벌점: 상대 관계 · 다른 모든 세력 관계 */
  noReasonPenalty: { target: -40, others: -15 },
  /**
   * 전쟁 피로: 하루에 쌓이는 값(전쟁 하나마다) · 전투에서 잃은 병사 한 명마다 · 잃은 지역 하나마다.
   * offerAt을 넘으면 화친을 청한다 (플레이어에게는 한지 편지). 받아들이면 휴전 truceDays.
   */
  weariness: { perDay: 0.25, perLoss: 1.2, perRegion: 25, offerAt: 60, decay: 0.4, offerGapDays: 20 },
  truceDays: 240,
  /** AI가 화친 제안을 받아들이는 기준: 상대 피로 + 관계/2 > acceptAt */
  acceptAt: 35,
  /** 교류(무역·사절) — 준비 중 자리 */
  exchangeReady: false,
};
