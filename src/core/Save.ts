import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';
import type { RoadState } from '../entities/Road';
import type { UnitStateData } from '../entities/Unit';
import type { GameRules, GameState } from './GameState';
import { buildRuleOf } from '../data/labor';
import { DAY } from '../data/daynight';

/**
 * 저장 파일 형식. version이 바뀌면 migrateSave에서 예전 형식을 끌어올린다.
 * 1: 건물·일꾼·자원 노드·길 (부지·가구 없음)
 * 2: + 부지(담장 구간 진행 포함)·가구·부부
 * 3: 건물 rot = 라디안 (예전 0~3 = 90° 단위), 부지 = 꼭짓점·변 (예전 꺾은선은 migratePlots가 바꾼다)
 * 4: 게임 규칙(rules.buildLabor), 일꾼은 가구 주민 중에서 (가구 없는 예전 일꾼은 불러올 때 풀고 다시 채운다 — Labor.cleanLoaded)
 * 5: + time (흐른 날·하루 시각). 충돌체·쉬는 자리는 저장하지 않는다 (불러오면 부재에서 다시 만든다)
 */
export const SAVE_VERSION = 5;

export interface SaveData {
  version: number;
  seed: number;
  nextUid: number;
  nextUnitId: number;
  faction?: string;
  buildings: BuildingState[];
  units: UnitStateData[];
  /** 자원 노드: [id, 남은 양] (지형·노드 배치는 seed로 다시 만든다) */
  nodes: [number, number][];
  roads: RoadState | null;
  plots: PlotState[];
  nextPlotId: number;
  households: Household[];
  nextHouseholdId: number;
  rules: GameRules;
  /** 흐른 날 (없으면 아침 6시) */
  time?: number;
}

export function serialize(state: GameState): SaveData {
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    version: SAVE_VERSION,
    seed: state.seed,
    nextUid: state.nextUid,
    nextUnitId: state.nextUnitId,
    faction: state.faction,
    buildings: copy(state.buildings),
    units: copy(state.units),
    nodes: state.nodes.map((n) => [n.id, n.amount]),
    roads: copy(state.roads),
    plots: copy(state.plots),
    nextPlotId: state.nextPlotId,
    households: copy(state.households),
    nextHouseholdId: state.nextHouseholdId,
    rules: copy(state.rules),
    time: state.time,
  };
}

/** 예전 형식 → 지금 형식 (없는 칸은 빈 값). 부지 없는 집 처리는 불러오는 쪽(main)에서 */
export function migrateSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SaveData>;
  if (!Array.isArray(r.buildings)) return null;
  // 쉬는 자리·실내는 저장하지 않는 예약에 묶여 있다 → 불러오면 다시 고른다
  const units = (Array.isArray(r.units) ? r.units : []).map((u) => ({ ...u, align: undefined, rest: undefined, inside: undefined, state: u.state === 'sit' ? 'idle' as const : u.state, seatH: undefined }));
  return {
    version: SAVE_VERSION,
    seed: r.seed ?? 0,
    nextUid: r.nextUid ?? Math.max(0, ...r.buildings.map((b) => b.uid)) + 1,
    nextUnitId: r.nextUnitId ?? Math.max(0, ...units.map((u) => u.id)) + 1,
    faction: r.faction,
    // v3 전: rot 0~3 (90° 단위) → 라디안
    buildings: (r.version ?? 1) < 3 ? r.buildings.map((b) => ({ ...b, rot: ((b.rot ?? 0) * Math.PI) / 2 })) : r.buildings,
    units,
    nodes: Array.isArray(r.nodes) ? r.nodes : [],
    roads: r.roads ?? null,
    plots: (r.version ?? 1) >= 2 && Array.isArray(r.plots) ? r.plots : [],
    nextPlotId: r.nextPlotId ?? 1,
    households: (r.version ?? 1) >= 2 && Array.isArray(r.households) ? r.households : [],
    nextHouseholdId: r.nextHouseholdId ?? 1,
    // 규칙이 없던 세이브 → 기본 (건설 노동 = 단계별 구분)
    rules: { buildLabor: buildRuleOf(r.rules?.buildLabor) },
    time: typeof r.time === 'number' ? r.time : DAY.start,
  };
}

export const SAVE_KEY = 'sangryang.save';
