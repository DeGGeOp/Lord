import { centroid } from '../core/geom';
import { EARTH_RULES } from '../data/earthworks';
import type { EarthworkSystem, EarthSite } from './EarthworkSystem';
import { FortCrew, type CrewWant } from './FortCrew';
import type { FortSystem } from './FortSystem';

/**
 * 축대·땅 깎기·계단식 논밭 공사 인부 (그림만). 성벽 인부와 같은 동작·들것을 쓰고 자리만 다르다:
 * 깎기 = 터 안에서 삽질, 돌 켜 = 벽 앞에서 돌 놓기, 메우기 = 터 위에서 붓고 다지기.
 */
export class EarthCrew extends FortCrew {
  protected nextId = -950000;
  max = EARTH_RULES.crew;
  constructor(private earth: EarthworkSystem, fort: FortSystem) { super(fort); }

  protected collect(want: CrewWant) { for (const [i, s] of this.earth.sites.slice(0, 2).entries()) this.spot(s, i, want); }

  protected out(x: number, z: number): [number, number] {
    const w = this.earth.sites[0]?.work ?? this.earth.list[0];
    if (!w) return [x + 7, z + 7];
    const c = centroid(w.benches[0].poly), d = Math.hypot(x - c[0], z - c[1]) || 1;
    return [x + ((x - c[0]) / d) * 9, z + ((z - c[1]) / d) * 9];
  }

  private spot(s: EarthSite, i: number, out: CrewWant) {
    const w = s.work, n = EARTH_RULES.crew - 3;
    if (s.act === 'lay' && w.walls.length) {
      // 벽을 따라 앞에서부터 옮겨 가며
      const at = Math.floor(s.frac * 3 * w.walls.length);
      for (let k = 0; k < n; k++) {
        const q = w.walls[(at + k * 2) % w.walls.length], L = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) || 1;
        const nx = (q.b[1] - q.a[1]) / L, nz = -(q.b[0] - q.a[0]) / L, x = (q.a[0] + q.b[0]) / 2, z = (q.a[1] + q.b[1]) / 2;
        out.set(`${i}:s${k}`, { x: x + nx * 0.85, z: z + nz * 0.85, act: k % 3 === 2 ? 'tap' : 'set', fx: x, fz: z });
        if (k === 0) this.carry(i, { x, z, nx, nz }, 1.8, 11, 'stone', out);
      }
      return;
    }
    const b = w.benches[Math.min(w.benches.length - 1, Math.floor(s.frac * w.benches.length))], c = centroid(b.poly);
    const a0 = Math.floor(s.frac * 12) * 0.9;
    for (let k = 0; k < n; k++) {
      const v = b.poly[k % b.poly.length], u = b.poly[(k + 1) % b.poly.length], t = 0.25 + ((a0 + k * 0.37) % 1) * 0.5, m = 0.35 + ((a0 * 0.7 + k * 0.23) % 1) * 0.45;
      const ex = v[0] + (u[0] - v[0]) * t, ez = v[1] + (u[1] - v[1]) * t, x = c[0] + (ex - c[0]) * m, z = c[1] + (ez - c[1]) * m;
      out.set(`${i}:d${k}`, { x, z, act: s.act === 'ram' && k % 2 ? 'ram' : 'dig', fx: x + Math.cos(k * 2.1) * 0.7, fz: z + Math.sin(k * 2.1) * 0.7 });
    }
    const p0 = b.poly[0], p1 = b.poly[1], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
    let nx = (p1[1] - p0[1]) / L, nz = -(p1[0] - p0[0]) / L;
    const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
    if ((mx - c[0]) * nx + (mz - c[1]) * nz < 0) { nx = -nx; nz = -nz; }
    this.carry(i, { x: mx, z: mz, nx, nz }, 1.4, 10, 'earth', out);
  }
}
