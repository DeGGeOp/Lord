import { MARCH } from '../data/campaign';
import { BRIDGE_WAR } from '../data/bridgeWar';
import { bridgeDef, isBridgeId } from '../data/bridges';
import { jo } from '../core/josa';
import { depthOf } from '../world/Waterways';
import { atWar } from './diplomacy';
import { armyAt, marchOf, openLand, type March, type MarchCross } from './geo';
import type { Army, CampaignState, CrossSim, Over } from './types';

/**
 * 팔도의 강 건너기 (순수 셈). 행군 길이 강을 건너는 곳마다 그때의 다리·여울·나루·큰물을 보고 건너는 법과 날을 정한다.
 * 강가에서 부딪치면 막아선 쪽이 유리하다. 값은 data/bridgeWar march와 data/campaign MARCH.
 */
const W = BRIDGE_WAR.march;
/** 날의 어림 (길의 날은 32비트로 적혀 있다) */
const EPS = 1e-5;

/** 다 놓여 있고 끊기지 않았는가 */
export const standing = (q: CrossSim) => q.p === undefined && !q.down;
export const isFerry = (q: CrossSim) => !isBridgeId(q.kind);
/** 강을 끼고 가까운가: 같은 강 · 건널목 둘레 */
const close = (q: { x: number; z: number; river: string }, x: number, z: number, river: string) => q.river === river && Math.hypot(q.x - x, q.z - z) < W.near;
/** 이 건널목에서 쓸 수 있는 다리나 나루 (cart = 수레가 지나는 것만) */
export function crossingAt(c: CampaignState, q: { x: number; z: number; river: string }, ferry: boolean, cart = false): CrossSim | undefined {
  let best: CrossSim | undefined, bd = Infinity;
  for (const b of c.cross ?? []) {
    if (!standing(b) || isFerry(b) !== ferry || !close(b, q.x, q.z, q.river)) continue;
    if (cart && isBridgeId(b.kind) && !bridgeDef(b.kind).cart) continue;
    const d = Math.hypot(b.x - q.x, b.z - q.z); if (d < bd) { bd = d; best = b; }
  }
  return best;
}
const ownerAt = (c: CampaignState, q: MarchCross) => { const id = openLand().regionId(q.reg); return id ? c.regions[id]?.owner ?? null : null; };
/** 임시 다리에 드는 통나무 */
export const tempWood = (q: { w: number }) => Math.ceil(q.w * W.wood);

/** 부대 하나가 지금 이 건널목을 건너는 법. flood = 큰물이 끝나는 날 (0 = 큰물 아님) */
export function wayOver(c: CampaignState, a: Pick<Army, 'owner' | 'goal' | 'wood'>, q: MarchCross, flood: number): Over {
  const D = W.days, slow = flood ? D.flood : 1, b = crossingAt(c, q, false, a.goal === 'supply');
  if (b) return { i: q.i, how: 'bridge', days: bridgeDef(b.kind as 'bae').army ? D.bridge : D.narrow, id: b.id };
  if (q.kind === 'ford') return flood ? { i: q.i, how: 'wait', days: 0 } : { i: q.i, how: 'ford', days: MARCH.cross.ford };
  // 전쟁 중인 땅에서는 나룻배를 건너편에 묶어 두거나 숨겨서 쓸 수 없다
  const o = ownerAt(c, q), foe = !!o && atWar(c, a.owner, o);
  if (!foe && (q.kind === 'ferry' || crossingAt(c, q, true))) return { i: q.i, how: 'ferry', days: MARCH.cross.ferry * slow };
  if (!flood && (a.wood ?? 0) >= tempWood(q) && c.factions[a.owner]?.tech.includes(BRIDGE_WAR.temp.tech)) return { i: q.i, how: 'temp', days: D.temp };
  return { i: q.i, how: 'raft', days: MARCH.cross.wide * slow };
}

/** 길에서 임시 다리를 놓아야 할 만한 강마다 통나무를 더한 양 */
export function woodFor(c: CampaignState, owner: string, p: March): number {
  let n = 0;
  for (const q of p.cross) if (wayOver(c, { owner, goal: 'attack' }, q, 0).how === 'raft') n += tempWood(q);
  return n;
}
/** 지금 사정으로 길을 다 가는 날 (겨울 배율 전). 큰물에 막힌 여울은 물이 빠질 때까지 */
export function tripDays(c: CampaignState, a: Pick<Army, 'owner' | 'goal' | 'wood'>, p: March, flood: number): number {
  let d = p.days, wood = a.wood ?? 0;
  for (const q of p.cross) {
    const at = c.last + p.day[q.i], o = wayOver(c, { ...a, wood }, q, flood > at ? flood : 0);
    if (o.how === 'temp') wood -= tempWood(q);
    d += (o.how === 'wait' ? flood - at + MARCH.cross.ford : o.days) - q.base;
  }
  return d;
}

/** 지금 떠나면 큰물에 막힌 여울 앞에서 기다리게 되는가 */
export const stuck = (c: CampaignState, a: Pick<Army, 'owner' | 'goal' | 'wood'>, p: March, flood: number) =>
  p.cross.some((q) => flood > c.last + p.day[q.i] && wayOver(c, a, q, flood).how === 'wait');

export interface WalkEvents {
  /** 강가에서 건너는 법을 정했다 · 다 건넜다 */
  start(q: MarchCross, o: Over): void;
  done(q: MarchCross, o: Over): void;
}
/** 길을 left일 몫만큼 간다. 강가에 닿으면 건너는 법을 정하고, 큰물에 막히면 멈춰 기다린다 */
export function walk(c: CampaignState, a: Army, p: March, left: number, flood: number, ev: WalkEvents) {
  let d = a.t! * p.days;
  for (let g = 0; g <= p.cross.length && left > 1e-9; g++) {
    const q = p.cross.find((x) => p.day[x.i] > d + EPS);
    if (!q) { d += left; break; }
    const end = p.day[q.i], start = end - q.base, land = Math.min(left, Math.max(0, start - d));
    d += land; left -= land;
    if (d < start - EPS) break;
    let o = a.over?.i === q.i ? a.over : undefined;
    if (!o || o.how === 'wait' || (o.how === 'bridge' && !c.cross?.some((b) => b.id === o!.id && standing(b)))) {
      const was = o?.how;
      o = a.over = wayOver(c, a, q, flood);
      if (o.how === 'temp') a.wood = (a.wood ?? 0) - tempWood(q);
      if (o.how !== was) ev.start(q, o);
    }
    if (o.how === 'wait') break;
    const rate = q.base / o.days, k = Math.min(left * rate, end - d);
    d += k; left -= k / rate;
    if (d >= end - EPS) { d = end; a.over = undefined; ev.done(q, o); }
  }
  a.t = d / p.days;
}

/** 새 다리·나루를 표에 넣는다 */
export function addCross(c: CampaignState, q: Omit<CrossSim, 'id'>): CrossSim {
  const b = { id: c.nextCrossId ?? 1, ...q };
  c.nextCrossId = b.id + 1;
  (c.cross ??= []).push(b);
  return b;
}
/** 부대가 임시 다리를 놓았다: 뒤에 오는 부대도 쓴다 */
export function leaveTemp(c: CampaignState, a: Army, q: MarchCross): CrossSim {
  const T = BRIDGE_WAR.temp.seop, depth = depthOf(q.w);
  return addCross(c, { kind: q.w <= T.wet && depth <= T.depth ? 'seop' : 'bae', region: openLand().regionId(q.reg) ?? a.at, owner: a.owner, x: q.x, z: q.z, dx: q.dx, dz: q.dz, w: q.w, depth, river: q.river, made: c.last, hp: 1, temp: true });
}

/**
 * 건널목을 낀 싸움: 아직 건너지 못한 쪽이 치고, 건너편에서 막아선 쪽이 유리하다. 둘 다 못 건넜으면 제 땅의 군사가 막아선다.
 * 돌려주는 것 = 막아선 쪽 · 힘 배율 · 보고에 쓸 글
 */
export function holdAt(c: CampaignState, a: Army, b: Army): { side: 'a' | 'b'; mul: number; how: string } | null {
  const ahead = (x: Army) => {
    const p = marchOf(x), at = p && armyAt(x);
    return p && p.cross.find((q) => p.day[q.i] > x.t! * p.days + EPS && Math.hypot(q.x - at!.x, q.z - at!.z) < W.near);
  };
  for (const [me, foe, side] of [[a, b, 'b'], [b, a, 'a']] as [Army, Army, 'a' | 'b'][]) {
    const q = ahead(me); if (!q) continue;
    const f = ahead(foe);
    if (f && close(f, q.x, q.z, q.river) && ownerAt(c, q) !== foe.owner) continue;
    const br = crossingAt(c, q, false), kind = br ? 'bridge' : q.kind === 'ford' ? 'ford' : 'river';
    const at = `${q.river ? `${q.river} ` : ''}${br ? bridgeDef(br.kind as 'bae').name : q.kind === 'ford' ? '여울' : q.kind === 'ferry' ? '나루' : '강가'}`;
    return { side, mul: W.guard[kind], how: `${jo(at, '을')} 사이에 두고 맞붙었다. ${jo(c.factions[foe.owner]?.name ?? '지키는 쪽', '이')} 건널목을 막아섰다` };
  }
  return null;
}

/** 하루: 군대가 놓은 임시 다리가 삭고, 큰물이 들면 떠내려간다 (실제 지도에 서 있는 것은 그쪽이 셈한다) */
export function tempDay(c: CampaignState, flood: boolean) {
  if (!c.cross?.length) return;
  c.cross = c.cross.filter((q) => !q.temp || (q.sid != null && q.region === c.active) || (!flood && c.last - q.made < W.last));
}

/** 건너는 모습 글 (부대 패널 · 알림) */
export function overText(o: Over, q: MarchCross, kind?: CrossSim['kind']): string {
  const at = q.river || '냇물';
  if (o.how === 'bridge') return `${at}${kind && isBridgeId(kind) ? ` ${bridgeDef(kind).name}` : ' 다리'}로 건너는 중`;
  if (o.how === 'ford') return `${at} 여울을 걸어서 건너는 중`;
  if (o.how === 'ferry') return `${q.name || at}에서 나룻배로 건너는 중`;
  if (o.how === 'temp') return `${at}에 임시 다리를 놓는 중`;
  if (o.how === 'raft') return `${at}에서 떼를 엮어 건너는 중`;
  return `${at} 여울이 큰물에 막혀 기다리는 중`;
}
/** 길에서 건널 곳 (개울과 좁은 여울은 수만) */
export function crossList(p: March): string {
  const big = p.cross.filter((q) => q.kind !== 'ford' || q.river), n = p.cross.length - big.length;
  return [...big.map((q) => (q.kind === 'ferry' ? q.name : `${q.river || '큰 강'}${q.kind === 'ford' ? ' 여울' : ''}`)), ...(n ? [`작은 여울 ${n}곳`] : [])].join(' · ');
}
