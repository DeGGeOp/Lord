import type { ResourceId } from '../resources';

/**
 * 왜구 (systems/WaeguSystem). 바다가 닿는 지역(data/land sea · island)에만 온다.
 * 지역 위협일 뿐 세력이 아니다 — 외교(관계·전쟁·화친) 대상이 아니고, 땅을 차지하지 않는다.
 * 다른 세력처럼 FactionController 명령으로만 움직인다 (무리 모으기 · 건물 공격 · 거두기).
 * 숫자는 모두 여기서 정한다. 능력치는 data/units.ts waegu · waeguGung, 외형은 data/appearance/waegu.ts.
 */
export const WAEGU = {
  faction: 'waegu',
  name: '왜구',
  /** 외교에 들지 않음 (data/diplomacy가 이 세력을 건너뛴다) */
  diplomacy: false,
  /** 생각하는 주기 (초) */
  think: 2,

  /** 첫 습격: 게임 시작(또는 예전 저장을 불러온 때)에서 이만큼 뒤 (게임 날) */
  firstDay: 10,
  /**
   * 습격 간격 (게임 날) = base ÷ (1 + 가구 수 × perHousehold + 창고 재고 ÷ stockRef), min ~ base 사이.
   * 그 날이 오는 철(seasons 밖, 겨울)이면 다음 철 첫날로 미룬다.
   */
  interval: { base: 14, min: 6, perHousehold: 0.04, stockRef: 900 },
  /** 오는 철 (0 봄 · 1 여름 · 2 가을 · 3 겨울) — 바람이 거센 겨울에는 바다를 건너지 않는다 */
  seasons: [0, 1, 2],
  /** 한 해 · 한 철 (게임 날) — SaveSlots·ExamSystem과 같은 달력 */
  year: 120,
  season: 30,

  /** 한 번에 오는 수 = base + 가구 수 × perHousehold (max까지). 그중 bowFrac은 활잡이 */
  size: { base: 6, perHousehold: 0.35, max: 16 },
  bowFrac: 0.35,
  unit: 'waegu',
  bowUnit: 'waeguGung',
  /** 마을 안 우리 병사가 (습격 수 × 이 배) 이상이면 그 철은 건너뛴다 · 미루는 날 수 */
  postponeRatio: 1.5,
  postponeDays: 3,

  /** 내리는 곳: 바닷가 뭍 (바다 깊이 landBand m 안쪽), 관아에서 minDist~maxDist m. 배는 바다 쪽으로 shipOut m 떠 있다 */
  landing: { landBand: [-14, -4] as [number, number], minDist: 140, maxDist: 520, tries: 160, shipOut: 26 },
  /** 배가 들어오는 / 떠나는 시간 (초) · 들어오는 거리 (m) */
  ship: { arriveSec: 20, leaveSec: 24, travel: 160 },

  /** 목표 점수 = 약탈할 재고 × lootWeight − 근처(guardRadius) 우리 병사 × guardPenalty − 내린 곳에서 거리 × distPenalty */
  target: { lootWeight: 1, guardPenalty: 30, guardRadius: 40, distPenalty: 0.08 },
  /** 막힘: stuckSec초 동안 stuckDist m도 못 움직이면 (지형에 막힘) 물러난다 / 물러나는 중이면 배에 탄 것으로 본다 */
  stuckSec: 20,
  stuckDist: 3,
  /** 배 쪽으로 물러날 때 이만큼(m) 안이면 배에 오른 것으로 본다 */
  boardRadius: 10,

  /** 약탈품 값 (목표 고르기·알림 — 엽전 1 기준, 도적과 같은 표를 쓴다) */
  value: { coin: 1, rice: 1, meat: 1.2, fish: 1, egg: 1, veg: 0.6, ore_gold: 4, ore_iron: 1.5, ore_copper: 1.2, tile: 0.6, hide: 1.4, wood: 0.3, stone: 0.2, straw: 0.15, clay: 0.1 } as Partial<Record<ResourceId, number>>,
};

/**
 * 지역 위협 켜기/끄기 (새 게임 설정 — 8단계에서 새 게임 화면에 단추가 생긴다. 지금은 F4 → AI 칸).
 * 저장에 들어간다 (state.threats).
 */
export const THREATS_DEFAULT = { bandits: true, waegu: true };
