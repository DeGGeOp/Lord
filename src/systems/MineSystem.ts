import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { MINE } from '../data/mine';
import { MILITARY } from '../data/military';
import { yardHalf } from '../entities/YardGeom';
import { localToWorld } from '../entities/BuildingLayout';
import type { BuildingState } from '../entities/Building';
import { cutsLocal, mineDims } from '../entities/MineGeom';
import type { Terrain } from '../world/Terrain';
import type { ConstructionSystem } from './ConstructionSystem';

/**
 * 광산 지형 깎기: '산 깎기' 단계 진행에 맞춰 마당(+ 벽 뒤 한 칸·갱도 줄기) 정점을 몇 번(MINE.cutSteps)에 나눠
 * 터 높이(baseY)까지 내린다. 앞쪽 꺼진 곳은 maxFill까지 메운다. 깎인 정점은 흙빛(soil).
 * - 지형 정점의 파낸 깊이는 Terrain.dug에 (흙채취와 같은 배열 — 자리가 겹치지 않는다)
 * - 저장하지 않는다: 건물 단계로 늘 같게 다시 깎는다 (불러온 뒤 reset → 다음 update에서)
 * - 바뀐 범위만 terrain:changed (지형 청크·길찾기만 그 범위)
 */
export class MineSystem implements System {
  readonly name = 'mines';
  /** 건물 uid → 지금 깎아 놓은 정도 (0~1) */
  private applied = new Map<number, number>();

  constructor(private state: GameState, private bus: EventBus, private terrain: Terrain, private construction: ConstructionSystem) {}

  /** 지형을 다시 맞춰야 할 때 (terrain.clearDug 뒤) */
  reset() { this.applied.clear(); }

  /** 이 광산의 깎은 정도 (단계로 끊어서) */
  level(b: BuildingState): number {
    const def = Registry.building(b.defId);
    const ci = def.stages.findIndex((s) => s.id === 'mine_cut');
    if (b.status === 'complete' || b.stageIndex > ci) return 1;
    if (b.stageIndex < ci) return 0;
    const f = this.construction.stageFraction(b);
    return Math.floor(f * MINE.cutSteps + 1e-6) / MINE.cutSteps;
  }

  update() {
    const alive = new Set<number>();
    for (const b of this.state.buildings) {
      const st = Registry.building(b.defId).structure;
      if (st === 'yard') {
        alive.add(b.uid);
        const lv = this.yardLevel(b);
        if (this.applied.get(b.uid) !== lv) { this.applyYard(b, lv); this.applied.set(b.uid, lv); }
        continue;
      }
      if (st !== 'mine') continue;
      alive.add(b.uid);
      const lv = this.level(b);
      if (this.applied.get(b.uid) === lv) continue;
      this.apply(b, lv);
      this.applied.set(b.uid, lv);
    }
    // 철거된 광산: 깎인 땅은 그대로 둔다 (기록만 지운다)
    for (const uid of [...this.applied.keys()]) if (!alive.has(uid)) this.applied.delete(uid);
  }

  /** 깎는 정점들 (월드 정점 번호) */
  vertices(b: BuildingState): number[] {
    const t = this.terrain;
    const { hw, hd, backZ } = mineDims();
    const corners = [[-hw - 2, backZ], [hw + 2, backZ], [hw + 2, hd + 1], [-hw - 2, hd + 1]].map(([x, z]) => localToWorld(x, z, b.x, b.z, b.rot));
    const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1]);
    const c = t.cell, h = t.half;
    const i0 = Math.max(0, Math.floor((Math.min(...xs) + h) / c)), i1 = Math.min(t.res - 1, Math.ceil((Math.max(...xs) + h) / c));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) + h) / c)), j1 = Math.min(t.res - 1, Math.ceil((Math.max(...zs) + h) / c));
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    const out: number[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * c - h, z = j * c - h;
      // 월드 → 로컬 (localToWorld의 역)
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      if (cutsLocal(lx, lz, c)) out.push(j * t.res + i);
    }
    return out;
  }

  private apply(b: BuildingState, lv: number) {
    const t = this.terrain;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const k of this.vertices(b)) {
      const orig = t.vertexY(k) + t.dugAt(k);
      let depth = (orig - b.baseY) * lv;
      depth = Math.max(-MINE.maxFill, depth);
      t.setDug(k, depth);
      t.setSoil(k, Math.max(t.soilAt(k) * (lv > 0 ? 1 : 0), lv > 0 ? 0.55 : 0));
      const [x, z] = t.vertexPos(k);
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    if (x0 <= x1) this.bus.emit('terrain:changed', { x0: x0 - 2, z0: z0 - 2, x1: x1 + 2, z1: z1 + 2 });
  }

  // ── 마당 다지기 (연무장 연병장 — yard 구조) ──

  /** 터 닦기 진행에 맞춰 (MILITARY.yardGrade.steps 번에 나눠) 0~1 */
  yardLevel(b: BuildingState): number {
    if (b.status === 'complete' || b.stageIndex > 0) return 1;
    const n = MILITARY.yardGrade.steps;
    return Math.floor(this.construction.stageFraction(b) * n + 1e-6) / n;
  }

  private applyYard(b: BuildingState, lv: number) {
    const t = this.terrain, Y = MILITARY.yardGrade;
    const [hw, hd] = yardHalf(Registry.building(b.defId));
    const corners = [[-hw - 1, -hd - 1], [hw + 1, -hd - 1], [hw + 1, hd + 1], [-hw - 1, hd + 1]].map(([x, z]) => localToWorld(x, z, b.x, b.z, b.rot));
    const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1]);
    const c = t.cell, h = t.half;
    const i0 = Math.max(0, Math.floor((Math.min(...xs) + h) / c)), i1 = Math.min(t.res - 1, Math.ceil((Math.max(...xs) + h) / c));
    const j0 = Math.max(0, Math.floor((Math.min(...zs) + h) / c)), j1 = Math.min(t.res - 1, Math.ceil((Math.max(...zs) + h) / c));
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * c - h, z = j * c - h;
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      if (Math.abs(lx) > hw + 0.5 || Math.abs(lz) > hd + 0.5) continue;
      const k = j * t.res + i;
      const orig = t.vertexY(k) + t.dugAt(k);
      const depth = Math.max(-Y.maxFill, Math.min(Y.maxCut, (orig - b.baseY) * lv));
      t.setDug(k, depth);
      t.setSoil(k, lv > 0 ? Math.max(t.soilAt(k), Y.soil * lv) : 0);
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    if (x0 <= x1) this.bus.emit('terrain:changed', { x0: x0 - 2, z0: z0 - 2, x1: x1 + 2, z1: z1 + 2 });
  }
}
