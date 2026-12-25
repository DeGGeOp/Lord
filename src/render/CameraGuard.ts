import { MAP } from '../data/map';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { getLayout, type Rect } from '../entities/BuildingLayout';

/** 카메라가 들어가면 안 되는 상자 (건물 하나의 몸체 칸) */
interface Block { x: number; z: number; c: number; s: number; y: number; h: number; rects: Rect[]; r: number }

/**
 * 카메라 충돌: 건물 안으로 들어가지 않게 한다.
 * - 보고 있는 자리가 건물 안이면 시선을 따라 뒤로 물러나 벽·지붕 밖에 선다.
 * - 다른 건물에 다가가면 (soft 거리부터) 지붕 위로 넘어간다.
 */
export class CameraGuard {
  constructor(private state: GameState, private ridge: (uid: number) => number | undefined) {}

  private near(x: number, z: number, r: number): Block[] {
    const G = MAP.camera.guard, out: Block[] = [];
    for (const b of this.state.buildings) {
      if (b.status !== 'complete' || Math.abs(b.x - x) > r + 20 || Math.abs(b.z - z) > r + 20) continue;
      const def = Registry.building(b.defId);
      const L = getLayout(def, b.variantId, b.seed ?? b.uid);
      const top = this.ridge(b.uid);
      if (!L.cells.length || top === undefined) continue;
      const m = G.margin;
      out.push({
        x: b.x, z: b.z, c: Math.cos(b.rot), s: Math.sin(b.rot), y: b.baseY, h: top + m, r: 0,
        rects: L.cells.map((c) => ({ x0: c.x0 - m, x1: c.x1 + m, z0: c.z0 - m, z1: c.z1 + m })),
      });
    }
    return out;
  }

  private toLocal(b: Block, x: number, z: number): [number, number] {
    const dx = x - b.x, dz = z - b.z;
    return [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
  }

  /** 목표점 t에서 방향 d로 dist만큼 떨어진 카메라 — 목표가 든 건물 밖으로 나가는 거리 */
  exit(t: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, dist: number): number {
    let far = dist;
    for (const b of this.near(t.x, t.z, 2)) {
      const [lx, lz] = this.toLocal(b, t.x, t.z);
      if (!b.rects.some((r) => lx > r.x0 && lx < r.x1 && lz > r.z0 && lz < r.z1)) continue;
      const dx = d.x * b.c - d.z * b.s, dz = d.x * b.s + d.z * b.c, ty = t.y - b.y;
      // 칸이 이어져 있으니 밖이 될 때까지 되풀이
      for (let i = 0; i <= b.rects.length; i++) {
        const px = lx + dx * far, pz = lz + dz * far, py = ty + d.y * far;
        const r = b.rects.find((q) => px > q.x0 + 1e-3 && px < q.x1 - 1e-3 && pz > q.z0 + 1e-3 && pz < q.z1 - 1e-3 && py < b.h - 1e-3);
        if (!r) break;
        const ex = dx > 0 ? (r.x1 - lx) / dx : dx < 0 ? (r.x0 - lx) / dx : Infinity;
        const ez = dz > 0 ? (r.z1 - lz) / dz : dz < 0 ? (r.z0 - lz) / dz : Infinity;
        const ey = d.y > 0 ? (b.h - ty) / d.y : Infinity;
        far = Math.max(far, Math.min(ex, ez, ey));
      }
    }
    return far;
  }

  /** (x, z)에서 카메라가 있어야 할 가장 낮은 높이 (건물이 없으면 -Infinity) */
  floor(x: number, z: number, t: { x: number; z: number }): number {
    const soft = MAP.camera.guard.soft;
    let y = -Infinity;
    for (const b of this.near(x, z, soft)) {
      const [lx, lz] = this.toLocal(b, x, z), [ax, az] = this.toLocal(b, t.x, t.z);
      const inside = b.rects.some((r) => ax > r.x0 && ax < r.x1 && az > r.z0 && az < r.z1);
      let d = Infinity;
      for (const r of b.rects) d = Math.min(d, Math.hypot(Math.max(r.x0 - lx, 0, lx - r.x1), Math.max(r.z0 - lz, 0, lz - r.z1)));
      if (d >= soft || (inside && (d > 1e-3 || !b.rects.some((r) => lx > r.x0 + 1e-3 && lx < r.x1 - 1e-3 && lz > r.z0 + 1e-3 && lz < r.z1 - 1e-3)))) continue;   // 목표가 든 건물은 exit가 맡는다
      y = Math.max(y, b.y + b.h * (1 - d / soft));
    }
    return y;
  }
}
