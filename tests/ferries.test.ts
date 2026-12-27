import { CROSSINGS } from '../src/data/crossings';
import { describe, expect, it } from 'vitest';
import type { GameState } from '../src/core/GameState';
import { Registry } from '../src/core/Registry';
import { BOATS, FERRY, ferryTime } from '../src/data/ferries';
import { LABOR } from '../src/data/labor';
import { jobOf } from '../src/data/buildings/types';
import type { BuildingState } from '../src/entities/Building';
import type { UnitStateData } from '../src/entities/Unit';
import { dockParts, hullParts } from '../src/render/FerryRenderer';
import type { BridgeSystem } from '../src/systems/BridgeSystem';
import { FerrySystem } from '../src/systems/FerrySystem';
import type { Terrain } from '../src/world/Terrain';

/** 폭 40m 강이 x=0을 따라 흐르는 땅 (물가에서 완만하게 깊어진다) */
const W = 20, ground = (x: number) => (Math.abs(x) >= W ? 0.5 : -Math.min(2, (W - Math.abs(x)) * 0.35));
const terrain = { groundAt: ground, heightAt: ground, waterY: () => 0, isWater: (x: number) => Math.abs(x) < W, slopeAt: () => 0 } as unknown as Terrain;
const world = (defId = 'ferry') => {
  const b = { uid: 5, defId, status: 'complete', x: -28, z: 5, ferry: { a: [-W, 0], b: [W, 0], s: 0 } } as unknown as BuildingState;
  const state = { buildings: [b], units: [] as UnitStateData[], unit: (id: number) => state.units.find((u) => u.id === id), building: (id: number) => state.buildings.find((x) => x.uid === id) };
  const sys = new FerrySystem(state as unknown as GameState, terrain, { list: [] } as unknown as BridgeSystem), S = sys.shape(b)!;
  const add = (id: number, x: number, more: Partial<UnitStateData> = {}) => { const u = { id, role: 'test', home: -2, x, z: 0, state: 'idle', timer: 0, ...more } as UnitStateData; state.units.push(u); return u; };
  const sail = () => add(1, S.ends[0].at[0], { role: 'gather', home: 5 });
  const board = (u: UnitStateData, side = 0) => sys.board(u, S.ends[side].at, S.ends[1 - side].at, 99, 0);
  const run = (sec: number, hold: UnitStateData[] = []) => { let most = 0; for (let t = 0; t < sec; t += 0.1) { sys.update(0.1); for (const u of hold) sys.hold(u, 99, 0); most = Math.max(most, sys.status(b).aboard); } return most; };
  return { b, state, sys, S, add, sail, board, run };
};

describe('나루', () => {
  it('건물 정의와 배가 맞물리고 사공은 성인 남자다', () => {
    for (const id of ['ferry', 'ferry_large']) {
      const def = Registry.building(id), j = jobOf(def)!;
      expect(j.kind).toBe('row'); expect(j.max).toBe(2);
    }
    expect(LABOR.kinds.row.who).toEqual([{ age: 'adult', sex: 'm' }]);
    expect(BOATS.small.cart).toBe(false); expect(BOATS.large.cart).toBe(true);
    expect(BOATS.large.seats).toBeGreaterThan(BOATS.small.seats);
    expect(ferryTime('small', 40)).toBeGreaterThan(CROSSINGS.ferry.wait);
  });
  it('선착장은 뭍에서 시작해 물 위에서 끝나고 말뚝은 땅에 박힌다', () => {
    const { S } = world(), parts = dockParts(S, (s) => ground(S.a[0] + s));
    for (const e of S.ends) { expect(Math.abs(S.a[0] + e.root)).toBeGreaterThan(W); expect(Math.abs(S.a[0] + e.s1)).toBeLessThan(W); expect(-ground(S.a[0] + e.berth)).toBeGreaterThan(FERRY.dock.float); }
    for (const p of parts) if (p.t === 'log' && p.p[0] === p.q[0] && p.p[1] !== p.q[1]) expect(p.p[1]).toBeLessThan(ground(S.a[0] + p.p[0]));
    for (let i = 1; i < parts.length; i++) expect(parts[i].g).toBeGreaterThanOrEqual(parts[i - 1].g);
    for (const B of Object.values(BOATS)) for (const p of hullParts(B)) if (p.t !== 'rock') expect(Math.max(Math.abs(p.p[0]), Math.abs(p.q[0]))).toBeLessThanOrEqual(B.len / 2 + 0.01);
  });
  it('사공이 없으면 길에도 없고, 있으면 정원씩 나눠 건너간다', () => {
    const w = world();
    w.sys.update(0.1); expect(w.sys.links()).toHaveLength(0);
    w.sail(); w.sys.update(0.1); expect(w.sys.links()).toHaveLength(1);
    const us = Array.from({ length: 11 }, (_, i) => w.add(10 + i, w.S.ends[0].at[0]));
    for (const u of us) expect(w.board(u)).toBe(true);
    expect(w.run(400, us)).toBe(BOATS.small.seats);
    for (const u of us) expect(u.x).toBeGreaterThan(W);
    expect(w.sys.status(w.b).carried).toBe(11);
  });
  it('큰 배는 달구지를 한 번에 한 대만 싣는다', () => {
    const w = world('ferry_large'); w.sail(); w.sys.update(0.1);
    const us = [w.add(10, -22, { vehicle: 'ox_cart' }), w.add(11, -22, { vehicle: 'ox_cart' }), w.add(12, -22)];
    us.forEach((u) => w.board(u));
    expect(w.run(600, us)).toBe(1);
    for (const u of us) expect(u.x).toBeGreaterThan(W);
  });
  it('다른 일이 생긴 사람은 줄에서 빠지고, 사공이 떠나면 배에서 내려 준다', () => {
    const w = world(), c = w.sail(); w.sys.update(0.1);
    const u = w.add(10, w.S.ends[1].at[0]);
    w.board(u, 1); w.run(FERRY.forget + 1); expect(w.sys.status(w.b).queue[1]).toBe(0);
    c.role = 'idle' as UnitStateData['role']; c.home = -1; w.run(200);
    expect(w.sys.aboard(c.id)).toBe(false); expect(c.x).toBeLessThan(-W); expect(w.sys.links()).toHaveLength(0);
  });
  it('건너편에 있는 사공은 배를 당겨 타고, 불러오면 물 위에 남는 사람이 없다', () => {
    const w = world(), c = w.sail(); c.x = w.S.ends[1].at[0]; w.sys.update(0.1);
    w.board(c, 1); w.run(150); expect(w.sys.aboard(c.id)).toBe(true);
    const u = w.add(10, w.S.ends[0].at[0]); w.board(u); let k = 0;
    while (k++ < 2000 && !(Math.abs(u.x) < 5)) { w.sys.update(0.1); w.sys.hold(u, 99, 0); }
    expect(Math.abs(u.x)).toBeLessThan(5);
    w.sys.load();
    for (const p of w.state.units) expect(Math.abs(p.x)).toBeGreaterThan(W);
  });
});
