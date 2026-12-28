import { describe, expect, it } from 'vitest';
import type { GameState } from '../src/core/GameState';
import { BRIDGES, bridgeDef, type BridgeId } from '../src/data/bridges';
import { CROSSINGS } from '../src/data/crossings';
import type { UnitStateData } from '../src/entities/Unit';
import type { BridgeSystem } from '../src/systems/BridgeSystem';
import { BridgeTraffic } from '../src/systems/BridgeTraffic';
import type { Pt } from '../src/systems/Pathfinder';

const L = CROSSINGS.lane;
/** x축을 따라 0~20m에 놓인 다리 */
function world(kind = 'namu') {
  const S = { a: [0, 0], b: [20, 0], len: 20, dir: [1, 0], hw: 1.5, cart: bridgeDef(kind as BridgeId).cart, on: (x: number, z: number) => x >= 0 && x <= 20 && Math.abs(z) <= 1.5 };
  const state: GameState = { units: [] as UnitStateData[], unit: (id: number): UnitStateData | undefined => state.units.find((u) => u.id === id) } as unknown as GameState;
  const sys = { list: [{ id: 1, kind }], shape: () => S, done: () => true } as unknown as BridgeSystem, t = new BridgeTraffic(state, sys);
  t.sync();
  const cart = (id: number, x: number) => { const u = { id, vehicle: 'ox_cart', x, z: 0 } as UnitStateData; state.units.push(u); return u; };
  /** 1.7m/초로 dt초 (멈추라면 그 자리로) */
  const paths = new Map<number, { p: Pt[]; i: number }>();
  const step = (u: UnitStateData, tx: number, dt = 0.1) => {
    let q = paths.get(u.id);
    if (!q) { const d = Math.sign(tx - u.x); paths.set(u.id, (q = { p: [[u.x, u.z], [d > 0 ? -1 : 21, 0], [tx, 0]], i: 1 })); }
    while (q.i < 2 && Math.abs(q.p[q.i][0] - u.x) < 0.2 && Math.abs(u.z) < 0.2) q.i++;
    const h = t.hold(u, q.p, q.i), [gx, gz] = h ?? q.p[q.i], d = Math.hypot(gx - u.x, gz - u.z), s = Math.min(d, 1.7 * dt);
    if (d > 1e-9) { u.x += ((gx - u.x) / d) * s; u.z += ((gz - u.z) / d) * s; }
    return !!h;
  };
  return { state, t, cart, step };
}

describe('한 줄 다리', () => {
  it('건너는 값은 다리 종류마다 있다', () => {
    for (const b of BRIDGES) { expect(CROSSINGS.bridge[b.id]).toBeGreaterThan(0); expect(b.speed).toBe(CROSSINGS.bridge[b.id]); }
    expect(L.ask).toBeGreaterThan(L.stop + L.turn);
    expect(CROSSINGS.wade.ford.speed).toBeLessThan(CROSSINGS.wade.stream.speed);
  });
  it('마주 오르지 않고, 서로 번갈아 모두 건넌다', () => {
    const w = world(), east = [0, 1, 2, 3, 4].map((k) => w.cart(k, -20 - k * 5)), west = [0, 1, 2, 3, 4].map((k) => w.cart(10 + k, 40 + k * 5));
    let line = 0; const order: string[] = [], seen = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      w.t.update(0.1);
      for (const u of east) w.step(u, 70); for (const u of west) w.step(u, -50);
      const on = w.state.units.filter((u) => u.x >= 0 && u.x <= 20);
      expect(new Set(on.map((u) => u.id < 10)).size).toBeLessThan(2);
      for (const u of on) if (!seen.has(u.id)) { seen.add(u.id); order.push(u.id < 10 ? 'E' : 'W'); }
      const q = w.t.waiting(1); line = Math.max(line, q[0] + q[1]);
    }
    expect(east.every((u) => u.x > 69) && west.every((u) => u.x < -49)).toBe(true);
    expect(line).toBeGreaterThan(2);
    // 한쪽이 끝없이 이어 건너지 않는다
    expect(order.join('')).not.toMatch(new RegExp(`E{${L.batch + 1},}W|W{${L.batch + 1},}E`));
  });
  it('기다리는 수레는 길 밖으로 비켜 선다', () => {
    const w = world(), a = w.cart(1, 10), b = w.cart(2, 45);
    w.t.update(0.1);
    for (let i = 0; i < 200; i++) { w.t.update(0.1); if (i % 2) a.x = 10; w.step(b, -30); }
    expect(b.x).toBeCloseTo(20 + L.stop, 0);
    expect(Math.abs(b.z)).toBeCloseTo(L.side, 1);
    expect(w.t.holds(2)).toBe(true);
  });
  it('혼자 오는 수레와 두 줄 다리는 서지 않는다', () => {
    const w = world(), a = w.cart(1, -40);
    let held = 0;
    for (let i = 0; i < 800; i++) { w.t.update(0.1); if (w.step(a, 60)) held++; }
    expect(held).toBe(0); expect(a.x).toBeGreaterThan(59);
    const v = world('hongye'), c = v.cart(1, 10), d = v.cart(2, 25);
    v.t.update(0.1);
    expect(v.step(d, -30)).toBe(false); expect(c.x).toBe(10);
  });
  it('줄에서 떠난 수레는 남의 차례를 막지 않는다', () => {
    const w = world(), a = w.cart(1, -6), b = w.cart(2, -9);
    w.t.update(0.1); w.step(a, 60);
    // a는 차례를 받고 사라진다
    w.state.units = w.state.units.filter((u) => u.id !== 1);
    for (let i = 0; i < 600; i++) { w.t.update(0.1); w.step(b, 60); }
    expect(b.x).toBeGreaterThan(59);
  });
});
