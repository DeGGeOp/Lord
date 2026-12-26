import { describe, expect, it } from 'vitest';
import { autoResolve } from '../src/campaign/battle';
import { declareWar, atWar, makePeace, rel, relationFactors } from '../src/campaign/diplomacy';
import { createCampaign, stepRegion } from '../src/campaign/sim';
import { setCoarseWorld } from '../src/campaign/geo';
import { DEFAULT_SETTINGS } from '../src/data/ai/difficulty';
import type { Terrain } from '../src/world/Terrain';
import { WORLD_SIZES, WORLD_TUNE, tune, type TuneKey } from '../src/data/worldSizes';

// 지도 없이: 어디나 평평하고 제 땅인 가짜 지도
setCoarseWorld({
  coarse: () => ({ size: 400, heightAt: () => 2, slopeAt: () => 0, isWater: () => false }) as unknown as Terrain,
  hall: () => [0, 0], cell: 8, hallAt: () => [0, 0], march: () => null, neighbors: () => [], slope: () => 0, owns: () => true, inside: () => false, regionId: () => null,
});
const make = () => createCampaign(4242, 'gyeonggi', 4242, { ...DEFAULT_SETTINGS, aiCount: 8, world: 'large' }, 0);
const ev = new Proxy({}, { get: () => () => {} }) as never;

describe('외교', () => {
  it('두 세력의 관계는 누가 물어도 같다', () => {
    const c = make();
    expect(rel(c, 'honam', 'gyeonggi')).toBe(rel(c, 'gyeonggi', 'honam'));
    expect(relationFactors(c, 'honam', 'gyeonggi').total).toBeCloseTo(relationFactors(c, 'gyeonggi', 'honam').total);
  });
  it('원한이 쌓이면 점수가 그만큼 내려간다', () => {
    const c = make(), a = relationFactors(c, 'honam', 'gyeonggi').total;
    rel(c, 'honam', 'gyeonggi').grudge = -15;
    expect(relationFactors(c, 'honam', 'gyeonggi').total).toBeLessThan(a);
  });
  it('선전포고와 화친', () => {
    const c = make();
    declareWar(c, 'honam', 'gyeonggi', null, ev); expect(atWar(c, 'gyeonggi', 'honam')).toBe(true);
    makePeace(c, 'honam', 'gyeonggi', ev); expect(atWar(c, 'gyeonggi', 'honam')).toBe(false);
  });
});

describe('자동 전투', () => {
  const side = (n: number) => ({ faction: null, units: { podol: n }, hp: 1, morale: 1, mul: 1 });
  it('같은 시드는 같은 결과, 많은 쪽이 대체로 이긴다', () => {
    expect(autoResolve(null, side(20), side(20), 5)).toEqual(autoResolve(null, side(20), side(20), 5));
    let win = 0; for (let i = 0; i < 100; i++) if (autoResolve(null, side(30), side(15), i * 7919).winner === 'a') win++;
    expect(win).toBeGreaterThan(80);
  });
  it('손실은 가진 병사를 넘지 않는다', () => { for (let i = 0; i < 50; i++) { const r = autoResolve(null, side(12), side(9), i); expect(r.aLoss).toBeLessThanOrEqual(12); expect(r.bLoss).toBeLessThanOrEqual(9); } });
});

describe('간추린 마을 셈', () => {
  it('자원과 사람이 음수나 숫자 아닌 값이 되지 않는다', () => {
    const c = make(), rs = c.regions.honam;
    for (let d = 1; d <= 240; d++) stepRegion(c, rs, 1, d, { grow: true });
    expect(rs.pop).toBeGreaterThan(0);
    for (const v of Object.values(rs.res)) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(-1e-6); }
  });
});

describe('지도 크기 보정', () => {
  it('1/50이 기준이고, 넓이는 제곱·길이는 그대로 따른다', () => {
    const at = (den: number) => WORLD_SIZES.find((s) => s.den === den)!;
    for (const k of Object.keys(WORLD_TUNE) as TuneKey[]) {
      expect(tune(at(50), k)).toBeCloseTo(1);
      const by = WORLD_TUNE[k].by, want = by === 'none' ? 1 : by === 'length' ? 0.5 : 0.25;
      expect(tune(at(100), k)).toBeCloseTo(want, 1);
    }
  });
});
