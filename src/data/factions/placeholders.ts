import type { FactionDef } from './types';

/**
 * 지역과 이어진 자리표시 세력 (수정자 없음). 지역 성격이 정해지면 수정자를 채우거나 따로 파일로 뺀다.
 * 해서·호남은 각자 파일(수정자 있음).
 */
const empty = (id: string, name: string): FactionDef => ({ id, name, description: '', modifiers: [] });

export const PLACEHOLDER_FACTIONS: FactionDef[] = [
  {
    id: 'gwanbuk', name: '관북',
    description: '방어 건물 내구도 +30% (관아·연무장과 부속 건물 — data/combat building.defensive)',
    modifiers: [{ key: 'building.hp.defense', op: 'mul', value: 1.3 }],
  },
  empty('gwanseo', '관서'),
  empty('gyeonggi', '경기'),
  empty('gwandong', '관동'),
  empty('hoseo', '호서'),
  {
    id: 'yeongnam', name: '영남',
    description: '농민병 전투력 +30%, 훈련 시간 −25% (포졸에 적용)',
    modifiers: [
      { key: 'unit.podol.attack', op: 'mul', value: 1.3 },
      { key: 'military.trainTime.podol', op: 'mul', value: 0.75 },
    ],
  },
  empty('jeju', '제주'),
];
