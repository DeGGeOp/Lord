import { reachable } from './Movement';
import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { jobOf } from '../data/buildings/types';
import { HOUSEHOLD } from '../data/households';
import { ACTIONS } from '../data/fidget';
import { LABOR, type AgeGroup, type LaborKind } from '../data/labor';
import { plotType } from '../data/plots';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { PlotState } from '../entities/Plot';
import type { UnitRole, UnitStateData } from '../entities/Unit';
import type { ConstructionSystem } from './ConstructionSystem';
import type { FactionController } from './FactionController';
import { isChild } from './People';

export type WorkRole = 'gather' | 'haul' | 'build' | 'farm';
export const WORK_ROLES: readonly WorkRole[] = ['gather', 'haul', 'build', 'farm'];
export const isWorker = (u: UnitStateData) => (WORK_ROLES as readonly string[]).includes(u.role);

/** 일자리 하나 (완공된 건물의 일, 건설 현장, 논·밭) */
export interface Job {
  key: string;
  role: WorkRole;
  /** 건물 uid 또는 부지 id (farm) */
  id: number;
  /** 이 중 하나라도 할 수 있으면 배정할 수 있다 */
  kinds: LaborKind[];
  want: number;
  max: number;
  x: number;
  z: number;
  name: string;
}

export interface Candidate {
  u: UnitStateData;
  /** 지금 다른 일을 하는 중이면 그 일 */
  busy?: Job;
  household: string;
}

/**
 * 노동 배정: 모든 배정(자동·손)은 여기서 자격(data/labor + 수정자)을 거친다.
 * - 일꾼은 가구 주민 중에서 뽑는다. 일하는 동안 역할이 바뀌고(role/home), 일이 끝나면 주민으로 돌아간다.
 * - 자동 배정은 가구마다 고르게 (한 가구 최대 비율 LABOR.perHouseholdMax), 가까운 사람 먼저.
 * - 자격이 바뀌면 (세력 수정자·규칙) 다음 확인 때 맞지 않는 사람을 풀고 다시 채운다.
 */
export class LaborSystem implements System {
  readonly name = 'labor';
  private acc = LABOR.assignInterval;
  /** 부지 목록 (main이 PlotSystem으로 채운다) */
  plots: () => PlotState[] = () => [];
  /** 이 일자리를 쓰는가 (갤러리 등에서 끈다) */
  enabled: (job: Job) => boolean = () => true;
  /** 마지막 확인에서 자격이 맞지 않아 푼 사람 수 (디버그) */
  lastReleased = 0;
  /** 쉬는 때인가 (밤 — data/daynight workersRest): 가구 일꾼을 모두 풀고 채우지 않는다. 아침에 다시 채운다 */
  rest: () => boolean = () => false;

  /** 밤에도 일터를 지키는 사람 (사공) */
  onCall: (u: UnitStateData) => boolean = () => false;

  constructor(private state: GameState, private faction: FactionController, private construction: ConstructionSystem) {}

  /** 패널(머리 아이콘)이 가구 이름을 찾을 때 */
  get gameState() { return this.state; }

  // ── 자격 ─────────────────────────────

  ageGroup(u: UnitStateData): AgeGroup { return isChild(u) ? 'child' : 'adult'; }

  /** 이 사람이 이 일을 하는 효율 (0 = 못 한다) — 데이터 기본값을 수정자 labor.<종류>.<나이대>.<성별>에 통과 */
  efficiency(u: UnitStateData, kind: LaborKind): number {
    const g = this.ageGroup(u), sex = u.sex ?? 'm', who = (g === 'child' ? 2 : 0) + (sex === 'f' ? 1 : 0);
    let row: (number | undefined)[] | undefined;
    if (this.memo) { row = this.memo.get(kind); if (!row) this.memo.set(kind, (row = [])); const hit = row[who]; if (hit !== undefined) return hit; }
    const base = LABOR.kinds[kind].who.some((r) => (!r.age || r.age === g) && (!r.sex || r.sex === sex)) ? 1 : 0;
    const v = Math.max(0, this.faction.apply(`labor.${kind}.${g}.${sex}`, base));
    if (row) row[who] = v;
    return v;
  }
  /** 인원을 맞추는 동안만 쓰는 효율 표 (그 사이에는 수정자가 바뀌지 않는다) */
  private memo: Map<LaborKind, (number | undefined)[]> | null = null;

  can(u: UnitStateData, kind: LaborKind): boolean { return this.efficiency(u, kind) > LABOR.minEfficiency; }
  canAny(u: UnitStateData, kinds: readonly LaborKind[]): boolean { return kinds.some((k) => this.can(u, k)); }

  /** 이 사람이 할 수 있는 일 종류 (디버그 아이콘) */
  kindsOf(u: UnitStateData): LaborKind[] {
    return (Object.keys(LABOR.kinds) as LaborKind[]).filter((k) => this.can(u, k));
  }

  /** 건설 현장 지금 단계의 노동 종류 (게임 규칙 반영) — 완공이면 null */
  stageKind(b: BuildingState): LaborKind | null {
    const st = this.construction.stage(b);
    if (!st) return null;
    const rule = LABOR.build.rules[this.state.rules.buildLabor];
    return rule.stage ?? (STAGE_INFO[st.id].labor as LaborKind);
  }

  // ── 일자리 ───────────────────────────

  jobForBuilding(b: BuildingState): Job | undefined {
    const def = Registry.building(b.defId);
    if (b.status !== 'complete' || b.repair) {
      return { key: `b${b.uid}`, role: 'build', id: b.uid, kinds: LABOR.build.assignKinds, want: b.crew, max: LABOR.build.maxCrew, x: b.x, z: b.z, name: `${def.name} ${b.repair ? '수리' : '공사'}` };
    }
    const j = jobOf(def);
    if (!j) return undefined;
    return { key: `b${b.uid}`, role: j.role, id: b.uid, kinds: [j.kind], want: b.assigned ?? j.initial, max: j.max, x: b.x, z: b.z, name: def.name };
  }

  fieldReady: (p: PlotState) => boolean = () => true;
  /** 논·밭 최대 인원 (넓이에 비례) */
  farmMax(p: PlotState) { return Math.max(1, Math.min(LABOR.farm.maxWorkers, Math.floor(p.area / LABOR.farm.areaPer))); }

  jobForPlot(p: PlotState): Job | undefined {
    const t = plotType(p.type);
    if (!t.labor) return undefined;
    // 돌단을 쌓는 중이거나 아직 태우는 화전에는 농사 일꾼을 보내지 않는다
    const max = this.fieldReady(p) ? this.farmMax(p) : 0;
    let x = 0, z = 0;
    for (const [px, pz] of p.poly) { x += px; z += pz; }
    return { key: `p${p.id}`, role: 'farm', id: p.id, kinds: [t.labor], want: Math.min(max, p.farmers ?? 0), max, x: x / p.poly.length, z: z / p.poly.length, name: t.name };
  }

  jobs(): Job[] {
    const out: Job[] = [];
    for (const b of this.state.buildings) { const j = this.jobForBuilding(b); if (j && this.enabled(j)) out.push(j); }
    for (const p of this.plots()) { const j = this.jobForPlot(p); if (j && this.enabled(j)) out.push(j); }
    return out;
  }

  keyOf(u: UnitStateData): string | null {
    if (!isWorker(u)) return null;
    return (u.role === 'farm' ? 'p' : 'b') + u.home;
  }

  jobForUid(uid: number): Job | undefined {
    const b = this.state.building(uid);
    return b ? this.jobForBuilding(b) : undefined;
  }

  /** 이 일터에서 이 역할로 일하는 사람 수 */
  countAt(role: WorkRole, id: number): number {
    let n = 0;
    for (const u of this.state.units) if (u.role === role && u.home === id) n++;
    return n;
  }

  workersOf(job: Job): UnitStateData[] {
    return this.state.units.filter((u) => u.role === job.role && u.home === job.id);
  }

  /** 일 바꾸기 (원하는 인원 저장) */
  private setWantRaw(job: Job, n: number) {
    n = Math.max(0, Math.min(job.max, n));
    job.want = n;
    if (job.role === 'farm') { const p = this.plots().find((q) => q.id === job.id); if (p) p.farmers = n; return; }
    const b = this.state.building(job.id);
    if (!b) return;
    if (job.role === 'build') b.crew = n; else b.assigned = n;
  }

  /** 패널 +/-: 원하는 인원을 바꾸고 바로 맞춘다 */
  change(job: Job, delta: number) {
    this.setWantRaw(job, job.want + delta);
    this.reconcile();
  }

  /** 손으로 고른 사람 배정 (다른 일을 하던 사람이면 그 일의 인원을 하나 줄인다) */
  assignPerson(job: Job, uid: number): string | null {
    const u = this.state.unit(uid);
    if (!u) return '사람이 없음';
    if (!this.canAny(u, job.kinds)) return '이 일을 할 수 없는 사람';
    const have = this.workersOf(job).length;
    if (have >= job.max) return '자리가 다 찼음';
    const oldKey = this.keyOf(u);
    if (oldKey === job.key) return null;
    if (oldKey) {
      const old = this.jobs().find((j) => j.key === oldKey);
      if (old) this.setWantRaw(old, old.want - 1);
    }
    this.setWantRaw(job, Math.max(job.want, have + 1));
    this.assign(u, job);
    u.pinned = true;
    return null;
  }

  /** 배정할 수 있는 사람 (패널 목록) — 쉬는 사람 먼저, 가구 부담이 적고 가까운 순 */
  candidates(job: Job): Candidate[] {
    const jobs = new Map(this.jobs().map((j) => [j.key, j]));
    const load = this.loads();
    const out: (Candidate & { s: number })[] = [];
    for (const u of this.state.units) {
      if (u.household == null || u.debug) continue;
      if (u.role !== 'villager' && u.role !== 'child' && !isWorker(u)) continue;
      const k = this.keyOf(u);
      if (k === job.key || !this.canAny(u, job.kinds)) continue;
      const busy = k ? jobs.get(k) : undefined;
      const hh = this.state.household(u.household);
      out.push({ u, busy, household: hh ? hh.surname + HOUSEHOLD.nameSuffix : '-', s: (busy ? 1000 : 0) + (load.get(u.household)?.ratio ?? 0) * 100 + Math.hypot(u.x - job.x, u.z - job.z) * 0.01 });
    }
    return out.sort((a, b) => a.s - b.s);
  }

  /** 인원이 모자란 까닭 (없으면 null) */
  shortReason(job: Job): string | null {
    const have = this.workersOf(job).length;
    if (have >= job.want) return null;
    const free = this.state.units.filter((u) => this.isFree(u) && this.canAny(u, job.kinds));
    if (!free.length) return LABOR.kinds[job.kinds[0]].short;
    const load = this.loads();
    if (free.every((u) => !this.underCap(u, load))) return LABOR.shortHousehold;
    return null;
  }

  /** 건설 현장: 지금 단계를 할 사람이 하나도 없으면 그 까닭 */
  stageShort(b: BuildingState): string | null {
    const kind = this.stageKind(b);
    if (!kind) return null;
    const ws = this.state.units.filter((u) => u.role === 'build' && u.home === b.uid);
    if (!ws.length || ws.some((u) => this.can(u, kind))) return null;
    return LABOR.kinds[kind].short;
  }

  // ── 배정·해제 ─────────────────────────

  /** 다른 시설이 맡아 일반 노동에서 뺀 사람 (연무장 훈련생 등 — main이 잇는다) */
  reserved: (u: UnitStateData) => boolean = () => false;

  isFree(u: UnitStateData) {
    return u.household != null && !u.debug && (u.role === 'villager' || u.role === 'child') && u.duty == null && !u.unitType && !this.reserved(u);
  }

  private loads(): Map<number, { n: number; cap: number; ratio: number }> {
    const m = new Map<number, { n: number; cap: number; ratio: number }>();
    for (const h of this.state.households) {
      const cap = Math.max(1, Math.floor(h.members.length * LABOR.perHouseholdMax));
      m.set(h.id, { n: 0, cap, ratio: 0 });
    }
    for (const u of this.state.units) {
      if (u.household == null || !isWorker(u)) continue;
      const l = m.get(u.household);
      if (l) { l.n++; l.ratio = l.n / l.cap; }
    }
    return m;
  }

  private underCap(u: UnitStateData, load: Map<number, { n: number; cap: number }>) {
    const l = u.household != null ? load.get(u.household) : undefined;
    return !!l && l.n < l.cap;
  }

  private assign(u: UnitStateData, job: Job) {
    u.atWork = false;
    u.role = job.role as UnitRole;
    u.home = job.id;
    u.state = 'idle';
    u.timer = 0;
    u.target = undefined;
    u.waitReason = undefined;
    u.run = false;
    u.tx = u.tz = undefined;
    this.clearWork(u);
  }

  /** 짐을 진 채 일에서 풀릴 때 (main이 Stockpile.returnCarry로 잇는다 — 짐을 버리지 않는다) */
  onDropCarry: (u: UnitStateData) => void = () => {};

  private clearWork(u: UnitStateData) {
    if (u.carry) this.onDropCarry(u);
    u.carry = undefined;
    u.dest = undefined;
    u.haulKind = undefined;
    u.act = undefined;
    u.task = undefined;
    u.action = undefined;
    u.dur = undefined;
    u.spot = undefined;
    u.posture = undefined;
    u.hold = undefined;
    u.stayT = u.stayMax = undefined;
    u.seatH = undefined;
    u.hit = undefined;
    u.fx = u.fz = undefined;
  }

  /** 일에서 풀기: 주민으로 돌아간다 (가구 없는 디버그·예전 일꾼은 없어진다). 없앨 사람이면 true */
  release(u: UnitStateData): boolean {
    if (u.household == null || u.debug || !this.state.households.some((h) => h.id === u.household)) return true;
    this.clearWork(u);
    u.role = isChild(u) ? 'child' : 'villager';
    u.home = -1; // HouseholdSystem이 집으로 돌려놓는다
    u.state = 'idle';
    u.target = undefined;
    u.waitReason = undefined;
    u.timer = simRandom() * 2;
    u.pinned = false;
    return false;
  }

  update(dt: number): void {
    if ((this.acc += dt) < LABOR.assignInterval) return;
    this.acc = 0;
    this.reconcile();
    this.markArrivals();
  }

  /** 일터에 닿은 일꾼 표시 (머리 아이콘: 걸어오는 중 → 채움). 일터 = 건물·부지 가운데에서 LABOR.arriveDist 안 */
  private markArrivals() {
    const at = new Map<string, Job>();
    for (const u of this.state.units) {
      if (u.atWork || !isWorker(u)) continue;
      const k = this.keyOf(u)!;
      let j = at.get(k);
      if (!j) { j = u.role === 'farm' ? this.plots().map((p) => this.jobForPlot(p)).find((q) => q?.key === k) : this.jobForUid(u.home); if (j) at.set(k, j); }
      if (!j) continue;
      if (Math.hypot(u.x - j.x, u.z - j.z) < LABOR.arriveDist || u.carry || u.state === 'work') u.atWork = true;
    }
  }

  /** 머리 아이콘·패널: 일꾼과 걸어오는 중 여부 (닿은 사람 먼저) */
  slots(job: Job): { u: UnitStateData; arriving: boolean }[] {
    return this.workersOf(job).map((u) => ({ u, arriving: !u.atWork })).sort((a, b) => Number(a.arriving) - Number(b.arriving) || a.u.id - b.u.id);
  }

  /** 원하는 인원을 n으로 (머리 아이콘 클릭·Shift) */
  setWant(job: Job, n: number) {
    this.setWantRaw(job, n);
    this.reconcile();
  }

  /** 지금 더 채울 수 있는 사람이 있는가 (없으면 까닭) */
  canAdd(job: Job): string | null {
    const free = this.state.units.filter((u) => this.isFree(u) && this.canAny(u, job.kinds));
    if (!free.length) return LABOR.kinds[job.kinds[0]].short;
    const load = this.loads();
    if (free.every((u) => !this.underCap(u, load))) return LABOR.shortHousehold;
    return null;
  }

  /** 자격·인원 맞추기 → 모자란 자리 채우기 */
  reconcile(): { released: number; filled: number } {
    this.memo = new Map();
    try { return this.match(); } finally { this.memo = null; }
  }
  private match(): { released: number; filled: number } {
    if (this.rest()) {
      // 밤: 일꾼은 일을 놓고 집으로 (원하는 인원은 그대로 — 아침에 다시 채운다)
      let n = 0;
      for (const u of this.state.units) if (isWorker(u) && !u.debug && u.household != null && !this.onCall(u)) { this.release(u); n++; }
      return { released: n, filled: 0 };
    }
    const jobs = this.jobs();
    const byKey = new Map(jobs.map((j) => [j.key, j]));
    const drop = new Set<number>();
    let released = 0;
    const mine = new Map<string, UnitStateData[]>();
    for (const u of this.state.units) {
      const k = this.keyOf(u);
      if (!k) continue;
      const job = byKey.get(k);
      // 일자리가 없어졌거나, 자격이 안 맞으면 (수정자·규칙이 바뀌었거나 나이가 들어서) 푼다
      if (!job || job.role !== u.role || !this.canAny(u, job.kinds)) {
        if (job) released++;
        if (this.release(u)) drop.add(u.id);
        continue;
      }
      let l = mine.get(k);
      if (!l) mine.set(k, (l = []));
      l.push(u);
    }
    // 원하는 인원보다 많으면 쉬는 사람·자동 배정부터 뺀다
    for (const [k, list] of mine) {
      const job = byKey.get(k)!;
      if (list.length <= job.want) continue;
      list.sort((a, b) => rank(a) - rank(b));
      for (const u of list.slice(0, list.length - job.want)) if (this.release(u)) drop.add(u.id);
      mine.set(k, list.slice(list.length - job.want));
    }
    if (drop.size) this.state.units = this.state.units.filter((u) => !drop.has(u.id));
    this.lastReleased = released;

    const load = this.loads();
    const pool = this.state.units.filter((u) => this.isFree(u));
    // 건설 현장: 지금 단계를 못 하는 (짐 없는·자동 배정) 사람을 할 수 있는 쉬는 사람과 바꾼다 — 현장마다 한 번에 하나씩
    if (LABOR.build.preferStage) {
      for (const [k, list] of mine) {
        const job = byKey.get(k)!;
        const stage = job.role === 'build' ? this.stageKindOf(job) : null;
        if (!stage) continue;
        const out = list.find((u) => !u.pinned && !u.carry && !this.can(u, stage));
        if (!out) continue;
        const q = pool.findIndex((u) => this.can(u, stage) && (u.household === out.household || this.underCap(u, load)));
        if (q < 0) continue;
        const inn = pool.splice(q, 1)[0];
        const lo = load.get(out.household!), li = load.get(inn.household!);
        if (this.release(out)) this.state.units = this.state.units.filter((u) => u !== out);
        else pool.push(out);
        this.assign(inn, job);
        if (lo) { lo.n--; lo.ratio = lo.n / lo.cap; }
        if (li) { li.n++; li.ratio = li.n / li.cap; }
        list[list.indexOf(out)] = inn;
      }
    }

    // 채우기: 모자란 일자리를 돌아가며 하나씩 (가구 부담이 적은 사람 → 가까운 사람)
    const open = jobs.filter((j) => (mine.get(j.key)?.length ?? 0) < j.want);
    if (!open.length) return { released, filled: 0 };
    let filled = 0;
    for (let pass = 0; pass < LABOR.build.maxCrew && open.length; pass++) {
      for (let i = open.length - 1; i >= 0; i--) {
        const job = open[i];
        const have = mine.get(job.key)?.length ?? 0;
        if (have >= job.want) { open.splice(i, 1); continue; }
        const stage = job.role === 'build' && LABOR.build.preferStage ? this.stageKindOf(job) : null;
        let best = -1, bs = Infinity;
        for (let q = 0; q < pool.length; q++) {
          const u = pool[q];
          if (!this.canAny(u, job.kinds) || !this.underCap(u, load)) continue;
          const l = load.get(u.household!)!;
          const s = (l.n / l.cap) * 1000 + (stage && !this.can(u, stage) ? 500 : 0) + Math.hypot(u.x - job.x, u.z - job.z);
          // 갈 수 있는 곳인지는 더 나은 사람일 때만 묻는다 (묻는 값이 비싸다)
          if (s < bs && reachable(u, job.x, job.z)) { bs = s; best = q; }
        }
        if (best < 0) { open.splice(i, 1); continue; }
        const u = pool.splice(best, 1)[0];
        this.assign(u, job);
        const l = load.get(u.household!)!;
        l.n++; l.ratio = l.n / l.cap;
        let list = mine.get(job.key);
        if (!list) mine.set(job.key, (list = []));
        list.push(u);
        filled++;
      }
    }
    return { released, filled };
  }

  /** (패널) 건설 일자리의 지금 단계 노동 종류 */
  stageKindOf_(job: Job): LaborKind | null { return job.role === 'build' ? this.stageKindOf(job) : null; }
  /** (패널) 건설 일자리: 지금 단계를 할 사람이 없을 때 까닭 */
  stageShortOf(job: Job): string | null {
    const b = this.state.building(job.id);
    return b ? this.stageShort(b) : null;
  }

  private stageKindOf(job: Job): LaborKind | null {
    const b = this.state.building(job.id);
    return b ? this.stageKind(b) : null;
  }

  /**
   * 불러온 뒤: 가구 없는 예전 일꾼(이주 일꾼)은 풀고, 자격이 안 맞는 배정도 푼 다음 자격 있는 주민으로 다시 채운다.
   * 몇 명을 바꿨는지 콘솔에 남긴다.
   */
  cleanLoaded(): { legacy: number; mismatch: number; filled: number } {
    const before = this.state.units.length;
    this.state.units = this.state.units.filter((u) => !isWorker(u) || (u.household != null && !u.debug && this.state.households.some((h) => h.id === u.household)));
    const legacy = before - this.state.units.length;
    // 실행 중 값(동작·지점·자세·예전 사다리 높이)은 버리고 다시 고르게 한다 — 지운 동작·상태(집안일 등)가 남아 있어도 된다
    for (const u of this.state.units) {
      delete (u as { lift?: number }).lift;
      if (u.action && !ACTIONS[u.action]) u.action = undefined;
      u.seatH = undefined;
      if (u.role === 'build') {
        u.spot = undefined;
        u.hold = false;
        u.posture = undefined;
        u.hit = undefined;
        if (!u.carry && u.state !== 'toPile') { u.state = 'idle'; u.action = undefined; }
      }
      const st = u.state as string;
      if (st === 'climb' || st === 'chore' || st === 'sit' || (st === 'work' && !u.action && u.role !== 'gather' && u.role !== 'water')) { u.state = 'idle'; u.timer = 0; }
    }
    // 배정은 건드리지 않는다: 저장할 때 그대로 두고, 바뀔 것이 있으면 다음 살핌(update)이 놀 때와 똑같이 바꾼다
    const r = legacy ? this.reconcile() : { released: 0, filled: 0 };
    const out = { legacy, mismatch: r.released, filled: r.filled };
    if (legacy || r.released || r.filled) {
      console.info(`[노동] 불러오기: 가구 없는 예전 일꾼 ${legacy}명 해제 · 자격 불일치 ${r.released}명 해제 · 자격 있는 주민 ${r.filled}명 다시 배정`);
    }
    return out;
  }
}

/** 뺄 순서: 손 배정 아닌 사람, 쉬는 사람, 짐 없는 사람 먼저 */
function rank(u: UnitStateData) {
  return (u.pinned ? 10 : 0) + (u.state === 'wait' || u.state === 'idle' ? 0 : u.carry ? 2 : 1);
}
