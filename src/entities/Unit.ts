import type { ResourceId } from '../data/resources';

/**
 * 일꾼. 순수 데이터 — 저장 대상.
 * gather: 채집 거점(home)에 배정되어 노드에서 캐 온다
 * haul: 창고(home)에 딸려 임시 저장 건물에서 창고로 나른다
 */
export type UnitRole = 'gather' | 'haul';

export type UnitState =
  | 'idle'      // 다음 일을 고른다
  | 'toNode'    // 노드로 걷는 중
  | 'work'      // 캐는 중 (망치질)
  | 'toHome'    // 지고 돌아오는 중
  | 'toPickup'  // (운반) 가지러 가는 중
  | 'toStore'   // (운반) 창고로 나르는 중
  | 'wait';     // 대기 (waitReason)

export type WaitReason = 'full' | 'noNode' | 'noWork' | 'storeFull';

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
}
