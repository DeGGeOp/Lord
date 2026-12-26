import { CALENDAR } from '../data/calendar';
import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { EDUCATION, EXAM } from '../data/education';
import { classOf, type ClassId } from '../data/classes';
import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { UnitStateData } from '../entities/Unit';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import type { FactionController } from './FactionController';
import { walk } from './Movement';
import { isChild } from './People';
import { callName } from '../data/names';

/** 한 해 = 4계절 × 30일 */
const YEAR = CALENDAR.yearDays, SEASON = CALENDAR.seasonDays;

interface Seat { x: number; z: number; fx: number; fz: number }
interface Sitting { uid: number; seat: Seat; seated: boolean }

/**
 * 잡과 (중인이 되는 시험) — 숫자는 data/education EXAM.
 * - 해마다 EXAM.season 계절 EXAM.day 날, 관아 마당에서. EXAM.noticeDays 전에 알림.
 * - 응시 자격: 서당 수료(또는 생도 학업 EXAM.apprenticeStudy 이상) · 성인 남자 · 가구 신분 EXAM.classes (양반은 안 본다) · 아직 붙지 않음.
 * - 시험 날 EXAM.from ~ EXAM.to: 응시자는 관아 마당으로 걸어가 줄지어 앉아 붓으로 쓴다 (u.duty = 'exam').
 * - 합격 확률 = (base + (학업 − 기준) × perStudy) × 수정자 exam.pass, [min, max] 안. 붙으면 가구가 중인 · 떨어지면 이듬해 다시.
 * - 규칙 '수료 즉시'(rules.junginRule = 'graduate'): 시험이 없고, 수료한 사람이 성인이 되면 바로 가구가 중인.
 */
export class ExamSystem implements System {
  readonly name = 'exam';
  /** 지금 치르는 시험 (저장하지 않는다 — 불러오면 시험 시간 안이면 다시 모인다) */
  private live?: { b: number; sit: Sitting[]; end: number };
  private acc = 0;
  /** 디버그: 모두 합격 */
  forcePass = false;
  /** 알림 (main: toast) — big: 크게 */
  notify: (msg: string, big?: boolean) => void = () => {};
  /** 가구를 중인으로 (main: classes.setClass) */
  promote: (h: Household) => void = () => {};
  /** 노동에서 빼기 (main: labor.release) */
  release: (u: UnitStateData) => void = () => {};
  /** 다른 일에 묶였는가 (포졸 등) */
  busyElsewhere: (u: UnitStateData) => boolean = () => false;

  constructor(private state: GameState, private faction: FactionController) {}

  private unit(id: number | undefined) { return this.state.unit(id); }
  private household(u: UnitStateData) { return u.household != null ? this.state.households.find((h) => h.id === u.household) : undefined; }
  private clsOf(u: UnitStateData): ClassId { return classOf(this.household(u)?.class); }
  private hall(): BuildingState | undefined { return this.state.buildings.find((b) => b.defId === 'gwana' && b.status === 'complete'); }
  rule() { return this.state.rules.junginRule ?? 'exam'; }

  /** 시험 날 (정수 날): 지금 이후 가장 가까운 EXAM.season 계절 EXAM.day 날 */
  nextFrom(t: number) {
    const y = Math.floor(t / YEAR);
    let d = y * YEAR + EXAM.season * SEASON + EXAM.day;
    if (d + EXAM.to <= t) d += YEAR;
    return d;
  }
  next() { return this.state.exam.next ??= this.nextFrom(this.state.time); }
  daysLeft() { return Math.max(0, this.next() + EXAM.from - this.state.time); }
  running() { return !!this.live; }

  /** 응시 기준 학업 (수료자 = 수료 기준, 생도만 했으면 생도 기준) */
  private base(u: UnitStateData) { return u.graduated != null ? EDUCATION.graduate : EXAM.apprenticeStudy; }

  /** 응시 자격 — 안 되면 까닭 */
  reason(u: UnitStateData): string | null {
    if (u.household == null || u.debug || u.unitType) return '마을 사람이 아님';
    if (isChild(u)) return '아직 아이';
    if (u.sex !== EXAM.sex) return '남자만 본다';
    const c = this.clsOf(u);
    if (c === 'gentry') return '양반은 잡과를 보지 않는다';
    if (!EXAM.classes.includes(c)) return '상민 이상만 볼 수 있다';
    if (u.exam?.passed != null) return '이미 합격';
    if (u.graduated == null && (u.study ?? 0) < EXAM.apprenticeStudy) return `서당 수료 또는 생도 학업 ${EXAM.apprenticeStudy} 필요`;
    return null;
  }
  candidates() { return this.state.units.filter((u) => !this.reason(u) && !this.busyElsewhere(u)); }

  /** 합격 확률 (0~1) */
  chance(u: UnitStateData) {
    if (this.forcePass) return 1;
    const p = (EXAM.base + ((u.study ?? 0) - this.base(u)) * EXAM.perStudy) * this.faction.apply('exam.pass', 1);
    return Math.max(EXAM.min, Math.min(EXAM.max, p));
  }

  update(dt: number): void {
    this.acc += dt;
    if (this.acc < 0.5 && !this.live) return;
    const step = this.acc; this.acc = 0;
    if (this.rule() === 'graduate') { this.graduateRule(); this.stop(); return; }
    const E = this.state.exam, t = this.state.time;
    const day = this.next();
    if (!E.noticed && t >= day + EXAM.from - EXAM.noticeDays) {
      E.noticed = true;
      const n = this.candidates().length;
      this.notify(`${Math.ceil(this.daysLeft())}일 뒤 관아에서 <b>잡과</b>가 열립니다 — 볼 수 있는 사람 ${n}명`);
    }
    if (!this.live && t >= day + EXAM.from && t < day + EXAM.to) this.open();
    if (this.live) {
      if (t >= this.live.end) this.grade();
      else this.tick(step);
      return;
    }
    if (t >= day + EXAM.to) this.schedule();
  }

  private schedule() {
    const E = this.state.exam;
    E.next = this.nextFrom(this.state.time + 1e-3);
    E.noticed = false;
  }

  /** 관아 마당 자리 (줄지어) */
  private seats(b: BuildingState, n: number): Seat[] {
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const e = L.entrance, m = L.spec.foundation.margin;
    const [nx, nz] = e.n, tx = -nz, tz = nx;
    const cols = Math.min(EXAM.perRow, Math.max(1, n));
    const out: Seat[] = [];
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / EXAM.perRow), c = i % EXAM.perRow;
      const along = (c - (cols - 1) / 2) * EXAM.seatGap, away = m + EXAM.front + r * EXAM.seatGap;
      const lx = e.p[0] + nx * away + tx * along, lz = e.p[1] + nz * away + tz * along;
      const [x, z] = localToWorld(lx, lz, b.x, b.z, b.rot);
      const [fx, fz] = localToWorld(lx - nx * 2, lz - nz * 2, b.x, b.z, b.rot);
      out.push({ x, z, fx, fz });
    }
    return out;
  }

  /** 시험 시작: 응시자를 마당으로 */
  open(force = false) {
    if (this.live) return;
    const b = this.hall();
    const who = this.candidates();
    if (!b || !who.length) {
      this.notify(!b ? '관아가 없어 잡과가 열리지 않았습니다' : '응시자가 없어 올해 잡과는 열리지 않았습니다');
      if (!force) this.schedule();
      return;
    }
    const S = this.seats(b, who.length);
    // 디버그로 지금 열면 시험 시간만큼 (밤이어도)
    const end = force ? this.state.time + (EXAM.to - EXAM.from) : this.next() + EXAM.to;
    this.live = { b: b.uid, sit: who.map((u, i) => ({ uid: u.id, seat: S[i], seated: false })), end };
    for (const u of who) {
      if (u.role !== 'villager' && u.role !== 'child') this.release(u);
      u.duty = 'exam';
      u.state = 'wander'; u.action = undefined; u.tx = u.tz = undefined; u.rest = undefined; u.align = undefined;
    }
    this.notify(`관아 마당에서 <b>잡과</b>가 시작되었습니다 — 응시 ${who.length}명`);
  }

  private tick(dt: number) {
    for (const s of this.live!.sit) {
      const u = this.unit(s.uid);
      if (!u || u.duty !== 'exam') continue;
      if (!s.seated) {
        if (walk(u, s.seat.x, s.seat.z, dt)) {
          s.seated = true;
          u.x = s.seat.x; u.z = s.seat.z; u.fx = s.seat.fx; u.fz = s.seat.fz;
          u.state = 'work'; u.align = true; u.action = 'write'; u.timer = 1e9;
        } else { u.state = 'wander'; u.action = undefined; }
      }
    }
  }

  /** 채점: 붙은 사람의 가구 → 중인 */
  grade() {
    const L = this.live;
    if (!L) return;
    const passed: number[] = [], failed: number[] = [];
    const t = this.state.time;
    for (const s of L.sit) {
      const u = this.unit(s.uid);
      if (!u) continue;
      const sat = s.seated || this.forcePass;
      const ok = sat && simRandom() < this.chance(u);
      u.exam = { tries: (u.exam?.tries ?? 0) + 1, passed: ok ? t : u.exam?.passed, last: t, lastOk: ok };
      (ok ? passed : failed).push(u.id);
      this.free(u);
      if (!ok) continue;
      const h = this.household(u);
      const name = `${h?.surname ?? u.surname ?? ''}씨네 ${callName(u.given ?? '아이')}`;
      if (h && classOf(h.class) !== 'jungin') {
        this.promote(h);
        this.notify(`<b>잡과 합격!</b> ${name} — ${h.surname}씨네가 <b>중인</b>이 되었습니다`, true);
      } else this.notify(`<b>잡과 합격!</b> ${name} — 이제 관직을 맡을 수 있습니다`, true);
    }
    this.state.exam.last = { day: Math.floor(t), passed, failed };
    if (failed.length) this.notify(`잡과에 ${failed.length}명이 떨어졌습니다 — 내년에 다시 볼 수 있습니다`);
    this.live = undefined;
    this.schedule();
  }

  private free(u: UnitStateData) {
    if (u.duty !== 'exam') return;
    u.duty = undefined; u.align = undefined; u.action = undefined; u.state = 'idle'; u.timer = 0.3;
  }

  private stop() {
    if (!this.live) return;
    for (const s of this.live.sit) { const u = this.unit(s.uid); if (u) this.free(u); }
    this.live = undefined;
  }

  /** 규칙 '수료 즉시': 수료한 성인 남자(상민) → 가구가 중인 */
  private graduateRule() {
    for (const u of this.state.units) {
      if (u.graduated == null || isChild(u) || u.exam?.passed != null || u.sex !== EXAM.sex) continue;
      const h = this.household(u);
      if (!h) continue;
      const c = classOf(h.class);
      if (c === 'gentry' || !EXAM.classes.includes(c)) continue;
      u.exam = { tries: 0, passed: this.state.time };
      if (c !== 'jungin') {
        this.promote(h);
        this.notify(`<b>${h.surname}씨네가 중인이 되었습니다</b> — ${callName(u.given ?? '아이')}가 서당을 마치고 어른이 되었습니다`, true);
      }
    }
  }

  /** 불러온 뒤: 시험 자리는 저장하지 않으므로 비운다 */
  cleanLoaded() {
    this.live = undefined;
    for (const u of this.state.units) if (u.duty === 'exam') this.free(u);
  }
}
