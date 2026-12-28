import { emptyEarth, type EarthState } from '../entities/Earthwork';
import type { CampaignState } from '../campaign/types';
import type { JunginRule } from '../data/education';
import { emptyResearch, type ResearchState } from '../entities/Research';
import type { SquadState } from '../entities/Squad';
import type { VeinState } from '../entities/Vein';
import type { BuildingState } from '../entities/Building';
import type { ResourceNode } from '../entities/ResourceNode';
import type { UnitStateData } from '../entities/Unit';
import type { BridgeState } from '../entities/BridgeGeom';
import { emptyRoads, type RoadState } from '../entities/Road';
import type { PlotState } from '../entities/Plot';
import type { Household } from '../entities/Household';
import type { FieldGrowth, LandParcel } from '../entities/Land';
import type { PitState } from '../entities/Pit';
import type { HabitatZone } from '../entities/Habitat';
import { emptyForts, type FortState } from '../entities/Fort';
import { emptySiege, type SiegeState } from '../entities/Siege';
import { LABOR, type BuildLaborRule } from '../data/labor';
import { DAY } from '../data/daynight';

export interface GameRules {
  /** 건설 노동: 단계별 구분 / 성인 남자만 / 성인 남녀 모두 */
  buildLabor: BuildLaborRule;
  /** 중인 승급 방식 (data/education JUNGIN_RULES): 잡과 / 수료 즉시 */
  junginRule: JunginRule;
}

/** 잡과 일정 (systems/ExamSystem): 다음 시험 날(정수 날) · 알림을 냈는가 · 지난 시험 결과 */
export interface ExamState { next?: number; noticed?: boolean; last?: { day: number; passed: number[]; failed: number[] } }
/** 정해진 이주 (data/offices IMMIGRATION): 오는 날 · 왔는가 */
export interface ImmigrationState { id: string; at: number; done?: boolean }

/** 큰물 기간: seed = 날을 정한 시드 */
export interface FloodSave { from: number; until: number; seed: number }

/** 게임 전체 상태. Three.js 객체는 절대 넣지 않는다 (저장/불러오기 대상). */
export class GameState {
  seed: number;
  /** 맵 한 변 (m) */
  mapSize = 960;
  /** 한반도 한 장에서 벌이는 판이면 축소 분모 */
  open?: number;
  buildings: BuildingState[] = [];
  nextUid = 1;
  /** 자원 노드 (나무·바위) — 남은 양(amount)까지 저장된다 */
  nodes: ResourceNode[] = [];
  units: UnitStateData[] = [];
  nextUnitId = 1;
  /** 플레이어 세력 (없으면 수정자 없음) */
  faction?: string;
  /** 새 게임에서 고른 지역 (data/regions) — 예전 세이브는 경기 */
  region?: string;
  /** 지도 크기 (data/worldSizes id·축소 분모) — 시작한 뒤에는 바뀌지 않는다 */
  world?: { size: string; den: number };
  /** 시작 조건 버전 (data/startConditions) */
  startVersion?: number;
  /** 길 그래프 + 구간 공정 */
  roads: RoadState = emptyRoads();
  /** 다리 (systems/BridgeSystem) */
  bridges: BridgeState[] = [];
  nextBridgeId = 1;
  /** 작은 강을 여울과 다리로만 건너는 판 (v30부터의 새 게임) */
  fordsOnly = true;
  /** 지금 진 큰물 (든 때와 빠질 때, 날) */
  flood: FloodSave | null = null;
  /** 고을 터 둘레가 강을 메운 예전 땅에서 벌이는 판 (v33까지의 저장) */
  padFill = false;
  /** 건축 부지 */
  plots: PlotState[] = [];
  nextPlotId = 1;
  /** 가구 */
  households: Household[] = [];
  nextHouseholdId = 1;
  /** 자작지 (가구에 나눠 준 땅 조각 — systems/LandSystem) */
  parcels: LandParcel[] = [];
  nextParcelId = 1;
  /** 나라 땅 경작지 농사 진행 (부지 id → 일꾼·초) */
  fieldGrow: FieldGrowth = {};
  /** 채석 구덩이 (uid는 건물과 같은 번호 공간) */
  pits: PitState[] = [];
  /** 서식 구역 (땅: 숲·산 / 물: 강 구간) — 종별 개체 수 (systems/EcologySystem) */
  habitats: HabitatZone[] = [];
  /** 광맥 (data/ores — 시드로 만들고, 남은 매장량은 저장) */
  veins: VeinState[] = [];
  /** 흐른 날 (정수부 = 날짜, 소수부 = 하루 시각 0~1, 0 = 자정) — data/daynight */
  time = DAY.start;
  /** 이 시각(time)까지는 물 부족 벌점이 없다 (예전 세이브를 불러온 첫날) */
  waterGrace = 0;
  /** 이 시각(날) 전에는 배고픔 벌칙 없음 (새 게임·예전 세이브) */
  foodGrace = 0;
  /** 시작 자원을 이미 받았는가 (처음 완공된 창고에 한 번 — data/economy startStock) */
  startGiven = false;
  /** 게임 규칙 (설정 → 게임 규칙, 세이브에 저장) */
  rules: GameRules = { buildLabor: LABOR.build.defaultRule, junginRule: 'exam' };
  /** 길잡이가 멈춘 걸음 (없으면 끝났거나 끔) */
  tutorial?: number;
  /** 잡과 일정 */
  exam: ExamState = {};
  /** 정해진 이주 일정 */
  immigration: ImmigrationState[] = [];
  /** 경보 (systems/AlarmSystem): 울린 때(게임 날) · 적을 마지막으로 본 때 — 없으면 조용함 */
  alarm: { since: number; seen: number } | null = null;
  /** 도적 무리 (systems/BanditSystem) — 없으면 아직 시작 전 */
  bandits?: BanditState;
  /** 왜구 (systems/WaeguSystem) — 없으면 아직 시작 전 */
  waegu?: WaeguState;
  /** 지역 위협 켜기/끄기 (data/ai/waegu THREATS_DEFAULT) */
  threats = { bandits: true, waegu: true };
  /** 팔도 전략 (로비에는 없음) */
  campaign?: CampaignState;
  /** 발전표 (systems/ResearchSystem) */
  research: ResearchState = emptyResearch();
  /** 부대 (systems/MilitarySystem) */
  squads: SquadState[] = [];
  nextSquadId = 1;
  /** 성벽 (systems/FortSystem) */
  forts: FortState = emptyForts();
  /** 축대 · 땅 깎기 · 계단식 논밭 (systems/EarthworkSystem) */
  earth: EarthState = emptyEarth();
  /** 공성 진·무기 (systems/SiegeSystem) */
  siege: SiegeState = emptySiege();

  constructor(seed: number) {
    this.seed = seed;
  }

  building(uid: number): BuildingState | undefined {
    const at = this.bAt.get(uid), b = at === undefined ? undefined : this.buildings[at];
    if (b?.uid === uid) return b;
    this.bAt.clear();
    this.buildings.forEach((q, i) => this.bAt.set(q.uid, i));
    return this.buildings[this.bAt.get(uid) ?? -1];
  }

  /** 사람 찾기. 색인이 가리키는 자리에 그 사람이 없으면 색인을 다시 만든다 */
  unit(id: number | undefined): UnitStateData | undefined {
    if (id == null) return undefined;
    const at = this.uAt.get(id), u = at === undefined ? undefined : this.units[at];
    if (u?.id === id) return u;
    // 없는 사람을 거듭 물을 때마다 다시 만들지 않게: 목록이 그대로면 없는 것
    if (this.uList === this.units && this.uLen === this.units.length && this.uLast === this.units[this.units.length - 1]?.id && at === undefined) return undefined;
    this.uAt.clear();
    this.units.forEach((q, i) => this.uAt.set(q.id, i));
    this.uList = this.units; this.uLen = this.units.length; this.uLast = this.units[this.units.length - 1]?.id;
    return this.units[this.uAt.get(id) ?? -1];
  }
  private bAt = new Map<number, number>();
  private uAt = new Map<number, number>();
  private uList: UnitStateData[] | null = null;
  private uLen = 0;
  private uLast: number | undefined;

  /** 부지·가구 찾기. 적어 둔 자리에 그것이 있는지 늘 확인하므로 목록이 어떻게 바뀌어도 맞다 */
  plot(id: number | undefined): PlotState | undefined { return id ? at(this.plots, id, this.pAt) : undefined; }
  household(id: number | undefined): Household | undefined { return id == null ? undefined : at(this.households, id, this.hAt); }
  private pAt = new Map<number, number>();
  private hAt = new Map<number, number>();

  pit(uid: number): PitState | undefined {
    return this.pits.find((p) => p.uid === uid);
  }

  vein(id: number): VeinState | undefined {
    return this.veins.find((v) => v.id === id);
  }

  node(id: number): ResourceNode | undefined {
    if (this.nodeById.size !== this.nodes.length) this.reindex();
    return this.nodeById.get(id);
  }

  /** 저장 대상 아님 (id 찾기용 색인) */
  private nodeById = new Map<number, ResourceNode>();
  private reindex() {
    this.nodeById.clear();
    for (const n of this.nodes) this.nodeById.set(n.id, n);
  }

  /** 하루 시각 0~1 */
  get clock(): number { return this.time - Math.floor(this.time); }

  newUid(): number {
    return this.nextUid++;
  }
}

/** 왜구 상태 (data/ai/waegu) */
export interface WaeguState {
  /** 다음 습격 (게임 날) · 자리 고르기 난수 · 지금까지 온 횟수 · 빼앗아 간 것 합계 */
  next: number;
  seed: number;
  count: number;
  taken: Partial<Record<import('../data/resources').ResourceId, number>>;
  /** 지난 판단 (개발자 도구) */
  note?: string;
  /** 지금 와 있는 배 */
  raid?: {
    /** 배가 머무는 바다 자리 · 내린 뭍 자리 · 바다에서 뭍 쪽 방향 */
    sx: number; sz: number; lx: number; lz: number; dx: number; dz: number;
    /** arrive(들어옴) → landed(내려 싸움) → leave(떠남) · 그 단계에서 흐른 초 */
    phase: 'arrive' | 'landed' | 'leave';
    t: number;
    /** 내린 무리 · 목표 건물 · 이번에 실은 것 · 처음 내린 수 */
    squads: number[];
    target?: number;
    loot: Partial<Record<import('../data/resources').ResourceId, number>>;
    men: number;
    /** 배로 살아 돌아간 수 */
    back?: number;
  };
}

/** 도적 세력 상태 (data/ai/bandits) */
export interface BanditState {
  /** 산채가 없을 때: 새로 세울 때 (게임 날) */
  next: number;
  /** 자리 고르기 난수 */
  seed: number;
  den?: {
    uid: number;
    /** 산채의 도적 수 (지키는 무리 포함, 습격 나간 사람 빼고) */
    men: number;
    /** 쌓인 약탈품 */
    loot: Partial<Record<import('../data/resources').ResourceId, number>>;
    /** 습격 나간 무리 · 지키는 무리 */
    raids: number[];
    guard?: number;
    /** 지키는 무리의 지난 사람 수 (쓰러진 만큼 men에서 뺀다) */
    guardN?: number;
    /** 다음 습격 (게임 날) · 지난 판단 (개발자 도구) */
    nextRaid: number;
    note?: string;
  };
}

/** 번호로 찾기: 지난번 자리를 먼저 보고, 아니면 훑어서 자리를 다시 적는다 */
function at<T extends { id: number }>(list: readonly T[], id: number, seen: Map<number, number>): T | undefined {
  const k = seen.get(id);
  if (k !== undefined && list[k]?.id === id) return list[k];
  for (let i = 0; i < list.length; i++) if (list[i].id === id) { seen.set(id, i); return list[i]; }
  return undefined;
}
