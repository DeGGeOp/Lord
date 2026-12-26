import { DIPLOMACY } from '../data/diplomacy';
import { STRATEGIES } from '../data/ai/strategies';
import { AI_LEVELS } from '../data/ai/difficulty';
import type { CampaignState, FactionSim, Relation } from './types';
import { adjacent, findPath, meanDays, routeDays } from './geo';
import { graceFor, tune, warDays, worldSize } from '../data/worldSizes';
import { power } from './battle';
import { mulberry32 } from '../core/rng';

const key = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

export function rel(c: CampaignState, a: string, b: string): Relation {
  const [x, y] = key(a, b);
  let r = c.relations.find((q) => q.a === x && q.b === y);
  if (!r) { r = { a: x, b: y, score: DIPLOMACY.start, state: 'peace', since: c.last, grudge: 0, provoked: 0 }; c.relations.push(r); }
  return r;
}
/** 플레이어 첫 공격 유예 (게임 날): 한반도 한 장 지도면 크기에 맞춰 보정 */
export function graceDaysOf(c: CampaignState): number {
  const S = c.settings;
  if (!S.world) return S.graceDays;
  const me = Object.values(c.factions).find((f) => f.player)?.id, size = worldSize(S.world), d = me ? meanDays(me) : 0;
  // 땅 위 길의 일수는 이미 크기를 따른다 → 1/50의 일수로 되돌려 넘긴다
  return graceFor(size, S.graceDays, d / tune(size, 'marchDays'), S.tune !== false);
}
/** 선전포고 점수에서 빼는 먼 길 값 (한반도 한 장 지도에서만) */
export function farCost(c: CampaignState, a: string, b: string): number {
  const S = c.settings;
  if (!S.world) return 0;
  const size = worldSize(S.world), p = findPath(a, b, c.last);
  if (!p) return 0;   // 겨울에 막힌 길은 이웃 값이 이미 다룬다
  const d = warDays(size, routeDays(p, c.last), S.tune !== false);
  return Math.max(0, d - DIPLOMACY.war.nearDays) * DIPLOMACY.war.dayW;
}
export const alive = (c: CampaignState) => Object.values(c.factions).filter((f) => f.alive);
export const regionsOf = (c: CampaignState, f: string) => Object.values(c.regions).filter((r) => r.owner === f);
export const atWar = (c: CampaignState, a: string, b: string | null) => !!b && a !== b && rel(c, a, b).state === 'war';
export const enemiesOf = (c: CampaignState, f: string) => alive(c).filter((o) => o.id !== f && rel(c, f, o.id).state === 'war').map((o) => o.id);

/** 세력 힘 (병사 힘 합 + 사람 수 몫) */
export function factionPower(c: CampaignState, f: string): number {
  let p = 0;
  for (const r of regionsOf(c, f)) p += power(c, { faction: f, units: { podol: r.garrison }, hp: 1, morale: 1, mul: 1 }) + r.pop * 0.6;
  for (const a of c.armies) if (a.owner === f) p += power(c, { faction: f, units: a.units, hp: a.hp, morale: a.morale, mul: 1 });
  return p;
}
const bordering = (c: CampaignState, a: string, b: string) => regionsOf(c, a).some((ra) => regionsOf(c, b).some((rb) => adjacent(ra.id, rb.id)));

/** 관계 목표 점수와 요인 (화면에 보여 줄 글) */
export function relationFactors(c: CampaignState, a: string, b: string): { total: number; parts: [string, number][] } {
  const F = DIPLOMACY.factors, r = rel(c, a, b), fa = c.factions[a], fb = c.factions[b];
  const parts: [string, number][] = [];
  if (bordering(c, a, b)) parts.push(['국경', F.border]);
  const recent = (f: FactionSim) => f.expanded.filter((d) => c.last - d < F.recentDays).length;
  const exp = recent(fb) + recent(fa);
  if (exp) parts.push(['영토 확장', F.expansion * exp]);
  const pa = factionPower(c, a), pb = factionPower(c, b);
  if (pa > 0 && pb > 0) parts.push(['힘 차이', Math.max(-30, Math.min(30, (Math.max(pa, pb) / Math.min(pa, pb) - 1) * F.power * 0.5))]);
  if (r.grudge) parts.push(['묵은 원한', r.grudge]);
  if (r.provoked) parts.push(['도발', r.provoked]);
  const common = enemiesOf(c, a).some((e) => e !== b && enemiesOf(c, b).includes(e));
  if (common) parts.push(['같은 적', F.commonEnemy]);
  const trust = ((STRATEGIES[fa?.strategy ?? '']?.diplomacy.trust ?? 1) + (STRATEGIES[fb?.strategy ?? '']?.diplomacy.trust ?? 1)) / 2;
  parts.push(['성향', (trust - 1) * F.trait * 5]);
  if (r.state === 'peace') parts.push(['오랜 평화', Math.min(F.longPeaceMax, (c.last - r.since) * F.longPeace)]);
  const total = DIPLOMACY.start + parts.reduce((s, [, v]) => s + v, 0);
  return { total: Math.max(DIPLOMACY.range[0], Math.min(DIPLOMACY.range[1], total)), parts };
}

export interface DipEvents {
  war(by: string, target: string, reason: string | null): void;
  peace(a: string, b: string): void;
  offer(from: string, to: string): void;
}

/** 선전포고 (이유 id, 없으면 벌점) */
export function declareWar(c: CampaignState, by: string, target: string, reason: string | null, ev: DipEvents) {
  const r = rel(c, by, target);
  if (r.state === 'war') return;
  r.state = 'war'; r.since = c.last; r.until = undefined; r.reason = reason ?? undefined; r.by = by;
  r.grudge += DIPLOMACY.factors.grudgePerWar * 0.5;
  if (!reason) {
    const P = DIPLOMACY.noReasonPenalty;
    r.score += P.target; r.provoked += DIPLOMACY.factors.provocation;
    for (const o of alive(c)) if (o.id !== by && o.id !== target) rel(c, by, o.id).score += P.others;
  }
  ev.war(by, target, reason);
}
export function makePeace(c: CampaignState, a: string, b: string, ev: DipEvents) {
  const r = rel(c, a, b);
  r.state = 'truce'; r.since = c.last; r.until = c.last + DIPLOMACY.truceDays; r.reason = undefined;
  r.grudge += DIPLOMACY.factors.grudgePerWar * 0.5;
  for (const f of [a, b]) if (c.factions[f]) c.factions[f].weary *= 0.4;
  ev.peace(a, b);
}

/** 선전포고 이유 고르기 (조건을 만족하는 첫 이유 · 없으면 null) */
export function warReason(c: CampaignState, by: string, target: string): string | null {
  const r = rel(c, by, target);
  if (bordering(c, by, target)) return 'border';
  if (r.grudge < -10) return 'grudge';
  if (c.factions[target]?.expanded.some((d) => c.last - d < DIPLOMACY.factors.recentDays)) return 'expansion';
  if (r.provoked < -10 || r.score < -40) return 'insult';
  return null;
}

/** AI가 받아들이나 (화친) */
export const acceptsPeace = (c: CampaignState, who: string, from: string) => (c.factions[who]?.weary ?? 0) + rel(c, who, from).score / 2 > DIPLOMACY.acceptAt;

/** 하루 외교: 관계 움직임 · 휴전 끝 · AI 선전포고 · 피로와 화친 제안 */
export function diplomacyDay(c: CampaignState, ev: DipEvents) {
  const F = DIPLOMACY.factors;
  const fs = alive(c);
  for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
    const a = fs[i].id, b = fs[j].id, r = rel(c, a, b);
    const tgt = relationFactors(c, a, b).total;
    r.score += (tgt - r.score) * DIPLOMACY.drift;
    r.grudge = Math.min(0, r.grudge + F.grudgeDecay);
    r.provoked = Math.min(0, r.provoked + F.provocationDecay);
    if (r.state === 'truce' && r.until != null && c.last >= r.until) { r.state = 'peace'; r.since = c.last; r.until = undefined; }
  }
  // 피로
  const W = DIPLOMACY.weariness;
  for (const f of fs) {
    const wars = enemiesOf(c, f.id).length;
    f.weary = wars ? f.weary + W.perDay * wars : Math.max(0, f.weary - W.decay);
  }
  // AI: 화친 제안 · 선전포고
  const rnd = mulberry32((c.seed ^ Math.floor(c.last * 7)) >>> 0);
  for (const f of fs) {
    if (f.player) continue;
    if (f.weary > W.offerAt && (f.lastOffer == null || c.last - f.lastOffer > W.offerGapDays)) {
      const foe = enemiesOf(c, f.id)[0];
      if (foe) {
        f.lastOffer = c.last;
        if (c.factions[foe].player) ev.offer(f.id, foe);
        else if (acceptsPeace(c, foe, f.id)) makePeace(c, f.id, foe, ev);
      }
    }
    if (Math.floor(c.last) % DIPLOMACY.war.checkDays !== 0 || rnd() > 0.6 || c.last - c.startDay < DIPLOMACY.war.openingDays) continue;
    const st = STRATEGIES[f.strategy] ?? STRATEGIES.gyeonggi;
    const busy = enemiesOf(c, f.id).length;
    let best: { id: string; s: number } | null = null;
    for (const o of fs) {
      if (o.id === f.id) continue;
      const r = rel(c, f.id, o.id);
      if (r.state !== 'peace' || c.last - r.since < DIPLOMACY.war.minPeaceDays) continue;
      if (o.player && c.last - c.startDay < graceDaysOf(c)) continue;
      if (st.diplomacy.isolation && !bordering(c, f.id, o.id) && rnd() < st.diplomacy.isolation) continue;
      const pa = factionPower(c, f.id), pb = Math.max(1, factionPower(c, o.id));
      const s = (-r.score * DIPLOMACY.war.relW + (pa / pb - 1) * DIPLOMACY.war.powerW + (bordering(c, f.id, o.id) ? DIPLOMACY.war.neighbor + Math.min(DIPLOMACY.war.restlessMax, (c.last - r.since) * DIPLOMACY.war.restless) : -15) - busy * DIPLOMACY.war.busyW - farCost(c, f.id, o.id))
        * st.military.warLust * st.diplomacy.expansion * AI_LEVELS.aggression[c.settings.aggression].war;
      if (s > DIPLOMACY.war.threshold && (!best || s > best.s)) best = { id: o.id, s };
    }
    if (best) declareWar(c, f.id, best.id, warReason(c, f.id, best.id) ?? 'claim', ev);
  }
}
