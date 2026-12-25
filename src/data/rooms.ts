import type { BuildingDef, VariantDef } from './buildings/types';

/**
 * 칸 용도와 실내 바닥.
 * 변형 데이터 bayUses(정면 칸 순서, ㄱ자는 몸채 칸 뒤에 날개채 칸)로 정하고, 없으면 기본 용도표를 쓴다.
 */
export type RoomUse = 'room' | 'kitchen' | 'hall' | 'barn';

export const ROOM_NAME: Record<RoomUse, string> = { room: '방', kitchen: '부엌', hall: '대청·마루', barn: '헛간' };

/** 바닥 (기단 윗면 기준 높이, m) */
export const FLOORS = {
  /** 방: 구들장 → 흙 → 장판. 문지방 높이까지 올라온다 */
  room: { rise: 0.4, stone: 0.12, earth: 0.24, paper: 0.012 },
  /** 부엌: 낮은 흙바닥 (기단 윗면과 거의 같다) + 방 쪽 벽 밑 아궁이 하나 + 부뚜막 */
  kitchen: { rise: 0.02, agungi: { w: 0.7, h: 0.42, d: 0.32 }, budumak: { w: 1.25, h: 0.55, d: 0.62 } },
  /** 헛간: 다진 흙 */
  barn: { rise: 0.02 },
  /** 구들장 한 장 크기 (m) */
  slab: 0.62,
};

/** 방 하나 = 칸 묶음 */
export interface RoomPlan { use: RoomUse; bays: number[] }
/**
 * 칸막이 벽 종류.
 * kitchen = 아궁이 벽 + 정면 쪽 끝에 작은 샛문 (부엌 ↔ 방). door = 가운데 방문 / wall = 막힌 벽 / tallDoor = 분합문
 */
export type PartitionKind = 'kitchen' | 'door' | 'wall' | 'tallDoor';
export interface PartitionPlan { between: [number, number]; kind: PartitionKind }
/** 부엌 벽 샛문 폭 (칸막이 한 칸, 문짝은 이보다 좁다) */
export const KITCHEN_DOOR_BAY = 1.25;

/** 칸막이 창호: 두 칸 용도 쌍 → 칸막이 종류 (문 = 작은 방문) */
export const PARTITION: Record<string, PartitionKind | 'none'> = {
  'room|room': 'door',
  'kitchen|room': 'kitchen',
  'hall|room': 'tallDoor',
  'barn|barn': 'none',   // 헛간·창고는 칸막이 없이 트였다
  'barn|room': 'wall',
  'barn|kitchen': 'wall',
  'hall|kitchen': 'door',
  'hall|hall': 'none',   // 대청 칸끼리는 트였다
  'barn|hall': 'door',
  'kitchen|kitchen': 'door',
};

/** 문으로 드나들기 */
export const ENTRY = {
  /** 문 바깥 출입점: 문 앞으로 (m) — 마루가 있으면 마루 위 */
  outDist: 0.55,
  /** 실내 점: 문 안쪽으로 (m) */
  inDist: 0.8,
  /** 댓돌에서 신발 벗기 (멈춤) */
  shoes: true,
  shoesTime: [0.6, 1.1] as [number, number],
};

/** 예전 변형(용도 없음) 기본 용도표 */
export function defaultBayUses(def: BuildingDef, v: VariantDef, bays: number, wingBays: number): RoomUse[] {
  const role = def.role.type;
  if (role !== 'housing' && role !== 'hq') return Array(bays + wingBays).fill('barn');
  if (role === 'hq') return Array(bays + wingBays).fill('room');
  const out: RoomUse[] = Array(bays + wingBays).fill('room');
  out[0] = 'kitchen';
  if (v.plan.shape === 'rect' && v.plan.openBay !== undefined) out[v.plan.openBay] = 'hall';
  return out;
}
