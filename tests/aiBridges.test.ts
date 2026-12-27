import { beforeEach, describe, expect, it } from 'vitest';
import { bridgeDay, crossDown, crossWar, kindsAt, nextPlan, sidesOf, townGrade, wearDay, workRate } from '../src/campaign/bridges';
import { Campaign } from '../src/campaign/Campaign';
import { addCross, standing } from '../src/campaign/cross';
import { declareWar } from '../src/campaign/diplomacy';
import { MARCH_ID, setCoarseWorld, type BankSpot, type March, type MarchCross } from '../src/campaign/geo';
import { createCampaign } from '../src/campaign/sim';
import type { Army, CampaignState, CrossSim, FactionSim, RegionSim } from '../src/campaign/types';
import { AI_BRIDGE } from '../src/data/ai/bridges';
import { DEFAULT_SETTINGS } from '../src/data/ai/difficulty';
import { BRIDGE_WAR } from '../src/data/bridgeWar';
import { MARCH } from '../src/data/campaign';
import type { Terrain } from '../src/world/Terrain';

// 호남 관아 동쪽 60m에 폭 10m 냇물. 건너편은 숲이 짙다. 호서에서 오는 길도 그 냇물을 건넌다
const spot: BankSpot = { x: 60, z: 0, dx: 1, dz: 0, w: 10, depth: 1.1, river: '만경강', a: 0, b: 1, ford: false, far: 60 };
const mc: MarchCross = { i: 2, base: MARCH.cross.wide, kind: 'wide', river: '만경강', name: '만경강', x: 60, z: 0, w: 10, dx: -1, dz: 0, reg: 7 };
const XS = [1000, 66, 54, 0], n = XS.length, march: March = { x: Float32Array.from(XS), z: new Float32Array(n), m: new Float32Array(n), day: new Float32Array(n), win: new Float32Array(n), reg: new Uint8Array(n).fill(7), sea: false, via: [], days: 0, length: 1000, cross: [mc] };
for (let i = 1; i < n; i++) { march.m[i] = 1000 - XS[i]; march.win[i] = march.day[i] = march.day[i - 1] + (i === 2 ? mc.base : (XS[i - 1] - XS[i]) / MARCH.perDay); }
march.days = march.day[n - 1];
setCoarseWorld({
  coarse: () => ({ size: 400, heightAt: () => 2, slopeAt: () => 0, isWater: () => false }) as unknown as Terrain,
  hall: () => [0, 0], cell: 40, hallAt: (id) => [id === 'honam' ? 0 : 1000, 0], march: (_x, _z, to) => (to === 'honam' ? march : null), neighbors: () => [], slope: () => 0, owns: () => true, inside: () => false,
  regionId: (k) => (k === 7 ? 'honam' : null),
  shore: () => ({ at: (x) => (x < 55 ? 0 : x > 65 ? 1 : -1), list: [{ id: 0, flat: 400, wood: 0, hill: 0, near: 0 }, { id: 1, flat: 400, wood: 900, hill: 0, near: 70 }], spots: [spot] }),
});
let c: CampaignState, f: FactionSim, rs: RegionSim;
const said: string[] = [], say = (t: string) => { said.push(t); };
const only = () => c.cross![0];
const run = (days: number) => { for (let k = 0; k < days; k++) { c.last++; bridgeDay(c, f, rs, false, 0, say); } };
const rich = () => { rs.res = { ...rs.res, wood: 9999, stone: 9999, clay: 9999, straw: 9999, rice: 9999 }; };
const lay = (kind: CrossSim['kind'], more: Partial<CrossSim> = {}) => addCross(c, { kind, region: 'honam', owner: 'honam', x: 60, z: 0, dx: 1, dz: 0, w: 10, depth: 1.1, river: '만경강', made: c.last, hp: 1, sides: [0, 1], ...more });
beforeEach(() => {
  c = createCampaign(4242, 'gyeonggi', 4242, { ...DEFAULT_SETTINGS, aiCount: 8, world: 'large' }, 0);
  c.cross = []; f = c.factions.honam; rs = c.regions.honam; rs.pop = 60; rs.garrison = 0; said.length = 0; rich();
});

describe('AI의 다리: 살림', () => {
  it('건너편 숲이 아쉬움으로 쌓이면 다리를 정해 놓고, 놓이면 건너편이 열린다', () => {
    expect(nextPlan(c, f, rs)).toBeNull();
    for (let k = 0; k < 3; k++) sidesOf(c, rs)!.only!('lumber_camp');
    const p = nextPlan(c, f, rs)!;
    expect(p.why).toBe('숲'); expect(p.sides).toEqual([0, 1]);
    run(1); expect(only().p).toBeDefined(); expect(standing(only())).toBe(false); expect(sidesOf(c, rs)!.open(1)).toBe(false);
    run(40); expect(standing(only())).toBe(true); expect(sidesOf(c, rs)!.open(1)).toBe(true); expect(sidesOf(c, rs)!.only!('lumber_camp')).toBe(1);
    expect(said).toHaveLength(1);
  });
  it('길 등급과 물에 맞는 종류만 고른다', () => {
    expect(kindsAt([], { ...spot, w: 8, depth: 0.9 }, 'small')).toEqual(expect.arrayContaining(['seop', 'namu']));
    expect(kindsAt([], spot, 'medium')).not.toContain('seop');
    expect(kindsAt([], spot, 'large')).not.toContain('hongye');
    expect(kindsAt(['arch_bridge'], spot, 'large')).toContain('hongye');
    expect(kindsAt(['ferry'], spot, 'large')).not.toContain('bae'); // 좁은 물에는 배다리를 놓지 않는다
    expect(kindsAt([], { w: 40, depth: 2.6, ford: false }, 'small')).toEqual(expect.arrayContaining(['ferry']));
    expect(kindsAt([], { w: 40, depth: 2.6, ford: false }, 'small')).not.toContain('seop');
    expect([10, 100, 400].map(townGrade)).toEqual(['small', 'medium', 'large']);
  });
  it('섶다리는 여름 큰물 전에 걷어 두고 가을에 그 자재로 다시 놓는다', () => {
    lay('seop'); c.last = 0; let stowed = -1, back = -1;
    for (let d = 1; d <= 80; d++) { run(1); if (only().down?.why === 'stow' && stowed < 0) stowed = d; if (stowed > 0 && back < 0 && standing(only())) back = d; if (stowed === d) { expect(only().kept!.wood).toBeGreaterThan(0); rs.res.wood = AI_BRIDGE.keep.wood! + 20; } }
    expect(stowed).toBeGreaterThan(20); expect(stowed).toBeLessThan(31);
    expect(back).toBeGreaterThan(30 + 24);
  });
  it('큰물은 한 번에 한 차례만 할퀴고, 섶다리는 떠내려가고 나루는 멀쩡하다', () => {
    lay('seop'); lay('ferry'); lay('namu');
    for (let d = 0; d < 4; d++) wearDay(c, 40);
    const [a, b, w] = c.cross!, hp = w.hp;
    expect(a.down?.why).toBe('wash'); expect(standing(b)).toBe(true);
    wearDay(c, 40); expect(hp - w.hp).toBeLessThan(0.01);
  });
  it('도르래와 거중기는 돌다리 공사만 빠르게 한다', () => {
    expect(workRate(['pulley', 'crane'], 'hongye')).toBeCloseTo(1.25 * 1.3);
    expect(workRate(['pulley', 'crane'], 'namu')).toBe(1);
    const at = (tech: string[]) => { c.cross = []; f.tech = tech; lay('dolneol', { p: 0 }); run(1); return only().p!; };
    expect(at(['pulley']) / at([])).toBeCloseTo(1.25, 2);
  });
});

describe('AI의 다리: 전쟁', () => {
  const ev = new Proxy({}, { get: () => () => {} }) as never;
  const raid = (): Army => { const a: Army = { id: c.nextArmyId++, owner: 'hoseo', units: { podol: 30 }, hp: 1, morale: 1, food: 200, at: 'hoseo', goal: 'attack', route: MARCH_ID, from: 'hoseo', to: 'honam', t: 0, pos: [1000, 0] }; c.armies.push(a); return a; };
  it('방어 성향 세력은 쳐들어오는 길목의 나무 다리를 끊고, 돌다리는 두고, 평화에는 건드리지 않는다', () => {
    const cp = new Campaign(c); lay('namu'); const a = raid();
    crossWar(cp, 'honam'); expect(standing(only())).toBe(true); // 전쟁이 아님
    declareWar(c, 'hoseo', 'honam', '', ev); crossWar(cp, 'honam'); expect(only().down?.why).toBe('burn'); // 끊을 사람이 없어 태운다
    c.cross = []; lay('namu'); rs.garrison = 40; a.t = 0; c.armies = [a]; crossWar(cp, 'honam'); expect(['cut', 'burn']).toContain(only().down?.why);
    c.cross = []; lay('dolneol'); crossWar(cp, 'honam'); expect(standing(only())).toBe(true);
  });
  it('이길 만하면 건널목에 부대를 보내고, 적이 물러가면 돌아온다', () => {
    const cp = new Campaign(c); declareWar(c, 'hoseo', 'honam', '', ev); const a = raid(); rs.garrison = 40;
    crossWar(cp, 'honam'); const g = c.armies.find((x) => x.post)!;
    expect(g.post!.vs).toBe(a.id); expect(Math.hypot(g.post!.x - 60, g.post!.z)).toBeLessThan(5 + AI_BRIDGE.war.back + 0.1); expect(rs.garrison).toBeLessThan(40);
    crossWar(cp, 'honam'); expect(c.armies.filter((x) => x.post)).toHaveLength(1);
    c.armies = c.armies.filter((x) => x !== a); crossWar(cp, 'honam'); expect(g.post).toBeUndefined();
  });
  it('끊은 다리는 전쟁이 끝나고 여러 날 뒤에 다시 놓는다', () => {
    lay('namu'); crossDown(c, only(), 'cut'); c.last += AI_BRIDGE.again;
    bridgeDay(c, f, rs, true, 0, say); expect(only().down?.why).toBe('cut');
    run(1); expect(only().p).toBeDefined(); run(40); expect(standing(only())).toBe(true);
    expect(BRIDGE_WAR.temp.tech).toBe('ferry');
  });
});
