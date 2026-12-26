import { jo } from '../core/josa';
import type { Campaign } from './Campaign';
import type { Army, CampaignState, RegionSim, Res, SiegeSim } from './types';
import type { ResourceId } from '../data/resources';
import type { EngineId } from '../data/siege';
import { ENGINES, SIEGE } from '../data/siege';
import { fortDef } from '../data/walls';
import { SIEGE_WAR as W } from '../data/siegeWar';
import { BATTLE, ARMY } from '../data/campaign';
import { traitsOf } from '../data/regionTraits';
import { ABSTRACT } from '../data/ai/abstract';
import { region as regionDef } from '../data/regions';
import { headcount, power, type Side } from './battle';
import { enginePlan, wallMul, walled, type Assail } from './walls';
import { foodNeed, foodOf, hash } from './sim';
import { atWar, regionsOf } from './diplomacy';
import { mulberry32 } from '../core/rng';

/**
 * 팔도 포위 (비활성 지역). 성벽이 있는 고을 앞에 진을 치면:
 * 성 밖의 생산이 멈추고(sim.stepRegion), 성 안의 먹을 것만으로 버틴다. 공격 부대는 나무를 베어 무기를 만들고 해자를 메운다.
 * 먹을 것이 떨어지면 민심·병사가 줄다가 항복할 수 있다. 원군이 오면 진 앞에서 들판 싸움, 수비는 몰래 나와 무기를 태운다.
 */
const rname = (id: string) => regionDef(id).name;
const rndOf = (c: CampaignState, rs: RegionSim, salt: number) => mulberry32(hash(c.seed, Math.floor(c.last * 24) * 7 + salt + rs.id.length * 977 + rs.id.charCodeAt(2) * 31));

/** 지키는 쪽 (성벽이 있으면 관아 배율 대신 성벽 배율) */
export function defSide(rs: RegionSim, as?: Assail): Side {
  const w = walled(rs);
  return {
    faction: rs.owner, units: { [BATTLE.garrisonUnit]: rs.garrison }, hp: w ? 1 : Math.max(0.3, rs.hallHp), morale: 1 - rs.unrest * 0.5,
    // 산악 지역은 드는 길이 모두 고개라 지키기 좋다 (data/regionTraits)
    mul: BATTLE.defender * traitsOf(rs.id).passDefense * (w ? wallMul(w, as, rs.garrison) : BATTLE.hall),
  };
}
export const assailOf = (S: SiegeSim | undefined, men: number): Assail => ({ engines: S?.engines ?? {}, fill: S?.fill ?? 0, men });
/** 이길 셈: 공격 힘 / 수비 힘 */
export function odds(c: CampaignState, a: Side, rs: RegionSim, as?: Assail): number { return power(c, a) / Math.max(0.01, power(c, defSide(rs, as))); }
const count = (l: EngineId[]) => { const o: Partial<Record<EngineId, number>> = {}; for (const k of l) o[k] = (o[k] ?? 0) + 1; return o; };
/** 맞는 무기를 다 갖췄을 때의 이길 셈 */
export function oddsReady(c: CampaignState, a: Side, rs: RegionSim): number {
  const w = walled(rs), men = headcount(a.units);
  if (!w) return odds(c, a, rs);
  const f = a.faction ? c.factions[a.faction] : undefined;
  return odds(c, a, rs, { engines: count(enginePlan(w, men, (t) => !!f?.tech.includes(t))), fill: 1, men });
}
/** 포위하면 며칠 버티나 (성 안 먹을 것) */
export function insideDays(rs: RegionSim) {
  const need = Math.max(1e-6, foodNeed(rs));
  return rs.siege ? foodOf(rs.res) / need : Math.min(W.insideDays, (foodOf(rs.res) * W.insideShare) / need);
}
export const foodDaysOf = (a: Army, k = 1) => a.food / Math.max(0.1, headcount(a.units) * ARMY.ration * k);

export function besiege(cp: Campaign, a: Army, rs: RegionSim, starve = false) {
  const c = cp.c, w = walled(rs);
  if (!w || rs.siege) return;
  const men = headcount(a.units);
  // 성 밖의 먹을 것
  const total = foodOf(rs.res), inside = Math.min(total * W.insideShare, foodNeed(rs) * W.insideDays), out: Res = {};
  if (total > 0) for (const f of ABSTRACT.foods) { const v = rs.res[f] ?? 0, o = v * (1 - inside / total); if (o > 0) { out[f] = o; rs.res[f] = v - o; } }
  a.goal = 'siege'; a.target = undefined; a.route = undefined;
  rs.siege = { army: a.id, by: a.owner, since: c.last, men0: men, engines: {}, queue: enginePlan(w, men, (t) => !!c.factions[a.owner]?.tech.includes(t)), p: 0, wood: men * SIEGE.woodPerMan, fill: w.moat ? 0 : 1, out, hunger: 0, starve };
  note(cp, rs, a);
  cp.log(`<b>${jo(c.factions[a.owner]?.name ?? '', '이')}</b> <b>${jo(rname(rs.id), '을')}</b> 포위했습니다 — ${fortDef(w.type).name}, 성 안 먹을 것 약 ${Math.round(insideDays(rs))}일치`, rs.id);
}

/** 포위를 풀다 (성 밖에 남은 것은 돌아온다). home이면 부대는 돌아간다 */
export function lift(cp: Campaign, rs: RegionSim, why: string, home = true) {
  const c = cp.c, S = rs.siege;
  if (!S) return;
  rs.siege = undefined;
  for (const [k, v] of Object.entries(S.out)) rs.res[k as ResourceId] = (rs.res[k as ResourceId] ?? 0) + (v ?? 0);
  const a = c.armies.find((x) => x.id === S.army);
  if (a && a.goal === 'siege') { a.goal = 'hold'; if (home) { const h = regionsOf(c, a.owner)[0]; if (h) cp.order(a, h.id, 'return'); } }
  if (why) cp.log(`<b>${rname(rs.id)}</b> 포위가 풀렸습니다 — ${why}`, rs.id);
}

/** 한 시간: 무기 만들기 · 해자 메우기 · 성 밖 것이 썩음 */
export function siegeHour(cp: Campaign, dt: number) {
  const c = cp.c;
  for (const rs of Object.values(c.regions)) {
    const S = rs.siege;
    if (!S) continue;
    const a = c.armies.find((x) => x.id === S.army);
    if (!a || a.route || a.at !== rs.id || a.goal !== 'siege') { lift(cp, rs, a ? '' : '포위하던 부대가 흩어졌습니다', false); continue; }
    if (rs.owner && !atWar(c, a.owner, rs.owner)) { lift(cp, rs, '화친이 맺어졌습니다'); continue; }
    for (const k of Object.keys(S.out)) S.out[k as ResourceId]! *= 1 - W.outRot * dt;
    let work = headcount(a.units) * W.workShare * W.workSec * dt;
    // 해자 먼저 (분온차를 만들 줄 알면 그것부터)
    const next = S.queue[0], fillFirst = S.fill < 1 && next !== 'bunoncha';
    if (fillFirst) {
      const k = S.engines.bunoncha ? W.fillCover : 1, use = Math.min(work * 0.6, (1 - S.fill) * W.fillLabor / k);
      S.fill = Math.min(1, S.fill + use * k / W.fillLabor); work -= use;
    }
    for (let i = 0; i < 4 && work > 1 && S.queue.length; i++) {
      const d = ENGINES[S.queue[0]], total = d.labor + d.wood * W.chopPerWood, left = total * (1 - S.p), use = Math.min(work, left);
      S.p += use / total; work -= use;
      if (S.p >= 1 - 1e-6) { S.engines[S.queue[0]] = (S.engines[S.queue[0]] ?? 0) + 1; S.queue.shift(); S.p = 0; }
    }
  }
}

/** 하루: 항복 · 수비의 나섬 · AI 공격의 결정 */
export function siegeDay(cp: Campaign) {
  const c = cp.c;
  for (const rs of Object.values(c.regions)) {
    const S = rs.siege, a = S && c.armies.find((x) => x.id === S.army);
    if (!S || !a) continue;
    const rnd = rndOf(c, rs, 13), men = headcount(a.units);
    if (S.hunger > W.surrenderAfter && rnd() < (S.hunger - W.surrenderAfter) * W.surrenderPerDay) {
      cp.log(`<b>${jo(rname(rs.id), '이')}</b> 굶주림을 못 이기고 성문을 열었습니다`, rs.id);
      cp.occupy(rs, a, true);
      continue;
    }
    if (rs.garrison < 0.5) { cp.siege(a, rs); continue; }
    if (sally(cp, rs, a, rnd)) continue;
    if (!rs.siege || !c.armies.includes(a)) continue;
    note(cp, rs, a);
    if (c.factions[a.owner]?.player) {
      if (foodDaysOf(a) < W.foodLow) cp.hooks.notify(`${rname(rs.id)}을(를) 포위한 부대의 군량이 ${Math.max(0, Math.floor(foodDaysOf(a)))}일치 남았습니다`, regionsOf(c, a.owner)[0]?.id);
      continue;
    }
    // AI 공격
    const o = S.odds ?? 0, ready = !S.queue.length && S.fill >= 1;
    if (men < S.men0 * W.giveUp) { lift(cp, rs, '포위하던 군사가 많이 줄어 물러났습니다'); continue; }
    if (o >= W.assault || (ready && !S.starve && o >= W.assaultReady)) { cp.siege(a, rs); continue; }
    if (S.starve && S.hunger > 0 && o >= W.assaultReady) { cp.siege(a, rs); continue; }
    if (foodDaysOf(a) < W.foodLow) { if (o >= W.assaultLast) cp.siege(a, rs); else lift(cp, rs, '군량이 떨어져 물러났습니다'); }
  }
}

/** 수비: 들판에서도 이길 만하면 나가 싸우고, 아니면 몰래 나와 무기를 태운다 (플레이어 고을은 저절로 하지 않는다). true면 포위가 끝남 */
function sally(cp: Campaign, rs: RegionSim, a: Army, rnd: () => number): boolean {
  const c = cp.c, S = rs.siege!;
  if (c.factions[rs.owner ?? '']?.player) return false;
  const open: Side = { faction: rs.owner, units: { [BATTLE.garrisonUnit]: rs.garrison }, hp: 1, morale: 1 - rs.unrest * 0.5, mul: 1 };
  if (power(c, open) / Math.max(0.01, power(c, cp.sideOf(a))) >= W.sortieRatio) return sortie(cp, rs);
  const made = (Object.keys(S.engines) as EngineId[]).filter((k) => (S.engines[k] ?? 0) > 0);
  if (!made.length || rnd() > W.sally.chance) return false;
  burnRaid(cp, rs, made, rnd);
  return false;
}
/** 몰래 나와 태우기: 가장 비싼 무기 하나 */
export function burnRaid(cp: Campaign, rs: RegionSim, made?: EngineId[], rnd = rndOf(cp.c, rs, 29)) {
  const S = rs.siege!, a = cp.c.armies.find((x) => x.id === S.army);
  made ??= (Object.keys(S.engines) as EngineId[]).filter((k) => (S.engines[k] ?? 0) > 0);
  if (!a || !made.length) return false;
  const k = made.sort((p, q) => ENGINES[q].labor - ENGINES[p].labor)[0], hit = rnd() < W.sally.success;
  rs.garrison = Math.max(0, rs.garrison * (1 - W.sally.lossD));
  for (const u of Object.keys(a.units)) a.units[u] *= 1 - W.sally.lossA;
  if (hit) { S.engines[k]!--; S.queue.push(k); }
  cp.log(`<b>${rname(rs.id)}</b> 수비병이 밤에 나와 ${hit ? `<b>${jo(ENGINES[k].name, '을')}</b> 태우고 돌아갔습니다` : '진을 쳤지만 쫓겨 돌아갔습니다'}`, rs.id);
  return hit;
}
/** 성문을 열고 나가 들판 싸움 (이기면 포위가 풀린다) */
export function sortie(cp: Campaign, rs: RegionSim): boolean {
  const c = cp.c, S = rs.siege, a = S && c.armies.find((x) => x.id === S.army);
  if (!S || !a || !rs.owner) return false;
  const b: Army = { id: 0, owner: rs.owner, units: { [BATTLE.garrisonUnit]: rs.garrison }, hp: 1, morale: 1 - rs.unrest * 0.5, food: 0, at: rs.id, goal: 'hold' };
  const win = cp.sortieBattle(b, a, `${rname(rs.id)} 성 앞`);
  rs.garrison = headcount(b.units);
  if (win) { if (rs.siege) lift(cp, rs, '성안 군사가 나와 물리쳤습니다'); return true; }
  return !rs.siege;
}

/** 계획 글 · 이길 셈 (지도와 관찰 도구) */
export function note(cp: Campaign, rs: RegionSim, a: Army) {
  const S = rs.siege!, w = walled(rs)!;
  S.odds = odds(cp.c, cp.sideOf(a), rs, assailOf(S, headcount(a.units)));
  const made = (Object.entries(S.engines) as [EngineId, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${ENGINES[k].name} ${n}`);
  const q = S.queue.length ? `만드는 중 ${ENGINES[S.queue[0]].name} ${Math.round(S.p * 100)}%${S.queue.length > 1 ? ` 외 ${S.queue.length - 1}` : ''}` : '';
  S.note = `${fortDef(w.type).name} · ${[made.join('·') || '무기 없음', q, S.fill < 1 ? `해자 메움 ${Math.round(S.fill * 100)}%` : ''].filter(Boolean).join(' · ')} · ${S.starve ? '굶기기' : '총공격 준비'} · 이길 셈 ${S.odds.toFixed(2)}`;
}
/** 무기 목록 글 */
export const engineText = (S: SiegeSim) => (Object.entries(S.engines) as [EngineId, number][]).filter(([, n]) => n > 0).map(([k, n]) => `${ENGINES[k].name} ${n}`).join(' · ') || '없음';
export const engineList = (S: SiegeSim) => (Object.entries(S.engines) as [EngineId, number][]).flatMap(([k, n]) => Array.from({ length: Math.round(n) }, () => k));
