import type { ResourceId } from '../data/resources';
import type { Sex } from '../data/appearance/types';
import type { CarryStyle } from '../data/carry/types';

/**
 * 일꾼. 순수 데이터 — 저장 대상.
 * gather: 채집 거점(home)에 배정되어 노드에서 캐 온다
 * haul: 창고(home)에 딸려 임시 저장 건물에서 창고로 나른다
 */
export type UnitRole = 'gather' | 'haul' | 'child' | 'villager' | 'cart' | 'test';

export type UnitState =
  | 'idle'      // 다음 일을 고른다
  | 'toNode'    // 노드로 걷는 중
  | 'work'      // 캐는 중 (망치질)
  | 'toHome'    // 지고 돌아오는 중
  | 'toPickup'  // (운반) 가지러 가는 중
  | 'toStore'   // (운반) 창고로 나르는 중
  | 'wait'      // 대기 (waitReason)
  | 'wander'    // (아이·쉬는 주민) 돌아다니는 중
  | 'load'      // 싣는 중 (act)
  | 'unload';   // 내리는 중 (act)

export type WaitReason = 'full' | 'noNode' | 'noWork' | 'storeFull';

export interface CarryAct {
  kind: 'load' | 'unload';
  style: CarryStyle;
  res: ResourceId;
  /** 싣고 내리는 양 */
  amt: number;
  /** 올리고 내리는 조각 수 */
  items: number;
  /** 지게(그릇)를 내려 받치는 단계가 있는가 (이미 받쳐 두었으면 false) */
  set: boolean;
}

export interface UnitStateData {
  id: number;
  role: UnitRole;
  /** 소속 건물 uid */
  home: number;
  x: number;
  z: number;
  state: UnitState;
  /** 노드 id 또는 건물 uid */
  target?: number;
  timer: number;
  carry?: { res: ResourceId; amt: number };
  waitReason?: WaitReason;
  /** 싣기·내리기 진행 (state load/unload) — 진행 시각은 timer */
  act?: CarryAct;
  /** 성별·나이 (없으면 예전 데이터 → personDefaults) */
  sex?: Sex;
  age?: number;
  /** 외형 색 시드 */
  seed?: number;
  /** 돌아다니는 중심 (아이·쉬는 주민) */
  cx?: number;
  cz?: number;
  /** 돌아다니는 목적지 */
  tx?: number;
  tz?: number;
  /** 뛰어다니는 중 (아이) */
  run?: boolean;
  /** 탈것 (data/vehicles id) — 있으면 수레 이동 */
  vehicle?: string;
  /** 길찾기 없이 곧장 걷는다 (디버그 속도 비교) */
  direct?: boolean;
  /** 발밑 지면을 이것으로 친다 (디버그 속도 비교) */
  surface?: import('../data/roads').Surface;
  /** 가구 id (주민) */
  household?: number;
  /** 배우자 unit id */
  spouse?: number;
  /** 부모 unit id (형제·부모와는 맺어지지 않는다) */
  mother?: number;
  father?: number;
  /** 성씨 (가구를 새로 꾸릴 때) */
  surname?: string;
}
