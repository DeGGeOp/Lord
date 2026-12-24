/** 부대 (systems/MilitarySystem) — 순수 데이터, 저장 대상 */
export interface SquadState {
  id: number;
  /** 병종 (data/units) */
  unit: string;
  members: number[];
  /** 진형 가운데 · 앞쪽 방향 · 가로 폭 (m) */
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  formation: 'line' | 'square';
  /** 딸린 연무장 uid */
  camp: number;
  /** 명령 받은 자리 (이동 중·대기) — 없으면 연무장 대기 */
  ordered?: boolean;
  /** 분대장 (data/military squad.leader 신분 부대원) */
  leader?: number;
}
