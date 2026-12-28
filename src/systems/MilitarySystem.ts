import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import { Registry } from '../core/Registry';
import { MILITARY } from '../data/military';
import { unitDef } from '../data/units';
import { DAY, isNight } from '../data/daynight';
import { classMatch, classOf } from '../data/classes';
import { hash01, pickWeighted } from '../data/fidget';
import type { ResourceId } from '../data/resources';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import type { SquadState } from '../entities/Squad';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import { annexWorld, yardHalf } from '../entities/YardGeom';
import type { FactionController, MilitaryCommands } from './FactionController';
import type { Stockpile } from './Stockpile';
import { walk } from './Movement';
import { isChild } from './People';

export type { SquadState };

type Drill = 'line' | 'dummy' | 'march';
interface Trip { phase: 'go' | 'in' | 'drill' | 'out' | 'issue'; legs: [number, number][]; t: number }

/**
 * 군사 1단계 — 연무장 · 포졸:
 * - 연무장 부속 건물 (지휘청 → 무기고 → 대기소): 연병장(본 건물)이 다 다져지면 차례로 하나씩 현장을 연다. 셋 다 되면 부지에 돌담·솟을대문.
 * - 훈련생 (자격: data/military conscription → 수정자 conscript.<병종>.<신분>.<나이대>.<성별>, 양반은 절대 안 됨): 일반 노동에서 빠지고
 *   매일 훈련 시각에 연무장으로 와서 줄 맞춰 찌르기 · 허수아비 찌르기 · 행진을 한다. 교관(성인 남자 한 명)이 지휘청 앞에서 지휘하고 가끔 북을 친다.
 * - 훈련 날수(× 수정자 military.trainTime)를 채우면 무기고 앞에서 당파를 받고 포졸이 된다 (u.unitType). 가구에 그대로 살고 밤에는 집에서 잔다.
 *   낮에는 대기소 앞(또는 명령받은 자리)에 진형대로 선다. 매일 식량을 먹고, 못 먹으면 사기가 떨어진다. 해산하면 다시 백성.
 * - 부대: 훈련을 마치면 저절로 부대에 들어간다 (가득 차면 새 부대). 명령은 FactionController를 거친다 (AI도 같은 길).
 */
export class MilitarySystem implements System, MilitaryCommands {
  readonly name = 'military';
  private trips = new Map<number, Trip>();
  private drill = new Map<number, { kind: Drill; t: number; s: number }>();
  private inst = new Map<number, { act: string; t: number }>();
  private acc = 0;
  private day = -1;
  /** 부속 건물 현장 열기 (main: 점유·나무 치우기까지) */
  spawn: (defId: string, x: number, z: number, rot: number, baseY: number) => BuildingState | null = () => null;
  /** 부지 담장 세우기 (main setWall) */
  wall: (plotId: number, type: string) => void = () => {};
  /** 건물 철거 (main) */
  demolish: (uid: number) => void = () => {};
  /** 서당이 맡은 사람 */
  busyElsewhere: (u: UnitStateData) => boolean = () => false;
  /** 건물 충돌체 안에 서 있는가 (집 안·마루 위에서 바로 끌어내지 않는다 — main: colliders) */
  blocked: (u: UnitStateData) => boolean = () => false;
  /** 디버그: 훈련 즉시 끝 */
  instant = false;

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController, private stock: Stockpile) {
    faction.military = this;
  }

  camps(): BuildingState[] { return this.state.buildings.filter((b) => !!Registry.building(b.defId).training); }
  private unit(id: number | undefined) { return this.state.unit(id); }
  private clsOf(u: UnitStateData) { const h = u.household != null ? this.state.household(u.household) : undefined; return classOf(h?.class); }
  private campOf(uid: number) { const b = this.state.building(uid); return b?.camp ? b : undefined; }

  // ── 자격 ──

  /** 징집 자격 (0이면 안 됨) */
  conscriptEff(u: UnitStateData, unit = 'podol'): number {
    const C = MILITARY.conscription[unit];
    if (!C) return 0;
    const cls = this.clsOf(u);
    if (C.never.includes(cls)) return 0;
    const age = isChild(u) ? 'child' : 'adult', sex = u.sex ?? 'm';
    const ok = C.who.some((r) => classMatch(r.class, cls) && (!r.age || r.age === age) && (!r.sex || r.sex === sex))
      || (C.allowUnassignedTemporarily && cls === 'unassigned' && age === 'adult' && sex === 'm');
    return Math.max(0, this.faction.apply(`conscript.${unit}.${cls}.${age}.${sex}`, ok ? 1 : 0));
  }
  canTrain(u: UnitStateData, unit = 'podol') {
    return u.household != null && !u.debug && !u.unitType && this.conscriptEff(u, unit) > MILITARY.minEfficiency && !this.isTrainee(u.id) && !this.isInstructor(u.id) && !this.busyElsewhere(u);
  }
  canInstruct(u: UnitStateData) {
    const age = isChild(u) ? 'child' : 'adult';
    return u.household != null && !u.debug && !u.unitType && MILITARY.instructor.who.some((r) => (!r.age || r.age === age) && (!r.sex || r.sex === (u.sex ?? 'm'))) && !this.isTrainee(u.id) && !this.busyElsewhere(u);
  }
  isTrainee(id: number) { return this.camps().some((b) => b.camp?.trainees.includes(id)); }
  isInstructor(id: number) { return this.camps().some((b) => b.camp?.instructor === id); }
  /** 일반 노동에서 뺄 사람 (훈련생·교관·포졸) */
  reserved(u: UnitStateData) { return !!u.unitType || this.state.buildings.some((b) => !!b.camp && (b.camp.instructor === u.id || b.camp.trainees.includes(u.id))); }

  candidates(campUid: number, instructor = false): UnitStateData[] {
    const b = this.campOf(campUid);
    if (!b) return [];
    return this.state.units.filter((u) => instructor ? this.canInstruct(u) : this.canTrain(u, Registry.building(b.defId).training!.unit))
      .sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z));
  }

  // ── 명령 (FactionController.military) ──

  recruit(campUid: number, unitId: number): string | null {
    const b = this.campOf(campUid), u = this.unit(unitId);
    if (!b || !u) return '없음';
    const T = Registry.building(b.defId).training!;
    if (b.status !== 'complete') return '연무장이 아직 지어지지 않음';
    if (b.camp!.trainees.length >= T.maxTrainees) return `훈련생은 ${T.maxTrainees}명까지`;
    if (!this.canTrain(u, T.unit)) return MILITARY.conscription[T.unit]?.short ?? '자격 없음';
    // 훈련 비용 (1명당 — 목재 등)
    for (const [r, v] of Object.entries(MILITARY.cost.train)) if (this.stock.availableTotal(r as ResourceId) < (v ?? 0)) return `${r === 'wood' ? '목재' : r}가 모자람`;
    for (const [r, v] of Object.entries(MILITARY.cost.train)) this.stock.withdraw(r as ResourceId, v ?? 0, b.uid, '훈련 비용');
    b.camp!.trainees.push(unitId);
    u.trained = u.trained ?? 0;
    this.releaseLabor(u);
    return null;
  }
  dismissTrainee(campUid: number, unitId: number) {
    const b = this.campOf(campUid);
    if (!b) return;
    b.camp!.trainees = b.camp!.trainees.filter((x) => x !== unitId);
    const u = this.unit(unitId);
    if (u) { u.trained = undefined; this.free(u); }
  }
  setInstructor(campUid: number, unitId: number | undefined) {
    const b = this.campOf(campUid);
    if (!b) return;
    const old = this.unit(b.camp!.instructor);
    if (old && old.id !== unitId) this.free(old);
    b.camp!.instructor = unitId;
    const u = this.unit(unitId);
    if (u) this.releaseLabor(u);
  }
  disband(unitId: number) {
    const u = this.unit(unitId);
    if (!u || !u.unitType) return;
    for (const s of this.state.squads) s.members = s.members.filter((m) => m !== unitId);
    this.state.squads = this.state.squads.filter((s) => s.members.length);
    u.unitType = undefined; u.soldier = undefined; u.trained = undefined;
    this.free(u);
    this.bus.emit('military:disbanded', { unit: unitId });
  }
  moveSquad(id: number, x: number, z: number, dirX?: number, dirZ?: number, width?: number) {
    const s = this.state.squads.find((q) => q.id === id);
    if (!s) return;
    const c = this.centroid(s);
    let dx = dirX ?? x - c[0], dz = dirZ ?? z - c[1];
    const d = Math.hypot(dx, dz);
    if (d > 1e-3) { s.dirX = dx / d; s.dirZ = dz / d; } else { dx = s.dirX; dz = s.dirZ; }
    if (width) s.width = Math.max(MILITARY.squad.minWidth, Math.min(MILITARY.squad.maxWidth, width));
    s.x = x; s.z = z; s.ordered = true; s.target = undefined; s.wall = undefined; s.siege = undefined; s.bridge = undefined;
  }
  attack(id: number, kind: 'squad' | 'building', target: number) {
    const s = this.state.squads.find((q) => q.id === id);
    if (s && !s.rout) { s.target = { kind, id: target }; s.ordered = true; s.wall = undefined; s.siege = undefined; s.bridge = undefined; }
  }
  setFlag(id: number, flag: 'hold' | 'noPursuit', on: boolean) {
    const s = this.state.squads.find((q) => q.id === id);
    if (s) s[flag] = on || undefined;
  }
  setFormation(id: number, kind: 'line' | 'square') { const s = this.state.squads.find((q) => q.id === id); if (s) s.formation = kind; }
  hold(id: number) {
    const s = this.state.squads.find((q) => q.id === id);
    if (!s) return;
    if (s.wall) return;
    const c = this.centroid(s);
    s.x = c[0]; s.z = c[1]; s.ordered = true; s.target = undefined; s.bridge = undefined;
  }
  returnHome(id: number) {
    const s = this.state.squads.find((q) => q.id === id);
    if (!s) return;
    s.ordered = false; s.target = undefined; s.wall = undefined; s.siege = undefined; s.bridge = undefined;
    const w = this.waitSpot(s);
    if (w) { s.x = w.x; s.z = w.z; s.dirX = w.dx; s.dirZ = w.dz; }
  }

  // ── 부대 ──

  centroid(s: SquadState): [number, number] {
    let x = 0, z = 0, n = 0;
    for (const id of s.members) { const u = this.unit(id); if (u) { x += u.x; z += u.z; n++; } }
    return n ? [x / n, z / n] : [s.x, s.z];
  }

  /** 진형 자리 (월드): 가로 대열은 폭만큼 한 줄씩, 사각 대열은 정사각형에 가깝게 */
  slots(s: SquadState): [number, number][] {
    const n = s.members.length, sp = MILITARY.squad.spacing;
    const cols = s.formation === 'square' ? Math.max(1, Math.ceil(Math.sqrt(n))) : Math.max(1, Math.min(n, Math.floor(s.width / sp) + 1));
    const fx = s.dirX, fz = s.dirZ, rx = fz, rz = -fx;
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, n - row * cols);
      const r = (col - (inRow - 1) / 2) * sp, b = row * sp;
      out.push([s.x + rx * r - fx * b, s.z + rz * r - fz * b]);
    }
    return out;
  }

  /** 대기소 앞 대기 자리 (연무장 로컬 → 월드) */
  private waitSpot(s: SquadState) {
    const b = this.state.building(s.camp);
    if (!b) return null;
    const def = Registry.building(b.defId);
    const a = def.annexes?.[2] ?? def.annexes?.[0];
    if (!a) return null;
    const k = this.state.squads.filter((q) => q.camp === s.camp).indexOf(s);
    // 대기소 정면(로컬 −x 쪽)으로 6m 앞, 부대마다 앞으로 한 줄씩
    const lx = a.x - 6 - k * 5, lz = a.z;
    const [x, z] = localToWorld(lx, lz, b.x, b.z, b.rot);
    const [fx, fz] = localToWorld(lx - 1, lz, b.x, b.z, b.rot);
    return { x, z, dx: fx - x, dz: fz - z };
  }

  private joinSquad(u: UnitStateData, camp: BuildingState, unit: string) {
    const max = unitDef(unit).squadMax;
    let s = this.state.squads.find((q) => q.camp === camp.uid && q.unit === unit && q.members.length < max);
    if (!s) {
      s = { id: this.state.nextSquadId++, unit, members: [], x: camp.x, z: camp.z, dirX: 0, dirZ: 1, width: MILITARY.squad.defaultWidth, formation: 'line', camp: camp.uid };
      this.state.squads.push(s);
      this.returnHome(s.id);
    }
    s.members.push(u.id);
    if (s.leader == null && MILITARY.squad.leader.classes.includes(this.classOf(u))) s.leader = u.id;
    return s;
  }

  /** 사람의 가구 신분 (main이 잇는다) */
  classOf: (u: UnitStateData) => string = () => 'unassigned';
  /** 분대장 사기 배율 (분대장이 부대에 남아 있으면) */
  leaderBonus(s: SquadState) { return s.leader != null && s.members.includes(s.leader) ? 1 + this.faction.apply('squad.leaderMorale', MILITARY.squad.leader.morale) : 1; }

  /** 능력치 (수정자: unit.<값> · unit.<병종>.<값>) */
  stat(unit: string, key: 'attack' | 'defense' | 'morale' | 'hp' | 'speed' | 'reach'): number {
    const base = unitDef(unit)[key];
    return this.faction.apply(`unit.${unit}.${key}`, this.faction.apply(`unit.${key}`, base));
  }
  /** 훈련 날수 (수정자 military.trainTime · military.trainTime.<병종>) */
  trainDays(unit: string) { return MILITARY.train.days * this.faction.apply('military.trainTime', 1) * this.faction.apply(`military.trainTime.${unit}`, 1); }

  // ── 매 틱 ──

  private releaseLabor(u: UnitStateData) {
    // 하던 일은 LaborSystem이 다음 정리 때 놓는다 (reserved) — 여기서는 서 있는 상태로
    if (u.role !== 'villager' && u.role !== 'child') this.onRelease(u);
  }
  /** 노동에서 바로 빼기 (main: labor.release) */
  onRelease: (u: UnitStateData) => void = () => {};

  private free(u: UnitStateData) {
    this.trips.delete(u.id); this.drill.delete(u.id); this.inst.delete(u.id);
    if (u.duty === 'military') { u.duty = undefined; u.align = undefined; u.action = undefined; if (u.state === 'work' || u.state === 'wander') u.state = 'idle'; u.timer = 0.3; }
  }

  cleanLoaded() {
    this.trips.clear(); this.drill.clear(); this.inst.clear();
    for (const u of this.state.units) if (u.duty === 'military') { u.duty = undefined; u.align = undefined; u.action = undefined; u.state = 'idle'; }
    const alive = new Set(this.state.units.map((u) => u.id));
    for (const b of this.camps()) if (b.camp) { b.camp.trainees = b.camp.trainees.filter((id) => alive.has(id)); if (b.camp.instructor != null && !alive.has(b.camp.instructor)) b.camp.instructor = undefined; }
    for (const s of this.state.squads) s.members = s.members.filter((id) => alive.has(id) && this.unit(id)?.unitType);
    this.state.squads = this.state.squads.filter((s) => s.members.length);
    // 부대에 없는 포졸은 부대에 넣는다
    for (const u of this.state.units) {
      if (!u.unitType || u.wounded != null || u.fallen || this.state.squads.some((s) => s.members.includes(u.id))) continue;
      const camp = this.camps()[0];
      if (camp) this.joinSquad(u, camp, u.unitType);
    }
  }

  update(dt: number): void {
    const st = this.state;
    this.acc += dt;
    if (this.acc >= 1) { this.acc = 0; this.annexes(); this.clean(); }
    const dayNo = Math.floor(st.time);
    if (dayNo !== this.day) { if (this.day >= 0) this.upkeep(); this.day = dayNo; }
    const clock = st.clock;
    const T = MILITARY.train;
    for (const b of this.camps()) {
      if (!b.camp) continue;
      const ready = b.status === 'complete' && this.annexReady(b, 0);
      const win = (u: UnitStateData) => { const o = (hash01(u.id * 17 + 3, 5) - 0.5) * 0.04; return clock >= T.from + o && clock < T.to + o && !isNight(clock); };
      const instr = this.unit(b.camp.instructor);
      const instrHere = !!instr && this.trips.get(instr.id)?.phase === 'drill';
      if (instr) this.person(instr, b, ready && win(instr), dt, true, instrHere);
      for (const id of b.camp.trainees) {
        const u = this.unit(id);
        if (u) this.person(u, b, ready && win(u), dt, false, instrHere);
      }
    }
    // 포졸: 낮 대기 · 명령받은 자리
    for (const s of st.squads) {
      const slots = this.slots(s);
      const day = clock >= MILITARY.duty.from && clock < MILITARY.duty.to && !isNight(clock);
      s.members.forEach((id, i) => {
        const u = this.unit(id);
        if (!u) return;
        if (this.combatControls(u)) return;
        const t = this.trips.get(id);
        if (t?.phase === 'issue') { this.issue(u, t, dt); return; }
        const on = s.ordered || day || u.role === 'warrior';
        if (!on) { if (u.duty === 'military') this.free(u); return; }
        if (u.duty !== 'military') { if (!this.available(u)) return; u.duty = 'military'; }
        const [sx, sz] = slots[i];
        const speed = this.stat(s.unit, 'speed') * MILITARY.squad.speed;
        if (Math.hypot(u.x - sx, u.z - sz) > MILITARY.squad.arrive) {
          u.state = 'wander'; u.action = undefined; u.align = undefined;
          walk(u, sx, sz, dt * speed);
        } else {
          u.state = 'work'; u.action = 'attention';
          u.fx = u.x + s.dirX * 3; u.fz = u.z + s.dirZ * 3;
        }
      });
    }
  }

  /** 마을 생활 중이고 집 밖이라 데려갈 수 있는가 */
  private available(u: UnitStateData) {
    if (u.wounded != null || u.fallen) return false;
    if (u.role === 'warrior') return true;
    return (u.role === 'villager' || u.role === 'child') && (u.duty == null || u.duty === 'military') && u.inside == null && u.state !== 'sit' && !u.debug
      && (u.duty != null || u.align == null) && !this.blocked(u);
  }

  /** 훈련생·교관 하루 */
  private person(u: UnitStateData, b: BuildingState, want: boolean, dt: number, instructor: boolean, instrHere: boolean) {
    const t = this.trips.get(u.id);
    const [hw, hd] = yardHalf(Registry.building(b.defId));
    const W = (x: number, z: number) => localToWorld(x, z, b.x, b.z, b.rot);
    if (!t) {
      if (!want || !this.available(u) || u.duty === 'military') return;
      u.duty = 'military'; u.state = 'wander'; u.action = undefined;
      this.trips.set(u.id, { phase: 'go', legs: [W(0, hd + 2.5), W(0, hd - 2)], t: 0 });
      return;
    }
    if (!want && t.phase !== 'out' && t.phase !== 'issue') {
      t.phase = 'out'; t.legs = [W(0, hd - 2), W(0, hd + 2.5)];
      u.action = undefined; u.state = 'wander'; u.align = undefined;
      this.drill.delete(u.id); this.inst.delete(u.id);
    }
    if (t.phase === 'issue') { this.issue(u, t, dt); return; }
    if (t.phase === 'go' || t.phase === 'out') {
      const leg = t.legs[0];
      if (!leg) { if (t.phase === 'out') { this.free(u); return; } t.phase = 'drill'; return; }
      if (walk(u, leg[0], leg[1], dt)) t.legs.shift();
      if (!t.legs.length && t.phase === 'out') this.free(u);
      else if (!t.legs.length) t.phase = 'drill';
      return;
    }
    // 연병장 안: 교관은 지휘청 앞 · 훈련생은 훈련 종목
    if (instructor) { this.instruct(u, b, dt, W); return; }
    const T = MILITARY.train;
    const unit = Registry.building(b.defId).training!.unit;
    u.trained = (u.trained ?? 0) + (dt / DAY.length) * (instrHere ? 1 : T.noInstructor) / Math.max(0.05, this.trainDays(unit)) * (this.instant ? 1e4 : 1);
    if ((u.trained ?? 0) >= 1) { this.graduate(u, b, t, W); return; }
    let d = this.drill.get(u.id);
    const camp = b.camp!;
    const idx = camp.trainees.indexOf(u.id);
    if (!d || d.t <= 0) {
      // 같은 연무장 훈련생은 같은 종목을 함께 한다 (첫 사람이 고른다)
      const lead = this.drill.get(camp.trainees[0]);
      const kind: Drill = idx > 0 && lead && lead.t > 2 ? lead.kind : (pickWeighted(Object.entries(T.drills).map(([k, v]) => [k as Drill, v.weight]), simRandom()) ?? 'line');
      const [a, c] = T.drills[kind].time;
      d = { kind, t: idx > 0 && lead && lead.kind === kind ? lead.t : a + simRandom() * (c - a), s: 0 };
      this.drill.set(u.id, d);
    }
    d.t -= dt;
    let tx: number, tz: number, fx: number, fz: number, act: string;
    if (d.kind === 'march') {
      // 연병장 둘레 고리를 한 줄로 행진 (사람마다 1.4m 뒤)
      d.s += dt * 1.0;
      const loop: [number, number][] = [[-12, -1], [12, -1], [12, 10], [-12, 10]];
      const per = 2 * (24 + 11);
      const lead = this.drill.get(camp.trainees[0]);
      const s = (((lead ?? d).s - idx * 1.4) % per + per) % per;
      let acc = 0; let p: [number, number] = loop[0], q = loop[1];
      for (let i = 0; i < 4; i++) {
        const A = loop[i], B = loop[(i + 1) % 4], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        if (s <= acc + L) { const f = (s - acc) / L; p = [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f]; q = B; break; }
        acc += L;
      }
      [tx, tz] = W(p[0], p[1]); [fx, fz] = W(q[0], q[1]); act = 'march';
    } else if (d.kind === 'dummy') {
      const k = idx % 5, row = Math.floor(idx / 5);
      const lx = -12 + k * 2.5 + (row % 2 ? 0.7 : -0.7) * Math.min(1, row), lz = 6.5 + 1.4 + Math.floor(row / 2) * 1.2;
      [tx, tz] = W(lx, lz); [fx, fz] = W(-12 + k * 2.5, 6.5); act = 'dummy';
    } else {
      // 두 줄 가로 대열: 지휘청(교관) 쪽을 보고 찌른다
      const col = idx % 10, row = Math.floor(idx / 10);
      const lx = (col - 4.5) * 1.8, lz = 0.5 + row * 1.8;
      [tx, tz] = W(lx, lz); [fx, fz] = W(lx, -6); act = 'thrust';
    }
    void hw;
    const far = Math.hypot(u.x - tx, u.z - tz);
    if (act === 'march') {
      u.align = true; u.state = 'wander'; u.action = 'march';
      stepTo(u, tx, tz, Math.max(dt * 1.6, far > 2 ? dt * 2.4 : 0));
      return;
    }
    if (far > 0.25) { u.align = undefined; u.state = 'wander'; u.action = undefined; walk(u, tx, tz, dt); return; }
    u.align = true; u.state = 'work'; u.action = act; u.fx = fx; u.fz = fz;
  }

  private instruct(u: UnitStateData, _b: BuildingState, dt: number, W: (x: number, z: number) => [number, number]) {
    const [tx, tz] = W(0, -4.6);
    if (Math.hypot(u.x - tx, u.z - tz) > 0.3) { u.state = 'wander'; u.action = undefined; walk(u, tx, tz, dt); return; }
    let s = this.inst.get(u.id);
    if (!s || s.t <= 0) {
      const drum = simRandom() < MILITARY.train.drumChance;
      s = { act: drum ? 'drum' : 'command', t: drum ? MILITARY.train.drumTime : 6 + simRandom() * 6 };
      this.inst.set(u.id, s);
    }
    s.t -= dt;
    if (s.act === 'drum') {
      // 북 앞에 서서 친다 (data yeonmujang drum 자리 옆)
      const [dx, dz] = W(7.6, -4.4);
      if (Math.hypot(u.x - dx, u.z - dz) > 0.3) { u.state = 'wander'; u.action = undefined; walk(u, dx, dz, dt); s.t += dt; return; }
      const [fx, fz] = W(7.6, -5.4);
      u.state = 'work'; u.action = 'drum'; u.fx = fx; u.fz = fz; u.align = true;
      return;
    }
    const [fx, fz] = W(0, 3);
    u.state = 'work'; u.action = 'command'; u.fx = fx; u.fz = fz; u.align = true;
  }

  /** 훈련을 마쳤다: 무기고 앞으로 가서 당파를 받는다 */
  private graduate(u: UnitStateData, b: BuildingState, t: Trip, W: (x: number, z: number) => [number, number]) {
    const def = Registry.building(b.defId);
    const ar = def.annexes?.[1];
    const spot = ar ? W(ar.x + 4.2, ar.z) : W(0, 0);
    t.phase = 'issue'; t.legs = [spot]; t.t = MILITARY.train.issueTime;
    b.camp!.trainees = b.camp!.trainees.filter((x) => x !== u.id);
    this.drill.delete(u.id);
    const unit = def.training!.unit;
    u.unitType = unit;
    u.trained = undefined;
    u.soldier = { squad: 0, morale: this.stat(unit, 'morale'), hp: this.stat(unit, 'hp') };
    const s = this.joinSquad(u, b, unit);
    u.soldier.squad = s.id;
    u.align = undefined;
    // 당파 받는 동안은 아직 빈손 (u.unitType이 있어도 action 'receive')
    this.bus.emit('military:trained', { uid: b.uid, unit: u.id });
  }

  private issue(u: UnitStateData, t: Trip, dt: number) {
    const leg = t.legs[0];
    if (leg) { u.state = 'wander'; u.action = undefined; if (walk(u, leg[0], leg[1], dt)) t.legs.shift(); return; }
    t.t -= dt;
    u.state = 'work'; u.action = t.t > MILITARY.train.issueTime * 0.4 ? 'receive' : 'attention';
    if (t.t <= 0) { this.trips.delete(u.id); u.action = 'attention'; }
  }

  /** 하루 유지비: 포졸 1명당 식량 (쌀 → 생선 → 고기 순). 못 먹으면 사기 하락 */
  private upkeep() {
    const C = MILITARY.cost;
    const foods: ResourceId[] = ['rice', 'fish', 'meat'];
    for (const s of this.state.squads) for (const id of s.members) {
      const u = this.unit(id);
      if (!u?.soldier || u.faction) continue;
      let need = C.upkeep;
      for (const f of foods) { if (need <= 1e-6) break; const got = this.stock.withdraw(f, Math.min(need, this.stock.availableTotal(f)), s.camp, '포졸 유지비'); need -= got; }
      const max = this.stat(s.unit, 'morale') * this.leaderBonus(s);
      u.soldier.morale = Math.max(0, Math.min(max, u.soldier.morale + (need > 1e-3 ? -C.hungryMorale * max : C.fedMorale * max)));
    }
  }

  // ── 부속 건물 · 정리 ──

  /** k번째 부속 건물이 다 지어졌는가 */
  annexReady(b: BuildingState, k: number) {
    const uid = b.camp?.annexes[k];
    return uid != null && this.state.building(uid)?.status === 'complete';
  }

  private annexes() {
    for (const b of this.state.buildings) {
      const def = Registry.building(b.defId);
      if (!def.annexes?.length) continue;
      b.camp ??= { trainees: [], annexes: [] };
      if (b.status !== 'complete') continue;
      const list = b.camp.annexes;
      // 없어진 부속 건물은 다시 연다
      for (let i = 0; i < list.length; i++) if (!this.state.building(list[i])) { list.length = i; break; }
      if (list.length < def.annexes.length) {
        const prev = list.length ? this.state.building(list[list.length - 1]) : undefined;
        if (list.length === 0 || prev?.status === 'complete') {
          const a = def.annexes[list.length];
          const w = annexWorld(b.x, b.z, b.rot, a);
          const nb = this.spawn(a.defId, w.x, w.z, w.rot, b.baseY);
          if (nb) { nb.parent = b.uid; nb.plot = b.plot; list.push(nb.uid); }
        }
      } else if (def.plotWall?.afterAnnexes && b.plot != null && list.every((u) => this.state.building(u)?.status === 'complete')) {
        const p = this.state.plot(b.plot);
        if (p && p.wall.type === 'none') this.wall(p.id, def.plotWall.type);
      }
    }
    // 본 건물이 없어진 부속 건물은 철거
    for (const b of [...this.state.buildings]) if (b.parent != null && !this.state.building(b.parent)) this.demolish(b.uid);
  }

  private clean() {
    const alive = new Set(this.state.units.map((u) => u.id));
    for (const b of this.camps()) {
      if (!b.camp) continue;
      b.camp.trainees = b.camp.trainees.filter((id) => alive.has(id) && !this.unit(id)!.unitType);
      if (b.camp.instructor != null && !alive.has(b.camp.instructor)) b.camp.instructor = undefined;
    }
    for (const s of this.state.squads) s.members = s.members.filter((id) => alive.has(id));
    this.state.squads = this.state.squads.filter((s) => s.members.length);
  }

  /** 디버그·도적: 가구 없는 무리 (세력 faction) 를 (x, z) 에 n명 — 부대 id */
  spawnBand(n: number, x: number, z: number, faction: string, unit = 'podol', newPerson?: () => Partial<UnitStateData>): number {
    const s: SquadState = { id: this.state.nextSquadId++, unit, members: [], x, z, dirX: 0, dirZ: 1, width: MILITARY.squad.defaultWidth, formation: 'line', camp: -1, faction, base: [x, z], ordered: true };
    this.state.squads.push(s);
    for (let i = 0; i < n; i++) {
      const u = { id: this.state.nextUnitId++, role: 'warrior', home: -1, x: x + ((i % 5) - 2) * 1.4, z: z + Math.floor(i / 5) * 1.4, state: 'idle', timer: 0,
        sex: 'm', ...(newPerson?.() ?? {}), faction, unitType: unit,
        soldier: { squad: s.id, morale: this.stat(unit, 'morale'), hp: this.stat(unit, 'hp') } } as UnitStateData;
      this.state.units.push(u);
      s.members.push(u.id);
    }
    return s.id;
  }
  /** 무리 사람 만들기 (이름·나이 — main이 잇는다) */
  bandPerson: () => Partial<UnitStateData> = () => ({});
  raise(faction: string, unit: string, n: number, x: number, z: number): number {
    return this.spawnBand(n, x, z, faction, unit, this.bandPerson);
  }
  /** 무리 거두기: 살아 있는 사람을 지우고 부대를 없앤다 (쓰러진 사람은 그대로 두어 전투가 치운다) */
  gather(squad: number): number {
    const s = this.state.squads.find((q) => q.id === squad);
    if (!s || s.camp >= 0) return 0;
    const ids = new Set(s.members);
    this.state.units = this.state.units.filter((u) => !ids.has(u.id));
    this.state.squads = this.state.squads.filter((q) => q !== s);
    return ids.size;
  }
  /** 전투가 이 사람을 움직이는 중 (systems/CombatSystem.controls) */
  combatControls: (u: UnitStateData) => boolean = () => false;
  /** 부상에서 돌아온 병사: 원래 부대(없으면 새 부대)로 */
  rejoin(u: UnitStateData) {
    if (!u.unitType || this.state.squads.some((s) => s.members.includes(u.id))) return;
    const old = this.state.squads.find((s) => s.id === u.soldier?.squad && s.camp >= 0);
    if (old) { old.members.push(u.id); return; }
    const camp = this.camps()[0];
    if (camp) u.soldier!.squad = this.joinSquad(u, camp, u.unitType).id;
  }

  /** 디버그: 포졸 n명 바로 만들기 (자격 있는 성인 남자, 없으면 아무 성인) */
  spawnSoldiers(n: number): number {
    const camp = this.camps()[0];
    if (!camp) return 0;
    camp.camp ??= { trainees: [], annexes: [] };
    let k = 0;
    for (const u of this.state.units) {
      if (k >= n) break;
      if (u.unitType || u.household == null || isChild(u) || this.clsOf(u) === 'gentry' || this.isInstructor(u.id)) continue;
      camp.camp.trainees = camp.camp.trainees.filter((x) => x !== u.id);
      this.onRelease(u);
      const unit = Registry.building(camp.defId).training!.unit;
      u.unitType = unit;
      u.soldier = { squad: 0, morale: this.stat(unit, 'morale'), hp: this.stat(unit, 'hp') };
      u.soldier.squad = this.joinSquad(u, camp, unit).id;
      k++;
    }
    return k;
  }
  /** 디버그: 훈련생 모두 훈련 마침 */
  finishTraining() { for (const b of this.camps()) for (const id of b.camp?.trainees ?? []) { const u = this.unit(id); if (u) u.trained = 1; } }
}

function stepTo(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}

/** 연무장 마당 레이아웃을 쓰는 곳 (패널 등) */
export const yardLayoutOf = (b: BuildingState) => getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
