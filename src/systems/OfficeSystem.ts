import { fixJosa } from '../core/josa';
import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { OFFICES, IMMIGRATION, officeDef, TAX_LEAK, type OfficeDef, type OfficeEffects, type ImmigrationDef } from '../data/offices';
import { CLASS_RULES, classOf, className, type ClassId } from '../data/classes';
import { DAY, isNight } from '../data/daynight';
import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { UnitStateData } from '../entities/Unit';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import type { FactionController } from './FactionController';
import { walk } from './Movement';
import { isChild } from './People';
import { hash01 } from '../data/fidget';

type Phase = 'go' | 'in' | 'seated' | 'out';
interface Trip { b: number; office: string; phase: Phase; legs: [number, number][]; seat: { x: number; z: number; fx: number; fz: number } }

/**
 * 관직 (data/offices): 노동 자리와 따로 있는 자리 — 관아마다 향리·생도 몇 자리.
 * - 자격: 가구 신분(classes) · 성별 · 성인 · (잡과 합격). 안 되는 사람은 후보에 없고 까닭을 보여 준다.
 * - 관직을 맡은 사람은 노동 배정에서 빠지고 (Labor.reserved), 낮 일하는 시간에 관아 대청에 앉아 장부를 넘기고 쓴다 (u.duty = 'office').
 * - 효과는 자리마다 더한다: 사람 하나 = 1 × 중인 관직 효율(data/classes jungin.officePower) × 수정자 office.<id>.power.
 * - 정해진 이주 (IMMIGRATION): 게임 시작(또는 예전 세이브 불러온 때)에서 며칠 뒤 향리 가문이 오고, 남편이 향리 자리에 앉는다.
 */
export class OfficeSystem implements System {
  readonly name = 'office';
  private trips = new Map<number, Trip>();
  private acc = 0;
  /** 정해진 이주 가구 오기 (main: 움막·가구 만들기) */
  arrive: (d: ImmigrationDef) => Household | null = () => null;
  /** 알림 (main: toast) */
  notify: (msg: string) => void = () => {};
  /** 노동에서 빼기 (main: labor.release) */
  release: (u: UnitStateData) => void = () => {};
  /** 다른 일에 묶였는가 (포졸·훈련) */
  busyElsewhere: (u: UnitStateData) => boolean = () => false;
  /** 길이 막혔는가 (서당과 같다) */
  blocked: (u: UnitStateData) => boolean = () => false;

  constructor(private state: GameState, private faction: FactionController) {}

  private unit(id: number | undefined) { return this.state.unit(id); }
  private household(u: UnitStateData) { return u.household != null ? this.state.households.find((h) => h.id === u.household) : undefined; }
  private clsOf(u: UnitStateData): ClassId { return classOf(this.household(u)?.class); }

  /** 관직이 있는 완공 건물 */
  halls(o?: OfficeDef) { return this.state.buildings.filter((b) => b.status === 'complete' && OFFICES.some((x) => x.ready && x.building === b.defId && (!o || o.id === x.id))); }
  /** 이 건물의 관직 (준비 중 포함 — 패널) */
  officesOf(b: BuildingState) { return OFFICES.filter((o) => o.building === b.defId); }
  /** 자리 수 (수정자 office.<id>.slots) */
  slots(o: OfficeDef) { return o.ready ? Math.max(0, Math.round(this.faction.apply(`office.${o.id}.slots`, o.slots))) : 0; }
  holders(b: BuildingState, id: string) { return (b.offices?.[id] ?? []).map((x) => this.unit(x)).filter((u): u is UnitStateData => !!u); }

  /** 관직 자격 — 안 되면 까닭 */
  reason(u: UnitStateData, o: OfficeDef): string | null {
    if (!o.ready) return '준비 중';
    if (u.household == null || u.debug || u.unitType) return '마을 사람이 아님';
    if (isChild(u)) return '아직 아이';
    if (o.sex && u.sex !== o.sex) return o.sex === 'm' ? '남자만' : '여자만';
    const c = this.clsOf(u);
    if (!o.classes.includes(c)) return fixJosa(`${className(c)}은(는) 못 한다 (${o.classes.map(className).join('·')}만)`);
    if (o.exam && u.exam?.passed == null) return '잡과 합격자만';
    if (u.office && u.office !== o.id) return `이미 ${officeDef(u.office)?.name ?? '관직'}`;
    if (this.busyElsewhere(u)) return '포졸·훈련 중';
    return null;
  }
  candidates(b: BuildingState, o: OfficeDef) {
    const taken = new Set(this.holders(b, o.id).map((u) => u.id));
    return this.state.units.filter((u) => !taken.has(u.id) && !this.reason(u, o))
      .sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z));
  }
  /** 왜 아무도 후보가 아닌가 (패널 — 가장 흔한 까닭) */
  whyNone(o: OfficeDef): string {
    const m = new Map<string, number>();
    for (const u of this.state.units) {
      if (u.household == null || u.debug || u.unitType || isChild(u)) continue;
      const r = this.reason(u, o);
      if (r) m.set(r, (m.get(r) ?? 0) + 1);
    }
    const top = [...m.entries()].sort((a, c) => c[1] - a[1])[0];
    return top ? `${top[0]} (${top[1]}명)` : '성인이 없다';
  }

  assign(b: BuildingState, id: string, uid: number): string | null {
    const o = officeDef(id), u = this.unit(uid);
    if (!o || !u) return '없는 자리';
    const r = this.reason(u, o);
    if (r) return r;
    const list = (b.offices ??= {})[id] ??= [];
    if (list.includes(uid)) return null;
    if (list.length >= this.slots(o)) return '자리가 찼다';
    list.push(uid);
    u.office = id;
    if (u.role !== 'villager' && u.role !== 'child') this.release(u);
    return null;
  }
  unassign(uid: number) {
    for (const b of this.state.buildings) for (const k of Object.keys(b.offices ?? {})) b.offices![k] = b.offices![k].filter((x) => x !== uid);
    const u = this.unit(uid);
    if (u) { u.office = undefined; this.leaveNow(u); }
  }
  /** 노동에서 빼 둘 사람 (관직을 맡음) */
  reserved(u: UnitStateData) { return u.office != null; }

  /** 사람 하나의 관직 효율 */
  power(u: UnitStateData, o: OfficeDef) {
    const j = this.clsOf(u) === 'jungin' ? this.faction.apply('class.jungin.officePower', CLASS_RULES.jungin.officePower) : 1;
    return j * this.faction.apply(`office.${o.id}.power`, 1);
  }
  /** 효과 합계 (자리에 앉은 사람 모두) */
  total(key: keyof Omit<OfficeEffects, 'records'>): number {
    let s = 0;
    for (const b of this.halls()) for (const o of this.officesOf(b)) {
      const v = o.effects[key];
      if (!v) continue;
      for (const u of this.holders(b, o.id)) s += v * this.power(u, o);
    }
    return s;
  }
  /** 세금이 새는 몫 (향리가 줄인다) */
  taxLeak() { return Math.max(TAX_LEAK.min, TAX_LEAK.base - this.total('taxLeak')); }
  /** 세금 중 곧장 창고로 가는 몫 (향리 — 도착이 빨라진다) */
  taxFast() { return Math.min(0.9, this.total('taxSpeed')); }
  /** 이주 배율 */
  immigrationMul() { return 1 + this.total('immigration'); }
  /** 관아 임시 창고 더하기 */
  storeBonus() { return this.total('store'); }
  /** 호적 정리 (가구 패널 자세히) */
  records() { return this.halls().some((b) => this.officesOf(b).some((o) => o.effects.records && this.holders(b, o.id).length > 0)); }

  // ── 정해진 이주 ──

  /** 새 게임·불러온 뒤: 아직 일정이 없는 이주를 '지금부터 afterDays 뒤'로 */
  schedule() {
    const list = (this.state.immigration ??= []);
    for (const d of IMMIGRATION) if (!list.some((x) => x.id === d.id)) list.push({ id: d.id, at: this.state.time + d.afterDays });
  }
  /** 디버그: 지금 오게 */
  arriveNow(id = IMMIGRATION[0]?.id) {
    const e = this.state.immigration?.find((x) => x.id === id);
    if (e) { e.done = false; e.at = this.state.time; } else this.state.immigration.push({ id: id!, at: this.state.time });
    this.immigrate(true);
  }
  private immigrate(force = false) {
    for (const e of this.state.immigration ?? []) {
      if (e.done || this.state.time < e.at) continue;
      const d = IMMIGRATION.find((x) => x.id === e.id);
      if (!d) { e.done = true; continue; }
      const h = this.arrive(d);
      if (!h) { if (!force) e.at = this.state.time + 1; continue; }
      e.done = true;
      this.notify(d.notice);
      if (!d.office) continue;
      const head = h.members.map((id) => this.unit(id)).find((u) => u && !isChild(u) && u.sex === 'm');
      const b = this.halls(officeDef(d.office)).sort((a, c) => (head ? Math.hypot(a.x - head.x, a.z - head.z) - Math.hypot(c.x - head.x, c.z - head.z) : 0))[0];
      if (head && b) {
        if (head.exam?.passed == null) head.exam = { tries: 1, passed: this.state.time };
        const r = this.assign(b, d.office, head.id);
        if (!r) this.notify(`${h.surname}씨네 ${head.given ?? ''} — <b>${officeDef(d.office)?.name}</b> 자리에 앉았습니다`);
      }
    }
  }

  // ── 매 틱 ──

  /** 대청 자리들 (월드) + 문 앞 · 마루 들머리 */
  private seats(b: BuildingState) {
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const w = (x: number, z: number) => localToWorld(x, z, b.x, b.z, b.rot);
    const e = L.entrance;
    const d = L.maru.find((m) => m.kind === 'daecheong');
    const cx = d ? (d.rect.x0 + d.rect.x1) / 2 : L.center[0], cz = d ? (d.rect.z0 + d.rect.z1) / 2 : L.center[1];
    const wide = d ? (d.rect.x1 - d.rect.x0) : 3;
    const out = w(e.p[0] + e.n[0] * (L.spec.foundation.margin + 1.6), e.p[1] + e.n[1] * (L.spec.foundation.margin + 1.6));
    const lip = w(e.p[0] + e.n[0] * 0.2, e.p[1] + e.n[1] * 0.2);
    const at = (k: number, n: number) => {
      const off = n <= 1 ? 0 : (k / (n - 1) - 0.5) * Math.min(wide - 1, n * 0.9);
      const lx = cx + off, lz = cz + e.n[1] * 0.3;
      const [x, z] = w(lx, lz), [fx, fz] = w(lx + e.n[0] * 2, lz + e.n[1] * 2);
      return { x, z, fx, fz };
    };
    return { out, lip, at };
  }

  /** 관청 일을 멈춤 (경보 — main이 잇는다) */
  halt: () => boolean = () => false;
  private inWindow(u: UnitStateData, o: OfficeDef, clock: number) {
    const j = (hash01(u.id * 17 + 3, 5) - 0.5) * 0.04;
    return !this.halt() && clock >= o.work.from + j && clock < o.work.to + j && !isNight(clock);
  }

  update(dt: number): void {
    this.acc += dt;
    if (this.acc >= 1) {
      this.acc = 0;
      this.immigrate();
      this.clean();
    }
    const clock = this.state.clock;
    for (const b of this.halls()) {
      const all = this.officesOf(b).flatMap((o) => this.holders(b, o.id).map((u) => ({ u, o })));
      all.forEach(({ u, o }, k) => {
        const t = this.trips.get(u.id);
        if (u.duty === 'exam' || u.unitType) { if (t) this.trips.delete(u.id); return; }
        const want = this.inWindow(u, o, clock) && u.inside == null;
        if (!t) {
          if (!want || u.duty != null || u.state === 'sit' || u.debug || (u.role !== 'villager' && u.role !== 'child') || this.blocked(u)) return;
          const S = this.seats(b);
          u.duty = 'office'; u.state = 'wander'; u.action = undefined; u.tx = u.tz = undefined; u.rest = undefined;
          this.trips.set(u.id, { b: b.uid, office: o.id, phase: 'go', legs: [S.out, S.lip], seat: S.at(k, all.length) });
          return;
        }
        if (!want && (t.phase === 'go' || t.phase === 'seated' || t.phase === 'in')) this.leave(u, t, b);
        this.tick(u, t, o, dt);
      });
    }
  }

  private tick(u: UnitStateData, t: Trip, o: OfficeDef, dt: number) {
    if (t.phase === 'go') {
      const [x, z] = t.legs[0];
      if (walk(u, x, z, dt)) { t.legs.shift(); t.phase = 'in'; t.legs.push([t.seat.x, t.seat.z]); u.align = true; }
      return;
    }
    if (t.phase === 'in' || t.phase === 'out') {
      const leg = t.legs[0];
      if (!leg) {
        if (t.phase === 'out') { this.free(u); return; }
        t.phase = 'seated'; u.state = 'work'; u.align = true;
        u.x = t.seat.x; u.z = t.seat.z; u.fx = t.seat.fx; u.fz = t.seat.fz;
        u.action = o.work.actions[0]; u.timer = 4 + simRandom() * 6;
        return;
      }
      if (stepTo(u, leg[0], leg[1], 0.9 * dt)) t.legs.shift();
      if (t.phase === 'out' && !t.legs.length) this.free(u);
      return;
    }
    // 앉아서 장부 넘기고 쓰기 — 생도는 학업이 쌓인다
    u.timer -= dt;
    if (u.timer <= 0) { u.action = o.work.actions[Math.floor(simRandom() * o.work.actions.length)]; u.timer = 4 + simRandom() * 8; }
    if (o.effects.study) u.study = (u.study ?? 0) + (dt / DAY.length) * o.effects.study * this.faction.apply('school.study', 1);
  }

  private leave(u: UnitStateData, t: Trip, b: BuildingState) {
    if (t.phase === 'go') { this.free(u); return; }
    const S = this.seats(b);
    t.phase = 'out'; t.legs = [S.lip, S.out];
    u.state = 'wander'; u.action = undefined; u.align = true;
  }
  private leaveNow(u: UnitStateData) {
    const t = this.trips.get(u.id);
    const b = t ? this.state.building(t.b) : undefined;
    if (t && b && t.phase !== 'go') this.leave(u, t, b); else this.free(u);
  }
  private free(u: UnitStateData) {
    this.trips.delete(u.id);
    if (u.duty !== 'office') return;
    u.duty = undefined; u.align = undefined; u.action = undefined;
    if (u.state === 'work' || u.state === 'wander') u.state = 'idle';
    u.timer = 0.3;
  }

  /** 명단 정리: 없어진 사람 · 자격을 잃은 사람 (신분이 내려감 등) */
  private clean() {
    for (const b of this.state.buildings) {
      if (!b.offices) continue;
      for (const [id, list] of Object.entries(b.offices)) {
        const o = officeDef(id);
        b.offices[id] = list.filter((uid) => {
          const u = this.unit(uid);
          if (!u) return false;
          const r = o ? this.reason({ ...u, office: undefined }, o) : 'x';
          if (r && r !== '포졸·훈련 중') { u.office = undefined; this.leaveNow(u); return false; }
          return true;
        });
      }
    }
  }

  /** 불러온 뒤: 걷던 길은 저장하지 않는다 */
  cleanLoaded() {
    this.trips.clear();
    for (const u of this.state.units) if (u.duty === 'office') { u.duty = undefined; u.align = undefined; u.action = undefined; u.state = 'idle'; }
  }
}

function stepTo(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
