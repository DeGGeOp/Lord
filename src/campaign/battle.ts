import { BATTLE } from '../data/campaign';
import { UNITS } from '../data/units';
import type { CampaignState } from './types';
import { applyMod } from './sim';
import { ABSTRACT } from '../data/ai/abstract';
import { mulberry32 } from '../core/rng';

export interface Side {
  faction: string | null;
  units: Record<string, number>;
  hp: number;
  morale: number;
  /** 배율 (지키는 쪽 · 관아 · 지휘관) */
  mul: number;
}

/** 한 사람 힘 × 수 (실제 병종 능력치 · 세력 수정자 · 배운 군사 기술) */
export function power(c: CampaignState | null, s: Side): number {
  let p = 0;
  for (const [u, n] of Object.entries(s.units)) {
    const d = UNITS[u] ?? UNITS.podol;
    const atk = applyMod(c, s.faction, `unit.${u}.attack`, applyMod(c, s.faction, 'unit.attack', d.attack));
    const def = applyMod(c, s.faction, `unit.${u}.defense`, applyMod(c, s.faction, 'unit.defense', d.defense));
    p += n * (atk * BATTLE.atkW + def * BATTLE.defW) * (d.hp / 100);
  }
  const f = s.faction && c ? c.factions[s.faction] : undefined;
  const mil = (f?.tech ?? []).filter((t) => ['militia_drill', 'bow_shop', 'gunpowder', 'musket', 'cannon', 'beacon'].includes(t)).length;
  return p * s.hp * (0.5 + 0.5 * s.morale) * s.mul * (1 + mil * ABSTRACT.techMil);
}
export const headcount = (u: Record<string, number>) => Object.values(u).reduce((a, n) => a + n, 0);

export interface BattleResult {
  winner: 'a' | 'b';
  aLeft: Record<string, number>;
  bLeft: Record<string, number>;
  aLoss: number;
  bLoss: number;
  aMorale: number;
  bMorale: number;
  rounds: number;
  aPower: number;
  bPower: number;
}

/** 자동 전투: rounds번 주고받는다. 힘 비율(steep제곱)만큼 잃고, 사기가 꺾이면 진다. 성벽 싸움은 다른 손실 값(data/siegeWar battle)을 쓴다 */
export function autoResolve(c: CampaignState | null, a: Side, b: Side, seed: number, o: { rate: number; steep: number; rounds: number } = { rate: BATTLE.lossRate, steep: 1, rounds: BATTLE.rounds }): BattleResult {
  const rnd = mulberry32(seed >>> 0);
  const A = { ...a, units: { ...a.units } }, B = { ...b, units: { ...b.units } };
  const a0 = headcount(A.units), b0 = headcount(B.units);
  const aP0 = power(c, A), bP0 = power(c, B);
  let r = 0;
  const lose = (s: typeof A, frac: number) => {
    for (const k of Object.keys(s.units)) s.units[k] = Math.max(0, s.units[k] * (1 - frac));
  };
  for (; r < o.rounds; r++) {
    const pa = power(c, A) * (1 + (rnd() * 2 - 1) * BATTLE.luck), pb = power(c, B) * (1 + (rnd() * 2 - 1) * BATTLE.luck);
    if (pa <= 0.01 || pb <= 0.01) break;
    const fa = Math.min(0.9, o.rate * (pb / pa) ** o.steep), fb = Math.min(0.9, o.rate * (pa / pb) ** o.steep);
    lose(A, fa); lose(B, fb);
    A.morale = Math.max(0, A.morale - fa * BATTLE.moralePerLoss);
    B.morale = Math.max(0, B.morale - fb * BATTLE.moralePerLoss);
    if (A.morale < BATTLE.routMorale || B.morale < BATTLE.routMorale) break;
  }
  const pa = power(c, A), pb = power(c, B);
  const winner: 'a' | 'b' = A.morale < BATTLE.routMorale && B.morale >= BATTLE.routMorale ? 'b'
    : B.morale < BATTLE.routMorale && A.morale >= BATTLE.routMorale ? 'a' : pa >= pb ? 'a' : 'b';
  // 진 쪽은 물러나며 더 잃는다
  lose(winner === 'a' ? B : A, BATTLE.routLoss);
  const round = (u: Record<string, number>) => { const o: Record<string, number> = {}; for (const [k, v] of Object.entries(u)) { const n = Math.floor(v + 0.5); if (n > 0) o[k] = n; } return o; };
  const aLeft = round(A.units), bLeft = round(B.units);
  return { winner, aLeft, bLeft, aLoss: a0 - headcount(aLeft), bLoss: b0 - headcount(bLeft), aMorale: A.morale, bMorale: B.morale, rounds: r, aPower: aP0, bPower: bP0 };
}
