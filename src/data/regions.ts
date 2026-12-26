import type { ResourceId } from './resources';
import { LANDS, type LandParams } from './land';
import type { OreId } from './ores';

/**
 * 새 게임 지역 (조선 8도 + 제주). 지역을 고르면 그 세력이 플레이어 세력이 된다.
 * 설명·장점·단점은 아직 자리만 (데이터만 채우면 지역 선택 화면에 나온다).
 * 지형 성격(land)은 지역별 시작 지형에서, 시작 자원 보정(startBonus)은 시작 조건에서 쓴다.
 */
export interface RegionDef {
  id: string;
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  /** 플레이어 세력 (data/factions) */
  faction: string;
  /** 지형 성격 한 줄 (사람이 읽는 글) */
  landText: string;
  /** 지형 성격 (지형 만들기 값 — data/land) */
  land: LandParams;
  /** 시작 자원 보정: 기본 시작 자원에 더한다 (지금은 모두 0 — 구조만) */
  startBonus: Partial<Record<ResourceId, number>>;
  /** 광맥 생길 확률 보정 (data/ores chance에 더한다) — 해서·관북·관동만 값, 나머지 0 */
  oreBonus: Record<OreId, number>;
  /** 지도 바탕색 (옅은 흙빛·붉은빛·청록빛) */
  mapColor: string;
}

const ZERO_BONUS: Partial<Record<ResourceId, number>> = { wood: 0, stone: 0, clay: 0, straw: 0, tile: 0, rice: 0, fish: 0, meat: 0 };
const PLACEHOLDER = '선택 지역에 관한 내용';
/** 광맥 확률 보정: 해서는 광업이 발달한 고장 (+), 관북·관동은 산이 많아 조금, 나머지는 아직 0 (제주 등 − 값은 나중에) */
const ORE_BONUS: Record<string, Record<OreId, number>> = {
  haeseo: { copper: 0.15, iron: 0.2, gold: 0.1 },
  // 산이 많은 관북·관동은 조금 (해서보다 작게)
  gwanbuk: { copper: 0.08, iron: 0.12, gold: 0.06 },
  gwandong: { copper: 0.1, iron: 0.1, gold: 0.06 },
};

export const REGIONS: RegionDef[] = [
  { id: 'gwanbuk', name: '관북', faction: 'gwanbuk', mapColor: '#c9cdb4', landText: '높고 험한 산, 좁은 골짜기, 침엽수 숲. 춥고 겨울이 길다' },
  { id: 'gwanseo', name: '관서', faction: 'gwanseo', mapColor: '#dcc59a', landText: '서쪽은 넓은 평야와 큰 강, 동쪽은 산지' },
  { id: 'haeseo', name: '해서', faction: 'haeseo', mapColor: '#dfb7a4', landText: '평야와 구릉, 한쪽에 해안. 바위 많은 언덕' },
  { id: 'gyeonggi', name: '경기', faction: 'gyeonggi', mapColor: '#e3cf9c', landText: '큰 강이 흐르는 넓은 분지와 낮은 언덕' },
  { id: 'gwandong', name: '관동', faction: 'gwandong', mapColor: '#b7c9b8', landText: '가파른 산맥, 한쪽 끝에 좁은 해안. 숲과 바위가 많다' },
  { id: 'hoseo', name: '호서', faction: 'hoseo', mapColor: '#d6bf96', landText: '완만한 구릉과 고른 평야, 작은 강 여러 개' },
  { id: 'honam', name: '호남', faction: 'honam', mapColor: '#e0b9a6', landText: '넓은 평야와 여러 갈래 강, 해안에 작은 섬들' },
  { id: 'yeongnam', name: '영남', faction: 'yeongnam', mapColor: '#b9cbbd', landText: '산으로 둘러싸인 넓은 분지와 가운데 큰 강' },
  { id: 'jeju', name: '제주', faction: 'jeju', mapColor: '#d8c39c', landText: '가운데가 높은 화산 섬, 사방이 바다, 검은 바위' },
].map((r) => ({ ...r, land: LANDS[r.id], description: PLACEHOLDER, pros: [], cons: [], startBonus: { ...ZERO_BONUS }, oreBonus: ORE_BONUS[r.id] ?? { copper: 0, iron: 0, gold: 0 } }));

/** 예전 세이브(지역 없음)는 경기로 본다 */
export const DEFAULT_REGION = 'gyeonggi';

export function region(id?: string): RegionDef {
  return REGIONS.find((r) => r.id === id) ?? REGIONS.find((r) => r.id === DEFAULT_REGION)!;
}
