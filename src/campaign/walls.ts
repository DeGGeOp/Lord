import type { FactionSim, RegionSim, Res, WallSim, WallWork } from './types';
import type { ResourceId } from '../data/resources';
import type { FortId } from '../data/walls';
import type { EngineId } from '../data/siege';
import { FORTS, FORT_PARTS, fortDef } from '../data/walls';
import { ENGINES, SIEGE } from '../data/siege';
import { SIEGE_WAR as W } from '../data/siegeWar';
import { STRATEGIES } from '../data/ai/strategies';
import { ABSTRACT } from '../data/ai/abstract';
import { LANDS } from '../data/land';

/**
 * 비활성 지역의 성벽 (간추린 셈). 활성 지역의 성벽(systems/FortSystem)을 종류·둘레·내구도·성문·옹성·치·해자로 줄인 것.
 * 자재와 노동은 data/walls의 1m당 값을 그대로 쓴다 — AI도 같은 값을 치르고 같은 빠르기로 쌓는다.
 */
const ORDER: FortId[] = ['mokchaek', 'mokchaekEarth', 'toseong', 'seokseong'];
export const wallRank = (t: FortId) => ORDER.indexOf(t);
/** 성벽 하나가 쓸모 있는가 (다 이어져 문이 닫힌다) */
export const walled = (rs: RegionSim): WallSim | undefined => (rs.wall && rs.wall.len > 0 ? rs.wall : undefined);

/** 이 공사에 드는 자재 · 노동 (사람 초) */
export function workCost(w: WallSim, k: WallWork): { mat: Res; labor: number } {
  const mat: Res = {};
  // 문루 기와는 간추린 셈에 가마가 없으므로 흙과 땔나무로 바꿔 셈한다 (현장에서 구움)
  const put = (m: Partial<Record<ResourceId, number>>, n: number) => {
    for (const [r, v] of Object.entries(m)) for (const [q, k] of r === 'tile' ? Object.entries(W.build.tile) : [[r, 1] as const]) mat[q as ResourceId] = (mat[q as ResourceId] ?? 0) + (v ?? 0) * n * (k ?? 0);
  };
  const P = FORT_PARTS;
  if (k.kind === 'wall') {
    const d = fortDef(k.type!);
    put(d.mat, w.span); put(d.gate.mat, w.gates);
    return { mat, labor: d.labor * w.span + d.gate.labor * w.gates };
  }
  if (k.kind === 'moat') { put({ wood: P.moat.stakeWood }, w.span); return { mat, labor: (P.moat.laborPerM + P.moat.stakesLabor) * w.span }; }
  if (k.kind === 'ong') { put(P.ongseong.mat, w.gates); return { mat, labor: P.ongseong.labor * w.gates }; }
  const n = chiCount(w); put(P.chi.mat, n);
  return { mat, labor: P.chi.labor * n };
}
const chiCount = (w: WallSim) => Math.max(2, Math.round(w.span / FORT_PARTS.chi.spacing));

/** 성벽 우선순위 (전략 × 해안) */
export function wallPrio(f: FactionSim, rs: RegionSim) {
  const st = STRATEGIES[f.strategy] ?? STRATEGIES.gyeonggi, land = LANDS[rs.id];
  return st.wall * (land && (land.sea || land.island) ? W.build.coast : 1);
}
/** 배운 기술로 지을 수 있는 가장 좋은 종류 */
export function bestWall(f: FactionSim, rs: RegionSim): FortId {
  const prio = wallPrio(f, rs);
  let t: FortId = 'mokchaek';
  for (const k of ORDER) { const need = FORTS[k].tech; if (!need || f.tech.includes(need)) t = k; }
  // 우선순위가 낮은 고을은 석축까지 가지 않고 토성에 머문다 (사람이 넉넉해지면 쌓는다)
  if (t === 'seokseong' && rs.pop * prio < W.build.pop * 3) t = 'toseong';
  return t === 'mokchaekEarth' && rs.wall?.type === 'mokchaek' ? 'mokchaekEarth' : t;
}
/** 다음에 할 공사 (없으면 null) */
function nextWork(f: FactionSim, rs: RegionSim): WallWork | null {
  const w = rs.wall!, best = bestWall(f, rs), has = (t: string) => f.tech.includes(t);
  if (!w.len || wallRank(best) > wallRank(w.type)) return { kind: 'wall', type: best, p: 0 };
  if (wallRank(w.type) < wallRank('toseong')) return null;
  if (has('moat') && !w.moat) return { kind: 'moat', p: 0 };
  if (w.type === 'seokseong' && has('ongseong') && !w.ong) return { kind: 'ong', p: 0 };
  if (w.type === 'seokseong' && has('ongseong') && !w.chi) return { kind: 'chi', p: 0 };
  return null;
}

/** AI 하루 성벽 공사: 필요하면 터를 잡고, 자재가 되는 만큼 나아간다. 돌려주는 값 = 오늘 끝낸 공사 */
export function wallDay(f: FactionSim, rs: RegionSim, atWar: boolean): WallWork | null {
  const B = W.build, prio = wallPrio(f, rs);
  if (!rs.wall) {
    if (rs.pop * prio * (atWar ? 1.4 : 1) < B.pop) return null;
    const r = Math.min(B.rMax, B.r0 + Math.sqrt(rs.pop) * B.perPop);
    rs.wall = { type: bestWall(f, rs), len: 0, span: Math.round(2 * Math.PI * r), hp: 1, gates: 3, chi: 0, ong: false, moat: false };
  }
  const w = rs.wall;
  if (w.len > 0 && w.hp < 1) w.hp = Math.min(1, w.hp + B.repair * (atWar ? B.warMul : 1));
  w.work ??= nextWork(f, rs) ?? undefined;
  if (!w.work) return null;
  const c = workCost(w, w.work);
  const crew = Math.max(1, (rs.pop * ABSTRACT.adultFrac - rs.garrison) * B.crew * Math.min(1.6, prio) * (atWar ? B.warMul : 1));
  let dp = Math.min(1 - w.work.p, crew * W.workSec / c.labor);
  for (const [r, v] of Object.entries(c.mat)) if ((v ?? 0) > 0) dp = Math.min(dp, Math.max(0, (rs.res[r as ResourceId] ?? 0) - (B.keep[r] ?? 0)) / v!);
  if (dp <= 1e-6) { w.work.wait = true; return null; }
  w.work.wait = undefined;
  for (const [r, v] of Object.entries(c.mat)) rs.res[r as ResourceId] = (rs.res[r as ResourceId] ?? 0) - (v ?? 0) * dp;
  w.work.p += dp;
  if (w.work.p < 1 - 1e-6) return null;
  const done = w.work;
  w.work = undefined;
  if (done.kind === 'wall') { w.type = done.type!; w.len = w.span; w.hp = 1; }
  else if (done.kind === 'moat') w.moat = true;
  else if (done.kind === 'ong') w.ong = true;
  else w.chi = chiCount(w);
  return done;
}
/** 지금 공사에 남은 자재 (없으면 빈 것) — 일꾼 나누기·짓기가 본다 */
export function wallMats(rs: RegionSim): Res {
  const w = rs.wall;
  if (!w?.work) return {};
  const m = workCost(w, w.work).mat, out: Res = {};
  for (const [r, v] of Object.entries(m)) out[r as ResourceId] = (v ?? 0) * (1 - w.work.p);
  return out;
}
export const WORK_NAME = (k: WallWork) => (k.kind === 'wall' ? fortDef(k.type!).name : { moat: '해자', ong: '옹성', chi: '치' }[k.kind]);
export function wallText(w: WallSim | undefined): string {
  if (!w) return '없음';
  const parts: string[] = [];
  if (w.len > 0) parts.push(`${fortDef(w.type).name} (둘레 ${Math.round(w.len)}m · 성문 ${w.gates}${w.ong ? ' · 옹성' : ''}${w.chi ? ` · 치 ${w.chi}` : ''}${w.moat ? ' · 해자' : ''}) 내구도 ${Math.round(w.hp * 100)}%`);
  if (w.work) parts.push(`${WORK_NAME(w.work)} 공사 ${Math.round(w.work.p * 100)}%${w.work.wait ? ' (자재 모자람)' : ''}`);
  return parts.join(' · ') || '없음';
}

// ── 자동 전투에서 성벽의 몫 ──
export interface Assail { engines: Partial<Record<EngineId, number>>; fill: number; men: number }
/** 지키는 쪽 힘에 곱하는 값 (1 = 성벽 없음) */
export function wallMul(w: WallSim | undefined, a?: Assail, guard = 0): number {
  if (!w || w.len <= 0) return 1;
  const hp = W.hpFloor + (1 - W.hpFloor) * w.hp;
  const dry = w.moat ? a?.fill ?? 0 : 1;
  const D = (W.wall[w.type] - 1) * hp + (w.ong ? W.ong : 0) + Math.min(W.chiMax, w.chi * W.chi) + (w.moat ? W.moat * (1 - dry) : 0);
  let left = 1 - W.fire[w.type];
  if (a) {
    let crew = 0;
    for (const [k, n] of Object.entries(a.engines)) if (ENGINES[k as EngineId].use !== 'fill') crew += ENGINES[k as EngineId].crew * (n ?? 0);
    const man = Math.min(1, a.men / Math.max(1, crew));
    for (const [k, n] of Object.entries(a.engines)) {
      const d = ENGINES[k as EngineId];
      let e = W.engine[k as EngineId][w.type] * man;
      if (d.use !== 'throw') e *= W.moatBlock + (1 - W.moatBlock) * dry;
      if (d.use === 'ram' && w.ong) e *= W.ongRam;
      if (d.use === 'ladder' && !d.wheels && guard > W.push.men) e *= Math.max(W.push.min, Math.pow(W.push.men / guard, W.push.pow));
      left *= Math.pow(1 - e, n ?? 0);
    }
  }
  return 1 + D * left;
}
/** 이 성벽에 맞는 무기 목록 (배운 것만 · 사람 수에 맞게) — data/siege plan */
export function enginePlan(w: WallSim, men: number, has: (tech: string) => boolean): EngineId[] {
  const can = (k: EngineId) => !ENGINES[k].soon && (!ENGINES[k].tech || has(ENGINES[k].tech!));
  const P = SIEGE.plan[w.type].engines, n = Math.max(1, Math.min(W.maxEngines, Math.floor(men / W.perMan)));
  const out: EngineId[] = [];
  if (w.moat && n >= 3 && can('bunoncha')) out.push('bunoncha');
  let crew = 0;
  for (const k0 of [...P, ...P]) {
    if (out.length >= n) break;
    const k: EngineId | null = can(k0) ? k0 : ENGINES[k0].use === 'ladder' ? 'bije' : null;
    if (!k || (crew > 0 && crew + ENGINES[k].crew > men)) continue;
    crew += ENGINES[k].crew;
    out.push(k);
  }
  return out.length ? out : ['bije'];
}
