/**
 * 지역별 시작 지형 성격 (data/regions의 land). 지형·자연물·서식 구역 만들기가 이 값을 읽는다.
 * 같은 지역이라도 시드가 다르면 강 자리·산줄기·해안선이 매번 다르다.
 */
export type Side = 'n' | 's' | 'e' | 'w';

export interface LandParams {
  /** 산 비율 0~1: 가장자리 산이 안쪽으로 얼마나 들어오나 (0.4 ≈ 예전 지형) */
  mountain: number;
  /** 산 높이 배율 (1 = 봉우리 약 78m) */
  peak: number;
  /** 산이 더 높게 몰리는 쪽 (예전 지형 = 북쪽 배산) */
  bias: Side;
  /** 안쪽 산줄기 0~1: 맵 안에도 능선이 솟는다 (관동) */
  highland: number;
  /** 평지 구릉 세기 배율 */
  hills: number;
  /** 큰 강 수 · 강폭 배율 */
  rivers: number;
  riverWidth: number;
  /** 개울 수 (산에서 내려와 맵 안에서 끝나는 좁은 물줄기) */
  streams: number;
  /** 바다: 맵 한쪽 (폭 = 맵 한 변 비율) */
  sea?: { side: Side; width: number };
  /** 섬: 사방이 바다, 땅 반지름 (맵 한 변 비율) — 가운데가 높은 화산 */
  island?: number;
  /** 바다에 뜬 작은 섬 수 */
  islets: number;
  /** 숲 밀도·바위 밀도 배율, 침엽수 비율 (낮은 곳 기준 0~1; 높은 곳은 더 많다) */
  forest: number;
  rock: number;
  conifer: number;
  /** 검은 현무암 바위 (제주) */
  darkRock?: boolean;
  /** 기온: 겨울 길이(일) · 추위 수정자 — 아직 데이터만 (계절 효과는 경제·생활 단계에서) */
  climate: { winterDays: number; cold: number };
  /** 짐승·물고기 종 구성: 종별 수용력 배율 (없으면 1, 0이면 그 종 없음) */
  animals: Partial<Record<string, number>>;
  fish: Partial<Record<string, number>>;
}

const base: LandParams = {
  mountain: 0.4, peak: 1, bias: 'n', highland: 0, hills: 1, rivers: 1, riverWidth: 1, streams: 1,
  islets: 0, forest: 1, rock: 1, conifer: 0.55,
  climate: { winterDays: 30, cold: 0 }, animals: {}, fish: {},
};
const L = (o: Partial<LandParams>): LandParams => ({ ...base, ...o });

export const LANDS: Record<string, LandParams> = {
  // 높고 험한 산, 좁은 골짜기, 침엽수, 춥고 겨울이 길다, 큰 짐승
  gwanbuk: L({ mountain: 0.75, peak: 1.35, highland: 0.35, hills: 1.4, riverWidth: 0.75, streams: 3, forest: 1.35, conifer: 0.85, rock: 1.3,
    climate: { winterDays: 45, cold: 0.3 }, animals: { boar: 1.6, deer: 1.5, pheasant: 0.7, hare: 0.8 } }),
  // 서쪽 넓은 평야와 큰 강, 동쪽 산지 (서쪽 바다)
  gwanseo: L({ mountain: 0.35, bias: 'e', hills: 0.7, rivers: 2, riverWidth: 1.4, streams: 1, sea: { side: 'w', width: 0.14 },
    climate: { winterDays: 40, cold: 0.2 }, fish: { carp: 1.3 } }),
  // 평야와 구릉, 한쪽 해안, 바위 많은 언덕
  haeseo: L({ mountain: 0.4, bias: 'e', hills: 1.5, sea: { side: 'w', width: 0.16 }, islets: 2, rock: 2, forest: 0.85,
    climate: { winterDays: 35, cold: 0.1 } }),
  // 큰 강이 흐르는 넓은 분지와 낮은 언덕 — 고른 지형
  gyeonggi: L({ mountain: 0.45, riverWidth: 1.25, hills: 0.9 }),
  // 가파른 산맥이 대부분, 한쪽 끝 좁은 해안, 숲과 바위가 많고 평지가 적다
  gwandong: L({ mountain: 0.8, bias: 'w', peak: 1.25, highland: 0.6, hills: 1.3, riverWidth: 0.7, streams: 3, sea: { side: 'e', width: 0.09 },
    forest: 1.4, rock: 1.6, conifer: 0.75, climate: { winterDays: 40, cold: 0.2 }, animals: { boar: 1.3, deer: 1.2 } }),
  // 완만한 구릉과 고른 평야, 작은 강 여러 개
  hoseo: L({ mountain: 0.3, peak: 0.8, hills: 1.1, rivers: 3, riverWidth: 0.65, streams: 2 }),
  // 넓은 평야와 여러 갈래 강, 해안에 작은 섬들 — 논농사에 좋은 땅
  honam: L({ mountain: 0.22, peak: 0.8, hills: 0.6, rivers: 2, riverWidth: 1.1, streams: 1, sea: { side: 's', width: 0.13 }, islets: 6,
    forest: 0.8, conifer: 0.45, climate: { winterDays: 25, cold: -0.1 } }),
  // 산으로 둘러싸인 넓은 분지와 가운데 큰 강
  yeongnam: L({ mountain: 0.55, peak: 1.15, hills: 0.8, rivers: 1, riverWidth: 1.5, streams: 2 }),
  // 가운데가 높은 화산 섬, 사방이 바다, 검은 바위, 개울뿐 — 바다 낚시
  jeju: L({ mountain: 0, peak: 0.9, hills: 0.9, rivers: 0, streams: 2, island: 0.36, islets: 3, rock: 2.2, darkRock: true, forest: 0.8, conifer: 0.4,
    climate: { winterDays: 15, cold: -0.3 }, animals: { boar: 0.5, deer: 0.3, roe: 1.3 }, fish: { mackerel: 1.4 } }),
};
