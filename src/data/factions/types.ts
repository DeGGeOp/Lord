/**
 * 수정자: 건물·유닛·자원 계산은 모두 이것을 거친다.
 * key 예: 'yield.stone' (채집 속도), 'carry.stone' (한 번에 나르는 양)
 */
export interface Modifier {
  key: string;
  op: 'mul' | 'add';
  value: number;
}

export interface FactionDef {
  id: string;
  name: string;
  description: string;
  modifiers: Modifier[];
}
