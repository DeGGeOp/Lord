import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { GameState } from '../src/core/GameState';
import { BRIDGES, BRIDGE_RULES, bridgeDef, type BridgeId } from '../src/data/bridges';
import { BRIDGE_STAGES, BRIDGE_WORK } from '../src/data/bridgeStages';
import TECHS from '../src/data/research/tech';
import { bridgeParts, finished, migrateBridges, pierSpots, shapeOf } from '../src/entities/BridgeGeom';
import { BridgeSystem } from '../src/systems/BridgeSystem';
import type { Occupancy } from '../src/systems/Occupancy';
import type { RoadNetwork } from '../src/systems/RoadNetwork';
import type { Terrain } from '../src/world/Terrain';

/** 폭 w인 물길이 x=0을 따라 흐르는 땅 */
const river = (w: number, bank = 0.5, depth = 0.8) => {
  const bed = (x: number) => (Math.abs(x) < w / 2 ? -depth : bank);
  return { groundAt: bed, waterY: () => 0, isWater: (x: number) => Math.abs(x) < w / 2 } as unknown as Terrain;
};

describe('다리', () => {
  it('종류마다 값이 맞는다', () => {
    expect(new Set(BRIDGES.map((d) => d.id)).size).toBe(BRIDGES.length);
    for (const d of BRIDGES) {
      expect(d.span).toBeLessThanOrEqual(d.maxLen);
      if (d.tech) expect(TECHS.some((t) => t.id === d.tech), d.name).toBe(true);
      // 두 줄이면 수레 두 대가 지날 폭, 수레가 건너면 중로보다 넓은 길에 이어진다
      expect(d.twoLane).toBe(d.width >= 4);
      expect(d.cart).toBe(d.grade !== 'small');
      if (d.army) expect(d.cart).toBe(true);
    }
    expect(BRIDGES.filter((d) => !d.tech).length).toBeGreaterThan(2);
  });
  it('물속 기둥 사이가 한 칸을 넘지 않는다', () => {
    for (const d of BRIDGES) for (let w = 1; w <= d.maxLen; w += 0.7) {
      const p = [0, ...pierSpots(d.id, w), w];
      if (d.id === 'jing' || d.id === 'bae') continue;
      for (let i = 1; i < p.length; i++) expect(p[i] - p[i - 1], `${d.name} ${w}`).toBeLessThanOrEqual(d.span + 1e-6);
    }
  });
  it('양 끝은 땅에 붙고, 물 위에서는 물낯보다 높고, 걸을 만하게 기운다', () => {
    for (const d of BRIDGES) for (const w of [3, 6, 8, 20, 27, 40, 80]) for (const bank of [0.3, 0.6, 1.2]) {
      // 디딤돌은 땅을 따라 내려가므로 시험용 절벽 물가에서는 재지 않는다
      if (w > d.maxLen || (d.id === 'jing' && bank > 0.3)) continue;
      const h = w / 2 + d.head + 0.3, S = shapeOf(river(w, bank), d.id, [-h, 0], [h, 0]);
      expect(S.top(0)).toBeCloseTo(bank); expect(S.top(S.len)).toBeCloseTo(bank);
      for (let s = 0; s < S.len; s += 0.5) {
        const y = S.top(s);
        expect(Number.isFinite(y)).toBe(true);
        expect(Math.abs(S.top(Math.min(S.len, s + 0.5)) - y), `${d.name} 폭 ${w} 물가 ${bank} s=${s}`).toBeLessThan(0.45);
        if (s > S.s0 + 0.5 && s < S.s1 - 0.5) expect(y).toBeGreaterThan(S.water + 0.1);
      }
    }
  });
  it('부재가 빠짐없이 숫자이고 물속 기둥은 바닥까지 닿는다', () => {
    for (const d of BRIDGES) {
      const w = Math.min(d.maxLen, 7), h = w / 2 + d.head, S = shapeOf(river(w), d.id, [-h, 0], [h, 0]), L = bridgeParts(S, 3);
      expect(L.length).toBeGreaterThan(4);
      expect(JSON.stringify(L)).not.toContain('null');
      expect(JSON.stringify(bridgeParts(S, 3))).toBe(JSON.stringify(L));
    }
  });
  it('깨진 저장은 버리고 성한 다리만 남긴다', () => {
    const good = { id: 2, kind: 'namu' as const, a: [0, 0] as [number, number], b: [9, 0] as [number, number] };
    expect(migrateBridges(undefined)).toEqual([]);
    expect(migrateBridges([good, { ...good, kind: 'x' }, { ...good, a: [0, null] }, null])).toEqual([good]);
    expect(BRIDGE_RULES.refund).toBeLessThan(1);
  });
});

// ── 공정 (data/bridgeStages) ──
describe('다리 공정', () => {
  const kinds: [BridgeId, number, number, number, number, number][] = [
    ['jing', 6, 6, 0.35, 0.6, 4], ['seop', 9, 8, 0.8, 1, 1], ['namu', 12, 9, 1.4, 1, 2], ['dolssak', 10, 8, 0.8, 0.9, 1], ['dolneol', 14, 9, 1.4, 1.2, 2], ['hongye', 14, 11, 1.6, 1.4, 5], ['bae', 60, 40, 2.5, 1.2, 8],
  ];
  const make = (kind: BridgeId, half: number, wet: number, depth: number, bank: number) => {
    const terrain = Object.assign(river(wet, bank, depth), { setDecks() {} }), roads = { bridgeEdge: () => true, removeBridge() {}, roads: { edges: [], nodes: [] } } as unknown as RoadNetwork;
    const sys = new BridgeSystem({ bridges: [], nextBridgeId: 1 } as unknown as GameState, terrain, roads, {} as Occupancy, new EventBus());
    sys.crewCount = () => 5; sys.load([{ id: 1, kind, a: [-half, 0], b: [half, 0], stage: 0, work: 0 }], 2);
    return { sys, b: sys.list[0] };
  };
  it('몫의 합은 1이고 자재 몫도 1이다', () => {
    for (const L of Object.values(BRIDGE_STAGES)) {
      expect(L.reduce((n, q) => n + q.share, 0)).toBeCloseTo(1, 6);
      const m: Record<string, number> = {};
      for (const q of L) for (const [r, v] of Object.entries(q.mats ?? {})) m[r] = (m[r] ?? 0) + v;
      for (const v of Object.values(m)) expect(v).toBeCloseTo(1, 6);
    }
  });
  it('단계마다 부재가 있고, 단계별 자재를 더하면 다리 값과 같다', () => {
    for (const [kind, half, wet, depth, bank] of kinds) {
      const { sys, b } = make(kind, half, wet, depth, bank), P = sys.pieces(1)!, plan = sys.stages(b), S = sys.shape(1)!;
      plan.forEach((q, i) => { if (!q.skip) expect(P.list[i].length, `${kind} ${q.st.name}`).toBeGreaterThan(0); });
      for (const L of P.list) expect(Object.keys(L).length).toBe(L.length); // 빈 번호 없음
      const sum: Record<string, number> = {};
      for (const q of plan) for (const [r, v] of Object.entries(q.mats)) sum[r] = (sum[r] ?? 0) + v;
      expect(sum).toEqual(sys.costOf(bridgeDef(kind), S.len, S.arches || S.piers.length));
    }
  });
  it('홍예석은 양쪽 밑동에서 올라가고, 이맛돌이 마지막이며, 틀은 다 된 다리에 남지 않는다', () => {
    const { sys } = make('hongye', 12, 7, 1.6, 1.4), P = sys.pieces(1)!, id = (x: string) => BRIDGE_STAGES.hongye.findIndex((q) => q.id === x);
    const ring = P.list[id('ring')], key = P.list[id('key')], frame = P.list[id('frame')], strike = P.list[id('strike')];
    expect(key.length).toBe(1);
    for (let i = 1; i < ring.length; i++) expect(ring[i].y).toBeGreaterThanOrEqual(ring[i - 1].y - 0.05);
    expect(Math.min(...ring.slice(0, 4).map((q) => q.s))).toBeLessThan(key[0].s);
    expect(Math.max(...ring.slice(0, 4).map((q) => q.s))).toBeGreaterThan(key[0].s);
    for (const r of ring) expect(key[0].y).toBeGreaterThan(r.y);
    expect(strike.length).toBe(frame.length);
    expect(finished(P.parts).some((p) => p.g === id('frame'))).toBe(false);
  });
  it('큰물에는 물일만 멈추고, 겨울에는 느리고, 자재가 없으면 기다린다', () => {
    const { sys, b } = make('namu', 12, 9, 1.4, 1);
    let flood = true, winter = false, rich = false; const spent: Record<string, number> = {};
    sys.flooded = () => flood; sys.winter = () => winter;
    sys.take = (m) => { if (rich) for (const [r, v] of Object.entries(m)) spent[r] = (spent[r] ?? 0) + v; return rich; };
    sys.update(1); expect(sys.status(b).stop).toBe('mats'); expect(b.work).toBe(0);
    rich = true; for (let i = 0; i < 5; i++) sys.update(1);
    const w1 = b.work!; sys.update(1); const dry = b.work! - w1; expect(dry).toBeGreaterThan(0);
    winter = true; const w2 = b.work!; sys.update(1); expect((b.work! - w2) / dry).toBeCloseTo(BRIDGE_WORK.winter, 5); winter = false;
    for (let i = 0; i < 3000 && b.stage === 0; i++) sys.update(1);
    expect(b.stage).toBe(1); sys.update(50); expect(b.work).toBe(0); expect(sys.status(b).stop).toBe('flood');
    flood = false; let done = 0; sys.onDone = () => done++;
    for (let i = 0; i < 20000 && b.stage !== undefined; i++) sys.update(1);
    expect(done).toBe(1); expect(b).not.toHaveProperty('work');
    const S = sys.shape(1)!; expect(spent).toEqual(sys.costOf(bridgeDef('namu'), S.len, S.piers.length));
  });
  it('저장: 이전 다리는 다 된 다리로, 공사는 이어서 열린다', () => {
    const base = { id: 1, kind: 'namu', a: [0, 0], b: [10, 0] };
    expect(migrateBridges([base])[0]).toEqual(base);
    expect(migrateBridges([{ ...base, stage: 2, work: 0.4, paid: true }])[0]).toEqual({ ...base, stage: 2, work: 0.4, paid: true });
    expect(migrateBridges([{ ...base, stage: 99, work: 7 }])[0]).toEqual({ ...base, stage: 5, work: 1 });
  });
});
