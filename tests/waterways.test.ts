import { describe, expect, it } from 'vitest';
import { CALENDAR, seasonOf } from '../src/data/calendar';
import { WATERWAYS } from '../src/data/waterways';
import { depthOf, floodAt, floodsOf, waterClass } from '../src/world/Waterways';

describe('물길', () => {
  it('폭으로 종류와 깊이를 정한다', () => {
    expect([3, 4, 5, 12, 13, 80].map((w) => waterClass(w).id)).toEqual(['stream', 'stream', 'small', 'small', 'big', 'big']);
    let was = 0;
    for (let w = 1; w <= 90; w++) { const d = depthOf(w); expect(d).toBeGreaterThanOrEqual(was); was = d; }
    expect(WATERWAYS.ford.depth).toBeLessThan(depthOf(4.1));
  });
  it('큰물은 해마다 여름에만, 겹치지 않고, 같은 시드면 같다', () => {
    const F = WATERWAYS.flood, s0 = F.season * CALENDAR.seasonDays, counts = new Set<number>();
    for (let seed = 1; seed < 40; seed++) for (let y = 0; y < 12; y++) {
      const L = floodsOf(y, seed);
      expect(L).toEqual(floodsOf(y, seed));
      counts.add(L.length);
      let end = s0 + F.from;
      for (const [a, b] of L) {
        expect(a).toBeGreaterThanOrEqual(end); expect(b - a).toBeGreaterThanOrEqual(F.days[0]); expect(b - a).toBeLessThanOrEqual(F.days[1]);
        expect(b).toBeLessThanOrEqual(s0 + F.to + 1e-6); end = b;
        const day = y * CALENDAR.yearDays;
        expect(floodAt(day + (a + b) / 2, seed)).toBeCloseTo(day + b);
        expect(seasonOf(day + a)).toBe(F.season);
      }
      expect(floodAt(y * CALENDAR.yearDays + 3, seed)).toBe(0);
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });
});
