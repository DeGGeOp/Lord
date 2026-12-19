import type { ResourceId } from '../data/resources';
import type { Sex } from '../data/appearance/types';

/**
 * 일꾼. 순수 데이터 — 저장 대상.
 * gather: 채집 거점(home)에 배정되어 노드에서 캐 온다
 * haul: 창고(home)에 딸려 임시 저장 건물에서 창고로 나른다
 */
export type UnitRole = 'gather' | 'haul' | 'child' | 'villager';

export type UnitState =
  | 'idle'      // 다음 일을 고른다
  | 'toNode'    // 노드로 걷는 중
  | 'work'      // 캐는 중 (망치질)
  | 'toHome'    // 지고 돌아오는 중
  | 'toPickup'  // (운반) 가지러 가는 중
  | 'toStore'   // (운반) 창고로 나르는 중
  | 'wait'      // 대기 (waitReason)
  | 'wander';   // (아이·쉬는 주민) 돌아다니는 중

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
}
