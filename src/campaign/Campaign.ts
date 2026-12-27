import { jo } from '../core/josa';
import type { Army, CampaignState, RegionSim, BattleReport } from './types';
import { CAMPAIGN, ARMY, BATTLE, MARCH, OCCUPY } from '../data/campaign';
import { DIPLOMACY } from '../data/diplomacy';
import { AI_BRIDGE } from '../data/ai/bridges';
import { STRATEGIES } from '../data/ai/strategies';
import { region as regionDef } from '../data/regions';
import { aiDay, research, stepRegion, garrisonWant, add, foodOf, foodNeed } from './sim';
import { diplomacyDay, declareWar, makePeace, rel, atWar, enemiesOf, regionsOf, acceptsPeace, alive, warReason, type DipEvents } from './diplomacy';
import { tune, worldSize } from '../data/worldSizes';
import { findPath, routeDays, isWinter, adjacent, armyAt, legOf, MARCH_ID, marchAt, marchOf, openLand } from './geo';
import { holdAt, leaveTemp, stuck, tempDay, tripDays, walk, woodFor } from './cross';
import { bridgeDay, crossWar, sidesOf, wearDay } from './bridges';
import { floodAt } from '../world/Waterways';
import { autoResolve, headcount, type Side } from './battle';
import { SIEGE_WAR } from '../data/siegeWar';
import { BRIDGE_WAR } from '../data/bridgeWar';
import { ENGINES, type EngineId } from '../data/siege';
import { fortDef } from '../data/walls';
import { ABSTRACT } from '../data/ai/abstract';
import { walled, WORK_NAME } from './walls';
import { assailOf, besiege, defSide, foodDaysOf, insideDays, lift, odds, oddsReady, siegeDay, siegeHour } from './siege';

const name = (c: CampaignState, f: string | null) => (f ? c.factions[f]?.name ?? f : '주인 없는 고을');
const rname = (id: string) => regionDef(id).name;
const engineText = (e: Partial<Record<EngineId, number>>) => { const t = (Object.entries(e) as [EngineId, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${ENGINES[k].name} ${n}`).join('·'); return t ? ` — ${t}` : ''; };

/** 지역 지도(활성)와 잇는 고리 — main이 채운다 */
export interface LiveHooks {
  /** 활성 지역에 부대가 닿았다 → 길목으로 들여보낸다 (true면 지도에서 치운다) */
  armyArrives(a: Army): boolean;
  /** 알림 (비활성 지역 소식 포함) */
  notify(text: string, region?: string): void;
  /** 플레이어에게 편지 (화친 제안 등) */
  letter(): void;
  /** 전투 보고 */
  report(r: BattleReport): void;
  /** 활성 지역 요약 (하루 한 번 — 지도에 사람 수 등) */
  liveSummary(rs: RegionSim): void;
  /** 판이 끝남 */
  over(kind: 'win' | 'lose'): void;
  /** 플레이어 부대가 적(또는 주인 없는) 지역에 닿음 → [직접 지휘] / [자동 전투] */
  choose(a: Army, rs: RegionSim): void;
}

/**
 * 팔도 전략 셈 (그림·화면 없음 — 10년 헤드리스 시험도 이것만 돌린다).
 * advance(지금 날)를 부르면 밀린 시간을 한 시간 단위로 셈한다: 비활성 지역 경제 · 부대 이동, 하루마다 AI·외교·승패.
 */
export class Campaign {
  hooks: LiveHooks = { armyArrives: () => false, notify: () => {}, letter: () => {}, report: () => {}, liveSummary: () => {}, over: () => {}, choose: () => {} };
  /** 한 번에 셈할 최대 시간 (밀린 것은 다음에) */
  maxHours = 48;
  /** 플레이어가 실제 고을에서 배운 것 (있으면 셈으로 배우지 않고 이것을 따른다) */
  learned: (() => string[]) | null = null;
  syncTech() { const f = this.c.factions[this.c.player]; if (f && this.learned) f.tech = [...this.learned()]; }
  /** 땅 위로 국경을 넘어 쳐들어간 횟수 (시험 관찰용) */
  crossed = 0;
  /** 부대가 강에 임시 다리를 놓은 횟수 (시험 관찰용) */
  temps = 0;
  /** 지난 프레임 셈 시간 (ms) */
  lastMs = 0;
  private rr = 0;
  /** 오늘 AI 관리자를 돌릴 지역 (시간마다 나눠서) */
  private aiQueue: string[] = [];

  constructor(public c: CampaignState) {}

  get active() { return this.c.active; }
  /** 지금 큰물이면 끝나는 날, 아니면 0 (실제 지도와 같은 시드 — systems/FloodSystem) */
  get flood() { return floodAt(this.c.last, this.c.seed); }
  isPlayer(f: string | null) { return !!f && this.c.factions[f]?.player; }

  private ev: DipEvents = {
    war: (by, target, reason) => {
      const why = reason ? DIPLOMACY.reasons.find((r) => r.id === reason) : null;
      const t = `<b>${jo(name(this.c, by), '이')}</b> <b>${name(this.c, target)}</b>에 선전포고 — ${why ? `${why.name}: ${why.text}` : '이유 없음'}`;
      this.log(t);
      if (this.isPlayer(target)) this.letter(by, 'war', `${name(this.c, by)}에서 격문이 왔습니다. "${why?.text ?? '더 말할 것이 없다'}" — 이제 전쟁입니다.`);
    },
    peace: (a, b) => this.log(`<b>${jo(name(this.c, a), '와')}</b> <b>${jo(name(this.c, b), '이')}</b> 화친을 맺었습니다 (휴전 ${Math.round(DIPLOMACY.truceDays / CAMPAIGN.year)}년)`),
    offer: (from) => this.letter(from, 'peace', `${name(this.c, from)}에서 화친을 청하는 서찰이 왔습니다. 오랜 싸움에 백성이 지쳤으니 칼을 거두고 ${Math.round(DIPLOMACY.truceDays / CAMPAIGN.year)}년 동안 서로 침범하지 말자 합니다.`, true),
  };

  log(text: string, region?: string) {
    this.c.log.unshift({ day: this.c.last, text, region });
    if (this.c.log.length > CAMPAIGN.logMax) this.c.log.length = CAMPAIGN.logMax;
    this.hooks.notify(text, region);
  }
  letter(from: string, kind: 'peace' | 'war' | 'info', text: string, ask = false) {
    this.c.letters.push({ id: this.c.nextLetterId++, from, kind, day: this.c.last, text, ask });
    this.hooks.letter();
  }

  // ── 시간 ──
  advance(now: number) {
    const t0 = performance.now();
    const c = this.c;
    let hours = 0;
    // 밀린 시간이 한 시간뿐이면(보통 놀이) AI 몫은 이 프레임에 한 고을만, 아니면 그때그때 마친다
    const live = now - c.last < CAMPAIGN.tick * 2;
    if (live && this.due > 0) { this.due--; this.aiOne(); this.lastMs = performance.now() - t0; return; }
    while (c.last + CAMPAIGN.tick <= now && hours < this.maxHours && !c.over) {
      const prevDay = Math.floor(c.last);
      c.last += CAMPAIGN.tick;
      this.hour(CAMPAIGN.tick);
      if (Math.floor(c.last) !== prevDay) this.day();
      if (!live) while (this.due > 0) { this.due--; this.aiOne(); }
      hours++;
    }
    this.lastMs = performance.now() - t0;
  }

  /** 한 시간: 비활성 지역 몇 곳씩 (밀리면 몰아서) · 부대 */
  private hour(dt: number) {
    const ids = Object.keys(this.c.regions).filter((id) => id !== this.c.active);
    // 모든 지역을 같은 시간만큼 셈하되, 시간마다 다 하지 않고 돌아가며 몰아서 (지역당 n시간치)
    const per = Math.max(1, Math.ceil(ids.length / CAMPAIGN.regionsPerFrame));
    for (let k = 0; k < CAMPAIGN.regionsPerFrame && k < ids.length; k++) {
      const rs = this.c.regions[ids[(this.rr + k) % ids.length]];
      const player = this.isPlayer(rs.owner);
      stepRegion(this.c, rs, dt * per, this.c.last, { grow: !player || !rs.snap });
    }
    this.rr = (this.rr + CAMPAIGN.regionsPerFrame) % Math.max(1, ids.length);
    // AI 관리자: 하루치 줄을 시간마다 조금씩
    this.due = Math.ceil(this.aiQueue.length / Math.max(1, 24 - (Math.floor(this.c.last * 24) % 24)));
    siegeHour(this, dt);
    this.armies(dt);
  }
  /** 이번 시간에 돌릴 AI 고을 수 (프레임마다 하나씩) */
  private due = 0;
  get pending() { return this.due; }
  private aiOne() {
      const rs = this.c.regions[this.aiQueue.shift() ?? ''];
      const f = rs?.owner ? this.c.factions[rs.owner] : undefined;
      if (!rs || !f || f.player || rs.id === this.c.active) return;
      const war = enemiesOf(this.c, f.id).length > 0, done = aiDay(this.c, f, rs, war, this.c.last, sidesOf(this.c, rs));
      if (done) this.log(`${f.name} — ${rname(rs.id)}에 <b>${jo(WORK_NAME(done), '을')}</b> 다 지었습니다`, rs.id);
      bridgeDay(this.c, f, rs, war, this.flood, (t) => this.log(t, rs.id));
  }

  private day() {
    const c = this.c;
    // 활성 지역 요약
    this.hooks.liveSummary(c.regions[c.active]);
    // AI 관리자 · 연구
    for (const f of alive(c)) {
      const mine = regionsOf(c, f.id);
      if (!mine.length) continue;
      if (!f.player) {
        // 지역마다 AI 관리자는 하루 동안 시간마다 나눠 돌린다 (한 프레임에 몰리지 않게)
        for (const rs of mine) if (rs.id !== c.active) this.aiQueue.push(rs.id);
        crossWar(this, f.id);
        this.aiMilitary(f.id);
      } else for (const rs of mine) if (rs.id !== c.active) bridgeDay(c, f, rs, enemiesOf(c, f.id).length > 0, this.flood, () => {}, false);
      if (f.player && this.learned) { this.syncTech(); continue; }
      const learned = research(f, mine, 1);
      if (learned && !f.player) this.log(`${f.name}: <b>${jo(learned, '을')}</b> 익혔습니다`, mine[0].id);
    }
    // 주인 없는 고을: 지킴이만 조금씩 (자라지 않는 작은 고을)
    diplomacyDay(c, this.ev);
    siegeDay(this);
    tempDay(c, this.flood > 0);
    wearDay(c, this.flood);
    // 할 일이 없어진 AI 부대(길이 막히거나 싸움이 끝남)와 포위가 풀린 부대는 돌아간다
    for (const a of c.armies) {
      if (a.goal === 'siege' && c.regions[a.at]?.siege?.army !== a.id) a.goal = 'hold';
      if (a.goal !== 'hold' || a.route || a.post || this.isPlayer(a.owner)) continue;
      const home = regionsOf(c, a.owner)[0];
      if (home) this.order(a, home.id, 'return');
    }
    for (const rs of Object.values(c.regions)) { rs.made = {}; rs.ate = 0; }
    this.checkOver();
  }

  // ── 부대 ──
  /** 부대 세우기 (병사·군량은 부른 쪽이 이미 빼 두었다) */
  raiseArmy(owner: string, at: string, units: Record<string, number>, food: number, goal: Army['goal'], target?: string, commander?: string, pos?: [number, number], wood = 0): Army {
    const a: Army = { id: this.c.nextArmyId++, owner, units, hp: 1, morale: 1, food, at, goal, target, commander };
    if (wood > 0) a.wood = wood;
    a.pos = pos ?? openLand().hallAt(at);
    this.c.armies.push(a);
    if (target) this.order(a, target, goal);
    return a;
  }
  /** 목적지로 길 잡기 (다음 길에 오른다) */
  order(a: Army, target: string, goal: Army['goal']) {
    a.goal = goal; a.target = target;
    const here = armyAt(a);
    a.pos = [here.x, here.z];
    a.warned = undefined; a.over = undefined; a.post = undefined;
    if (a.route) { a.route = undefined; a.from = undefined; a.to = undefined; a.t = undefined; }
    this.nextLeg(a);
  }
  private nextLeg(a: Army) {
    if (!a.target) return;
    a.pos ??= openLand().hallAt(a.at);
    const p = openLand().march(a.pos[0], a.pos[1], a.target);
    if (!p || (p.sea && isWinter(this.c.last))) { a.goal = 'hold'; return; }
    a.route = MARCH_ID; a.from = a.at; a.to = a.target; a.t = 0;
  }
  armySpeed(a: Army) { return a.commander ? ARMY.commanderSpeed : 1; }
  /** 부대 자리 (지도) — 지역이면 그 지역, 길 위면 [from, to, t] */
  armies(dt: number) {
    const c = this.c;
    for (const a of [...c.armies]) {
      const n = headcount(a.units);
      if (n < 0.5 && a.goal !== 'supply') { this.disband(a); continue; }
      // 군량 · 탈영 · 사기
      const eat = n * ARMY.ration * dt - this.forage(a, n * ARMY.ration * dt);
      const fed = a.food >= eat;
      a.food = Math.max(0, a.food - eat);
      if (fed) a.morale = Math.min(1, a.morale + ARMY.moraleUp * dt * (a.commander ? ARMY.commanderMorale : 1));
      else {
        a.morale = Math.max(0, a.morale - ARMY.moraleDown * dt);
        this.shrink(a, ARMY.desertNoFood * dt * (a.morale < ARMY.lowMorale ? 1.5 : 1));
      }
      if (a.post) a.post.t = Math.min(1, a.post.t + dt / a.post.days);
      if (!a.route) continue;
      const r = legOf(a);
      if (!r) { a.route = undefined; a.goal = 'hold'; continue; }
      const days = routeDays(r, c.last);
      if (!Number.isFinite(days)) continue; // 겨울 뱃길: 기다린다
      if (isWinter(c.last) && r.winter > 1) this.shrink(a, ARMY.winterLoss * dt * (r.winter - 1) * 2 * (a.owner === ARMY.coldFaction ? ARMY.coldResist : 1));
      this.march(a, (dt * r.days / days) * this.armySpeed(a) * (a.goal === 'supply' ? ARMY.cartSpeed : 1));
      // 마주친 적 부대 (같은 길, 엇갈림)
      for (const b of c.armies) {
        if (b === a || (!b.route && !b.post) || !atWar(c, a.owner, b.owner)) continue;
        const p = armyAt(a), q = armyAt(b);
        if (Math.hypot(p.x - q.x, p.z - q.z) < Math.max(MARCH.meet, openLand().cell)) { this.fieldBattle(a, b, `${rname(a.at)} 땅`); break; }
      }
      if (c.armies.includes(a) && a.route) this.onLand(a);
      if (!c.armies.includes(a) || !a.route || a.t! < 1) continue; // 싸움에 져서 길을 잃었으면 다음 셈에
      a.pos = a.to === c.active ? [armyAt(a).x, armyAt(a).z] : openLand().hallAt(a.to!);
      a.came = a.route; a.at = a.to!; a.route = undefined; a.from = undefined; a.to = undefined; a.t = undefined;
      this.arrive(a);
    }
  }
  /** 길을 간다 (left = 걸을 몫의 날). 강가에서 하는 일은 우리 부대이거나 우리 땅의 적이면 알린다 */
  private march(a: Army, left: number) {
    const c = this.c, mine = this.isPlayer(a.owner), n = Math.round(headcount(a.units));
    walk(c, a, marchOf(a)!, left, this.flood, {
      start: (q, o) => {
        const id = openLand().regionId(q.reg) ?? a.at, here = this.isPlayer(c.regions[id]?.owner ?? null) && atWar(c, a.owner, c.player);
        const who = mine ? '우리 부대' : `<b>${name(c, a.owner)}</b> 군사 ${n}명`;
        if (!mine && !here) return;
        if (o.how === 'wait') this.log(`${q.river || '냇물'} 여울이 큰물에 막혀 ${jo(who, '이')} 기다립니다`, id);
        if (o.how === 'temp') this.log(`${jo(who, '이')} ${q.river || '강'}에 임시 다리를 놓고 있습니다`, id);
      },
      done: (q, o) => { if (o.how === 'temp') { leaveTemp(c, a, q); this.temps++; } },
    });
  }
  /** 임시 다리에 쓸 통나무를 싣는다 (나루와 배다리를 익힌 세력, 길에 큰 강이 있을 때) */
  loadWood(rs: RegionSim, men: number, to: string): number {
    const n = this.woodOf(rs, men, to);
    if (n) rs.res.wood = (rs.res.wood ?? 0) - n;
    return n;
  }
  private woodOf(rs: RegionSim, men: number, to: string): number {
    const f = rs.owner ? this.c.factions[rs.owner] : undefined, p = openLand().march(...openLand().hallAt(rs.id), to), T = BRIDGE_WAR.temp;
    if (!f?.tech.includes(T.tech) || !p) return 0;
    const n = Math.min(woodFor(this.c, f.id, p), men * T.carry, rs.res.wood ?? 0);
    return n < 1 ? 0 : n;
  }
  /** 땅 위를 걷는 부대: 국경을 넘었나 · 적이 다가오나 · 다스리는 고을의 지도에 들어섰나 */
  private onLand(a: Army) {
    const c = this.c, land = openLand(), p = marchOf(a)!, h = armyAt(a), id = land.regionId(p.reg[Math.min(p.reg.length - 1, h.i)]);
    const n = Math.round(headcount(a.units)), left = Math.max(0, p.days * (1 - a.t!));
    if (id && id !== a.at) {
      a.at = id;
      const o = c.regions[id].owner;
      if (o && o !== a.owner && a.goal !== 'return') {
        if (atWar(c, a.owner, o)) {
          this.crossed++;
          if (this.isPlayer(o)) this.log(`<b>${name(c, a.owner)}</b> 군사 ${n}명이 <b>국경을 넘어 ${rname(id)}</b> 땅에 들어섰습니다 — ${rname(a.to!)}까지 ${left.toFixed(1)}일`, id);
        } else {
          // 화친 중인 남의 땅을 지나감
          const r = rel(c, a.owner, o); r.score -= MARCH.trespass.score; r.provoked -= MARCH.trespass.provoked;
          if (this.isPlayer(o)) this.log(`<b>${name(c, a.owner)}</b> 군사 ${n}명이 허락 없이 우리 땅 ${jo(rname(id), '을')} 지나갑니다`, id);
          else if (this.isPlayer(a.owner)) this.log(`우리 부대가 ${name(c, o)}의 땅 ${jo(rname(id), '을')} 지나 관계가 나빠졌습니다`, id);
        }
      } else if (o === a.owner && this.isPlayer(o) && a.from !== id) this.log(`우리 부대가 ${rname(id)} 땅에 들어섰습니다`, id);
    }
    // 국경 경보: 앞쪽 일정 거리 안에 우리 땅이 있으면 (한 번)
    if (!a.warned && a.goal === 'attack' && !this.isPlayer(a.owner) && this.isPlayer(c.regions[a.to!].owner) && !this.isPlayer(c.regions[a.at].owner) && atWar(c, a.owner, c.player)) {
      const q = marchAt(p, h.m + MARCH.alert * tune(worldSize(c.settings.world), 'borderAlert'), 'm'), f = land.regionId(p.reg[Math.min(p.reg.length - 1, q.i + 1)]);
      if (f && this.isPlayer(c.regions[f].owner)) { a.warned = f; this.log(`국경 경보 — <b>${name(c, a.owner)}</b> 군사 ${n}명이 ${jo(rname(f), '로')} 다가옵니다`, f); }
    }
    // 작은 지도에서는 이웃 고을도 이 둘레 안에 있을 수 있다 → 제 땅을 벗어난 뒤부터
    if (a.to === c.active && a.at === c.active && land.inside(c.active, h.x, h.z)) a.t = 1;
  }
  /** 이 길로 군사를 보내도 되는가: 화친 중인 다른 세력의 땅을 지나지 않는다 (AI) */
  private wayOpen(f: string, from: string, to: string): boolean {
    const land = openLand();
    const p = land.march(...land.hallAt(from), to);
    return !!p && [...new Set(p.reg)].every((n) => { const id = land.regionId(n), o = id ? this.c.regions[id].owner : null; return !o || o === f || id === to || atWar(this.c, f, o); });
  }
  /** 가져갈 군량의 날 수: 실제 일수에 맞춰 (오가고 싸울 몫까지) */
  rationDays(from: string, to: string): number {
    const r = findPath(from, to, this.c.last), d = r ? routeDays(r, this.c.last) : 0;
    return Math.max(ARMY.rationMin, Math.ceil(d * ARMY.rationTrip + ARMY.rationStay));
  }
  /** 포위 중인 부대는 성 밖에 남은 먹을 것을 구해 먹는다 (하루 군량의 SIEGE_WAR.forage까지) */
  private forage(a: Army, eat: number): number {
    const S = a.goal === 'siege' ? this.c.regions[a.at]?.siege : undefined;
    if (!S || S.army !== a.id) return 0;
    let want = eat * SIEGE_WAR.forage, got = 0;
    for (const f of ABSTRACT.foods) { const v = Math.min(want, S.out[f] ?? 0); if (v > 0) { S.out[f]! -= v; want -= v; got += v; } }
    return got;
  }
  private shrink(a: Army, frac: number) { for (const k of Object.keys(a.units)) a.units[k] = Math.max(0, a.units[k] * (1 - frac)); }
  private disband(a: Army) { this.c.armies = this.c.armies.filter((x) => x !== a); }

  /** 지역에 닿음: 우리 땅 → 지킴이로 합치기 / 보급 / 계속 가기, 적 땅 → 공성 */
  private arrive(a: Army) {
    const c = this.c, rs = c.regions[a.at];
    // 그 지역에 있는 적 부대와 먼저 싸운다
    for (const b of c.armies) if (b !== a && b.at === a.at && !b.route && atWar(c, a.owner, b.owner)) { if (this.fieldBattle(a, b, rname(a.at)) !== a || !c.armies.includes(a)) return; }
    if (rs.owner === a.owner) {
      if (a.goal === 'supply' && a.cargo) {
        for (const [k, v] of Object.entries(a.cargo)) add(rs.res, k as keyof typeof rs.res, v ?? 0);
        this.log(`보급 수레가 ${rname(rs.id)}에 닿았습니다`, rs.id);
        if (a.at === c.active) this.hooks.armyArrives(a);
        this.disband(a);
        return;
      }
      if (a.target && a.target !== a.at) { this.nextLeg(a); return; }
      if (a.at === c.active && this.hooks.armyArrives(a)) { this.disband(a); return; }
      if (a.goal === 'return' || a.target === a.at) { rs.garrison += headcount(a.units); add(rs.res, 'rice', a.food); add(rs.res, 'wood', a.wood ?? 0); this.disband(a); }
      return;
    }
    if (a.target && a.target !== a.at && !atWar(c, a.owner, rs.owner) && rs.owner) { this.nextLeg(a); return; }
    if (rs.owner && !atWar(c, a.owner, rs.owner)) { a.goal = 'hold'; return; }
    // 공성: 활성 지역이면 실제 지도에서 싸운다
    if (a.at === c.active) { if (this.hooks.armyArrives(a)) this.disband(a); else a.goal = 'hold'; return; }
    // 플레이어 부대: 직접 지휘 / 자동 전투를 고른다 (고를 때까지 머문다)
    if (this.isPlayer(a.owner)) { a.goal = 'hold'; a.target = undefined; if (rs.siege) this.joinSiege(a, rs); else this.hooks.choose(a, rs); return; }
    this.aiArrive(a, rs);
  }
  /** 이미 포위 중인 우리 부대에 합친다 */
  private joinSiege(a: Army, rs: RegionSim) {
    const b = this.c.armies.find((x) => x.id === rs.siege!.army);
    if (!b || b.owner !== a.owner || b === a) { this.hooks.choose(a, rs); return; }
    for (const [k, v] of Object.entries(a.units)) b.units[k] = (b.units[k] ?? 0) + v;
    b.food += a.food; b.wood = (b.wood ?? 0) + (a.wood ?? 0); rs.siege!.men0 += headcount(a.units); this.disband(a);
    this.log(`원군이 ${rname(rs.id)} 포위에 합쳤습니다`, rs.id);
  }
  /** AI 부대가 적 고을에 닿음: 성벽이 없으면 바로 싸우고, 있으면 셈해서 총공격 · 포위(무기를 만들어 치기) · 굶기기 · 물러남을 고른다 */
  private aiArrive(a: Army, rs: RegionSim) {
    if (!walled(rs)) { this.siege(a, rs); return; }
    if (rs.siege) { if (rs.siege.by === a.owner) this.joinSiege(a, rs); else a.goal = 'hold'; return; }
    const s = this.sideOf(a), now = odds(this.c, s, rs), best = oddsReady(this.c, s, rs);
    if (now >= SIEGE_WAR.assault) { this.siege(a, rs); return; }
    if (best >= SIEGE_WAR.assaultReady) { besiege(this, a, rs); return; }
    if (insideDays(rs) + SIEGE_WAR.surrenderAfter < foodDaysOf(a, 1 - SIEGE_WAR.forage)) { besiege(this, a, rs, true); return; }
    if (best >= SIEGE_WAR.assaultLast) { besiege(this, a, rs); return; }
    this.log(`<b>${name(this.c, a.owner)}</b> 군사가 ${rname(rs.id)}의 성벽을 보고 돌아섰습니다`, rs.id);
    const home = regionsOf(this.c, a.owner)[0];
    if (home) this.order(a, home.id, 'return'); else this.disband(a);
  }
  besiege(a: Army, rs: RegionSim, starve = false) { besiege(this, a, rs, starve); }
  liftSiege(rs: RegionSim, why: string, home = true) { lift(this, rs, why, home); }
  /** 성안에서 나와 진을 침: 수비가 이기면 true */
  sortieBattle(b: Army, a: Army, where: string): boolean {
    this.fieldBattle(b, a, where, '성문을 열고 나와 진 앞에서 맞붙었다');
    return a.goal !== 'siege' || !this.c.armies.includes(a);
  }

  fieldBattle(a: Army, b: Army, where: string, how = '들판에서 맞붙었다') {
    const c = this.c;
    const A = this.sideOf(a), B = this.sideOf(b), hold = holdAt(c, a, b);
    if (hold) { (hold.side === 'a' ? A : B).mul *= hold.mul; how = hold.how; }
    // 포위당한 고을의 원군: 성안 군사도 나와 앞뒤로 친다
    for (const [s, me, foe] of [[A, a, b], [B, b, a]] as [Side, Army, Army][]) {
      const rs = foe.goal === 'siege' ? c.regions[foe.at] : undefined;
      if (me.id > 0 && rs?.siege?.army === foe.id && rs.owner === me.owner) { s.mul *= 1 + Math.min(0.5, (rs.garrison / Math.max(1, headcount(me.units))) * 0.5); how = '포위한 진을 앞뒤에서 쳤다'; }
    }
    const res = autoResolve(c, A, B, (c.seed ^ (a.id * 7919 + b.id * 104729) ^ Math.floor(c.last * 24)) >>> 0);
    a.units = res.aLeft; b.units = res.bLeft; a.morale = res.aMorale; b.morale = res.bMorale;
    this.weary(a.owner, res.aLoss); this.weary(b.owner, res.bLoss);
    const win = res.winner === 'a' ? a : b, lose = res.winner === 'a' ? b : a;
    this.report(where, a.owner, b.owner, res, win.owner, how);
    // 진 쪽은 왔던 곳으로 물러난다
    if (lose.goal === 'siege') { lose.goal = 'hold'; const rs = c.regions[lose.at]; if (rs?.siege?.army === lose.id) lift(this, rs, '원군이 와서 포위를 깼습니다', false); }
    if (headcount(lose.units) < ARMY.minSize) this.disband(lose);
    else { lose.morale = Math.max(lose.morale, 0.3); const home = regionsOf(c, lose.owner)[0]; if (home) this.order(lose, home.id, 'return'); }
    if (headcount(win.units) < 1) this.disband(win);
    return win;
  }
  sideOf(a: Army): Side { return { faction: a.owner, units: a.units, hp: a.hp, morale: a.morale, mul: a.commander ? 1.08 : 1 }; }

  /** 비활성 적 지역 공성 (자동 전투) */
  siege(a: Army, rs: RegionSim, mode: 'auto' | 'live' = 'auto') {
    const c = this.c;
    const w = walled(rs), as = assailOf(rs.siege?.army === a.id ? rs.siege : undefined, headcount(a.units));
    const res = autoResolve(c, this.sideOf(a), defSide(rs, as), (c.seed ^ a.id * 31 ^ Math.floor(c.last * 24)) >>> 0, w ? SIEGE_WAR.battle : undefined);
    const days = rs.siege ? c.last - rs.siege.since : 0;
    a.units = res.aLeft; a.morale = res.aMorale;
    rs.garrison = headcount(res.bLeft);
    this.weary(a.owner, res.aLoss); if (rs.owner) this.weary(rs.owner, res.bLoss);
    this.report(rname(rs.id), a.owner, rs.owner, res, res.winner === 'a' ? a.owner : rs.owner, w ? `${days >= 1 ? `${Math.floor(days)}일 포위 끝에 ` : ''}${fortDef(w.type).name}을 두고 싸웠다${engineText(as.engines)} (자동 전투)` : mode === 'auto' ? '관아를 둘러싸고 싸웠다 (자동 전투)' : '관아를 두고 싸웠다');
    if (w) w.hp = Math.max(0.05, w.hp - (res.winner === 'a' ? SIEGE_WAR.wear.win : SIEGE_WAR.wear.lose));
    if (res.winner === 'a' && headcount(a.units) >= 1) this.occupy(rs, a);
    else {
      if (!w) rs.hallHp = Math.max(0.2, rs.hallHp - 0.2);
      if (rs.siege?.army === a.id) lift(this, rs, '총공격이 막혔습니다', false);
      const home = regionsOf(c, a.owner)[0];
      if (headcount(a.units) < ARMY.minSize || !home) this.disband(a); else this.order(a, home.id, 'return');
    }
    return res;
  }

  /** 점령: 주인 바뀜 · 민심 불안 · 지킴이 = 남은 병사 */
  occupy(rs: RegionSim, a: Army, surrendered = false) {
    const c = this.c, old = rs.owner;
    if (rs.siege) { rs.siege.army = -1; lift(this, rs, '', false); }
    if (rs.wall) { rs.wall.work = undefined; if (!rs.wall.len) rs.wall = undefined; }
    rs.owner = a.owner;
    for (const q of c.cross ?? []) if (q.region === rs.id) q.owner = a.owner;
    rs.unrest = surrendered ? SIEGE_WAR.surrenderUnrest : OCCUPY.unrest; rs.hallHp = surrendered ? rs.hallHp : OCCUPY.hallHpAfter; rs.takenAt = c.last;
    rs.garrison = headcount(a.units); add(rs.res, 'rice', a.food);
    if (!surrendered) for (const k of Object.keys(rs.res) as (keyof typeof rs.res)[]) rs.res[k] = (rs.res[k] ?? 0) * (1 - OCCUPY.plunder);
    rs.snap = false; rs.snapRes = undefined; rs.snapPop = undefined;
    this.disband(a);
    c.factions[a.owner]?.expanded.push(c.last);
    if (old) { this.weary(old, 0, true); }
    this.log(`<b>${jo(name(c, a.owner), '이')}</b> <b>${jo(rname(rs.id), '을')}</b> 점령했습니다${old ? ` (${name(c, old)}에게서)` : ''}`, rs.id);
    if (old && !regionsOf(c, old).length) this.fall(old);
    this.checkOver();
  }
  /** 세력 멸망 (마지막 지역을 잃음) */
  fall(f: string) {
    const c = this.c, fs = c.factions[f];
    if (!fs || !fs.alive) return;
    fs.alive = false; fs.fellAt = c.last;
    c.armies = c.armies.filter((a) => a.owner !== f);
    c.relations = c.relations.filter((r) => r.a !== f && r.b !== f);
    this.log(`<b>${fs.name}</b> 세력이 무너졌습니다`);
  }
  weary(f: string | null, losses: number, region = false) {
    const fs = f ? this.c.factions[f] : undefined;
    if (!fs) return;
    fs.weary += losses * DIPLOMACY.weariness.perLoss + (region ? DIPLOMACY.weariness.perRegion : 0);
  }
  /** 실제 지도에서 치른 싸움의 보고 (활성 지역) */
  liveReport(where: string, a: string, b: string | null, aStart: number, aLoss: number, bStart: number, bLoss: number, winner: string | null, how: string) {
    this.weary(a, aLoss); this.weary(b, bLoss);
    const r: BattleReport = {
      id: (this.c.reports[0]?.id ?? 0) + 1, day: this.c.last, where, a, b: b ?? '', aLoss, bLoss, aStart, bStart, winner: winner ?? '',
      text: `${where}에서 ${jo(name(this.c, a), '와')} ${jo(name(this.c, b), '이')} ${how}. ${name(this.c, winner)}의 승리.`,
    };
    this.c.reports.unshift(r);
    if (this.c.reports.length > 40) this.c.reports.length = 40;
    this.hooks.report(r);
  }
  private report(where: string, a: string, b: string | null, res: ReturnType<typeof autoResolve>, winner: string | null, how: string) {
    const r: BattleReport = {
      id: (this.c.reports[0]?.id ?? 0) + 1, day: this.c.last, where, a, b: b ?? '', aLoss: Math.round(res.aLoss), bLoss: Math.round(res.bLoss),
      aStart: Math.round(res.aLoss + headcount(res.aLeft)), bStart: Math.round(res.bLoss + headcount(res.bLeft)), winner: winner ?? '',
      text: `${where}에서 ${jo(name(this.c, a), '와')} ${jo(name(this.c, b), '이')} ${how}. ${name(this.c, winner)}의 승리.`,
    };
    this.c.reports.unshift(r);
    if (this.c.reports.length > 40) this.c.reports.length = 40;
    if (this.isPlayer(a) || this.isPlayer(b)) this.hooks.report(r);
    else this.log(r.text, undefined);
  }

  /** AI 군사 관리자: 전쟁 중이면 이웃 적 지역 가운데 약한 곳으로 남는 병사를 보낸다 */
  private aiMilitary(f: string) {
    const c = this.c;
    if (this.aiRelief(f)) return;
    const foes = enemiesOf(c, f);
    if (!foes.length) return;
    if (c.armies.some((a) => a.owner === f && (a.goal === 'attack' || a.goal === 'siege'))) return;
    const st = STRATEGIES[c.factions[f].strategy] ?? STRATEGIES.gyeonggi;
    for (const rs of regionsOf(c, f)) {
      if (rs.siege) continue;
      const spare = this.spare(f, rs);
      if (spare < ARMY.minSize + 2) continue;
      // 가는 길의 강: 다리·여울·나루와 싣고 갈 통나무까지 본 날. 큰물에 여울이 막힌 길은 물이 빠진 뒤에 떠난다
      const land = openLand(), trip = (t: RegionSim) => { const p = land.march(...land.hallAt(rs.id), t.id)!, who = { owner: f, goal: 'attack' as const, wood: this.woodOf(rs, spare, t.id) }; return stuck(c, who, p, this.flood) ? Infinity : tripDays(c, who, p, this.flood); };
      const targets = Object.values(c.regions).filter((t) => t.owner && foes.includes(t.owner) && !t.siege && findPath(rs.id, t.id, c.last) && (adjacent(rs.id, t.id) || st.military.stance === 'aggressive') && this.wayOpen(f, rs.id, t.id) && Number.isFinite(trip(t)));
      if (!targets.length) continue;
      // 이길 셈: 성벽이 있으면 맞는 무기를 다 갖췄을 때 (굶기기는 병사가 1.2배일 때만)
      const me: Side = { faction: f, units: { [BATTLE.garrisonUnit]: spare }, hp: 1, morale: 1, mul: 1 };
      const score = (t: RegionSim) => (walled(t) ? oddsReady(c, me, t) : spare / Math.max(0.5, t.garrison * ARMY.attackOdds));
      const F = AI_BRIDGE.war, t = targets.map((q) => { const v = score(q); return { q, v, w: v * (1 - Math.min(F.farMax, trip(q) * F.far)) }; }).sort((x, y) => y.w - x.w)[0];
      const starve = walled(t.q) && spare >= t.q.garrison * 1.2 && insideDays(t.q) < SIEGE_WAR.insideDays * 0.5;
      if (t.v < (walled(t.q) ? SIEGE_WAR.assaultReady : 1) && !starve) continue;
      const food = spare * ARMY.ration * this.rationDays(rs.id, t.q.id) * (walled(t.q) ? ARMY.siegeRations : 1);
      if (this.pack(rs, food, 0.5) <= 0) continue;
      const take = this.pack(rs, food), wood = this.loadWood(rs, spare, t.q.id);
      rs.garrison -= spare;
      this.raiseArmy(f, rs.id, { [BATTLE.garrisonUnit]: spare }, take, 'attack', t.q.id, undefined, undefined, wood);
      this.log(`<b>${name(c, f)}</b> 군사 ${spare}명이 ${jo(rname(rs.id), '을')} 떠나 ${jo(rname(t.q.id), '로')} 향합니다`, rs.id);
      return;
    }
  }
  /** 출정할 수 있는 병사 (지킬 몫을 빼고) */
  spare(f: string, rs: RegionSim) {
    const st = STRATEGIES[this.c.factions[f].strategy] ?? STRATEGIES.gyeonggi;
    const keep = garrisonWant(this.c.factions[f], rs, true) * ARMY.keepAtWar[st.military.stance];
    return Math.floor(rs.garrison - keep);
  }
  /** 군량 싣기: 쌀부터, 모자라면 다른 먹을 것도 (마른 고기·물고기·나물). min이 있으면 그 몫만큼 있는지만 본다 (0이면 모자람) */
  private pack(rs: RegionSim, want: number, min?: number): number {
    const have = Math.max(0, foodOf(rs.res) - foodNeed(rs) * ARMY.keepDays);
    if (min != null) return have >= want * min ? have : 0;
    let left = Math.min(want, have), got = 0;
    for (const k of ABSTRACT.foods) { const v = Math.min(left, rs.res[k] ?? 0); if (v > 0) { rs.res[k]! -= v; left -= v; got += v; } }
    return got;
  }
  /** 플레이어가 고르는 포위 무기 (만들 차례에 넣기) */
  queueEngine(rs: RegionSim, k: EngineId) { if (rs.siege && rs.siege.queue.length < SIEGE_WAR.maxEngines) rs.siege.queue.push(k); }
  /** AI 원군: 포위당한 우리 고을로 이웃 고을의 남는 병사를 보낸다 */
  private aiRelief(f: string): boolean {
    const c = this.c;
    for (const t of regionsOf(c, f)) {
      if (!t.siege || c.armies.some((a) => a.owner === f && a.target === t.id)) continue;
      const foe = c.armies.find((a) => a.id === t.siege!.army);
      if (!foe) continue;
      for (const rs of regionsOf(c, f)) {
        if (rs === t || rs.siege || !findPath(rs.id, t.id, c.last)) continue;
        const n = this.spare(f, rs);
        if (n < Math.max(ARMY.minSize, headcount(foe.units) * ARMY.reliefMin - t.garrison * 0.5)) continue;
        const take = this.pack(rs, n * ARMY.ration * this.rationDays(rs.id, t.id)), wood = this.loadWood(rs, n, t.id);
        rs.garrison -= n;
        this.raiseArmy(f, rs.id, { [BATTLE.garrisonUnit]: n }, take, 'return', t.id, undefined, undefined, wood);
        this.log(`<b>${name(c, f)}</b> 원군 ${n}명이 포위당한 ${jo(rname(t.id), '로')} 떠났습니다`, rs.id);
        return true;
      }
    }
    return false;
  }

  /** AI 선전포고 (개발자 도구 · 시험) */
  aiDeclare(by: string, target: string) { declareWar(this.c, by, target, warReason(this.c, by, target) ?? 'claim', this.ev); }
  /** 헤드리스 시험: 승패로 멈추지 않는다 */
  noOver = false;

  // ── 플레이어 외교 ──
  playerDeclare(target: string, reason: string | null) { declareWar(this.c, this.c.player, target, reason, this.ev); }
  playerOfferPeace(target: string): boolean {
    if (acceptsPeace(this.c, target, this.c.player)) { makePeace(this.c, this.c.player, target, this.ev); return true; }
    rel(this.c, this.c.player, target).score -= 2;
    return false;
  }
  answer(letterId: number, accept: boolean) {
    const c = this.c, L = c.letters.find((l) => l.id === letterId);
    if (!L) return;
    c.letters = c.letters.filter((l) => l !== L);
    if (L.kind === 'peace' && L.ask) {
      if (accept) makePeace(c, c.player, L.from, this.ev);
      else { rel(c, c.player, L.from).score -= 5; this.log(`${name(c, L.from)}의 화친 제안을 물리쳤습니다`); }
    }
  }
  suggestReason(target: string) { return warReason(this.c, this.c.player, target); }

  // ── 승패 ──
  checkOver() {
    const c = this.c;
    if (c.over || this.noOver) return;
    const mine = regionsOf(c, c.player).length;
    if (!mine) { c.over = 'lose'; this.hooks.over('lose'); }
    else if (mine === Object.keys(c.regions).length) { c.over = 'win'; this.hooks.over('win'); }
  }

  // ── 보기 ──
  /** 플레이어가 볼 수 있는 부대 (내 것 · 내 지역/부대에서 vision 길 안) */
  visibleArmies(): Army[] {
    const c = this.c;
    const seen = new Set<string>(regionsOf(c, c.player).map((r) => r.id));
    for (const a of c.armies) if (a.owner === c.player) { seen.add(a.at); if (a.to) seen.add(a.to); }
    const near = new Set(seen);
    for (let k = 0; k < ARMY.vision; k++) {
      for (const id of near) for (const b of openLand().neighbors(id)) seen.add(b);
    }
    return c.armies.filter((a) => a.owner === c.player || seen.has(a.at) || (a.to != null && seen.has(a.to)) || (a.from != null && seen.has(a.from)));
  }
  /** 이 지역에서 이웃으로 가는 길들 (글) */
  waysText(id: string): string[] {
    return openLand().neighbors(id).map((b) => { const p = findPath(id, b, this.c.last); return `${rname(b)} (${p ? `${p.name} · ${routeDays(p, this.c.last).toFixed(1)}일` : '겨울 뱃길 막힘'})`; });
  }
  foodDays(rs: RegionSim) { return foodOf(rs.res) / Math.max(1, foodNeed(rs)); }
}
