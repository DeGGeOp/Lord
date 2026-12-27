import type { GameRules } from '../core/GameState';
import type { P2 } from '../core/geom';
import type { PlotTypeId, WallId } from '../data/plots';
import type { BridgeId } from '../data/bridges';
import type { RoadGradeId } from '../data/roads';
import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';
import type { Job } from './Labor';
import type { Placement } from './Placement';
import type { PlotShape } from './PlotSystem';
import { FOREST } from '../data/forestry';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { FactionDef, Modifier } from '../data/factions/types';
import haeseo from '../data/factions/haeseo';
import honam from '../data/factions/honam';
import laborTest from '../data/factions/labor_test';
import type { FortId } from '../data/walls';
import type { EngineId } from '../data/siege';
import type { EarthPlan } from './EarthworkSystem';
import type { FortPlan } from './FortSystem';
import { PLACEHOLDER_FACTIONS } from '../data/factions/placeholders';

export const FACTIONS: FactionDef[] = [haeseo, honam, ...PLACEHOLDER_FACTIONS, laborTest];

/**
 * 세력 수정자와 플레이어 지시를 한곳에서 다룬다.
 * - 생산·채집·운반 수치는 모두 apply(key, base)를 거친다 (예: 해서 'yield.stone' ×1.25)
 * - 건물 채집 구역 변경 같은 지시도 여기서 상태를 바꾸고 이벤트를 낸다
 */
export class FactionController {
  constructor(private state: GameState, private bus: EventBus) {}

  /** 세력 밖의 영구 수정자 (발전표에서 마친 연구 — systems/ResearchSystem이 잇는다) */
  extra: () => Modifier[] = () => [];

  /**
   * 군사 명령 (플레이어 입력과 나중의 AI가 같은 길을 쓴다 — systems/MilitarySystem이 잇는다)
   * recruit: 훈련생 배정 · disband: 해산 · moveSquad: 부대 이동 · setFormation: 진형 · hold: 제자리 · returnHome: 연무장으로
   */
  military: MilitaryCommands | null = null;
  recruit(campUid: number, unitId: number) { return this.military ? this.military.recruit(campUid, unitId) : '군사 시스템 없음'; }
  dismissTrainee(campUid: number, unitId: number) { this.military?.dismissTrainee(campUid, unitId); }
  setInstructor(campUid: number, unitId: number | undefined) { this.military?.setInstructor(campUid, unitId); }
  disband(unitId: number) { this.military?.disband(unitId); }
  moveSquad(squad: number, x: number, z: number, dirX?: number, dirZ?: number, width?: number) { this.military?.moveSquad(squad, x, z, dirX, dirZ, width); }
  setFormation(squad: number, kind: 'line' | 'square') { this.military?.setFormation(squad, kind); }
  holdSquad(squad: number) { this.military?.hold(squad); }
  returnSquad(squad: number) { this.military?.returnHome(squad); }
  /** 공격: 적 부대 / 건물을 목표로 (systems/CombatSystem이 다가가 싸운다) */
  attackSquad(squad: number, enemy: number) { this.military?.attack(squad, 'squad', enemy); }
  attackBuilding(squad: number, uid: number) { this.military?.attack(squad, 'building', uid); }
  /** 진형 유지 · 추격 금지 켜고 끄기 */
  setHold(squad: number, on: boolean) { this.military?.setFlag(squad, 'hold', on); }
  setNoPursuit(squad: number, on: boolean) { this.military?.setFlag(squad, 'noPursuit', on); }
  /** 집 없는 세력의 무리 모으기 / 거두기 (도적 — systems/BanditSystem) */
  raiseBand(faction: string, unit: string, n: number, x: number, z: number) { return this.military ? this.military.raise(faction, unit, n, x, z) : -1; }
  gatherBand(squad: number) { return this.military ? this.military.gather(squad) : 0; }
  /** 거점 세우기 (도적 산채 등) */
  world: WorldCommands | null = null;
  placeCamp(faction: string, defId: string, x: number, z: number) { return this.world ? this.world.placeCamp(faction, defId, x, z) : null; }

  /** 마을 짓기와 살림 (main이 잇는다): 건물 · 길 · 부지 · 담장 · 일꾼 · 땅. 돌려주는 글 = 안 되는 까닭 */
  village: VillageCommands | null = null;
  private get v(): VillageCommands { if (!this.village) throw new Error('마을 명령이 이어지지 않음'); return this.village; }
  placeBuilding(p: Placement) { return this.v.place(p); }
  digPit(quarry: number, d: PitPlan) { this.v.digPit(quarry, d); }
  buildRoad(pts: P2[], grade: RoadGradeId) { return this.v.road(pts, grade); }
  cutRoad(edge: number, s: number) { this.v.cutRoad(edge, s); }
  removeRoad(edge: number) { this.v.removeRoad(edge); }
  upgradeRoad(edge: number) { return this.v.upgradeRoad(edge); }
  /** 다리 놓기 (만든 번호, 못 놓으면 -1) · 허물기 (systems/BridgeSystem) */
  buildBridge(kind: BridgeId, a: P2, b: P2, join = true) { return this.v.bridge(kind, a, b, join); }
  /** 다리머리를 가까운 길과 잇기 */
  joinBridge(id: number) { this.v.joinBridge(id); }
  /** 다리에 내리는 명령: 고치기 · 저절로 고침 켜고 끄기 · 걷어 두기 · 헐어 끊기 · 태우기 · 헐고 자리까지 치우기 · 그만두기 · 다시 놓기. 돌려주는 글 = 안 되는 까닭 */
  bridgeOrder(id: number, order: BridgeOrder) { return this.v.bridgeOrder(id, order); }
  /** 나루 짓기 (만든 건물 uid, 못 지으면 까닭) — 허물기는 건물 허물기와 같다 */
  buildFerry(boat: import('../data/ferries').BoatId, a: P2, b: P2) { return this.v.ferry(boat, a, b); }
  removeFerry(uid: number) { return this.v.removeFerry(uid); }
  createPlot(type: PlotTypeId, shape: PlotShape) { return this.v.plot(type, shape); }
  setPlotType(id: number, type: PlotTypeId) { return this.v.plotType(id, type); }
  setPlotShape(id: number, shape: PlotShape) { this.v.plotShape(id, shape); }
  removePlot(id: number) { return this.v.removePlot(id); }
  setPlotWall(id: number, wall: WallId) { return this.v.plotWall(id, wall); }
  moveGate(id: number, s: number) { this.v.moveGate(id, s); }
  /** 일꾼 목표 수 · 한 사람 골라 보내기 */
  setWorkers(job: Job, n: number) { this.v.workers(job, n); }
  assignPerson(job: Job, unit: number) { return this.v.person(job, unit); }
  giveLand(field: PlotState, poly: P2[], h: Household) { return this.v.giveLand(field, poly, h); }
  revokeLand(parcel: number) { this.v.revokeLand(parcel); }

  /** 자재 나르는 차례 · 낚을 물고기 구역 */
  setPriority(uid: number, p: 'high' | 'low' | undefined) { const b = this.state.building(uid); if (b) b.priority = p; }
  setFishZone(uid: number, zone: number) { const b = this.state.building(uid); if (b) b.fishZone = zone; }
  /** 서당 훈장·학생 · 관직 (main이 잇는다) */
  setTeacher(school: number, unit: number | undefined) { this.v.teacher(school, unit); }
  setStudent(school: number, unit: number, on: boolean) { this.v.student(school, unit, on); }
  /** 서당 학생을 손으로 고르는가 (아니면 저절로) */
  toggleSchoolManual(school: number) { const b = this.state.building(school); if (b) { b.school ??= { students: [] }; b.school.manual = !b.school.manual; } }
  assignOffice(uid: number, office: string, unit: number) { return this.v.office(uid, office, unit); }
  leaveOffice(unit: number) { this.v.leaveOffice(unit); }

  /** 게임 규칙 (설정 창) */
  setRule<K extends keyof GameRules>(k: K, v: GameRules[K]) { this.state.rules[k] = v; }

  /** 성벽 (systems/FortSystem — main이 잇는다). 사람도 AI도 이 길로만 짓고 고친다. 돌려주는 글 = 안 되는 까닭 */
  fort: FortCommands | null = null;
  buildFort(plan: FortPlan, type: FortId, faction?: string) { return this.fort?.build(plan, type, faction) ?? -1; }
  upgradeFort(line: number, type: FortId) { return this.fort ? this.fort.upgrade(line, type) : '성벽 없음'; }
  addFortPart(line: number, what: FortAdd, s: number) { return this.fort ? this.fort.add(line, what, s) : '성벽 없음'; }
  setFortGate(line: number, gate: number, mode: 'open' | 'closed' | 'auto') { this.fort?.gate(line, gate, mode); }
  demolishFort(line: number) { this.fort?.demolish(line); }
  /** 성벽 위 돌무더기 채우기 (석재) */
  stockStones(line: number) { return this.fort ? this.fort.stones(line) : '성벽 없음'; }
  /** 부대를 성벽 위(목책이면 뒤)에 세운다 */
  postWall(squad: number, line: number, s: number) { return this.fort ? this.fort.post(squad, line, s) : '성벽 없음'; }

  /** 비탈 다루기 (systems/EarthworkSystem — main이 잇는다): 축대 · 땅 깎기 */
  earth: EarthCommands | null = null;
  buildEarth(plan: EarthPlan) { return this.earth ? this.earth.build(plan) : '없음'; }
  demolishEarth(id: number) { return this.earth ? this.earth.demolish(id) : '없음'; }

  /** 공성 (systems/SiegeSystem — main이 잇는다) */
  siege: SiegeCommands | null = null;
  siegeCamp(squads: number[], line: number, s: number) { return this.siege?.camp(squads, line, s) ?? null; }
  siegeBuild(camp: number, engine: EngineId) { return this.siege ? this.siege.build(camp, engine) : '진 없음'; }
  siegeTarget(camp: number, s: number, gate?: number) { this.siege?.target(camp, s, gate); }
  /** 성문을 나가 적의 공성 무기를 태운다 */
  burnEngine(squad: number, engine: number) { return this.siege ? this.siege.burn(squad, engine) : '무기 없음'; }
  siegeOrder(camp: number, order: 'assault' | 'fire' | 'lift') { return this.siege ? this.siege.order(camp, order) : '진 없음'; }

  /** 전쟁 때의 다리와 나루 (systems/BridgeWar — main이 잇는다). 돌려주는 글 = 안 되는 까닭 */
  war: WarCommands | null = null;
  /** 부대가 다리를 헐거나 태운다 (내 다리도 적 다리도) */
  warBridge(squads: number[], act: 'cut' | 'burn', bridge: number) { return this.war ? this.war.bridge(squads, act, bridge) : '부대 없음'; }
  /** 부대가 (x, z)로 건너갈 임시 다리를 놓는다 */
  layBridge(squads: number[], x: number, z: number) { return this.war ? this.war.lay(squads, x, z) : '부대 없음'; }
  /** 부대가 나룻배를 빼앗거나 되찾는다 · 나룻배를 이쪽 물가에 감춘다 (undefined = 다시 띄운다) */
  seizeFerry(squads: number[], uid: number) { return this.war ? this.war.seize(squads, uid) : '부대 없음'; }
  hideFerry(uid: number, side: 0 | 1 | undefined) { return this.war ? this.war.hide(uid, side) : '나루 없음'; }

  get faction(): FactionDef | undefined {
    return FACTIONS.find((f) => f.id === this.state.faction);
  }

  setFaction(id: string | undefined) {
    this.state.faction = FACTIONS.some((f) => f.id === id) ? id : undefined;
    this.bus.emit('faction:changed', { id: this.state.faction });
  }

  /**
   * 수정자 적용: 같은 key의 add를 먼저 더하고 mul을 곱한다.
   * 수정자 key의 마디가 '*'이면 아무 값과 맞는다 (예: 'labor.*.child.*' = 모든 일 · 아이 · 남녀).
   */
  apply(key: string, base: number): number {
    const extra = this.extra();
    const all = extra.length ? [...(this.faction?.modifiers ?? []), ...extra] : this.faction?.modifiers ?? [];
    const mods = all.filter((m) => keyMatch(m.key, key));
    let v = base;
    for (const m of mods) if (m.op === 'add') v += m.value;
    for (const m of mods) if (m.op === 'mul') v *= m.value;
    return v;
  }

  /** 채집 구역 바꾸기 — 일꾼은 다음에 노드를 고를 때부터 새 구역을 따른다 */
  setWorkArea(buildingId: number, center: [number, number], radius: number) {
    const b = this.state.building(buildingId);
    if (!b) return;
    b.workArea = { center: [center[0], center[1]], radius: Math.max(FOREST.area.minRadius, radius) };
    this.bus.emit('workArea:changed', { uid: b.uid, center: b.workArea.center, radius: b.workArea.radius });
  }
}

/** 수정자 key 맞추기 ('*' 마디는 아무 값) */
export function keyMatch(pattern: string, key: string): boolean {
  if (pattern === key) return true;
  if (!pattern.includes('*')) return false;
  const a = pattern.split('.'), b = key.split('.');
  return a.length === b.length && a.every((x, i) => x === '*' || x === b[i]);
}

/** 돌려주는 글 = 안 되는 까닭 (null = 됨) */
export interface EarthCommands {
  build(plan: EarthPlan): string | null;
  demolish(id: number): string | null;
}

export type BridgeOrder = 'burn' | 'repair' | 'auto' | 'manual' | 'stow' | 'cut' | 'clear' | 'stop' | 'relay';
export interface PitPlan { x: number; z: number; rot: number; w: number; d: number; stair: number; rimY: number }
export interface VillageCommands {
  place(p: Placement): BuildingState;
  digPit(quarry: number, d: PitPlan): void;
  road(pts: P2[], grade: RoadGradeId): number[];
  cutRoad(edge: number, s: number): void;
  removeRoad(edge: number): void;
  upgradeRoad(edge: number): boolean;
  bridge(kind: BridgeId, a: P2, b: P2, join: boolean): number;
  joinBridge(id: number): void;
  bridgeOrder(id: number, order: BridgeOrder): string | null;
  ferry(boat: import('../data/ferries').BoatId, a: P2, b: P2): number | string;
  removeFerry(uid: number): boolean;
  plot(type: PlotTypeId, shape: PlotShape): PlotState;
  plotType(id: number, type: PlotTypeId): string | null;
  plotShape(id: number, shape: PlotShape): void;
  removePlot(id: number): string | null;
  plotWall(id: number, wall: WallId): string | null;
  moveGate(id: number, s: number): void;
  workers(job: Job, n: number): void;
  person(job: Job, unit: number): string | null;
  giveLand(field: PlotState, poly: P2[], h: Household): string | null;
  revokeLand(parcel: number): void;
  teacher(school: number, unit: number | undefined): void;
  student(school: number, unit: number, on: boolean): void;
  office(uid: number, office: string, unit: number): string | null;
  leaveOffice(unit: number): void;
}

export interface MilitaryCommands {
  recruit(campUid: number, unitId: number): string | null;
  dismissTrainee(campUid: number, unitId: number): void;
  setInstructor(campUid: number, unitId: number | undefined): void;
  disband(unitId: number): void;
  moveSquad(squad: number, x: number, z: number, dirX?: number, dirZ?: number, width?: number): void;
  setFormation(squad: number, kind: 'line' | 'square'): void;
  hold(squad: number): void;
  returnHome(squad: number): void;
  attack(squad: number, kind: 'squad' | 'building', id: number): void;
  setFlag(squad: number, flag: 'hold' | 'noPursuit', on: boolean): void;
  /** 집 없는 세력(도적 등)의 무리 모으기: 그 자리에 n명 — 새 부대 id */
  raise(faction: string, unit: string, n: number, x: number, z: number): number;
  /** 무리를 거두기 (소굴로 돌아가 사람이 보이지 않게) — 거둔 사람 수 */
  gather(squad: number): number;
}

export type FortAdd = 'gate' | 'chi' | 'stair' | 'mangru' | 'ongseong' | 'moat' | 'stakes' | 'nokgak';
export interface FortCommands {
  build(plan: FortPlan, type: FortId, faction?: string): number;
  upgrade(line: number, type: FortId): string | null;
  add(line: number, what: FortAdd, s: number): string | null;
  gate(line: number, gate: number, mode: 'open' | 'closed' | 'auto'): void;
  demolish(line: number): void;
  stones(line: number): string | null;
  post(squad: number, line: number, s: number): string | null;
}
export interface WarCommands {
  bridge(squads: number[], act: 'cut' | 'burn', bridge: number): string | null;
  lay(squads: number[], x: number, z: number): string | null;
  seize(squads: number[], uid: number): string | null;
  hide(uid: number, side: 0 | 1 | undefined): string | null;
}
export interface SiegeCommands {
  camp(squads: number[], line: number, s: number): number | null;
  build(camp: number, engine: EngineId): string | null;
  target(camp: number, s: number, gate?: number): void;
  /** assault 총공격 · fire 불화살 켜고 끄기 · lift 진 풀기 */
  order(camp: number, order: 'assault' | 'fire' | 'lift'): string | null;
  burn(squad: number, engine: number): string | null;
}

/** 세상에 건물 세우기 (세력의 거점 — main이 잇는다: 자리 찾기·다 지은 채로) */
export interface WorldCommands {
  placeCamp(faction: string, defId: string, x: number, z: number): number | null;
}
