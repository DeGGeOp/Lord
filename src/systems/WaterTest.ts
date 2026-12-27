import { WATER_CLASSES, WATERWAYS } from '../data/waterways';
import type { Ford, KoreaTerrain } from '../korea/KoreaTerrain';
import type { WorldTerrain } from '../world/WorldTerrain';
import type { Pathfinder, Pt } from './Pathfinder';

/** 여울 검사: 땅 모양 (지도 전체의 여울이 얕고, 양쪽 물가로 이어지고, 바로 위아래는 깊은가) */
export function fordShapes(t: KoreaTerrain) {
  const bad: string[] = []; let deepest = 0;
  for (const f of t.p.fords) {
    const at = (a: number, c: number) => [f.x + f.dx * a - f.dz * c, f.z + f.dz * a + f.dx * c] as const;
    let mid = 0, steep = 0, h0 = NaN;
    for (let c = -f.w / 2 - 8; c <= f.w / 2 + 8; c += 1) {
      const [x, z] = at(0, c), h = t.heightAt(x, z), r = t.river(x, z);
      if (r.edge < 0) mid = Math.max(mid, r.y - h);
      if (!Number.isNaN(h0)) steep = Math.max(steep, Math.abs(h - h0));
      h0 = h;
    }
    deepest = Math.max(deepest, mid);
    if (mid > WATERWAYS.ford.depth + 0.15 || mid < 0.2 || steep > 0.85) bad.push(`${f.river || '이름 없는 강'} (${Math.round(f.x)}, ${Math.round(f.z)}) 깊이 ${mid.toFixed(2)} 가파름 ${steep.toFixed(2)}`);
  }
  return { fords: t.p.fords.length, deepest: Math.round(deepest * 100) / 100, bad };
}

/** 여울 길찾기: 사람은 여울로 건너고, 수레와 큰물 때는 여울로 못 건너는가 (고을 안, 앞에서부터 max곳) */
export function fordPaths(g: WorldTerrain, pf: Pathfinder, half: number, max = 12) {
  const out = { tried: 0, foot: 0, cart: 0, flood: 0, after: 0, bad: [] as string[] };
  const near = g.korea.p.fords.map((f) => ({ ...f, x: f.x - g.ox, z: f.z - g.oz })).filter((f) => Math.abs(f.x) < half - 60 && Math.abs(f.z) < half - 60 && f.w > WATER_CLASSES[0].maxW).slice(0, max);
  const bank = (f: Ford, s: number): Pt => [f.x - f.dz * (f.w / 2 + 6) * s, f.z + f.dx * (f.w / 2 + 6) * s];
  // 길이 이 여울을 지나는가
  const over = (f: Ford, p: Pt[] | null) => !!p && p.some((b, i) => i > 0 && [0, 0.25, 0.5, 0.75, 1].some((k) => Math.hypot(p[i - 1][0] + (b[0] - p[i - 1][0]) * k - f.x, p[i - 1][1] + (b[1] - p[i - 1][1]) * k - f.z) < Math.max(f.half, f.w / 4) + 1));
  const go = (f: Ford, mode: 'foot' | 'cart') => { const a = bank(f, 1), b = bank(f, -1); return over(f, pf.find(a[0], a[1], b[0], b[1], mode, true)); };
  for (const f of near) {
    out.tried++;
    const foot = go(f, 'foot'), cart = go(f, 'cart');
    pf.setFlood(true); const wet = go(f, 'foot');
    pf.setFlood(false); const after = go(f, 'foot');
    out.foot += +foot; out.cart += +cart; out.flood += +wet; out.after += +after;
    if (!foot || cart || wet || !after) out.bad.push(`${f.river || '강'} (${Math.round(f.x)}, ${Math.round(f.z)}) 폭 ${f.w.toFixed(0)}: 걷기 ${foot} 수레 ${cart} 큰물 ${wet} 뒤 ${after}`);
  }
  return out;
}
