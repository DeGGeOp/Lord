import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { GameState } from '../src/core/GameState';
import { BRIDGES, BRIDGE_RULES, bridgeDef, type BridgeId } from '../src/data/bridges';
import { BRIDGE_WEAR as W } from '../src/data/bridgeWear';
import { CALENDAR, seasonOf } from '../src/data/calendar';
import { finished, migrateBridges, ruinParts, bridgeParts, wearLevel, wornParts, type BridgeState } from '../src/entities/BridgeGeom';
import { BridgeSystem } from '../src/systems/BridgeSystem';
import { BridgeWear, floodHit } from '../src/systems/BridgeWear';
import type { Occupancy } from '../src/systems/Occupancy';
import type { RoadNetwork } from '../src/systems/RoadNetwork';
import type { Terrain } from '../src/world/Terrain';
import { floodSpan, type Waterways } from '../src/world/Waterways';

/** x=0을 따라 폭 9m 물길이 흐르는 땅에 다리를 z로 띄워 놓는다 */
function world(kinds: BridgeId[], seed = 7) {
  const wet = 9, half = 7, state = { bridges: [], nextBridgeId: 1, time: 0, seed, units: [] } as unknown as GameState, bus = new EventBus();
  const terrain = { groundAt: (x: number) => (Math.abs(x) < wet / 2 ? -0.7 : 0.5), waterY: () => 0, isWater: (x: number) => Math.abs(x) < wet / 2, setDecks(l: unknown[]) { decks = l.length; }, swell: 0, waterRise: () => 0 } as unknown as Terrain;
  let decks = 0;
  const roads = { bridgeEdge: () => true, removeBridge() {}, roads: { edges: [], nodes: [] } } as unknown as RoadNetwork;
  const sys = new BridgeSystem(state, terrain, roads, {} as Occupancy, bus), water = { flood: 0, floodFrom: 0 } as unknown as Waterways, wear = new BridgeWear(state, sys, water, bus);
  const spent: Record<string, number> = {}, back: Record<string, number> = {}, said: string[] = [];
  sys.crewCount = () => 6; sys.flooded = () => !!water.flood;
  sys.take = (m) => { for (const [r, v] of Object.entries(m)) spent[r] = (spent[r] ?? 0) + v; return true; };
  sys.refund = (m) => { for (const [r, v] of Object.entries(m)) back[r] = (back[r] ?? 0) + v; };
  bus.on('bridge:down', ({ id, why }) => said.push(`${id}:${why}`)); bus.on('bridge:season', ({ what }) => said.push(what));
  sys.load(kinds.map((kind, i) => ({ id: i + 1, kind, a: [-half, i * 20], b: [half, i * 20] }) as BridgeState), kinds.length + 1);
  /** 하루에 스무 번 */
  const run = (days: number, each?: (day: number) => void) => {
    for (let i = 0; i < days * 20; i++) { state.time += 0.05; const f = floodSpan(state.time, seed); water.flood = f?.[1] ?? 0; water.floodFrom = f?.[0] ?? 0; sys.update(36); wear.update(); each?.(state.time); }
  };
  return { state, sys, water, wear, run, spent, back, said, decks: () => decks, b: (id: number) => sys.get(id)! };
}

describe('다리의 세월과 철', () => {
  it('값: 철과 까닭마다 빠짐없고, 큰물 피해는 종류대로', () => {
    for (const d of BRIDGES) { const F = W.flood[d.flood]; expect(F.loss[0]).toBeLessThanOrEqual(F.loss[1]); expect(d.cut).toBeGreaterThan(0); }
    // 무너지는 선 < 수레가 못 건너는 선 < 낡아 보이는 선 < 저절로 고치기 시작하는 선
    expect(W.collapse).toBeLessThan(W.cart); expect(W.cart).toBeLessThan(W.worn); expect(W.worn).toBeLessThan(W.repair.at);
    let hit = 0; const n = 4000;
    for (let i = 0; i < n; i++) { const h = floodHit(3, i, 40.5, 'damage'); if (h.loss) { hit++; expect(h.loss).toBeGreaterThanOrEqual(W.flood.damage.loss[0]); expect(h.loss).toBeLessThanOrEqual(W.flood.damage.loss[1]); } }
    expect(hit / n).toBeCloseTo(W.flood.damage.chance, 1);
    expect(floodHit(3, 5, 40.5, 'damage')).toEqual(floodHit(3, 5, 40.5, 'damage'));
  });
  it('두 해: 섶다리는 여름마다 떠내려가고, 미리 걷으면 가을에 그 통나무로 다시 놓는다', () => {
    const w = world(['seop', 'seop', 'jing', 'dolneol']), wash: number[] = [];
    w.sys.setAuto(1, true);
    let stowed = 0, relaid = 0, woodAt = 0;
    w.run(CALENDAR.yearDays * 2, (t) => {
      const d = t % CALENDAR.yearDays, A = w.b(1), B = w.b(2);
      // 1번은 여름 첫날 걷어 두고, 둘 다 가을에 다시 놓는다
      if (seasonOf(t) === 1 && d < CALENDAR.seasonDays + 1 && w.sys.open(A)) { expect(w.sys.order(1, 'stow')).toBe(null); stowed++; }
      if (seasonOf(t) === 2) for (const b of [A, B]) if (b.down) { if (b === A) { expect(b.down.why).toBe('stow'); expect(b.kept?.wood).toBeGreaterThan(0); woodAt = w.spent.wood ?? 0; } expect(w.sys.order(b.id, 'relay')).toBe(null); if (b === A) relaid++; }
      if (B.down?.why === 'wash' && wash[wash.length - 1] !== B.down.at) wash.push(B.down.at);
    });
    expect(stowed).toBe(2); expect(relaid).toBe(2);
    expect(wash.length).toBe(2);
    for (const t of wash) { expect(seasonOf(t)).toBe(1); expect(floodSpan(t, w.state.seed)).not.toBe(null); }
    // 가을에 놓은 다리는 이듬해 봄에 서 있다
    expect(w.sys.done(w.b(1))).toBe(true); expect(w.sys.done(w.b(2))).toBe(true);
    expect(w.said.filter((s) => s === 'stow').length).toBe(2); expect(w.said.filter((s) => s === 'relay').length).toBe(2);
    expect(w.said.filter((s) => s === '1:stow').length).toBe(2); expect(w.said.filter((s) => s === '2:wash').length).toBe(2);
    // 징검다리와 돌 널다리는 그대로
    expect(w.sys.ratio(w.b(3))).toBe(1); expect(w.sys.ratio(w.b(4))).toBeGreaterThan(0.6); expect(woodAt).toBeGreaterThanOrEqual(0);
  });
  it('걷어 둔 통나무만큼 자재가 덜 들고, 다리머리는 다시 쌓지 않는다', () => {
    const w = world(['seop']), full = w.sys.costOf(bridgeDef('seop'), 14, w.sys.shape(1)!.piers.length);
    w.sys.order(1, 'stow'); w.run(3);
    const b = w.b(1); expect(b.down?.why).toBe('stow'); expect(b.kept).toEqual({ wood: Math.floor(full.wood! * W.keep.stow! + 1e-6) }); expect(w.decks()).toBe(0);
    const need = w.sys.relayMats(b); expect(need.wood ?? 0).toBeLessThan(full.wood! * 0.4);
    w.sys.order(1, 'relay'); expect(b.stage).toBe(1); w.run(12);
    expect(w.sys.done(b)).toBe(true); expect(w.spent.wood ?? 0).toBe(need.wood ?? 0); expect(w.spent.clay).toBe(need.clay); expect(w.decks()).toBe(1);
  });
  it('나무 다리는 썩어 가고, 저절로 고치기를 끄면 수레가 막혔다가 끝내 무너진다', () => {
    const w = world(['namu', 'namu']); w.sys.order(2, 'manual');
    let cartOff = 0, low = 1; w.run(CALENDAR.yearDays * 6, (t) => { const b = w.b(2); if (!cartOff && w.sys.done(b) && !w.sys.shape(2)!.cart) { cartOff = t; low = w.sys.ratio(b); } });
    expect(cartOff).toBeGreaterThan(0); expect(low).toBeLessThan(W.cart); expect(w.b(2).down).toBeTruthy(); expect(w.b(2).down!.at).toBeGreaterThan(cartOff);
    // 저절로 고치는 다리는 여섯 해 뒤에도 수레가 건넌다
    expect(w.sys.done(w.b(1))).toBe(true); expect(w.sys.shape(1)!.cart).toBe(true); expect(w.sys.ratio(w.b(1))).toBeGreaterThan(W.cart);
    // 자재는 잃은 만큼만 (한 해에 썩는 몫 + 큰물)
    const full = w.sys.costOf(bridgeDef('namu'), 14, w.sys.shape(1)!.piers.length); expect(w.spent.wood).toBeGreaterThan(0); expect(w.spent.wood).toBeLessThan(full.wood! * 6 * W.repair.cost);
  });
  it('돌다리와 홍예교는 큰물에 거의 다치지 않는다', () => {
    const w = world(['dolneol', 'hongye', 'dolneol', 'hongye']); w.run(CALENDAR.yearDays * 5);
    for (let i = 1; i <= 4; i++) { expect(w.sys.done(w.b(i))).toBe(true); expect(w.sys.ratio(w.b(i))).toBeGreaterThan(0.7); }
  });
  it('헐기: 나무는 빠르고 홍예교는 오래 걸린다. 그만두면 헌 만큼 고쳐야 한다', () => {
    const days = (k: BridgeId) => { const w = world([k]); w.sys.order(1, 'cut'); expect(w.sys.open(w.b(1))).toBe(false); expect(w.sys.shape(1)!.shut).toBe(true); let t = 0; while (!w.b(1).down && t < 400) { w.run(0.25); t += 0.25; } expect(w.b(1).down?.why).toBe('cut'); return t; };
    const namu = days('namu'), dol = days('dolneol'), hong = days('hongye');
    expect(namu).toBeLessThan(2); expect(dol).toBeGreaterThan(namu * 2); expect(hong).toBeGreaterThan(dol * 3);
    const w = world(['dolneol']); w.sys.order(1, 'cut'); w.run(1); expect(w.b(1).take!.work).toBeGreaterThan(0);
    expect(w.sys.order(1, 'stop')).toBe(null); expect(w.sys.open(w.b(1))).toBe(true); expect(w.sys.ratio(w.b(1))).toBeLessThan(1); expect(w.b(1).fix).toBe(true);
    // 없애기: 다 헐면 자리까지 사라지고 자재 절반을 되찾는다
    const v = world(['namu']); v.sys.order(1, 'clear'); expect(v.sys.list.length).toBe(1); v.run(3); expect(v.sys.list.length).toBe(0); expect(v.back.wood).toBe(Math.floor(v.sys.costOf(bridgeDef('namu'), 14, 2).wood! * BRIDGE_RULES.refund));
  });
  it('닫힌 다리 위나 사라진 다리 자리의 사람은 가까운 끝으로 나온다', () => {
    const w = world(['seop']); expect(w.sys.refuge(1, 0, false)).toBe(null);
    w.sys.order(1, 'stow'); expect(w.sys.refuge(1, 0, false)![0]).toBeGreaterThan(7); expect(w.sys.refuge(-1, 0, false)![0]).toBeLessThan(-7); expect(w.sys.refuge(9, 0, false)).toBe(null);
    w.sys.fell(1, 'wash'); expect(w.sys.refuge(-2, 1, false)![0]).toBeLessThan(-7); expect(w.sys.refuge(-6, 0, false)).toBe(null);
  });
  it('모습: 낡으면 부재가 빠지고, 무너진 자리에는 다리머리와 밑동만 남는다', () => {
    const w = world(['namu', 'seop', 'dolneol', 'bae']);
    for (const b of w.sys.list) {
      const S = w.sys.shape(b.id)!, all = finished(bridgeParts(S, b.id)).length;
      expect(wornParts(S, b.id, 0).length).toBe(all); expect(wornParts(S, b.id, 2).length).toBeLessThan(all); expect(wornParts(S, b.id, 2).length).toBeLessThanOrEqual(wornParts(S, b.id, 1).length);
      for (const why of ['wash', 'fall', 'burn', 'cut', 'stow'] as const) { const R = ruinParts(S, b.id, why, 12); expect(R.length, `${b.kind} ${why}`).toBeLessThan(all); expect(JSON.stringify(R)).not.toContain('null'); }
      expect(ruinParts(S, b.id, 'stow', 12).length).toBeGreaterThan(ruinParts(S, b.id, 'stow', 0).length);
    }
    expect([wearLevel(1), wearLevel(W.worn - 0.01), wearLevel(W.cart - 0.01)]).toEqual([0, 1, 2]);
  });
  it('저장: 새 칸은 그대로 돌아오고 깨진 값은 버린다', () => {
    const base = { id: 1, kind: 'seop', a: [0, 0], b: [10, 0] };
    const full = { ...base, hp: 40, fix: true, fixPaid: 0.3, noFix: true, flood: 40.2, kept: { wood: 5 } };
    expect(migrateBridges([full])[0]).toEqual(full);
    expect(migrateBridges([{ ...base, down: { why: 'stow', at: 33 }, kept: { wood: 6 } }])[0]).toEqual({ ...base, down: { why: 'stow', at: 33 }, kept: { wood: 6 } });
    expect(migrateBridges([{ ...base, take: { why: 'stow', work: 0.4 } }])[0]).toEqual({ ...base, take: { why: 'stow', work: 0.4 } });
    expect(migrateBridges([{ ...base, hp: 'x', down: { why: '?', at: 1 }, kept: { gold: 3, wood: -1 }, take: { why: 'x', work: 1 } }])[0]).toEqual(base);
    // 짓는 중인 다리에는 내구도가 없다
    expect(migrateBridges([{ ...base, stage: 1, work: 0.5, hp: 3 }])[0]).toEqual({ ...base, stage: 1, work: 0.5 });
  });
});
