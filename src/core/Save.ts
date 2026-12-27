import { VERSION } from './version';
import { simRngState } from './simRng';
import type { CampaignState } from '../campaign/types';
import type { BanditState, WaeguState } from './GameState';
import { FOOD } from '../data/food';
import { LEGACY_MILITARY } from '../data/military';
import { UNITS } from '../data/units';
import { migrateResearch } from '../systems/ResearchSystem';
import type { ResearchState } from '../entities/Research';
import type { SquadState } from '../entities/Squad';
import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';
import type { RoadState } from '../entities/Road';
import type { UnitStateData } from '../entities/Unit';
import type { TreeState } from '../entities/ResourceNode';
import type { PitState } from '../entities/Pit';
import type { HabitatZone } from '../entities/Habitat';
import type { VeinState } from '../entities/Vein';
import type { ExamState, FloodSave, GameRules, GameState, ImmigrationState } from './GameState';
import { buildRuleOf } from '../data/labor';
import { DAY } from '../data/daynight';
import { WATER, WELL } from '../data/water';

/**
 * 저장 파일 형식. version이 바뀌면 migrateSave에서 예전 형식을 끌어올린다.
 * 1: 건물·일꾼·자원 노드·길 (부지·가구 없음)
 * 2: + 부지(담장 구간 진행 포함)·가구·부부
 * 3: 건물 rot = 라디안 (예전 0~3 = 90° 단위), 부지 = 꼭짓점·변 (예전 꺾은선은 migratePlots가 바꾼다)
 * 4: 게임 규칙(rules.buildLabor), 일꾼은 가구 주민 중에서 (가구 없는 예전 일꾼은 불러올 때 풀고 다시 채운다 — Labor.cleanLoaded)
 * 5: + time (흐른 날·하루 시각). 충돌체·쉬는 자리는 저장하지 않는다 (불러오면 부재에서 다시 만든다)
 * 6: + 나무 상태(노드 세 번째 칸: 상태·쓰러진 방향·자른 곳·남은 토막·자라기), 채석 구덩이(pits), 채석장 b.pit.
 *    예전 채석장은 구덩이 없이 불러온다 (패널: 구덩이 놓기) — 바위를 캐던 일꾼은 대기로.
 * 7: + 물: 우물(건물, 진행 포함), 가구 물독(water·dry), 물 긷는 사람(role 'water' · u.water: 단계·든 물), waterGrace.
 *    예전 세이브는 물독 가득(water 없음 = 가득) · 첫 하루 물 부족 벌칙 없음(waterGrace = 지금 + WATER.graceDays).
 * 8: 물그릇이 나무 양동이 (vessel 'dongi' → 'bucket'), 우물 물 긷는 자리 하나 + 줄(u.water.q). 물통 양(L)은 그대로.
 *    집 평면(문·칸막이·마루)은 저장하지 않으므로 불러오면 새 평면으로 다시 만든다 (진행 단계는 그대로).
 * 9: + 자원 정비: 건물 운반 우선순위(b.priority), 현장 남은 자재(b.surplus), 짐 도착지(u.dest·u.haulKind), 시작 자원 받음(startGiven),
 *    흙채취장(b.dig: 칸별 남은 흙·파인 깊이). 자원 예약은 저장하지 않는다 — 불러오면 짐 진 사람의 도착지로 다시 만들고,
 *    가지러 가던 사람은 다시 고른다. 장부는 불러온 총량을 새 기준으로. 예전 세이브: 창고가 있으면 시작 자원을 받은 것으로.
 * 12: + 맵 크기(mapSize, 예전 = 480m). 자원 노드는 손댄 것(남은 양이 줄었거나 나무 상태가 바뀜)만 저장 —
 *    나머지는 시드로 다시 만든 처음 상태. 지형은 저장하지 않는다(시드 + 길 평탄화·구덩이·흙 판 자리로 다시).
 * 11: + 식량: 가구 배고픔(hunger)·최근 먹은 종류(ate), foodGrace, 낚시터 구간(b.fishZone), 낚시꾼 다래끼(u.creel), 사냥꾼 가죽(u.hide).
 *    예전 세이브: 첫 FOOD.graceDays 동안 배고픔 벌칙 없음.
 * 10: + 서식 구역(habitats: 다각형·종별 개체 수·수용력·멸종 시각·재등장 시계·휴식 경과·최근 잡힌 수).
 *    보이는 동물은 저장하지 않는다 (불러오면 개체 수에 맞춰 다시). 예전 세이브: 맵에서 구역을 새로 만들고 개체 수를 가득 채운다.
 */
/**
 * v13: 지역별 지형 — 지역 id로 지형·자연물을 다시 만든다. v12 이하는 예전 지형(지역 없음 → 경기로 본다)
 * v14: + 시작 조건 버전(startVersion — data/startConditions), 사람 이름(u.given), 임시 거처 부지(camp)·움막.
 *    예전 세이브: startVersion 없음(예전 시작 = 초가집 한 채), 이름은 사람 번호로 정해진 그대로.
 */
/**
 * v15: + 광맥(veins: 종류·영역·처음·남은 매장량), 광산 건물(b.mine: 광맥 id·깎은 벽 높이 — 깎은 지형은 건설 진행도로 다시 깎는다),
 *    갱도 안 인부(u.mine: 단계·남은 시간). 예전 세이브: 같은 시드로 광맥을 새로 만든다 (보장 규칙 포함).
 */
/**
 * v16: + 발전표(research: 쌓인 학식·나눔 비율·연구 중·진행·마친 것), 부대(squads · nextSquadId),
 *    서당(b.school)·연무장(b.camp)·부속 건물(b.parent), 사람의 학업(u.study)·병종(u.unitType)·병사 상태(u.soldier)·훈련(u.trained),
 *    가구 신분(h.class — 평민은 'unassigned'). 예전 세이브: 학식 0 · 발전표 빈 칸.
 *    예전 이름 훈련장 → 연무장, 농민병 → 포졸 (data/military LEGACY_MILITARY). 바꿀 수 없으면 마을 사람으로 (콘솔에 적음).
 */
/**
 * v17: + 자작지(parcels: 밭 부지 id·다각형·주인 가구·넓이·성장·나눠 준 날 · nextParcelId), 나라 땅 성장(fieldGrow),
 *    가구 신분 판정(h.rise: 조건을 갖춘 날·유예 끝·까닭), 가구 곳간(h.store), 낸 세금(h.taxPaid), 회수 원망(h.grudge),
 *    사람의 자작지 일(u.ownFarm — 저장하지 않고 다시 고른다).
 *    예전 세이브: 신분 'unassigned' → 천민 (data/classes CLASS_RULES.legacyUnassigned), 모든 논·밭 = 나라 땅, 있던 포졸은 그대로.
 * v18: + 중인 승급 규칙(rules.junginRule), 잡과 일정(exam), 정해진 이주(immigration). 사람: 수료(graduated)·결석·잡과 기록·관직(office) ·
 *   서당 수업료(b.school.paid/unpaid)·관직 명단(b.offices)은 건물·사람과 함께. 예전 세이브: 학업 그대로, 향리 가문은 불러온 뒤 며칠 뒤로
 */
/*
 * v19: 전투 — 건물 hp(내구도)·repair(수리 현장)·faction, 사람 fallen(쓰러짐)·wounded(부상 회복 날)·faction·actT,
 *      부대 faction·target·hold·noPursuit·rout·rallies·base, 가구 deaths(전사 기록). 모두 선택 필드 — 예전 저장은 그대로 (멀쩡한 건물 · 적 없음).
 *      교전 상태(누가 누구와 붙었나)는 저장하지 않는다: 불러오면 풀리고 다시 찾는다.
 */
/*
 * v20: 경보(alarm: 울린 때·적을 본 때), 부대 loot(약탈한 자원), 사람 civHp(백성 체력)·carry(약탈 짐은 기존 carry 칸). 예전 저장은 경보 없음.
 * v21: 도적 세력(bandits: 산채 uid·도적 수·약탈품·습격/지키는 무리·다음 습격). 예전 저장은 새로 시작 (첫 산채는 firstDay 뒤).
 * v22: 왜구(waegu: 다음 습격·온 횟수·빼앗긴 것·와 있는 배), 지역 위협 켜기/끄기(threats). 예전 저장은 왜구 없음으로 시작 (첫 습격 firstDay 뒤), 위협은 둘 다 켬.
 */
/**
 * v23: 팔도 전략 (campaign: 세력·지역 간추린 목록·관계·부대·서찰·전투 보고). 예전 한 지역 저장은 불러올 때
 *      그 지역을 플레이어 땅으로 하는 새 팔도(AI 세력 기본 설정)를 만든다 — main.loadGame.
 * v24: 성벽(forts: 줄·구간 공정·내구도·성문·치·해자)과 공성(siege: 진·공성 무기). 예전 저장은 성벽 없음.
 * v25: 비탈 다루기 (earth: 축대·땅 깎기·계단식 논밭의 터·벽·공정), 화전 부지(plots[].swid: 태우기 단계·땅심), 높은 기단(buildings[].podium).
 * v26: 형식은 같다. 관북·관동에 산비탈 나무가 늘었으므로(뒤 번호), 예전 저장은 건물·길·부지와 겹친 새 나무를 치운다.
 *      (v25) 예전 저장은 모두 없음 — 이미 있던 논·밭은 비탈이어도 그대로 둔다.
 * v27: 지도 크기 (world: 크기 id·축소 분모). 없는 저장은 '크게(1/50)'로 본다.
 */
/* v28: 한반도 한 장에서 벌이는 판 (open: 축소 분모). 좌표는 고을 좌표 — 원점은 지역과 크기로 늘 같게 정해진다. */
/* v30: 다리 (bridges: 종류와 양쪽 다리머리, roads.edges[].bridge)와 fordsOnly(작은 강은 여울과 다리로만). 예전 저장은 다리 없이, 좁은 강을 어디서나 건너는 채로 열린다. */
/* v31: 짓는 중인 다리 (bridges[].stage 공정·work 진행·paid 자재를 썼는가). v30의 다리는 다 지은 것으로 연다. */
/* v32: 나루 (건물 'ferry'·'ferry_large'의 ferry 칸 — 양쪽 물가, 배 자리). v31까지는 나루가 없다 */
/*
 * v33: 다리의 내구도와 철 (bridges[].hp·fix·take·down·kept·flood). v32까지의 다리는 온전한 채로 연다.
 *      전쟁: 불·놓은 세력·임시 다리·맡은 부대 (bridges[].burn·faction·temp·by), 부대가 하던 다리 일 (squads[].bridge·swim), 감추거나 빼앗긴 나룻배 (buildings[].ferry.hide·by).
 * v34: 고을 터 둘레의 강이 메워지지 않는 땅 (v33까지의 저장은 padFill = 예전 땅 그대로 연다), 팔도 셈의 다리와 나루 (campaign.cross·regions[].far·armies[].post),
 *      나룻배가 떠 있던 자리와 탄 사람·기다리는 사람 (buildings[].ferry.run), 큰물이 진 기간 (flood). 없으면 달력과 시드로 다시 셈한다.
 */
export const SAVE_VERSION = 34;
import { worldSize } from '../data/worldSizes';
import { migrateBridges, type BridgeState } from '../entities/BridgeGeom';
import { migrateEarth, type EarthState } from '../entities/Earthwork';
import { HOUSEHOLD } from '../data/households';
import { migrateForts, type FortState } from '../entities/Fort';
import { migrateSiege, type SiegeState } from '../entities/Siege';
import { migrateParcels, type FieldGrowth, type LandParcel } from '../entities/Land';

/** 노드 저장 칸 세 번째: 나무 상태 (서 있는 나무는 생략) */
export interface NodeExtra { s?: TreeState; f?: number; c?: number; l?: number; g?: number }

export interface SaveData {
  version: number;
  /** 저장한 게임 버전 (표시용) */
  game?: string;
  seed: number;
  /** 맵 한 변 (m). 없으면 예전 480m */
  mapSize?: number;
  nextUid: number;
  nextUnitId: number;
  faction?: string;
  /** 지역 id (없으면 예전 세이브 → 경기) */
  region?: string;
  /** v27: 지도 크기 id · 축소 비율의 분모 */
  world?: { size: string; den: number };
  /** v28: 한반도 한 장이면 축소 분모 (없으면 지역별 지도) */
  open?: number;
  /** 시작 조건 버전 (data/startConditions — 없으면 v14 전 시작) */
  startVersion?: number;
  buildings: BuildingState[];
  units: UnitStateData[];
  /** 자원 노드: [id, 남은 양, 나무 상태?] (지형·노드 배치는 seed로 다시 만든다) */
  nodes: ([number, number] | [number, number, NodeExtra])[];
  /** 채석 구덩이 */
  pits: PitState[];
  roads: RoadState | null;
  /** v30 */
  bridges: BridgeState[];
  nextBridgeId?: number;
  fordsOnly: boolean;
  padFill?: boolean;
  flood?: FloodSave;
  plots: PlotState[];
  nextPlotId: number;
  households: Household[];
  nextHouseholdId: number;
  rules: GameRules;
  /** 길잡이 걸음 */
  tutorial?: number;
  /** 흐른 날 (없으면 아침 6시) */
  time?: number;
  /** 이 시각 전엔 물 부족 벌칙 없음 (v7 전 세이브 = 불러온 뒤 하루) */
  waterGrace?: number;
  foodGrace?: number;
  /** 시작 자원을 받았는가 (v9 전: 없음 → 불러오는 쪽이 창고 유무로 정한다) */
  startGiven?: boolean;
  /** 서식 구역 (v10 전: 없음 → 불러오는 쪽이 맵에서 새로 만든다) */
  habitats?: HabitatZone[];
  /** 광맥 (v15 전: 없음 → 불러오는 쪽이 같은 시드로 새로 만든다) */
  veins?: VeinState[];
  /** 발전표 (v16 전: 없음 → 빈 발전표 · 학식 0) */
  research?: ResearchState;
  squads?: SquadState[];
  nextSquadId?: number;
  /** 자작지 (v17 전: 없음 → 모든 논·밭이 나라 땅) */
  parcels?: LandParcel[];
  nextParcelId?: number;
  fieldGrow?: FieldGrowth;
  exam?: ExamState;
  immigration?: ImmigrationState[];
  /** v20: 경보 */
  alarm?: { since: number; seen: number } | null;
  /** v21: 도적 (산채·도적 수·약탈품·습격 무리) */
  bandits?: BanditState;
  /** v22: 왜구 · 지역 위협 켜기/끄기 */
  waegu?: WaeguState;
  threats?: { bandits: boolean; waegu: boolean };
  /** v23: 팔도 전략 */
  campaign?: CampaignState;
  /** v24: 성벽 · 공성 */
  forts?: FortState;
  /** v25: 축대 · 땅 깎기 · 계단식 논밭 */
  earth?: EarthState;
  siege?: SiegeState;
  /** v29: 게임 난수 상태 (core/simRng) */
  rng?: number;
}

const defaultWorld = () => { const s = worldSize(); return { size: s.id, den: s.den }; };

export function serialize(state: GameState): SaveData {
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    version: SAVE_VERSION,
    game: VERSION,
    seed: state.seed,
    mapSize: state.mapSize,
    nextUid: state.nextUid,
    nextUnitId: state.nextUnitId,
    faction: state.faction,
    region: state.region,
    world: state.world ? { ...state.world } : defaultWorld(),
    open: state.open,
    startVersion: state.startVersion,
    buildings: copy(state.buildings),
    units: copy(state.units),
    nodes: state.nodes.filter((n) => n.amount !== (n.max ?? n.amount) || (n.state ?? 'stand') !== 'stand' || n.grow).map((n) => {
      if (n.kind !== 'tree' || (n.state ?? 'stand') === 'stand') return [n.id, n.amount] as [number, number];
      const x: NodeExtra = { s: n.state };
      if (n.fall !== undefined) x.f = Math.round(n.fall * 1000) / 1000;
      if (n.cuts) x.c = n.cuts;
      if (n.logs) x.l = n.logs;
      if (n.grow) x.g = Math.round(n.grow);
      return [n.id, n.amount, x] as [number, number, NodeExtra];
    }),
    pits: copy(state.pits),
    roads: copy(state.roads),
    bridges: copy(state.bridges),
    nextBridgeId: state.nextBridgeId,
    fordsOnly: state.fordsOnly,
    padFill: state.padFill || undefined,
    flood: state.flood ?? undefined,
    plots: copy(state.plots),
    nextPlotId: state.nextPlotId,
    households: copy(state.households),
    nextHouseholdId: state.nextHouseholdId,
    rules: copy(state.rules),
    tutorial: state.tutorial,
    time: state.time,
    waterGrace: state.waterGrace,
    foodGrace: state.foodGrace,
    startGiven: state.startGiven,
    habitats: copy(state.habitats),
    veins: copy(state.veins),
    research: copy(state.research),
    squads: copy(state.squads),
    nextSquadId: state.nextSquadId,
    parcels: copy(state.parcels),
    nextParcelId: state.nextParcelId,
    fieldGrow: copy(state.fieldGrow),
    exam: copy(state.exam),
    immigration: copy(state.immigration),
    alarm: state.alarm ? { ...state.alarm } : null,
    bandits: state.bandits ? copy(state.bandits) : undefined,
    waegu: state.waegu ? copy(state.waegu) : undefined,
    threats: { ...state.threats },
    campaign: state.campaign ? copy(state.campaign) : undefined,
    forts: copy(state.forts),
    earth: copy(state.earth),
    siege: copy(state.siege),
    rng: simRngState(),
  };
}

/** 예전 지도(지역별 지도, v28 전)의 저장: 땅이 달라 옮길 수 없다 */
export const OLD_WORLD = '지도 구조가 바뀌어 예전 저장을 불러올 수 없습니다';

/** 불러올 수 없는 저장이면 그 까닭 (세상을 다시 세우기 전에 본다). 괜찮으면 null */
export function saveProblem(raw: unknown): string | null {
  const r = raw as Partial<SaveData> | null;
  if (!r || typeof r !== 'object') return '저장 데이터가 없습니다';
  if (typeof r.version === 'number' && r.version > SAVE_VERSION) return '더 새 버전의 게임에서 만든 저장입니다. 게임을 새로고침해 새 버전으로 열어 주세요';
  if (Array.isArray(r.buildings) && !r.open) return OLD_WORLD;
  const list = (v: unknown, ok: (x: Record<string, unknown>) => boolean) => Array.isArray(v) && v.every((x) => !!x && typeof x === 'object' && ok(x as Record<string, unknown>));
  const at = (x: Record<string, unknown>) => Number.isFinite(x.x) && Number.isFinite(x.z);
  if (!list(r.buildings, (b) => at(b) && typeof b.uid === 'number' && typeof b.defId === 'string')) return '저장 데이터가 깨져 있습니다 (건물)';
  if (!list(r.units, (u) => at(u) && typeof u.id === 'number')) return '저장 데이터가 깨져 있습니다 (사람)';
  if (!list(r.plots, (p) => Array.isArray(p.poly)) || !list(r.households, (h) => Array.isArray(h.members))) return '저장 데이터가 깨져 있습니다 (부지·가구)';
  if (!Array.isArray(r.nodes) || !Number.isFinite(r.time) || !Number.isFinite(r.seed)) return '저장 데이터가 깨져 있습니다';
  return null;
}

/** 예전 형식 → 지금 형식 (없는 칸은 빈 값). 부지 없는 집 처리는 불러오는 쪽(main)에서 */
export function migrateSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SaveData>;
  if (!Array.isArray(r.buildings)) return null;
  // 쉬는 자리·실내는 저장하지 않는 예약에 묶여 있다 → 불러오면 다시 고른다
  const old = (r.version ?? 1) < 6;
  const units = (Array.isArray(r.units) ? r.units : []).map((u) => {
    const v = { ...u, align: undefined, rest: undefined, inside: undefined, ownFarm: undefined, state: u.state === 'sit' ? 'idle' as const : u.state, seatH: undefined };
    // 자작지 일은 다시 고른다 (밭으로 가던 사람은 멈춰 선다)
    // v29 전: 나이가 실제 1분에 한 살이라 수백 살이 된 사람이 있다 → 어른은 20~49살로 (사람 번호로 정해져 늘 같다)
    if ((r.version ?? 1) < 29 && (v.age ?? 0) > 50) v.age = 20 + (v.id * 7) % 30;
    if (u.ownFarm != null) { v.state = 'idle'; v.action = undefined; v.target = undefined; }
    // 예전 병종 이름 → 지금 병종 (data/military). 모르는 병종이면 마을 사람으로
    if (v.unitType) {
      const to = LEGACY_MILITARY.units[v.unitType] ?? v.unitType;
      if (UNITS[to]) v.unitType = to;
      else { console.warn(`[불러오기] 알 수 없는 병종 ${v.unitType} → 마을 사람으로`, v.id); v.unitType = undefined; v.soldier = undefined; v.duty = undefined; }
    }
    // v6 전 채집 일꾼: 바위·나무 노드를 바로 캐던 흐름 → 처음부터 (들고 있던 짐은 그대로 헛간으로)
    if (old && u.role === 'gather') Object.assign(v, { state: v.carry ? 'toHome' : 'idle', target: undefined, spot: undefined, action: undefined, act: undefined, task: undefined, hold: undefined });
    // v8 전 물 긷기: 옹기 동이 → 나무 양동이, 없어진 물 긷는 자리(1번 뒤)를 쓰던 사람은 줄로 / 길었으면 집으로
    if ((r.version ?? 1) < 8 && v.water) {
      const w = { ...v.water };
      if ((w.vessel as string) === 'dongi') w.vessel = 'bucket';
      if (w.spot !== undefined && w.spot >= WELL.spots.length) {
        w.spot = undefined;
        if (!['toJar', 'take', 'toHome', 'jar', 'put'].includes(w.phase)) Object.assign(w, { phase: w.amt > 0 ? 'toHome' : 'toWell', t: 0, dur: 0, bucket: 0 });
      }
      if (w.phase === 'queue' && w.q === undefined) w.q = v.id * 1e-6;
      v.water = w;
    }
    return v;
  });
  return {
    version: SAVE_VERSION,
    game: typeof r.game === 'string' ? r.game : undefined,
    seed: r.seed ?? 0,
    mapSize: typeof r.mapSize === 'number' ? r.mapSize : undefined,
    nextUid: r.nextUid ?? Math.max(0, ...r.buildings.map((b) => b.uid)) + 1,
    nextUnitId: r.nextUnitId ?? Math.max(0, ...units.map((u) => u.id)) + 1,
    faction: r.faction,
    region: typeof r.region === 'string' ? r.region : undefined,
    world: r.world && typeof r.world.size === 'string' && r.world.den > 0 ? { size: r.world.size, den: r.world.den } : defaultWorld(),
    open: typeof r.open === 'number' && r.open > 0 ? r.open : undefined,
    startVersion: typeof r.startVersion === 'number' ? r.startVersion : undefined,
    // v3 전: rot 0~3 (90° 단위) → 라디안
    buildings: ((r.version ?? 1) < 3 ? r.buildings.map((b) => ({ ...b, rot: ((b.rot ?? 0) * Math.PI) / 2 })) : r.buildings)
      .map((b) => (LEGACY_MILITARY.buildings[b.defId] ? { ...b, defId: LEGACY_MILITARY.buildings[b.defId], camp: b.camp ?? { trainees: [], annexes: [] } } : b)),
    units,
    nodes: Array.isArray(r.nodes) ? r.nodes : [],
    pits: (r.version ?? 1) >= 6 && Array.isArray(r.pits) ? r.pits : [],
    roads: r.roads ?? null,
    bridges: (r.version ?? 1) >= 30 ? migrateBridges(r.bridges) : [],
    nextBridgeId: typeof r.nextBridgeId === 'number' ? r.nextBridgeId : 1,
    // 예전 저장: 밭과 일터가 좁은 강 건너에 있을 수 있어 어디서나 건너던 대로 둔다
    fordsOnly: (r.version ?? 1) >= 30 && r.fordsOnly !== false,
    padFill: ((r.version ?? 1) < 34 ? !!r.open : !!r.padFill) || undefined,
    flood: r.flood && Number.isFinite(r.flood.from) && Number.isFinite(r.flood.until) ? r.flood : undefined,
    plots: (r.version ?? 1) >= 2 && Array.isArray(r.plots) ? r.plots : [],
    nextPlotId: r.nextPlotId ?? 1,
    // v29 전: 출산 기다림이 '햇수(실제 분)' → 날
    households: (r.version ?? 1) < 2 || !Array.isArray(r.households) ? [] : (r.version ?? 1) >= 29 ? r.households
      : r.households.map((h) => ({ ...h, couples: (h.couples ?? []).map((c) => ({ ...c, wait: Math.min(HOUSEHOLD.birthInterval, (c.wait ?? 1) * 20) })) })),
    nextHouseholdId: r.nextHouseholdId ?? 1,
    // 규칙이 없던 세이브 → 기본 (건설 노동 = 단계별 구분)
    rules: { buildLabor: buildRuleOf(r.rules?.buildLabor), junginRule: r.rules?.junginRule === 'graduate' ? 'graduate' : 'exam' },
    tutorial: typeof r.tutorial === 'number' ? r.tutorial : undefined,
    time: typeof r.time === 'number' ? r.time : DAY.start,
    startGiven: typeof r.startGiven === 'boolean' ? r.startGiven : undefined,
    research: migrateResearch(r.research),
    squads: Array.isArray(r.squads) ? r.squads : [],
    nextSquadId: typeof r.nextSquadId === 'number' ? r.nextSquadId : 1,
    parcels: (r.version ?? 1) >= 17 ? migrateParcels(r.parcels) : [],
    nextParcelId: typeof r.nextParcelId === 'number' ? r.nextParcelId : 1,
    exam: (r.version ?? 1) >= 18 && r.exam && typeof r.exam === 'object' ? { ...r.exam } : {},
    // v18 전 세이브: 비워 두면 불러온 뒤 OfficeSystem이 '지금부터 며칠 뒤'로 잡는다
    immigration: (r.version ?? 1) >= 18 && Array.isArray(r.immigration) ? r.immigration : undefined,
    alarm: r.alarm && typeof r.alarm === 'object' ? { ...r.alarm } : null,
    bandits: r.bandits && typeof r.bandits === 'object' ? r.bandits : undefined,
    waegu: r.waegu && typeof r.waegu === 'object' ? r.waegu : undefined,
    threats: { bandits: r.threats?.bandits !== false, waegu: r.threats?.waegu !== false },
    campaign: (r.version ?? 1) >= 23 && r.campaign && typeof r.campaign === 'object' ? r.campaign : undefined,
    forts: migrateForts(r.forts),
    earth: migrateEarth(r.earth),
    siege: migrateSiege(r.siege),
    rng: typeof r.rng === 'number' ? r.rng : undefined,
    fieldGrow: (r.version ?? 1) >= 17 && r.fieldGrow && typeof r.fieldGrow === 'object' ? { ...r.fieldGrow } : {},
    veins: (r.version ?? 1) >= 15 && Array.isArray(r.veins) ? r.veins : undefined,
    habitats: (r.version ?? 1) >= 10 && Array.isArray(r.habitats) ? r.habitats.map((h) => ({ ...h, rest: h.rest ?? 999, taken: h.taken ?? [] })) : undefined,
    foodGrace: (r.version ?? 1) < 11 ? (typeof r.time === 'number' ? r.time : DAY.start) + FOOD.graceDays : (typeof r.foodGrace === 'number' ? r.foodGrace : 0),
    waterGrace: (r.version ?? 1) < 7 ? (typeof r.time === 'number' ? r.time : DAY.start) + WATER.graceDays : (typeof r.waterGrace === 'number' ? r.waterGrace : 0),
  };
}

export const SAVE_KEY = 'sangryang.save';
