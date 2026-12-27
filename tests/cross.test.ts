import { beforeEach, describe, expect, it } from 'vitest';
import { createCampaign } from '../src/campaign/sim';
import { declareWar } from '../src/campaign/diplomacy';
import { armyAt, setCoarseWorld, MARCH_ID, type March, type MarchCross } from '../src/campaign/geo';
import { addCross, crossDay, holdAt, leaveTemp, tempWood, tripDays, walk, wayOver, woodFor, type WalkEvents } from '../src/campaign/cross';
import type { Army, CampaignState } from '../src/campaign/types';
import { BRIDGE_WAR } from '../src/data/bridgeWar';
import { MARCH } from '../src/data/campaign';
import { DEFAULT_SETTINGS } from '../src/data/ai/difficulty';
import type { Terrain } from '../src/world/Terrain';

// 동쪽으로 곧게 뻗은 길 1000m: 200m에 여울, 500m에 큰 강(40m), 800m에 나루(30m). 서쪽 절반은 경기(4), 동쪽은 영남(8)
const D = MARCH.cross, pts: number[][] = [], cross: MarchCross[] = [];
const river = (x: number, w: number, kind: MarchCross['kind'], name: string, reg: number) => {
  pts.push([x - w / 2 - 2], [x + w / 2 + 2]);
  cross.push({ i: pts.length - 1, base: D[kind], kind, river: name, name, x, z: 0, w, dx: 1, dz: 0, reg });
};
pts.push([0]); river(200, 8, 'ford', '안성천', 4); river(500, 40, 'wide', '한강', 4); river(800, 30, 'ferry', '낙동강', 8); pts.push([1000]);
const path = (back: boolean): March => {
  const P = back ? [...pts].reverse().map(([x]) => x) : pts.map(([x]) => x), n = P.length, X = back ? cross.map((q) => ({ ...q, i: n - q.i, dx: -1 })).reverse() : cross;
  const a = () => new Float32Array(n), p: March = { x: Float32Array.from(P), z: a(), m: a(), day: a(), win: a(), reg: new Uint8Array(n).map((_, i) => (P[i] < 600 ? 4 : 8)), sea: false, via: [], days: 0, length: 1000, cross: X };
  for (let i = 1; i < n; i++) { const L = Math.abs(P[i] - P[i - 1]), q = X.find((c) => c.i === i); p.m[i] = p.m[i - 1] + L; p.day[i] = p.day[i - 1] + (q ? q.base : L / MARCH.perDay); p.win[i] = p.day[i]; }
  p.days = p.day[n - 1]; return p;
};
const there = path(false), home = path(true);
setCoarseWorld({
  coarse: () => ({ size: 400, heightAt: () => 2, slopeAt: () => 0, isWater: () => false }) as unknown as Terrain,
  hall: () => [0, 0], cell: 40, hallAt: (id) => [id === 'yeongnam' ? 1000 : 0, 0], march: (_x, _z, to) => (to === 'yeongnam' ? there : home), neighbors: () => [], slope: () => 0, owns: () => true, inside: () => false,
  regionId: (n) => ({ 4: 'gyeonggi', 8: 'yeongnam' })[n] ?? null,
});
const ev = new Proxy({}, { get: () => () => {} }) as never, quiet: WalkEvents = { start: () => {}, done: () => {} };
let c: CampaignState;
const army = (owner: string, to: string, more: Partial<Army> = {}): Army => ({ id: c.nextArmyId++, owner, units: { podol: 20 }, hp: 1, morale: 1, food: 100, at: owner, goal: 'attack', route: MARCH_ID, from: owner, to, t: 0, pos: [0, 0], ...more });
/** 다 갈 때까지 걸린 날 */
const go = (a: Army, p: March, step: number, flood: (t: number) => number = () => 0, evs: WalkEvents = quiet) => { let t = 0; for (; a.t! < 1 - 1e-6 && t < 60; t += step) walk(c, a, p, step, flood(t), evs); return t; };
beforeEach(() => { c = createCampaign(4242, 'gyeonggi', 4242, { ...DEFAULT_SETTINGS, aiCount: 8, world: 'large' }, 0); });

describe('팔도 행군의 강 건너기', () => {
  it('보통 때는 길을 잡을 때 본 날과 같고, 셈하는 사이에 상관없다', () => {
    expect(go(army('gyeonggi', 'yeongnam'), there, 1 / 24)).toBeCloseTo(there.days, 1);
    expect(go(army('gyeonggi', 'yeongnam'), there, 1 / 200)).toBeCloseTo(there.days, 1);
    expect(tripDays(c, { owner: 'gyeonggi', goal: 'attack' }, there, 0)).toBeCloseTo(there.days, 5);
  });
  it('큰물이면 여울 앞에서 물이 빠질 때까지 멈춘다', () => {
    const a = army('gyeonggi', 'yeongnam'), said: string[] = [];
    const t = go(a, there, 1 / 24, (t) => (t < 4 ? 4 : 0), { start: (_q, o) => { said.push(o.how); }, done: () => {} });
    expect(said[0]).toBe('wait'); expect(said).toContain('ford');
    expect(t).toBeGreaterThan(there.days + 4 - 0.4); expect(t).toBeLessThan(there.days + 4);
    const w = army('gyeonggi', 'yeongnam'); for (let k = 0; k < 48; k++) walk(c, w, there, 1 / 24, 9, quiet);
    expect(armyAt(w).x).toBeLessThan(200); expect(armyAt(w, 0.05).x).toBeCloseTo(armyAt(w).x, 5);
  });
  it('통나무를 지고 가면 임시 다리를 놓아 빨리 건너고, 놓은 다리는 뒤따르는 부대도 쓴다', () => {
    const q = there.cross[1], need = woodFor(c, 'gyeonggi', there);
    expect(need).toBe(tempWood(q));
    const a = army('gyeonggi', 'yeongnam', { wood: need + 3 });
    expect(wayOver(c, a, q, 0).how).toBe('raft');                       // 아직 익히지 못함
    c.factions.gyeonggi.tech.push(BRIDGE_WAR.temp.tech);
    const t = go(a, there, 1 / 48, () => 0, { start: () => {}, done: (q2, o) => { if (o.how === 'temp') leaveTemp(c, a, q2); } });
    expect(t).toBeCloseTo(there.days - D.wide + BRIDGE_WAR.march.days.temp, 1);
    expect(a.wood).toBeCloseTo(3); expect(c.cross).toHaveLength(1); expect(c.cross![0].kind).toBe('bae');
    const b = army('gyeonggi', 'yeongnam'); expect(wayOver(c, b, q, 0)).toMatchObject({ how: 'bridge', days: BRIDGE_WAR.march.days.bridge });
    crossDay(c, false); expect(c.cross).toHaveLength(1); crossDay(c, true); expect(c.cross).toHaveLength(0);
  });
  it('전쟁 중인 땅의 나루에서는 배를 쓸 수 없고, 끊긴 다리는 건널 수 없다', () => {
    const q = there.cross[2], a = army('gyeonggi', 'yeongnam');
    expect(wayOver(c, a, q, 0).how).toBe('ferry');
    declareWar(c, 'gyeonggi', 'yeongnam', null, ev);
    expect(wayOver(c, a, q, 0).how).toBe('raft'); expect(wayOver(c, army('yeongnam', 'gyeonggi'), q, 0).how).toBe('ferry');
    const b = addCross(c, { kind: 'dolneol', region: 'yeongnam', owner: 'yeongnam', x: 790, z: 20, dx: 1, dz: 0, w: 30, depth: 1, river: '낙동강', made: 0, hp: 1 });
    expect(wayOver(c, a, q, 5)).toMatchObject({ how: 'bridge', id: b.id });
    b.down = { why: 'cut', at: 0 }; expect(wayOver(c, a, q, 0).how).toBe('raft');
  });
  it('좁은 다리는 더디고 보급 수레는 섶다리를 건너지 못한다', () => {
    const q = there.cross[0];
    addCross(c, { kind: 'seop', region: 'gyeonggi', owner: 'gyeonggi', x: 210, z: 0, dx: 1, dz: 0, w: 8, depth: 0.5, river: '안성천', made: 0, hp: 1 });
    expect(wayOver(c, army('gyeonggi', 'yeongnam'), q, 0).days).toBe(BRIDGE_WAR.march.days.narrow);
    expect(wayOver(c, army('gyeonggi', 'yeongnam', { goal: 'supply' }), q, 0).how).toBe('ford');
  });
});

describe('건널목 싸움', () => {
  const near = (p: March, i: number) => (p.day[p.cross[i].i] - p.cross[i].base) / p.days;
  it('강을 건너려는 쪽이 치고 건너편에 선 쪽이 유리하다', () => {
    const a = army('gyeonggi', 'yeongnam', { t: near(there, 2) - 0.01 }), b = army('yeongnam', 'gyeonggi', { route: undefined, to: undefined, t: undefined, goal: 'hold', pos: [830, 0], at: 'yeongnam' });
    expect(holdAt(c, a, b)).toMatchObject({ side: 'b', mul: BRIDGE_WAR.march.guard.river });
    expect(holdAt(c, b, a)).toMatchObject({ side: 'a' });
  });
  it('둘 다 건너기 전이면 제 땅의 군사가 막아서고, 강이 멀면 아무도 유리하지 않다', () => {
    const a = army('gyeonggi', 'yeongnam', { t: near(there, 0) - 0.01 }), b = army('yeongnam', 'gyeonggi', { t: near(home, 2) - 0.01, pos: [1000, 0] });
    expect(holdAt(c, a, b)).toMatchObject({ side: 'a', mul: BRIDGE_WAR.march.guard.ford });
    const far = army('gyeonggi', 'yeongnam', { t: there.day[there.cross[2].i] / there.days + 0.02 });
    expect(holdAt(c, far, army('yeongnam', 'gyeonggi', { t: 0.001, pos: [1000, 0] }))).toBeNull();
  });
});
