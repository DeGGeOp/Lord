import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { GameState } from '../src/core/GameState';
import { Registry } from '../src/core/Registry';
import { setSimRng, simRandom, simRngState } from '../src/core/simRng';
import { CAMPAIGN } from '../src/data/campaign';
import { CLASS_RULES } from '../src/data/classes';
import { CLAY } from '../src/data/clayPit';
import { COMBAT } from '../src/data/combat';
import { FORAGE } from '../src/data/forage';
import { LABOR } from '../src/data/labor';
import { POPULATION } from '../src/data/population';
import { RESOURCES } from '../src/data/resources';
import type { Household } from '../src/entities/Household';
import type { UnitStateData } from '../src/entities/Unit';
import { ClassSystem } from '../src/systems/ClassSystem';
import { baseDamage, hitChance } from '../src/systems/combatMath';
import { ConstructionSystem } from '../src/systems/ConstructionSystem';
import { FactionController, keyMatch } from '../src/systems/FactionController';
import { LaborSystem } from '../src/systems/Labor';
import { Ledger } from '../src/systems/Ledger';
import { UpkeepSystem } from '../src/systems/UpkeepSystem';

let state: GameState, bus: EventBus, faction: FactionController;
beforeEach(() => { state = new GameState(1); bus = new EventBus(); faction = new FactionController(state, bus); });

describe('게임 난수', () => {
  it('같은 시드면 같은 줄이 나오고, 상태를 되돌리면 이어진다', () => {
    setSimRng(7); const a = [simRandom(), simRandom()], at = simRngState(), next = simRandom();
    setSimRng(7); expect([simRandom(), simRandom()]).toEqual(a);
    setSimRng(at); expect(simRandom()).toBe(next);
  });
});

describe('수정자', () => {
  it('더하기를 먼저, 곱하기를 나중에', () => {
    faction.extra = () => [{ key: 'a.b', op: 'mul', value: 2 }, { key: 'a.b', op: 'add', value: 3 }];
    expect(faction.apply('a.b', 1)).toBe(8);
    expect(faction.apply('a.c', 1)).toBe(1);
  });
  it("별표 마디는 아무 값과 맞고, 마디 수는 같아야 한다", () => {
    expect(keyMatch('labor.*.child.*', 'labor.heavy.child.m')).toBe(true);
    expect(keyMatch('labor.*.child.*', 'labor.heavy.adult.m')).toBe(false);
    expect(keyMatch('labor.*', 'labor.heavy.adult')).toBe(false);
  });
});

describe('건설 진행도', () => {
  const make = () => { const c = new ConstructionSystem(state, bus); return { c, b: c.create('choga_house', 0, 0, 0, 0, { seed: 1, variantId: Registry.building('choga_house').variants![0].id }) }; };
  it('자재 없이는 노동이 쌓이지 않고, 필요한 만큼만 받는다', () => {
    const { c, b } = make();
    while (!Object.keys(c.missing(b)).length) c.applyWork(b, 1e6, 1);
    expect(c.applyWork(b, 10, 1)).toBe(0);
    const [res, need] = Object.entries(c.missing(b))[0] as ['stone', number];
    expect(c.deliver(b, res, need + 50)).toBe(need);
    expect(c.deliver(b, res, 1)).toBe(0);
  });
  it('자재와 노동을 모두 주면 완공되고 진행도는 줄지 않는다', () => {
    const { c, b } = make(); let last = 0, n = 0;
    while (!c.isComplete(b) && n++ < 5000) {
      for (const [r, v] of Object.entries(c.missing(b)) as ['stone', number][]) c.deliver(b, r, v / 2);
      c.applyWork(b, 1, 0.1);
      const p = c.progress(b); expect(p).toBeGreaterThanOrEqual(last - 1e-9); last = p;
    }
    expect(b.status).toBe('complete'); expect(last).toBeCloseTo(1);
  });
});

describe('자원 장부', () => {
  it('생산과 소비가 총량과 맞으면 조용하고, 새면 잡아낸다', () => {
    const l = new Ledger(state), have: Record<string, number> = Object.fromEntries(RESOURCES.map((r) => [r.id, 10]));
    const total = (r: string) => have[r];
    l.rebase(total);
    have.wood += 5; l.produce('wood', 5, 1, '생산'); have.wood -= 2; l.consume('wood', 2, 1, '건설');
    expect(l.check(total)).toEqual([]);
    have.rice -= 1;
    expect(l.check(total)).toEqual(['rice']);
  });
});

describe('노동 자격', () => {
  const u = (sex: 'm' | 'f', age: number) => ({ id: 1, role: 'villager', home: 1, x: 0, z: 0, state: 'idle', timer: 0, sex, age }) as unknown as UnitStateData;
  it('자격표대로 판정한다', () => {
    const L = new LaborSystem(state, faction, new ConstructionSystem(state, bus));
    expect(L.can(u('m', 30), 'heavy')).toBe(true);
    expect(L.can(u('f', 30), 'heavy')).toBe(false);
    expect(L.can(u('m', 10), 'farming')).toBe(true);
    expect(L.can(u('f', 10), 'farming')).toBe(false);
    for (const k of Object.keys(LABOR.kinds) as (keyof typeof LABOR.kinds)[]) expect(L.can(u('m', 30), k)).toBe(true);
  });
  it('수정자로 자격을 열고 닫는다', () => {
    const L = new LaborSystem(state, faction, new ConstructionSystem(state, bus));
    faction.extra = () => [{ key: 'labor.heavy.adult.f', op: 'add', value: 1 }, { key: 'labor.*.child.*', op: 'mul', value: 0 }];
    expect(L.can(u('f', 30), 'heavy')).toBe(true);
    expect(L.can(u('m', 10), 'farming')).toBe(false);
  });
});

describe('신분 승급과 강등', () => {
  it('조건을 채운 채 며칠 지나면 오르고, 잃은 채 유예가 지나면 내려간다', () => {
    const h = { id: 1, plot: 1, surname: '김', members: [], couples: [] } as unknown as Household; state.households = [h];
    const c = new ClassSystem(state, faction, () => '김씨네'), R = CLASS_RULES.rise.sangmin!;
    let land = R.minLand; c.landOf = () => land; c.hasAddon = () => true;
    state.time = 10; c.checkAll(); expect(h.rise?.since).toBe(10);
    state.time = 10 + R.promoteDays - 0.5; c.checkAll(); expect(c.cls(h)).toBe('cheonmin');
    state.time = 10 + R.promoteDays; c.checkAll(); expect(c.cls(h)).toBe('sangmin');
    land = 0; state.time = 20; c.checkAll(); expect(c.cls(h)).toBe('sangmin');
    land = R.minLand; state.time = 21; c.checkAll(); expect(h.rise).toBeUndefined();
    land = 0; state.time = 22; c.checkAll(); state.time = 22 + R.graceDays; c.checkAll(); expect(c.cls(h)).toBe('cheonmin');
  });
});

describe('전투 피해', () => {
  it('공격이 높을수록 잘 맞고 한도 안에 든다', () => {
    expect(hitChance(10, 10)).toBeCloseTo(COMBAT.hit.base);
    expect(hitChance(20, 10)).toBeGreaterThan(hitChance(10, 10));
    expect(hitChance(1e4, 0)).toBe(COMBAT.hit.max); expect(hitChance(0, 1e4)).toBe(COMBAT.hit.min);
  });
  it('방어가 아무리 높아도 최소 피해는 준다', () => { expect(baseDamage(10, 1e4)).toBe(COMBAT.damage.min); expect(baseDamage(30, 0)).toBe(30); });
});

describe('살림 안전망', () => {
  const stockOf = (have: Record<string, number>) => {
    const put: Record<string, number> = {}, s = { uid: 9 };
    return { put, stock: { stores: () => [s], total: (r: string) => have[r] ?? 0, availableTotal: (r: string) => have[r] ?? 0, nearestSpace: () => s, deposit: (_: unknown, r: string, n: number) => { put[r] = (put[r] ?? 0) + n; return n; }, withdraw: (r: string, n: number) => { put[r] = (put[r] ?? 0) - n; return n; }, ledger: { produce() {} } } };
  };
  const run = (k: ReturnType<typeof stockOf>, days: number) => {
    const u = new UpkeepSystem(state, k.stock as never, faction); u.dailyNeed = () => 10; u.food = () => 0;
    for (let i = 0; i <= days * 20; i++) { state.time = i / 20; u.update(); }
    return k.put;
  };
  it('자재가 바닥나면 일 없는 어른이 줍고, 넉넉하면 줍지 않는다', () => {
    state.units = [{ id: 1, role: 'villager', home: 1, household: 1, sex: 'm', age: 30, x: 0, z: 0, state: 'idle', timer: 0 }] as unknown as UnitStateData[];
    const poor = run(stockOf({}), 1); expect(poor.wood).toBeGreaterThan(0); expect(poor.veg).toBeCloseTo(FORAGE.veg);
    expect(run(stockOf({ wood: 999, stone: 999, clay: 999, straw: 999 }), 1).wood).toBeUndefined();
  });
  it('기와는 흙과 나무를 써서 굽고, 넉넉하면 굽지 않는다', () => {
    const K = CLAY.kiln;
    state.buildings = [{ uid: 5, defId: 'clay_pit', status: 'complete', x: 0, z: 0 }] as never;
    state.units = [{ id: 1, role: 'gather', home: 5, x: 0, z: 0, state: 'idle', timer: 0 }] as unknown as UnitStateData[];
    const full = { wood: 999, stone: 999, clay: 999, straw: 999 };
    expect(run(stockOf(full), K.everyDays)).toMatchObject({ clay: -K.clay, wood: -K.wood, tile: K.tile });
    expect(run(stockOf({ ...full, tile: K.keep }), K.everyDays).tile).toBeUndefined();
  });
  it('나이는 달력 한 해에 한 살 먹는다', () => { expect(POPULATION.yearsPerDay * CAMPAIGN.year).toBeCloseTo(1); });
});
