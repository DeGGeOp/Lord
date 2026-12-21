import type { FactionDef } from './types';

/**
 * 지역과 이어진 자리표시 세력 (수정자 없음). 지역 성격이 정해지면 수정자를 채우거나 따로 파일로 뺀다.
 * 해서·호남은 각자 파일(수정자 있음).
 */
const empty = (id: string, name: string): FactionDef => ({ id, name, description: '', modifiers: [] });

export const PLACEHOLDER_FACTIONS: FactionDef[] = [
  empty('gwanbuk', '관북'),
  empty('gwanseo', '관서'),
  empty('gyeonggi', '경기'),
  empty('gwandong', '관동'),
  empty('hoseo', '호서'),
  empty('yeongnam', '영남'),
  empty('jeju', '제주'),
];
