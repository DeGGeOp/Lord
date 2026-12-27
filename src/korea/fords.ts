import { WATERWAYS } from '../data/waterways';
import { waterClass } from '../world/Waterways';
import type { Ford, KoreaTerrain } from './KoreaTerrain';

/**
 * 여울 고르기: 강마다 gap(m) 간격으로 한 곳. 곧게 흐르고, 둘레가 평평하고, 양쪽으로 걸어 나갈 수 있는 자리.
 * 지형 셈만 쓰므로 같은 지도면 늘 같은 자리다 (저장하지 않는다).
 */
export function findFords(t: KoreaTerrain): Ford[] {
  const F = WATERWAYS.ford, out: Ford[] = [];
  for (const r of t.p.rivers) {
    const P = r.pts, n = P.length / 4, at: number[] = [0];
    for (let k = 1; k < n; k++) at.push(at[k - 1] + Math.hypot(P[k * 4] - P[k * 4 - 4], P[k * 4 + 1] - P[k * 4 - 3]));
    const L = at[n - 1];
    if (L < F.minLen) continue;
    let k = 0;
    const pos = (s: number) => {
      s = Math.max(0, Math.min(L, s)); if (at[k] > s) k = 0;
      while (k + 2 < n && at[k + 1] < s) k++;
      const f = (s - at[k]) / Math.max(1e-6, at[k + 1] - at[k]), q = k * 4;
      return [0, 1, 2, 3].map((d) => P[q + d] + (P[q + 4 + d] - P[q + d]) * f);
    };
    let best: Ford | null = null, bs = -Infinity, bestAt = 0, from = 0, last = -Infinity;
    const close = () => { if (best) { out.push(best); last = bestAt; } best = null; bs = -Infinity; };
    for (let s = F.half * 2; s < L - F.half * 2; s += F.step) {
      const [x, z, w, y] = pos(s), kind = waterClass(w).id;
      if (kind === 'stream') continue;
      const gap = kind === 'big' ? F.gap.big : F.gap.small;
      if (s - from > gap) { close(); from = s; }
      if (w > F.maxW || y <= 0 || s - last < gap / 2) continue;
      const a = pos(s - 20), b = pos(s + 20), dl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / dl, dz = (b[1] - a[1]) / dl;
      const bend = 1 - dl / 40;
      const bank = Math.max(side(t, x, z, dx, dz, w, 1), side(t, x, z, dx, dz, w, -1));
      const score = -bend * 6 - bank * 2 - t.roughAt(x, z);
      if (bend > 0.12 || bank > F.bankSlope || score <= bs || !wet(t, x, z, dx, dz, w, y)) continue;
      bs = score; bestAt = s; best = { x, z, dx, dz, w, y, half: F.half, river: r.name };
    }
    close();
  }
  return out;
}

/** 물줄기가 끝에서 끝까지 이 강의 물인가 (마을 터에 덮였거나 다른 강과 합쳐지는 자리는 뺀다) */
function wet(t: KoreaTerrain, x: number, z: number, dx: number, dz: number, w: number, y: number): boolean {
  const F = WATERWAYS.ford;
  if (t.p.pads.some((q) => Math.hypot(x - q.x, z - q.z) < q.r * 2 + w / 2)) return false;
  for (const a of [-F.half, 0, F.half]) for (let c = -w / 2 + 1; c <= w / 2 - 0.5; c += 1.5) {
    const px = x + dx * a - dz * c, pz = z + dz * a + dx * c, r = t.river(px, pz);
    if (r.edge < -0.2 && (Math.abs(r.y - y) > 0.6 || r.y - t.heightAt(px, pz) < WATERWAYS.edgeDepth * 0.8)) return false;
  }
  return true;
}

/** 물가에서 뭍으로 bank(m)까지 걸어 나갈 때 가장 가파른 곳 (다른 물·바다·국경 너머면 Infinity) */
function side(t: KoreaTerrain, x: number, z: number, dx: number, dz: number, w: number, sgn: number): number {
  const F = WATERWAYS.ford; let worst = 0;
  for (const off of [-F.half + 1, 0, F.half - 1]) {
    let h0 = NaN;
    for (let d = w / 2 + 2; d <= w / 2 + F.bank; d += 3) {
      const px = x + dx * off - dz * d * sgn, pz = z + dz * off + dx * d * sgn;
      const reg = t.regionAt(px, pz);
      if (!reg || reg === 10 || t.river(px, pz).edge < 1 || t.coast(px, pz) < 10) return Infinity;
      const h = t.heightAt(px, pz);
      if (!Number.isNaN(h0)) worst = Math.max(worst, Math.abs(h - h0) / 3);
      h0 = h;
    }
  }
  return worst;
}
