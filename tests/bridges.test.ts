import { describe, expect, it } from 'vitest';
import { BRIDGES, BRIDGE_RULES } from '../src/data/bridges';
import TECHS from '../src/data/research/tech';
import { bridgeParts, migrateBridges, pierSpots, shapeOf } from '../src/entities/BridgeGeom';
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
