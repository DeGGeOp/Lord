import type { Podium } from './PodiumGeom';
import type { ResourceId } from '../data/resources';
import { Registry } from '../core/Registry';
import { bufferOf, gatherOf, jobOf, resolveVariant } from '../data/buildings/types';
import { LABOR } from '../data/labor';

export type BuildingStatus = 'building' | 'stalled' | 'complete';

/** 저장할 때만 적는 나룻배 형편: 배 자리 0~1 · 닿은 쪽(가는 중이면 null) · 가는 쪽 · 탄 사람 · 양쪽에 줄 선 사람 */
export interface FerryRun {
  s: number; side: 0 | 1 | null; to: 0 | 1; trips: number; carried: number;
  riders: { id: number; phase: 'board' | 'seat' | 'land'; seat: [number, number]; d: number; crew: boolean }[];
  queue: [{ id: number; tx: number; tz: number; cart: boolean }[], { id: number; tx: number; tz: number; cart: boolean }[]];
}
/** 건물 상태. 순수 데이터 — 그대로 JSON 저장된다. */
export interface BuildingState {
  uid: number;
  defId: string;
  owner: string;
  x: number;
  z: number;
  /** 0~3 (90도 단위) */
  rot: number;
  /** 터를 고른 지면 높이 */
  baseY: number;
  /** 진행 중인 단계 인덱스 (def.stages 기준, 길이와 같으면 완공) */
  stageIndex: number;
  /** 현재 단계에 투입된 노동량 */
  stageWork: number;
  /** 현재 단계에 반입된 자재 */
  delivered: Partial<Record<ResourceId, number>>;
  /** (예전 칸, 쓰지 않음 — 현장 일꾼은 role 'build' · home = 이 건물인 사람) */
  workers: number[];
  /** 건설 현장에 배정할 일꾼 수 (LaborSystem이 자격 있는 주민으로 채운다) */
  crew: number;
  status: BuildingStatus;
  /** 자재가 막혀 노동이 멈춘 누적 시간 (짧은 대기는 '자재 부족'으로 보지 않음) */
  stallTime: number;
  /** 평면 변형 id (없으면 그 건물의 첫 변형 = 초가집은 일자집) */
  variantId?: string;
  /** 모양 차이를 만드는 시드 (없으면 uid) */
  seed?: number;
  /** 임시 저장량 (역할에 buffer가 있는 건물: 채석장 헛간의 석재 등) */
  buffer?: Partial<Record<ResourceId, number>>;
  /** 완공 뒤 일자리(채집·운반)에 배정할 일꾼 수 (없으면 일자리의 처음 인원) */
  assigned?: number;
  /** 채집 구역: 일꾼은 이 원 안의 노드만 고른다 (기본: 건물 위치 + 역할 데이터의 기본 반경) */
  workArea?: WorkArea;
  /** 창고에 쌓인 자원 (HUD 총량은 이것만 센다) */
  store?: Partial<Record<ResourceId, number>>;
  /** (집) 처음 함께 사는 아이들을 이미 들였는가 (가구 시스템 전 임시 — 이제 쓰지 않는다) */
  family?: boolean;
  /** 이 건물이 선 부지 */
  plot?: number;
  /** (채석장) 작업 대상 채석 구덩이 uid */
  pit?: number;
  /** 운반 우선순위 (건물 패널 — 없으면 보통) */
  priority?: HaulPriority;
  /** (건설 현장) 단계가 바뀌어 받지 못한 자재 — 다음 단계에 먼저 쓰고, 완공 뒤 남으면 창고로 돌려보낸다 */
  surplus?: Partial<Record<ResourceId, number>>;
  /** (흙채취장) 채취 칸: 지형 정점 번호 → [남은 흙, 파인 깊이(m), 다 판 시각(날)] */
  dig?: Record<number, [number, number, number?]>;
  /** (낚시터) 고른 낚시 구간 (물 서식 구역 id — 없으면 부두가 닿는 구간) */
  fishZone?: number;
  /** (나루) 양쪽 물가 (첫째가 움막 쪽) · 배가 있는 곳 0(움막 쪽)~1(건너편) · 배를 감춘 쪽 (아무도 못 탄다) · 배를 빼앗아 쓰는 세력 */
  ferry?: { a: [number, number]; b: [number, number]; s: number; hide?: 0 | 1; by?: string; run?: FerryRun };
  /** (광산) 캐는 광맥 id · 깎인 벽 높이 (배치 때 잰 값, m) · 최근 하루 채광 기록 [날, 양] */
  /** 높은 기단 (비탈에 지은 집) */
  podium?: Podium;
  mine?: { vein: number; wall: number; day?: [number, number]; last?: number };
  /** (서당) 훈장 · 학생 · 패널에서 뺀 사람(자동 입학 제외) · 자동 입학 끄기 */
  /** 세력 (없으면 플레이어) */
  faction?: string;
  /** 내구도 (없으면 가득 — data/combat building) · 수리 현장 (적이 없을 때 건설 일꾼이 자재를 나름) */
  hp?: number;
  repair?: { materials: Partial<Record<import('../data/resources').ResourceId, number>>; work: number; from: number };
  /** (관아 등) 관직 명단: 관직 id → 사람 id (data/offices) */
  offices?: Record<string, number[]>;
  /** (서당) 훈장 · 학생 · 뺀 아이 · 손으로 정함 · 수업료 낸 계절(학생 id → 계절 번호) · 수업료를 못 내 그만둔 아이(그 계절 번호) */
  school?: { teacher?: number; students: number[]; out?: number[]; manual?: boolean; paid?: Record<number, number>; unpaid?: Record<number, number> };
  /** (부속 건물) 딸린 본 건물 uid (연무장의 지휘청·무기고·대기소) */
  parent?: number;
  /** (연무장) 훈련생 · 교관 · 부속 건물 uid (data annexes 순서) */
  camp?: { trainees: number[]; instructor?: number; annexes: number[] };
}

export type HaulPriority = 'high' | 'normal' | 'low';

export interface WorkArea {
  center: [number, number];
  radius: number;
}

/** 역할에 채집 구역이 있는 건물의 기본 workArea */
export function defaultWorkArea(defId: string, x: number, z: number): WorkArea | undefined {
  const g = gatherOf(Registry.building(defId));
  return g?.workArea ? { center: [x, z], radius: g.workArea.defaultRadius } : undefined;
}

/**
 * 예전 세이브 호환: 빠진 필드를 기본값으로 채운다.
 * 새 필드가 생기면 여기에 기본값을 더한다. (6단계 불러오기에서 모든 건물에 적용)
 */
export function migrateBuilding(raw: Partial<BuildingState> & { uid: number; defId: string }): BuildingState {
  return {
    owner: 'player', x: 0, z: 0, rot: 0, baseY: 0,
    stageIndex: 0, stageWork: 0, delivered: {}, workers: [],
    status: 'building', stallTime: 0,
    ...raw,
    // 변형이 없던 예전 세이브 → 첫 변형(초가집은 일자집), 바뀐 id는 aliases로 찾는다
    variantId: resolveVariant(Registry.building(raw.defId), raw.variantId).id,
    seed: raw.seed ?? raw.uid,
    // 저장량은 그대로 두되 용량을 넘지 않게 (모델이 바뀌어도 진행 단계·저장량 유지)
    buffer: clampBuffer(raw.defId, raw.buffer, raw.variantId),
    // 채집 구역이 없던 예전 세이브 → 건물 위치 + 기본 반경
    workArea: raw.workArea ?? defaultWorkArea(raw.defId, raw.x ?? 0, raw.z ?? 0),
    // 배정 인원(채집·운반): 최대 인원을 넘지 않게, 없으면 일자리의 처음 인원
    assigned: raw.assigned == null ? undefined : Math.min(raw.assigned, jobOf(Registry.building(raw.defId))?.max ?? 0),
    // 건설 현장 투입 인원 (예전: 가상 인부 수 → 이제 배정할 일꾼 수)
    crew: Math.max(0, Math.min(LABOR.build.maxCrew, raw.crew ?? LABOR.build.defaultCrew)),
  } as BuildingState;
}

function clampBuffer(defId: string, buf?: Partial<Record<ResourceId, number>>, variantId?: string) {
  const spec = bufferOf(Registry.building(defId), variantId);
  if (!spec) return buf;
  const v = Math.max(0, Math.min(spec.capacity, buf?.[spec.resource] ?? 0));
  return { ...buf, [spec.resource]: v };
}
