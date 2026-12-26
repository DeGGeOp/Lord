import type { ResourceId } from '../resources';

/**
 * 도적 무리 (systems/BanditSystem). 도적 세력은 다른 세력처럼 FactionController 명령으로만 움직인다
 * (무리 모으기 · 산채 세우기 · 건물 공격 · 물러나기). 숫자는 모두 여기서 정한다.
 * 외형은 data/appearance/dojeok.ts, 능력치는 data/units.ts dojeok, 산채 건물은 data/buildings/sanchae.ts.
 */
export const BANDITS = {
  /** 세력 id (data/combat hostile — 플레이어와 다른 세력은 모두 적) · 이름 */
  faction: 'bandit',
  name: '도적',
  /** 지역 위협일 뿐 세력이 아니다 — 외교(관계·전쟁·화친) 대상이 아니고, 땅을 차지하지 않는다 */
  diplomacy: false,
  /** 병종 (data/units) */
  unit: 'dojeok',
  /** 생각하는 주기 (초) */
  think: 2,

  den: {
    /** 산채 건물 (data/buildings) */
    building: 'sanchae',
    /** 지도 가장자리에서 이만큼 안쪽 띠 (m) 안에서 고른다 */
    edgeBand: [40, 120] as [number, number],
    /** 우리 마을(관아)에서 적어도 / 많아야 이만큼 (m) */
    minDist: 260,
    maxDist: 460,
    /** 산채가 처음 서는 때: 게임 시작(또는 예전 저장을 불러온 때)에서 이만큼 뒤 (게임 날). 첫 집과 일터가 선 뒤에 온다 */
    firstDay: 14,
    /** 처음 도적 수 · 하루에 느는 수 · 가장 많은 수 (약탈품이 쌓이면 늘어난다: perLoot 자원당 1명) */
    men: 8,
    growPerDay: 1,
    maxMen: 14,
    perLoot: 60,
    maxMenCap: 24,
    /** 산채를 지키는 사람 (보이는 무리, 진형 유지) */
    guards: 4,
    /** 산채가 부서지면: 약탈품 중 돌려받는 몫 · 습격이 멈추는 날 수 (그 뒤 다른 곳에 새 산채) */
    returnFrac: 0.5,
    pauseDays: 6,
  },

  raid: {
    /** 첫 습격까지 (산채가 선 뒤 게임 날) */
    firstDelay: 8,
    /**
     * 습격 간격 (게임 날) = base ÷ (1 + 가구 수 × perHousehold + 창고 재고 ÷ stockRef), min ~ base 사이.
     * 마을이 크고 쌓인 것이 많을수록 자주 온다.
     */
    base: 12,
    min: 5,
    perHousehold: 0.05,
    stockRef: 600,
    /** 한 번에 오는 수 = base + 가구 수 × perHousehold (산채에 남은 도적 수 안에서) */
    size: { base: 3, perHousehold: 0.4, max: 12 },
    /** 마을 안 우리 병사가 (습격 수 × 이 배) 이상이면 미룬다 · 미루는 날 수 */
    postponeRatio: 1.2,
    postponeDays: 2,
    /** 고립된 건물: 다른 우리 건물이 이 거리(m) 안에 없음 */
    isolatedRadius: 35,
    /**
     * 목표 점수: 약탈할 재고 × lootWeight + 고립 보너스 − 근처 우리 병사 × guardPenalty − 산채에서 거리 × distPenalty − 남은 내구도 비율 × hpPenalty
     * guardRadius 안의 병사를 센다.
     */
    lootWeight: 1,
    isolatedBonus: 60,
    guardPenalty: 40,
    guardRadius: 40,
    distPenalty: 0.05,
    hpPenalty: 20,
    /**
     * 막힘: 무리가 stuckSec초 동안 stuckDist m도 못 움직이면 (지형에 막힘) —
     * 물러나는 중이면 숲으로 빠져나간 것으로 보고 산채로 거둔다, 가는 중이면 물러난다
     */
    stuckSec: 20,
    stuckDist: 3,
  },

  /** 약탈품 값 (목표 고르기·알림 — 엽전 1 기준) */
  value: { coin: 1, rice: 1, meat: 1.2, fish: 1, egg: 1, veg: 0.6, ore_gold: 4, ore_iron: 1.5, ore_copper: 1.2, tile: 0.6, hide: 1.4, wood: 0.3, stone: 0.2, straw: 0.15, clay: 0.1 } as Partial<Record<ResourceId, number>>,
};
