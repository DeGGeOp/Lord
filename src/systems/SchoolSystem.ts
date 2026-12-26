import { CALENDAR } from '../data/calendar';
import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import { Registry } from '../core/Registry';
import { SCHOOL } from '../data/school';
import { EDUCATION } from '../data/education';
import { DAY, isNight } from '../data/daynight';
import { classMatch, classOf, type ClassId } from '../data/classes';
import type { ClassRule } from '../data/buildings/types';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import type { FactionController } from './FactionController';
import { walk } from './Movement';
import { isChild } from './People';
import { hash01, pickWeighted } from '../data/fidget';

type Phase = 'go' | 'in' | 'seated' | 'out';
interface Trip { b: number; phase: Phase; legs: [number, number][]; seat: number; teacher: boolean; tour?: [number, number][] }

/**
 * 서당 (교육 시설):
 * - 훈장 한 명 (def.teacher 자격), 학생 최대 attendance.maxStudents (자격: attendance.eligible → 수정자 school.attend.<신분>.<나이대>.<성별>).
 *   학생은 서당에서 attendance.radius 안에 사는 아이를 자동으로 들이고, 패널에서 빼거나 넣을 수 있다.
 * - 하루: 아침(SCHOOL.from)에 서당으로 걸어와 서안 앞에 앉아 공부하고, 저녁(SCHOOL.to)에 집으로 돌아간다 (사람마다 조금씩 어긋남).
 *   그 밖의 시간은 마을 생활(VillagerSystem) 그대로. 공부하는 동안 u.duty = 'school' — 마을 생활·노동에서 빠진다.
 * - 학식: 앉아 공부하는 학생 × SCHOOL.perStudent(하루) × 훈장 계수 × 수정자 school.knowledge. 훈장이 없으면 0.
 * - 학업: 학생마다 공부한 날수 u.study (나중에 과거·관직).
 * - 성인이 된 학생은 저절로 나간다.
 */
export class SchoolSystem implements System {
  readonly name = 'school';
  private trips = new Map<number, Trip>();
  private acc = 0;
  /** 오늘 지금까지 / 어제 하루 학식 */
  today = 0;
  yesterday = 0;
  private day = -1;
  /** 학식이 생기면 (ResearchSystem이 받는다) */
  onKnowledge: (amt: number) => void = () => {};
  /** 다른 시설이 맡은 사람 (연무장 훈련생 등) */
  busyElsewhere: (u: UnitStateData) => boolean = () => false;
  /** 건물 충돌체 안에 서 있는가 (집 안·마루 위에서 바로 끌어내지 않는다 — main: colliders) */
  blocked: (u: UnitStateData) => boolean = () => false;
  /** 지금 계절 (0 봄 ~ 3 겨울 — main: 생태 계절) */
  season: () => number = () => 0;
  /** 농사 자격 (농번기 결석 — main: labor.can(u, 'farming')) */
  canFarm: (u: UnitStateData) => boolean = () => true;
  /** 서당 수료 (main: 알림 · 중인 승급 규칙) */
  onGraduate: (u: UnitStateData) => void = () => {};
  /** 수업료를 못 내 그만둠 (main: 알림) */
  onUnpaid: (u: UnitStateData) => void = () => {};
  private absentDay = -1;
  private seasonNo = -1;

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  schools(): BuildingState[] { return this.state.buildings.filter((b) => Registry.building(b.defId).role.type === 'school'); }

  private unit(id: number | undefined) { return this.state.unit(id); }
  private clsOf(u: UnitStateData) { const h = u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined; return classOf(h?.class); }

  /** 자격 규칙 하나라도 맞으면 1 → 수정자 (서당 개방 같은 제도가 평민 아이를 연다) */
  attendEff(u: UnitStateData): number {
    const def = this.schools()[0] ? Registry.building(this.schools()[0].defId) : Registry.buildings().find((d) => d.role.type === 'school');
    const rules = def?.attendance?.eligible ?? [];
    const cls = this.clsOf(u), age = isChild(u) ? 'child' : 'adult', sex = u.sex ?? 'm';
    const base = rules.some((r) => classMatch(r.class, cls) && (!r.age || r.age === age) && (!r.sex || r.sex === sex)) ? 1 : 0;
    return this.faction.apply(`school.attend.${cls}.${age}.${sex}`, base);
  }
  canStudy(u: UnitStateData) { return u.household != null && !u.debug && !u.unitType && u.graduated == null && isChild(u) && (u.age ?? 0) >= SCHOOL.minAge && this.attendEff(u) > 1e-3; }
  canTeach(u: UnitStateData, b: BuildingState) {
    const rules: ClassRule[] = Registry.building(b.defId).teacher?.eligible ?? [];
    const cls = this.clsOf(u), age = isChild(u) ? 'child' : 'adult';
    return u.household != null && !u.debug && !u.unitType && rules.some((r) => classMatch(r.class, cls) && (!r.age || r.age === age) && (!r.sex || r.sex === (u.sex ?? 'm')));
  }

  private homeXZ(u: UnitStateData): [number, number] {
    const h = u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined;
    const p = h ? this.state.plots.find((q) => q.id === h.plot) : undefined;
    if (p?.verts?.length) { let x = 0, z = 0; for (const v of p.verts) { x += v[0]; z += v[1]; } return [x / p.verts.length, z / p.verts.length]; }
    return [u.x, u.z];
  }

  /** 정원 (수정자 school.capacity — 서당 확충) */
  capacity(b: BuildingState) { return Math.round(this.faction.apply('school.capacity', Registry.building(b.defId).attendance?.maxStudents ?? 8)); }
  /** 신분 우선순위 (data/education priority — 작을수록 먼저) */
  rank(u: UnitStateData) { const i = EDUCATION.priority.indexOf(this.clsOf(u)); return i < 0 ? 99 : i; }
  /** 계절마다 내는 수업료 (신분별 — 0이면 없음) */
  fee(u: UnitStateData) { return EDUCATION.tuition.perSeason[this.clsOf(u) as ClassId] ?? 0; }
  private household(u: UnitStateData) { return u.household != null ? this.state.households.find((x) => x.id === u.household) : undefined; }
  /** 가구 곳간에 수업료가 있는가 */
  canPay(u: UnitStateData) { const f = this.fee(u); return f <= 0 || (this.household(u)?.store?.[EDUCATION.tuition.resource] ?? 0) >= f - 1e-6; }
  /** 이번 계절 번호 (수업료 · 30일마다) */
  seasonIndex() { return Math.floor(this.state.time / CALENDAR.seasonDays); }
  /** 오늘 농사를 도우러 빠졌는가 */
  absent(u: UnitStateData) { return u.absentDay === Math.floor(this.state.time); }

  /** 어느 서당의 훈장·학생인가 (군사 징집에서 뺀다) */
  enrolled(id: number) { return this.schools().some((s) => s.school?.teacher === id || !!s.school?.students.includes(id)); }

  /** 지금 다른 서당에 있거나 다른 일을 맡은 사람인가 */
  private taken(u: UnitStateData, except?: BuildingState) {
    for (const s of this.schools()) {
      if (s === except || !s.school) continue;
      if (s.school.teacher === u.id || s.school.students.includes(u.id)) return true;
    }
    return this.busyElsewhere(u);
  }

  /** 자동 입학 후보 (반경 안, 가까운 순) */
  candidates(b: BuildingState, teacher = false): UnitStateData[] {
    const def = Registry.building(b.defId);
    const R = def.attendance?.radius ?? 140;
    return this.state.units
      .filter((u) => (teacher ? this.canTeach(u, b) : this.canStudy(u)) && !this.taken(u, b) && (!b.school || (b.school.teacher !== u.id && !b.school.students.includes(u.id))))
      .map((u) => ({ u, d: Math.hypot(this.homeXZ(u)[0] - b.x, this.homeXZ(u)[1] - b.z) }))
      .filter((c) => teacher || (c.d <= R && this.canPay(c.u) && b.school?.unpaid?.[c.u.id] !== this.seasonIndex()))
      .sort((a, c) => (teacher ? 0 : this.rank(a.u) - this.rank(c.u)) || a.d - c.d).map((c) => c.u);
  }

  setTeacher(b: BuildingState, id: number | undefined, ousted = false) {
    b.school ??= { students: [] };
    if (b.school.teacher != null && b.school.teacher !== id) this.dismiss(b.school.teacher);
    // 내보낸 훈장은 저절로 다시 뽑지 않는다 (손으로 다시 앉히면 풀린다)
    if (id == null && b.school.teacher != null && ousted) (b.school.out ??= []).push(b.school.teacher);
    if (id != null) b.school.out = b.school.out?.filter((x) => x !== id);
    b.school.teacher = id;
  }
  addStudent(b: BuildingState, id: number) {
    b.school ??= { students: [] };
    if (b.school.students.length >= this.capacity(b) || b.school.students.includes(id)) return;
    const u = this.unit(id);
    if (u && !this.pay(b, u)) return;
    b.school.students.push(id);
    b.school.out = b.school.out?.filter((x) => x !== id);
  }
  removeStudent(b: BuildingState, id: number) {
    if (!b.school) return;
    b.school.students = b.school.students.filter((x) => x !== id);
    (b.school.out ??= []).push(id);
    this.dismiss(id);
  }

  /** 서당에서 돌려보낸다 (앉아 있으면 그 자리에서 일어나 마을 생활로) */
  private dismiss(id: number) {
    const u = this.unit(id);
    const t = this.trips.get(id);
    if (u && t && (t.phase === 'in' || t.phase === 'seated')) { this.leave(u, t); return; }
    this.trips.delete(id);
    if (u && u.duty === 'school') this.free(u);
  }

  private free(u: UnitStateData) {
    u.duty = undefined; u.align = undefined; u.action = undefined;
    if (u.state === 'work' || u.state === 'wander') u.state = 'idle';
    u.timer = 0.3;
    this.trips.delete(u.id);
  }

  /** 불러온 뒤: 걷던 길은 저장하지 않으므로 서당 일을 비운다 */
  cleanLoaded() {
    this.trips.clear();
    for (const u of this.state.units) if (u.duty === 'school') { u.duty = undefined; u.align = undefined; u.action = undefined; u.state = 'idle'; }
    for (const b of this.schools()) if (b.school) b.school.students = b.school.students.filter((id) => this.unit(id));
  }

  /** 서당 자리들 (월드): 학생 자리 · 훈장 자리 · 문 앞 · 마루 들머리 */
  private seats(b: BuildingState) {
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const w = (x: number, z: number) => localToWorld(x, z, b.x, b.z, b.rot);
    const st: { x: number; z: number; fx: number; fz: number; lx: number; lz: number }[] = [];
    let teacher: typeof st[number] | undefined;
    for (const p of L.props) {
      if (p.def.kind !== 'seoan') continue;
      const seat = p.def.params?.seat ?? 1, t = !!p.def.params?.teacher;
      const off = (t ? 0.46 : 0.38) / 2 + 0.33;
      const lz = p.z + seat * off;
      const [x, z] = w(p.x, lz), [fx, fz] = w(p.x, lz - seat * 2);
      const s = { x, z, fx, fz, lx: p.x, lz };
      if (t) teacher = s; else st.push(s);
    }
    // 앞줄(훈장에 가까운 줄)부터, 가운데부터
    st.sort((a, c) => a.lz - c.lz || Math.abs(a.lx) - Math.abs(c.lx));
    const e = L.entrance;
    const out = w(e.p[0] + e.n[0] * (L.spec.foundation.margin + 1.6), e.p[1] + e.n[1] * (L.spec.foundation.margin + 1.6));
    const lip = (lx: number) => w(lx, e.p[1] + e.n[1] * 0.2);
    return { st, teacher, out, lip, w };
  }

  /** 수업을 멈춤 (경보 — main이 잇는다) */
  halt: () => boolean = () => false;
  private inWindow(u: UnitStateData, clock: number) {
    const o = (hash01(u.id * 31 + 7, 3) - 0.5) * 2 * SCHOOL.spread;
    return !this.halt() && clock >= SCHOOL.from + o && clock < SCHOOL.to + o && !isNight(clock);
  }

  update(dt: number): void {
    const st = this.state;
    const dayNo = Math.floor(st.time);
    if (dayNo !== this.day) { if (this.day >= 0) this.yesterday = this.today; this.today = 0; this.day = dayNo; }
    if (dayNo !== this.absentDay) { this.absentDay = dayNo; this.rollAbsence(dayNo); }
    const sn = this.seasonIndex();
    if (sn !== this.seasonNo) { const first = this.seasonNo < 0; this.seasonNo = sn; if (!first) this.collectTuition(); }
    this.acc += dt;
    if (this.acc >= SCHOOL.enrollInterval) { this.acc = 0; this.roster(); }
    const clock = st.clock;
    for (const b of this.schools()) {
      if (!b.school) continue;
      const ok = b.status === 'complete';
      const tu = this.unit(b.school.teacher);
      const teacherHere = !!tu && this.trips.get(tu.id)?.phase === 'seated';
      const ids = [...(b.school.teacher != null ? [b.school.teacher] : []), ...b.school.students];
      for (const id of ids) {
        const u = this.unit(id);
        if (!u) continue;
        const teacher = id === b.school.teacher;
        const t = this.trips.get(id);
        const want = ok && this.inWindow(u, clock) && (teacher || (!!tu && !this.absent(u)));
        if (!t) {
          if (want && this.available(u)) this.start(u, b, teacher);
          continue;
        }
        if (!want && t.phase !== 'out') { this.leave(u, t); continue; }
        this.tick(u, t, b, dt, teacherHere);
      }
    }
    // 서당이 없어졌거나 명단에서 빠진 사람
    for (const [id, t] of [...this.trips]) {
      const b = st.buildings.find((x) => x.uid === t.b);
      const u = this.unit(id);
      if (!u) { this.trips.delete(id); continue; }
      if (!b || !b.school || (b.school.teacher !== id && !b.school.students.includes(id))) {
        if (t.phase === 'out') continue;
        if (!b) this.free(u); else this.leave(u, t);
      }
    }
  }

  /** 마을 생활 중이고 집 밖에 있어 데려갈 수 있는가 */
  private available(u: UnitStateData) {
    return (u.role === 'villager' || u.role === 'child') && u.duty == null && u.inside == null && u.state !== 'sit' && !u.debug
      && (u.duty != null || u.align == null) && !this.blocked(u);
  }

  private start(u: UnitStateData, b: BuildingState, teacher: boolean) {
    const S = this.seats(b);
    const i = teacher ? -1 : b.school!.students.indexOf(u.id);
    const s = teacher ? S.teacher : S.st[i];
    if (!s) return;
    u.duty = 'school';
    u.state = 'wander'; u.action = undefined; u.tx = u.tz = undefined; u.rest = undefined;
    const lip = S.lip(s.lx);
    this.trips.set(u.id, { b: b.uid, phase: 'go', legs: [S.out, lip, [s.x, s.z]], seat: i, teacher });
  }

  private leave(u: UnitStateData, t: Trip) {
    const b = this.state.buildings.find((x) => x.uid === t.b);
    if (!b || t.phase === 'go') { this.free(u); return; }
    const S = this.seats(b);
    const lx = t.teacher ? 0 : S.st[t.seat]?.lx ?? 0;
    t.phase = 'out';
    t.tour = undefined;
    t.legs = [S.lip(lx), S.out];
    u.state = 'wander'; u.action = undefined; u.align = true;
  }

  private tick(u: UnitStateData, t: Trip, b: BuildingState, dt: number, teacherHere: boolean) {
    const sp = 1.1 * dt;
    if (t.phase === 'go') {
      const [x, z] = t.legs[0];
      if (walk(u, x, z, dt)) { t.legs.shift(); t.phase = 'in'; u.align = true; }
      return;
    }
    if (t.phase === 'in' || t.phase === 'out') {
      const leg = t.legs[0];
      if (!leg) {
        if (t.phase === 'out') { this.free(u); return; }
        this.sit(u, t, b);
        return;
      }
      if (stepTo(u, leg[0], leg[1], sp * 0.8)) t.legs.shift();
      if (t.phase === 'out' && t.legs.length === 0) this.free(u);
      return;
    }
    // 앉아서 공부·가르치기
    if (t.tour) {
      // 훈장이 학생들 사이를 거닌다
      const leg = t.tour[0];
      u.state = 'wander';
      if (!leg) { t.tour = undefined; this.sit(u, t, b); return; }
      if (stepTo(u, leg[0], leg[1], sp * 0.45)) t.tour.shift();
      return;
    }
    u.timer -= dt;
    if (!t.teacher) {
      const days = dt / DAY.length;
      u.study = (u.study ?? 0) + days * (teacherHere ? 1 : EDUCATION.noTeacher) * this.faction.apply('school.study', 1);
      if (u.study >= EDUCATION.graduate && u.graduated == null) { this.graduate(u, b); return; }
      if (teacherHere) {
        const rate = SCHOOL.perStudent * SCHOOL.teacherBonus / ((SCHOOL.to - SCHOOL.from));
        const k = this.faction.apply('school.knowledge', rate) * days;
        this.today += k;
        this.onKnowledge(k);
      }
    }
    if (u.timer > 0) return;
    const acts = t.teacher ? SCHOOL.teacherActs : SCHOOL.acts;
    const pick = pickWeighted(Object.entries(acts).map(([k, a]) => [k, a.weight] as [string, number]), simRandom()) ?? 'read';
    const a = (acts as Record<string, { weight: number; time: [number, number] }>)[pick];
    if (t.teacher && pick === 'walk') {
      const S = this.seats(b);
      const xs = [...new Set(S.st.map((s) => s.lx))].sort((p, q) => p - q);
      const aisle = xs.length > 1 ? (xs[0] + xs[1]) / 2 : 0;
      const zMid = S.st.length ? (Math.min(...S.st.map((s) => s.lz)) + Math.max(...S.st.map((s) => s.lz))) / 2 : 0;
      const tz = S.teacher!.lz;
      t.tour = [S.w(aisle, tz + 0.5), S.w(aisle, zMid + 0.3), S.w(-aisle, zMid + 0.3), S.w(-aisle, tz + 0.5), [S.teacher!.x, S.teacher!.z]];
      u.action = 'walkAmong';
      return;
    }
    u.action = pick;
    u.timer = a.time[0] + simRandom() * (a.time[1] - a.time[0]);
  }

  private sit(u: UnitStateData, t: Trip, b: BuildingState) {
    const S = this.seats(b);
    const s = t.teacher ? S.teacher : S.st[t.seat];
    t.phase = 'seated';
    u.state = 'work';
    u.align = true;
    if (s) { u.x = s.x; u.z = s.z; u.fx = s.fx; u.fz = s.fz; }
    u.action = t.teacher ? 'recite' : 'read';
    u.timer = 2 + simRandom() * 4;
  }

  /** 명단 고치기: 없어진 사람·자란 학생 빼기, 훈장·학생 자동 채우기 */
  private roster() {
    for (const b of this.schools()) {
      const def = Registry.building(b.defId);
      b.school ??= { students: [] };
      const S = b.school;
      if (S.teacher != null) { const u = this.unit(S.teacher); if (!u || !this.canTeach(u, b)) this.setTeacher(b, undefined); }
      for (const id of [...S.students]) {
        const u = this.unit(id);
        if (!u || !this.canStudy(u)) {
          S.students = S.students.filter((x) => x !== id);
          if (u) this.dismiss(id);
          if (u && !isChild(u)) this.bus.emit('school:graduated', { uid: b.uid, unit: id });
        }
      }
      if (b.status !== 'complete') continue;
      if (S.teacher == null) { const c = this.candidates(b, true).find((q) => !S.out?.includes(q.id)); if (c) this.setTeacher(b, c.id); }
      if (S.manual) continue;
      void def;
      const max = this.capacity(b);
      for (const c of this.candidates(b)) {
        if (S.out?.includes(c.id)) continue;
        if (S.students.length >= max) {
          // 정원이 찼으면 신분 우선순위: 더 낮은 신분 학생 중 가장 늦게 들어온 아이와 바꾼다
          const worst = [...S.students].reverse().map((id) => this.unit(id)).find((w) => w && this.rank(w) > this.rank(c));
          if (!worst) break;
          this.removeStudent(b, worst.id);
          S.out = S.out?.filter((x) => x !== worst.id);
        }
        if (!this.pay(b, c)) continue;
        S.students.push(c.id);
      }
    }
  }

  /** 수료: 서당을 마치고 집으로 (알림) */
  graduate(u: UnitStateData, b?: BuildingState) {
    u.graduated = this.state.time;
    u.study = Math.max(u.study ?? 0, EDUCATION.graduate);
    const s = b ?? this.schools().find((x) => x.school?.students.includes(u.id));
    if (s?.school) {
      s.school.students = s.school.students.filter((x) => x !== u.id);
      if (s.school.paid) delete s.school.paid[u.id];
    }
    this.dismiss(u.id);
    this.onGraduate(u);
  }

  /** 수업료: 이번 계절 몫을 아직 안 냈으면 가구 곳간 → 훈장 가구 곳간. 못 내면 false */
  private pay(b: BuildingState, u: UnitStateData): boolean {
    const fee = this.fee(u);
    if (fee <= 0) return true;
    b.school ??= { students: [] };
    const sn = this.seasonIndex();
    if (b.school.paid?.[u.id] === sn) return true;
    const h = this.household(u), res = EDUCATION.tuition.resource;
    const have = h?.store?.[res] ?? 0;
    if (!h || have < fee - 1e-6) return false;
    h.store = { ...h.store, [res]: have - fee };
    const t = this.unit(b.school.teacher), th = t ? this.household(t) : undefined;
    if (th) th.store = { ...th.store, [res]: (th.store?.[res] ?? 0) + fee };
    (b.school.paid ??= {})[u.id] = sn;
    return true;
  }

  /** 새 계절: 학생마다 수업료를 걷는다 — 못 내면 그 아이는 이번 계절 서당을 그만둔다 */
  collectTuition() {
    const sn = this.seasonIndex();
    for (const b of this.schools()) {
      if (!b.school) continue;
      for (const id of [...b.school.students]) {
        const u = this.unit(id);
        if (!u || this.pay(b, u)) continue;
        b.school.students = b.school.students.filter((x) => x !== id);
        (b.school.unpaid ??= {})[id] = sn;
        this.dismiss(id);
        this.onUnpaid(u);
      }
    }
  }

  /** 농번기: 신분별 확률로 그날 서당 대신 집 농사 (농사 자격 있는 아이만) */
  private rollAbsence(day: number) {
    const A = EDUCATION.absence;
    if (!A.seasons.includes(this.season())) return;
    for (const b of this.schools()) for (const id of b.school?.students ?? []) {
      const u = this.unit(id);
      if (!u) continue;
      const p = A.chance[this.clsOf(u) as ClassId] ?? 0;
      if (p <= 0 || (A.needsFarming && !this.canFarm(u))) continue;
      if (hash01(u.id * 131 + day, 11) < p) u.absentDay = day;
    }
  }

  /** 패널: 지금 공부 중인 학생 수 */
  studying(b: BuildingState) {
    return (b.school?.students ?? []).filter((id) => this.trips.get(id)?.phase === 'seated').length;
  }
  isSeated(id: number) { return this.trips.get(id)?.phase === 'seated'; }

  /** 하루 학식 추정 (패널·발전표): 학생 수 × 하루 기본 × 훈장 계수 × 수정자 */
  dailyEstimate(): number {
    let n = 0;
    for (const b of this.schools()) if (b.status === 'complete' && b.school?.teacher != null) n += b.school.students.length;
    return this.faction.apply('school.knowledge', SCHOOL.perStudent * SCHOOL.teacherBonus) * n;
  }
}

function stepTo(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
