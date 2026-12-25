import { jo } from '../core/josa';
import type { Army, CampaignState, RegionSim, BattleReport } from './types';
import { CAMPAIGN, ARMY, BATTLE, OCCUPY, ROUTES, ROUTE_KIND_NAME, otherEnd } from '../data/campaign';
import { DIPLOMACY } from '../data/diplomacy';
import { STRATEGIES } from '../data/ai/strategies';
import { region as regionDef } from '../data/regions';
import { aiDay, research, stepRegion, garrisonWant, add, foodOf, foodNeed } from './sim';
import { diplomacyDay, declareWar, makePeace, rel, atWar, enemiesOf, regionsOf, acceptsPeace, alive, warReason, type DipEvents } from './diplomacy';
import { findPath, routeById, routeDays, isWinter, adjacent } from './geo';
import { autoResolve, headcount, type Side } from './battle';

const name = (c: CampaignState, f: string | null) => (f ? c.factions[f]?.name ?? f : '주인 없는 고을');
const rname = (id: string) => regionDef(id).name;

/** 지역 지도(활성)와 잇는 고리 — main이 채운다 */
export interface LiveHooks {
  /** 활성 지역에 부대가 닿았다 → 관문으로 들여보낸다 (true면 지도에서 치운다) */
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
  /** 지난 프레임 셈 시간 (ms) */
  lastMs = 0;
  private rr = 0;
  /** 오늘 AI 관리자를 돌릴 지역 (시간마다 나눠서) */
  private aiQueue: string[] = [];

  constructor(public c: CampaignState) {}

  get active() { return this.c.active; }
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
    while (c.last + CAMPAIGN.tick <= now && hours < this.maxHours && !c.over) {
      const prevDay = Math.floor(c.last);
      c.last += CAMPAIGN.tick;
      this.hour(CAMPAIGN.tick);
      if (Math.floor(c.last) !== prevDay) this.day();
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
    for (let k = Math.ceil(this.aiQueue.length / Math.max(1, 24 - (Math.floor(this.c.last * 24) % 24))); k > 0 && this.aiQueue.length; k--) {
      const rs = this.c.regions[this.aiQueue.shift()!];
      const f = rs?.owner ? this.c.factions[rs.owner] : undefined;
      if (rs && f && !f.player && rs.id !== this.c.active) aiDay(this.c, f, rs, enemiesOf(this.c, f.id).length > 0, this.c.last);
    }
    this.armies(dt);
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
        this.aiMilitary(f.id);
      }
      const learned = research(f, mine, 1);
      if (learned && !f.player) this.log(`${f.name}: <b>${jo(learned, '을')}</b> 익혔습니다`, mine[0].id);
    }
    // 주인 없는 고을: 지킴이만 조금씩 (자라지 않는 작은 고을)
    diplomacyDay(c, this.ev);
    for (const rs of Object.values(c.regions)) { rs.made = {}; rs.ate = 0; }
    this.checkOver();
  }

  // ── 부대 ──
  /** 부대 세우기 (병사·군량은 부른 쪽이 이미 빼 두었다) */
  raiseArmy(owner: string, at: string, units: Record<string, number>, food: number, goal: Army['goal'], target?: string, commander?: string): Army {
    const a: Army = { id: this.c.nextArmyId++, owner, units, hp: 1, morale: 1, food, at, goal, target, commander };
    this.c.armies.push(a);
    if (target) this.order(a, target, goal);
    return a;
  }
  /** 목적지로 길 잡기 (다음 길에 오른다) */
  order(a: Army, target: string, goal: Army['goal']) {
    a.goal = goal; a.target = target;
    const from = a.route ? (a.t! > 0.5 ? a.to! : a.from!) : a.at;
    if (a.route) { a.at = from; a.route = undefined; a.from = undefined; a.to = undefined; a.t = undefined; }
    this.nextLeg(a);
  }
  private nextLeg(a: Army) {
    if (!a.target || a.at === a.target) return;
    const path = findPath(a.at, a.target, this.c.last);
    if (!path?.length) { a.goal = 'hold'; return; }
    const r = path[0];
    a.route = r.id; a.from = a.at; a.to = otherEnd(r, a.at); a.t = 0;
  }
  armySpeed(a: Army) { return a.commander ? ARMY.commanderSpeed : 1; }
  /** 부대 자리 (지도) — 지역이면 그 지역, 길 위면 [from, to, t] */
  armies(dt: number) {
    const c = this.c;
    for (const a of [...c.armies]) {
      const n = headcount(a.units);
      if (n < 0.5 && a.goal !== 'supply') { this.disband(a); continue; }
      // 군량 · 탈영 · 사기
      const eat = n * ARMY.ration * dt;
      const fed = a.food >= eat;
      a.food = Math.max(0, a.food - eat);
      if (fed) a.morale = Math.min(1, a.morale + ARMY.moraleUp * dt * (a.commander ? ARMY.commanderMorale : 1));
      else {
        a.morale = Math.max(0, a.morale - ARMY.moraleDown * dt);
        this.shrink(a, ARMY.desertNoFood * dt * (a.morale < ARMY.lowMorale ? 1.5 : 1));
      }
      if (!a.route) continue;
      const r = routeById(a.route)!;
      const days = routeDays(r, c.last);
      if (!Number.isFinite(days)) continue; // 겨울 뱃길: 기다린다
      if (isWinter(c.last) && r.winter > 1) this.shrink(a, ARMY.winterLoss * dt * (a.owner === ARMY.coldFaction ? ARMY.coldResist : 1));
      a.t! += (dt / days) * this.armySpeed(a) * (a.goal === 'supply' ? ARMY.cartSpeed : 1);
      // 마주친 적 부대 (같은 길, 엇갈림)
      for (const b of c.armies) {
        if (b === a || b.route !== a.route || !atWar(c, a.owner, b.owner)) continue;
        const pb = b.from === a.from ? b.t! : 1 - b.t!;
        if (Math.abs(pb - a.t!) < 0.08) { this.fieldBattle(a, b, `${r.name}`); break; }
      }
      if (!c.armies.includes(a) || a.t! < 1) continue;
      a.came = a.route; a.at = a.to!; a.route = undefined; a.from = undefined; a.to = undefined; a.t = undefined;
      this.arrive(a);
    }
  }
  private shrink(a: Army, frac: number) { for (const k of Object.keys(a.units)) a.units[k] = Math.max(0, a.units[k] * (1 - frac)); }
  private disband(a: Army) { this.c.armies = this.c.armies.filter((x) => x !== a); }

  /** 지역에 닿음: 우리 땅 → 지킴이로 합치기 / 보급 / 계속 가기, 적 땅 → 공성 */
  private arrive(a: Army) {
    const c = this.c, rs = c.regions[a.at];
    // 그 지역에 있는 적 부대와 먼저 싸운다
    for (const b of c.armies) if (b !== a && b.at === a.at && !b.route && atWar(c, a.owner, b.owner)) { this.fieldBattle(a, b, rname(a.at)); if (!c.armies.includes(a)) return; }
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
      if (a.goal === 'return' || a.target === a.at) { rs.garrison += headcount(a.units); add(rs.res, 'rice', a.food); this.disband(a); }
      return;
    }
    if (a.target && a.target !== a.at && !atWar(c, a.owner, rs.owner) && rs.owner) { this.nextLeg(a); return; }
    if (rs.owner && !atWar(c, a.owner, rs.owner)) { a.goal = 'hold'; return; }
    // 공성: 활성 지역이면 실제 지도에서 싸운다
    if (a.at === c.active) { if (this.hooks.armyArrives(a)) this.disband(a); else a.goal = 'hold'; return; }
    // 플레이어 부대: 직접 지휘 / 자동 전투를 고른다 (고를 때까지 머문다)
    if (this.isPlayer(a.owner)) { a.goal = 'hold'; a.target = undefined; this.hooks.choose(a, rs); return; }
    this.siege(a, rs);
  }

  fieldBattle(a: Army, b: Army, where: string) {
    const c = this.c;
    const res = autoResolve(c, this.sideOf(a), this.sideOf(b), (c.seed ^ (a.id * 7919 + b.id * 104729) ^ Math.floor(c.last * 24)) >>> 0);
    a.units = res.aLeft; b.units = res.bLeft; a.morale = res.aMorale; b.morale = res.bMorale;
    this.weary(a.owner, res.aLoss); this.weary(b.owner, res.bLoss);
    const win = res.winner === 'a' ? a : b, lose = res.winner === 'a' ? b : a;
    this.report(where, a.owner, b.owner, res, win.owner, '들판에서 맞붙었다');
    // 진 쪽은 왔던 곳으로 물러난다
    if (headcount(lose.units) < ARMY.minSize) this.disband(lose);
    else { lose.morale = Math.max(lose.morale, 0.3); const home = regionsOf(c, lose.owner)[0]; if (home) this.order(lose, home.id, 'return'); }
    if (headcount(win.units) < 1) this.disband(win);
  }
  sideOf(a: Army): Side { return { faction: a.owner, units: a.units, hp: a.hp, morale: a.morale, mul: a.commander ? 1.08 : 1 }; }

  /** 비활성 적 지역 공성 (자동 전투) */
  siege(a: Army, rs: RegionSim, mode: 'auto' | 'live' = 'auto') {
    const c = this.c;
    const def: Side = { faction: rs.owner, units: { [BATTLE.garrisonUnit]: rs.garrison }, hp: Math.max(0.3, rs.hallHp), morale: 1 - rs.unrest * 0.5, mul: BATTLE.defender * BATTLE.hall };
    const res = autoResolve(c, this.sideOf(a), def, (c.seed ^ a.id * 31 ^ Math.floor(c.last * 24)) >>> 0);
    a.units = res.aLeft; a.morale = res.aMorale;
    rs.garrison = headcount(res.bLeft);
    this.weary(a.owner, res.aLoss); if (rs.owner) this.weary(rs.owner, res.bLoss);
    this.report(rname(rs.id), a.owner, rs.owner, res, res.winner === 'a' ? a.owner : rs.owner, mode === 'auto' ? '관아를 둘러싸고 싸웠다 (자동 전투)' : '관아를 두고 싸웠다');
    if (res.winner === 'a' && headcount(a.units) >= 1) this.occupy(rs, a);
    else {
      rs.hallHp = Math.max(0.2, rs.hallHp - 0.2);
      const home = regionsOf(c, a.owner)[0];
      if (headcount(a.units) < ARMY.minSize || !home) this.disband(a); else this.order(a, home.id, 'return');
    }
    return res;
  }

  /** 점령: 주인 바뀜 · 민심 불안 · 지킴이 = 남은 병사 */
  occupy(rs: RegionSim, a: Army) {
    const c = this.c, old = rs.owner;
    rs.owner = a.owner;
    rs.unrest = OCCUPY.unrest; rs.hallHp = OCCUPY.hallHpAfter; rs.takenAt = c.last;
    rs.garrison = headcount(a.units); add(rs.res, 'rice', a.food);
    for (const k of Object.keys(rs.res) as (keyof typeof rs.res)[]) rs.res[k] = (rs.res[k] ?? 0) * (1 - OCCUPY.plunder);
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
      id: this.c.reports.length + 1, day: this.c.last, where, a, b: b ?? '', aLoss, bLoss, aStart, bStart, winner: winner ?? '',
      text: `${where}에서 ${jo(name(this.c, a), '와')} ${jo(name(this.c, b), '이')} ${how}. ${name(this.c, winner)}의 승리.`,
    };
    this.c.reports.unshift(r);
    if (this.c.reports.length > 40) this.c.reports.length = 40;
    this.hooks.report(r);
  }
  private report(where: string, a: string, b: string | null, res: ReturnType<typeof autoResolve>, winner: string | null, how: string) {
    const r: BattleReport = {
      id: this.c.reports.length + 1, day: this.c.last, where, a, b: b ?? '', aLoss: res.aLoss, bLoss: res.bLoss,
      aStart: res.aLoss + headcount(res.aLeft), bStart: res.bLoss + headcount(res.bLeft), winner: winner ?? '',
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
    const foes = enemiesOf(c, f);
    if (!foes.length) return;
    if (c.armies.some((a) => a.owner === f && a.goal === 'attack')) return;
    const st = STRATEGIES[c.factions[f].strategy] ?? STRATEGIES.gyeonggi;
    for (const rs of regionsOf(c, f)) {
      const keep = garrisonWant(c.factions[f], rs, true) * (st.military.stance === 'aggressive' ? 0.35 : st.military.stance === 'balanced' ? 0.5 : 0.7);
      const spare = Math.floor(rs.garrison - keep);
      if (spare < ARMY.minSize + 2) continue;
      const targets = Object.values(c.regions).filter((t) => t.owner && foes.includes(t.owner) && findPath(rs.id, t.id, c.last)?.length && (adjacent(rs.id, t.id) || st.military.stance === 'aggressive'));
      if (!targets.length) continue;
      targets.sort((x, y) => x.garrison - y.garrison);
      const t = targets[0];
      if (spare < t.garrison * 1.2) continue;
      const food = spare * ARMY.ration * ARMY.rationDays;
      if ((rs.res.rice ?? 0) < food * 0.5) continue;
      const take = Math.min(rs.res.rice ?? 0, food);
      rs.res.rice = (rs.res.rice ?? 0) - take;
      rs.garrison -= spare;
      this.raiseArmy(f, rs.id, { [BATTLE.garrisonUnit]: spare }, take, 'attack', t.id);
      this.log(`<b>${name(c, f)}</b> 군사 ${spare}명이 ${jo(rname(rs.id), '을')} 떠나 ${jo(rname(t.id), '로')} 향합니다`, rs.id);
      return;
    }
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
    for (let k = 0; k < ARMY.vision; k++) for (const r of ROUTES) { if (near.has(r.a)) seen.add(r.b); if (near.has(r.b)) seen.add(r.a); }
    return c.armies.filter((a) => a.owner === c.player || seen.has(a.at) || (a.to != null && seen.has(a.to)) || (a.from != null && seen.has(a.from)));
  }
  routeText(id: string) { const r = routeById(id)!; return `${r.name} · ${ROUTE_KIND_NAME[r.kind]} ${Math.round(routeDays(r, this.c.last))}일`; }
  foodDays(rs: RegionSim) { return foodOf(rs.res) / Math.max(1, foodNeed(rs)); }
}
