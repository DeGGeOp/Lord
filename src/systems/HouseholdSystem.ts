import { simRandom } from '../core/simRng';
import { CLASS_RULES, className, type ClassId } from '../data/classes';
import { GENTRY } from '../data/gentry';
import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { resolveVariant } from '../data/buildings/types';
import { HOUSEHOLD, satisfaction } from '../data/households';
import { plotType, wallRank } from '../data/plots';
import { DAY } from '../data/daynight';
import { POPULATION } from '../data/population';
import { LABOR } from '../data/labor';
import { NAMES } from '../data/names';
import { START_CONDITIONS } from '../data/startConditions';
import type { BuildingState } from '../entities/Building';
import type { Couple, Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';
import type { UnitStateData } from '../entities/Unit';
import type { FactionController } from './FactionController';
import { isChild, newPerson } from './People';
import type { PlotSystem } from './PlotSystem';
import { doorPoint } from './Stockpile';
import type { WallSystem } from './WallSystem';

const RESIDENT = (u: UnitStateData) => u.role === 'villager' || u.role === 'child';

/**
 * 가구: 거주 부지 하나 = 가구 하나. 주민(villager·child)은 모두 한 가구에 속한다.
 * - 최대 인원 = 부지 안 완공된 집들의 수용 인원 합 (변형 데이터, 세력 수정자 'housing.capacity')
 * - 부부마다 따로 출산 확인 — 가구가 최대 미만일 때만 (세력 수정자 'birth.chance', 식량·만족도 배율)
 * - 혼인: 짝 없는 성인 남녀 (형제·부모 자식 사이는 안 됨) → 남편 가구로 (자리가 없으면 아내 가구로)
 * - 분가: 가득 찬 가구의 자녀 부부, 나이 찬 짝 없는 자녀 → 빈 집 부지에 새 가구 / 자리 있는 민가 / 아니면 그대로
 * - 이주: 만족도가 높고 빈 거주 부지가 있으면 새 가구 (부부 + 아이)
 * - 양반가 등 담장이 필요한 부지는 담장이 다 지어져야 들어온다
 * - 부지나 집이 없어지면 가구는 떠난다
 * - 가구가 하나도 없으면 짓고 있는 집 부지에 개척 가구가 들어와 집이 다 될 때까지 천막살이 (LABOR.founders)
 * - 일하는 사람(role gather·haul·build·farm)도 가구원이다 — 집 배정(home)은 주민일 때만 바꾼다
 * 수치는 data/households.ts
 */
export class HouseholdSystem implements System {
  readonly name = 'households';
  /** 디버그: 혼인·출산·분가·이주 시간 배속 */
  speed = 1;
  private marryT = 0;
  private moveT = 0;
  private immT = HOUSEHOLD.immigrationInterval - HOUSEHOLD.immigrationWait;
  private gentryT = GENTRY.immigrationInterval - GENTRY.immigrationWait;
  private rand = simRandom;
  /** 가구의 물 만족도 배율 (main이 WaterSystem.factor로 잇는다) */
  waterFactor: (h: Household) => number = () => 1;
  /** 식량 배율 (배고픔) — main 에서 FoodSystem.factor 연결 */
  foodFactor: (h: Household) => number = () => 1;
  /** 식단 배율 — main 에서 FoodSystem.variety 연결 */
  varietyFactor: (h: Household) => number = () => 1;
  /** 신분·부속 건물 보정 (main: ClassSystem.adjust + 부속 건물 효과) */
  adjust: (h: Household, s: number) => number = (_h, s) => s;
  /** 출산 배율 (신분) */
  birthMul: (h: Household) => number = () => 1;
  /** 수용 인원 더하기 (행랑채) */
  extraCapacity: (p: PlotState) => number = () => 0;
  /** 가구 만족도 0~1 */
  satisfactionOf(h: Household) { return this.adjust(h, this.baseSatisfaction(h)); }
  private baseSatisfaction(h: Household) {
    let s = satisfaction({ water: this.waterFactor(h), food: this.foodFactor(h), variety: this.varietyFactor(h) });
    // 사랑채가 있는 양반가는 만족도를 조금 더 (data/gentry)
    const p = this.plots.plot(h.plot);
    if (p && this.houses(p).some((b) => GENTRY.extraHouses.includes(b.defId))) s = Math.min(1, s + GENTRY.sarangSatisfaction);
    return this.temporary(h) ? s * START_CONDITIONS.hut.satisfaction : s;
  }
  /** 움막살이 가구인가 (임시 거처 부지) */
  temporary(h: Household) { const p = this.plots.plot(h.plot); return !!p && !!plotType(p.type).temporary; }

  constructor(
    private state: GameState,
    private plots: PlotSystem,
    private walls: WallSystem,
    private faction: FactionController,
    private bus: EventBus,
  ) {}

  get list(): Household[] { return this.state.households; }
  get(id: number | undefined) { return id == null ? undefined : this.list.find((h) => h.id === id); }
  ofPlot(plotId: number) { return this.list.find((h) => h.plot === plotId); }
  name_(h: Household) { return h.surname + (h.class === 'gentry' ? GENTRY.nameSuffix : HOUSEHOLD.nameSuffix); }
  className(h: Household) { return className(h.class); }

  /** 부지 안의 완공된 집 */
  houses(p: PlotState): BuildingState[] {
    return this.plots.buildingsIn(p.id).filter((b) => b.status === 'complete' && Registry.building(b.defId).role?.type === 'housing');
  }

  /** 집 한 채의 수용 인원 (변형 → 역할 → 세력 수정자) */
  houseCapacity(b: BuildingState): number {
    const def = Registry.building(b.defId);
    const role = def.role;
    const base = resolveVariant(def, b.variantId).capacity ?? (role?.type === 'housing' ? role.capacity : 0);
    return Math.max(0, Math.round(this.faction.apply('housing.capacity', base)));
  }

  capacity(p: PlotState): number { const n = this.houses(p).reduce((a, b) => a + this.houseCapacity(b), 0); return n > 0 ? n + this.extraCapacity(p) : 0; }

  /** 사람이 살 수 있는 부지인가 (거주 부지 · 완공된 집 · 필요한 담장 완공) — 아니면 까닭 */
  unlivable(p: PlotState): string | null {
    const t = plotType(p.type);
    if (!t.residential) return '거주 부지가 아님';
    if (!this.houses(p).length) return '완공된 집이 없음';
    if (t.id === 'gentry' && !this.houses(p).some((b) => b.defId === GENTRY.mainHouse)) return '안채가 다 지어져야 들어옴';
    if (t.minWall !== 'none' && (wallRank(p.wall.type) < wallRank(t.minWall) || !this.walls.complete(p))) return '담장이 다 지어져야 들어옴';
    return null;
  }

  members(h: Household): UnitStateData[] {
    const out: UnitStateData[] = [];
    for (const id of h.members) { const u = this.unit(id); if (u) out.push(u); }
    return out;
  }

  private unit(id: number | undefined) { return this.state.unit(id); }

  /** 다음 출산 상태 (패널용) */
  birthStatus(h: Household): string {
    const p = this.plots.plot(h.plot);
    if (!p) return '-';
    if (plotType(p.type).temporary) return '움막에서는 아이를 낳지 않음';
    if (h.members.length >= this.capacity(p)) return '가득 차서 멈춤';
    const ok = h.couples.filter((c) => (this.unit(c.f)?.age ?? 99) <= HOUSEHOLD.maxMotherAge);
    if (!ok.length) return h.couples.length ? '아이 낳을 부부 없음' : '부부 없음';
    const w = Math.min(...ok.map((c) => c.wait));
    return `가능 · 다음 확인 ${Math.max(0, w / this.speed).toFixed(1)}일 뒤`;
  }

  /** 주민 수 / 최대 (거주할 수 있는 부지들) */
  totals(): { residents: number; cap: number } {
    let residents = 0, cap = 0;
    for (const h of this.list) residents += h.members.length;
    for (const p of this.plots.plots) if (!this.unlivable(p)) cap += this.capacity(p);
    return { residents, cap };
  }

  update(dt: number): void {
    const days = ((dt * this.daySpeed) / DAY.length) * this.speed;
    // 가구 살피기는 1초(게임)마다: 사람·집이 많으면 매 틱은 무겁다
    if ((this.careT += dt) >= 1) { this.careT = 0; this.found(); this.adoptOrphans(); this.cleanup(); this.relocate(); }
    this.births(days);
    if (Math.floor(this.state.time) !== this.today) { this.today = Math.floor(this.state.time); this.daily(); }
    if ((this.marryT += days) >= HOUSEHOLD.marriageInterval) { this.marryT = 0; this.marry(); }
    if ((this.moveT += days) >= HOUSEHOLD.moveInterval) { this.moveT = 0; this.moveOut(); }
    if ((this.immT += days * this.immMul()) >= HOUSEHOLD.immigrationInterval) { this.immT = 0; this.immigrate(); }
    if (this.vacant(GENTRY.immigrationNeedsRoad, 'gentry').length) {
      if ((this.gentryT += days) >= GENTRY.immigrationInterval) { this.gentryT = 0; this.immigrateGentry(); }
    } else this.gentryT = GENTRY.immigrationInterval - GENTRY.immigrationWait;
  }

  private careT = 1;
  private today = -1;
  /** 하루 흐름 배속 (개발자 도구 — VillagerSystem과 같은 값) */
  daySpeed = 1;
  /** 죽음 · 마을을 떠남 (main: 배정·부대·알림까지 정리) */
  onDie: (u: UnitStateData, cause: string) => void = () => {};
  onLeave: (h: Household) => void = () => {};
  /** 하루 한 번: 늙어 죽음 · 오래 굶은 가구가 떠남 */
  private daily() {
    const O = POPULATION.oldAge, S = HOUSEHOLD.starve;
    for (const u of [...this.state.units]) {
      const over = (u.age ?? 0) - O.from;
      if (over < 0 || u.household == null || u.fallen) continue;
      if (this.rand() < Math.min(1, this.faction.apply('death.old', O.perYear + O.grow * over)) * POPULATION.yearsPerDay) this.onDie(u, '노환');
    }
    const h = this.list.length > S.minLeft ? [...this.list].sort((a, b) => (b.hunger ?? 0) - (a.hunger ?? 0))[0] : undefined;
    if (h && (h.hunger ?? 0) >= S.days) this.onLeave(h);
  }

  // ── 가구 만들기·옮기기 ─────────────────

  /** 마을에 먹을 것이 며칠치 있나 (main: AdviceSystem.foodDays) */
  foodDays: () => number = () => Infinity;
  /** 이주 빠르기 배율 (main: 향리 호적 정리 — OfficeSystem.immigrationMul) */
  immMul: () => number = () => 1;

  create(plot: PlotState, surname: string, cls?: ClassId): Household {
    const h: Household = { id: this.state.nextHouseholdId++, plot: plot.id, surname, members: [], couples: [], class: cls ?? (plot.type === 'gentry' ? 'gentry' : CLASS_RULES.commonerStart) };
    this.list.push(h);
    this.changed(plot.id);
    return h;
  }

  /** 사람을 가구에 넣는다 (예전 가구에서 빼고, 그 부지의 집 문 앞을 돌아다니는 중심으로) */
  join(u: UnitStateData, h: Household) {
    const old = this.get(u.household);
    if (old && old !== h) {
      old.members = old.members.filter((id) => id !== u.id);
      this.changed(old.plot);
    }
    u.household = h.id;
    if (!h.members.includes(u.id)) h.members.push(u.id);
    this.home(u, h);
    this.changed(h.plot);
  }

  /** 집 배정: 주민은 home = 집, 일하는 사람은 일터를 그대로 두고 돌아올 자리(cx·cz)만 */
  private home(u: UnitStateData, h: Household) {
    const p = this.plots.plot(h.plot);
    const hs = p ? this.houses(p) : [];
    if (!hs.length) return;
    const b = hs.find((x) => x.uid === u.home) ?? hs[u.id % hs.length];
    if (RESIDENT(u)) u.home = b.uid;
    const [x, z] = doorPoint(b, 2);
    u.cx = x; u.cz = z;
  }

  private changed(plot: number) { this.bus.emit('plots:changed', { id: plot }); }

  private person(kind: 'adult' | 'child', h: Household, sex: 'm' | 'f' | null, age: number, at: [number, number]): UnitStateData {
    const p = newPerson('migrant', this.rand);
    const u: UnitStateData = {
      id: this.state.nextUnitId++, role: kind === 'child' ? 'child' : 'villager', home: -1,
      x: at[0] + (this.rand() - 0.5) * 1.5, z: at[1] + (this.rand() - 0.5) * 1.5,
      state: 'idle', timer: this.rand() * 2, sex: sex ?? p.sex, age, seed: p.seed, surname: h.surname,
    };
    this.state.units.push(u);
    this.join(u, h);
    return u;
  }

  private wed(m: UnitStateData, f: UnitStateData, h: Household) {
    m.spouse = f.id; f.spouse = m.id;
    h.couples.push({ m: m.id, f: f.id, since: 0, wait: HOUSEHOLD.firstBirthWait });
  }

  private pick<T>(a: readonly T[]): T { return a[Math.floor(this.rand() * a.length)]; }
  private between([a, b]: readonly [number, number]) { return a + this.rand() * (b - a); }

  /** 빈 거주 부지 (살 수 있고 가구가 없음). 양반가 부지는 양반 가구만 (평민 이주·분가·움막 가구는 민가로) */
  vacant(needRoad = false, cls: 'commoner' | 'gentry' = 'commoner'): PlotState[] {
    return this.plots.plots.filter((p) => !plotType(p.type).temporary && (p.type === 'gentry') === (cls === 'gentry') && !this.unlivable(p) && !this.ofPlot(p.id) && (!needRoad || this.plots.connected(p)));
  }

  /** 새 가구 이주: 부부 + 아이 (디버그 '부부 넣기'도 씀) */
  settle(p: PlotState, kids = true): Household {
    const H = HOUSEHOLD;
    const gentry = p.type === 'gentry';
    const h = this.ofPlot(p.id) ?? this.create(p, this.pick(gentry ? GENTRY.surnames : H.surnames));
    if (gentry) h.class = 'gentry';
    const b = this.houses(p)[0];
    const at = b ? doorPoint(b, 2) : [p.poly[0][0], p.poly[0][1]] as [number, number];
    const m = this.person('adult', h, 'm', this.between(H.coupleAge.m), at);
    const f = this.person('adult', h, 'f', this.between(H.coupleAge.f), at);
    m.surname = h.surname;
    f.surname = this.pick(H.surnames);
    this.wed(m, f, h);
    if (kids) {
      const n = Math.round(this.between(H.kids));
      for (let i = 0; i < n; i++) {
        const c = this.person('child', h, null, Math.max(0.5, Math.min(this.between(H.kidAge), f.age! - 16)), at);
        c.mother = f.id; c.father = m.id;
        if (!isChild(c)) c.role = 'villager';
      }
    }
    return h;
  }

  /** 디버그: 부지에 성인 부부를 넣는다 (가득 차도 넣는다) */
  addCouple(plotId: number): string | null {
    const p = this.plots.plot(plotId);
    if (!p) return '부지 없음';
    const why = this.unlivable(p);
    if (why) return why;
    this.settle(p, false);
    return null;
  }

  // ── 주기 처리 ─────────────────────────

  /** 가구 없는 주민 (예전 세이브·가구 시스템 전 아이): 집이 선 부지의 가구로 */
  private adoptOrphans() {
    const gone = new Set<number>();
    for (const u of this.state.units) {
      if (!RESIDENT(u) || u.home < 0 || this.get(u.household)) continue;
      u.household = undefined;
      const b = this.state.building(u.home);
      const p = b?.plot != null ? this.plots.plot(b.plot) : undefined;
      if (!p || this.unlivable(p)) { if (!b) gone.add(u.id); continue; }
      const h = this.ofPlot(p.id) ?? this.create(p, u.surname ?? this.pick(HOUSEHOLD.surnames));
      u.surname ??= h.surname;
      this.join(u, h);
    }
    if (gone.size) this.state.units = this.state.units.filter((u) => !gone.has(u.id));
  }

  /** 부지·집이 없어진 가구는 떠난다, 없는 사람은 명단에서 뺀다 */
  private cleanup() {
    const ids = new Set(this.state.units.map((u) => u.id));
    const leave = new Set<number>();
    for (const h of [...this.list]) {
      const p = this.plots.plot(h.plot);
      if (h.camp && p && this.houses(p).length) h.camp = undefined;
      if (!p || (this.unlivable(p) && !this.camping(h, p))) {
        for (const id of h.members) leave.add(id);
        this.drop(h);
        continue;
      }
      const n = h.members.length;
      h.members = h.members.filter((id) => ids.has(id));
      h.couples = h.couples.filter((c) => ids.has(c.m) && ids.has(c.f) && h.members.includes(c.m) && h.members.includes(c.f));
      if (!h.members.length) { this.drop(h); continue; }
      if (n !== h.members.length) this.changed(h.plot);
      // 집 하나가 헐리면 남은 집으로
      const hs = this.houses(p);
      for (const u of this.members(h)) if (RESIDENT(u) && !hs.some((b) => b.uid === u.home)) this.home(u, h);
    }
    if (leave.size) {
      this.state.units = this.state.units.filter((u) => !leave.has(u.id));
      for (const u of this.state.units) if (u.spouse != null && leave.has(u.spouse)) u.spouse = undefined;
    }
  }

  private drop(h: Household) {
    this.state.households = this.list.filter((x) => x !== h);
    this.changed(h.plot);
  }

  private births(days: number) {
    const H = HOUSEHOLD;
    for (const h of this.list) {
      const p = this.plots.plot(h.plot)!;
      if (plotType(p.type).temporary) continue;
      const cap = this.capacity(p);
      for (const c of h.couples) {
        c.since += days;
        c.wait -= days;
        if (c.wait > 0) continue;
        c.wait = H.birthInterval;
        if (h.members.length >= cap) continue;
        const f = this.unit(c.f);
        if (!f || (f.age ?? 0) > H.maxMotherAge) continue;
        const chance = this.faction.apply('birth.chance', H.birthChance) * this.foodFactor(h) * this.satisfactionOf(h) * this.birthMul(h);
        if (this.rand() >= chance) continue;
        this.born(h, c, f);
      }
    }
  }

  private born(h: Household, c: Couple, f: UnitStateData) {
    const father = this.unit(c.m);
    const u = this.person('child', h, null, POPULATION.newbornAge, [f.x, f.z]);
    u.mother = c.f; u.father = c.m;
    u.surname = father?.surname ?? h.surname;
    this.bus.emit('household:born', { household: h.id, unit: u.id });
  }

  private related(a: UnitStateData, b: UnitStateData) {
    const same = (x?: number, y?: number) => x != null && x === y;
    return same(a.mother, b.mother) || same(a.father, b.father) ||
      a.mother === b.id || a.father === b.id || b.mother === a.id || b.father === a.id;
  }

  private single(u: UnitStateData) {
    return !isChild(u) && u.household != null && u.spouse == null && (u.age ?? 0) >= HOUSEHOLD.marriageAge;
  }

  private marry() {
    const H = HOUSEHOLD;
    const singles = this.state.units.filter((u) => this.single(u) && this.get(u.household));
    const men = singles.filter((u) => u.sex === 'm');
    const women = singles.filter((u) => u.sex === 'f');
    for (const m of men) {
      if (this.rand() >= H.marriageChance) continue;
      const i = women.findIndex((f) => f.spouse == null && !this.related(m, f));
      if (i < 0) continue;
      const f = women.splice(i, 1)[0];
      const hm = this.get(m.household)!, hf = this.get(f.household)!;
      // 남편 가구에 자리가 있으면 그리로, 없으면 아내 가구로 (둘 다 없으면 남편 가구 — 분가를 기다린다)
      const room = (h: Household, add: number) => h.members.length + add <= this.capacity(this.plots.plot(h.plot)!);
      const h = hm === hf || room(hm, 1) || !room(hf, 1) ? hm : hf;
      if (m.household !== h.id) this.join(m, h);
      if (f.household !== h.id) this.join(f, h);
      this.wed(m, f, h);
      this.changed(h.plot);
    }
  }

  /** 가구의 '자녀' (부모가 같은 가구에 있음) */
  private isChildOf(u: UnitStateData, h: Household) {
    return (u.mother != null && h.members.includes(u.mother)) || (u.father != null && h.members.includes(u.father));
  }

  /** 분가하는 가구의 신분: 대물림 신분(data/classes hereditary)이면 그대로, 아니면 새 가구 규칙 */
  private inherit(h: Household): ClassId | undefined { return h.class && CLASS_RULES.hereditary.includes(h.class) ? h.class : undefined; }

  private moveOut() {
    const H = HOUSEHOLD;
    for (const h of [...this.list]) {
      const p = this.plots.plot(h.plot);
      if (!p) continue;
      const full = h.members.length >= this.capacity(p);
      const people = this.members(h);
      // 가득 찬 가구의 자녀 부부 → 빈 집 부지에 새 가구 (어린 아이들 데리고)
      if (full) {
        const c = h.couples.find((c) => { const m = this.unit(c.m), f = this.unit(c.f); return (m && this.isChildOf(m, h)) || (f && this.isChildOf(f, h)); });
        const to = c && this.vacant()[0];
        if (c && to) {
          const m = this.unit(c.m)!, f = this.unit(c.f)!;
          const nh = this.create(to, m.surname ?? h.surname, this.inherit(h));
          const kids = people.filter((u) => isChild(u) && (u.mother === f.id || u.father === m.id));
          h.couples = h.couples.filter((x) => x !== c);
          for (const u of [m, f, ...kids]) this.join(u, nh);
          nh.couples.push(c);
          continue;
        }
      }
      // 짝 없는 성인 자녀 → 빈 집 부지에 새 가구 / 가구가 가득 찼으면 자리 있는 다른 민가로 / 아니면 그대로
      const u = people.find((u) => u.spouse == null && !isChild(u) && this.isChildOf(u, h) && ((u.age ?? 0) >= H.leaveAge || full));
      if (!u) continue;
      const to = this.vacant()[0];
      if (to) { this.join(u, this.create(to, u.surname ?? h.surname, this.inherit(h))); continue; }
      if (!full) continue;
      const other = this.list.find((x) => x !== h && plotType(this.plots.plot(x.plot)!.type).id === 'commoner' &&
        x.members.length < this.capacity(this.plots.plot(x.plot)!));
      if (other) this.join(u, other);
    }
  }

  private immigrate() {
    // 마을 만족도 = 가구 평균 (가구가 없으면 1)
    const avg = this.list.length ? this.list.reduce((a, h) => a + this.satisfactionOf(h), 0) / this.list.length : 1;
    if (avg < HOUSEHOLD.immigrationSatisfaction || this.foodDays() < HOUSEHOLD.immigrationFoodDays) return;
    const p = this.vacant(HOUSEHOLD.immigrationNeedsRoad)[0];
    if (!p) return;
    const h = this.settle(p);
    this.bus.emit('household:arrived', { household: h.id });
  }

  /** 양반 가구 이주: 안채 완공 + 돌담 완공(unlivable 없음)된 빈 양반가 부지에 (data/gentry) */
  private immigrateGentry() {
    const avg = this.list.length ? this.list.reduce((a, h) => a + this.satisfactionOf(h), 0) / this.list.length : 1;
    if (avg < GENTRY.immigrationSatisfaction) return;
    const p = this.vacant(GENTRY.immigrationNeedsRoad, 'gentry')[0];
    if (!p) return;
    const h = this.settle(p);
    this.bus.emit('household:arrived', { household: h.id });
  }

  /** 개척 가구가 천막살이를 하는 중인가 (부지에 짓고 있는 집이 있는 동안) */
  private camping(h: Household, p: PlotState) {
    return !!h.camp && plotType(p.type).residential &&
      this.plots.buildingsIn(p.id).some((b) => b.status !== 'complete' && Registry.building(b.defId).role?.type === 'housing');
  }

  /**
   * 개척 가구: 가구가 하나도 없고 짓고 있는 집이 선 거주 부지가 있으면, 그 부지에 LABOR.founders 식구가 들어와
   * 집이 다 될 때까지 천막살이를 한다 (새 게임·주민 없는 예전 세이브의 첫 일손).
   */
  private found() {
    if (this.list.length) return;
    const p = this.plots.plots.find((q) => plotType(q.type).residential && q.type !== 'gentry' && !this.ofPlot(q.id) &&
      this.plots.buildingsIn(q.id).some((b) => b.status !== 'complete' && Registry.building(b.defId).role?.type === 'housing'));
    if (!p) return;
    const h = this.create(p, this.pick(HOUSEHOLD.surnames));
    h.camp = true;
    let cx = 0, cz = 0;
    for (const [x, z] of p.poly) { cx += x; cz += z; }
    cx /= p.poly.length; cz /= p.poly.length;
    const b = this.plots.buildingsIn(p.id)[0];
    // 집 앞 (입구 쪽) 마당에서 지낸다
    const at: [number, number] = b ? doorPoint(b, 3) : [cx, cz];
    let head: UnitStateData | undefined, wife: UnitStateData | undefined;
    const kids: UnitStateData[] = [];
    for (const m of LABOR.founders.members) {
      const u = this.person(m.child ? 'child' : 'adult', h, m.sex, this.between(m.age), at);
      u.cx = at[0]; u.cz = at[1];
      if (m.role === 'head') head = u;
      else if (m.role === 'wife') { wife = u; u.surname = this.pick(HOUSEHOLD.surnames); }
      else if (m.child) kids.push(u);
      else u.surname = this.pick(HOUSEHOLD.surnames);
    }
    if (head && wife) this.wed(head, wife, h);
    for (const c of kids) { c.mother = wife?.id; c.father = head?.id; }
    this.bus.emit('household:arrived', { household: h.id });
  }

  // ── 시작 가구·움막 ─────────────────────

  /** 이 게임에서 아직 안 쓴 것 하나 (다 썼으면 아무거나) */
  private fresh(list: readonly string[], used: Set<string>): string {
    const left = list.filter((x) => !used.has(x));
    const v = this.pick(left.length ? left : list);
    used.add(v);
    return v;
  }
  private usedNames(): Set<string> {
    const s = new Set<string>();
    for (const u of this.state.units) if (u.given) s.add(u.given);
    return s;
  }
  private usedSurnames(): Set<string> {
    const s = new Set<string>();
    for (const h of this.list) s.add(h.surname);
    for (const u of this.state.units) if (u.surname) s.add(u.surname);
    return s;
  }

  /**
   * 시작 가구 하나 (data/startConditions): 남편 성씨 가구 + 아내(제 성씨) + 아이 (성별 무작위, 일하지 않는 나이).
   * 성씨·이름은 이 게임 안에서 겹치지 않게 뽑는다 (data/names).
   */
  startFamily(p: PlotState, opt: { kids?: number; cls?: ClassId; childSex?: 'm' | 'f' } = {}): Household {
    const C = START_CONDITIONS;
    const sur = this.usedSurnames(), giv = this.usedNames();
    const h = this.create(p, this.fresh(NAMES.surnames, sur), opt.cls);
    const b = this.houses(p)[0];
    const at = b ? doorPoint(b, 1.5) : [p.poly[0][0], p.poly[0][1]] as [number, number];
    const m = this.person('adult', h, 'm', this.between(C.adultAge.m), at);
    const f = this.person('adult', h, 'f', this.between(C.adultAge.f), at);
    m.given = this.fresh(NAMES.m, giv);
    f.given = this.fresh(NAMES.f, giv);
    f.surname = this.fresh(NAMES.surnames, sur);
    this.wed(m, f, h);
    for (let i = 0; i < (opt.kids ?? C.kids); i++) {
      const c = this.person('child', h, opt.childSex ?? null, this.between(C.childAge), at);
      c.given = this.fresh(NAMES[c.sex === 'f' ? 'f' : 'm'], giv);
      c.mother = f.id; c.father = m.id;
    }
    return h;
  }

  /**
   * 움막 가구 옮기기: 빈 민가(완공된 집이 있고 가구 없는 거주 부지)가 생기면 움막 가구가 먼저 들어간다 (이주보다 앞).
   * 옮기면 'household:moved' — main이 빈 움막과 임시 거처 부지를 없앤다.
   */
  private relocate() {
    for (const h of this.list) {
      if (!this.temporary(h)) continue;
      const to = this.vacant()[0];
      if (!to) return;
      const from = h.plot;
      h.plot = to.id;
      for (const u of this.members(h)) this.home(u, h);
      this.changed(from);
      this.changed(to.id);
      this.bus.emit('household:moved', { household: h.id, from });
    }
  }

  /** 불러오기 뒤 (타이머 초기화) */
  reset() {
    this.marryT = 0; this.moveT = 0;
    this.immT = HOUSEHOLD.immigrationInterval - HOUSEHOLD.immigrationWait;
    this.gentryT = GENTRY.immigrationInterval - GENTRY.immigrationWait;
  }
}
