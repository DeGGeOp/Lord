import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { centroid } from '../core/geom';
import { Registry } from '../core/Registry';
import { CROP } from '../data/land';
import { PLOT_ADDONS, addonDef, type AddonEffect } from '../data/plotAddons';
import type { ResourceId } from '../data/resources';
import type { BuildingState } from '../entities/Building';
import type { Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';

/** 가구에 붙는 부속 건물 효과 합 */
export interface AddonTotals {
  satisfaction: number;
  variety: number;
  granary: number;
  farmSpeed: number;
  farmYield: number;
  riceSaving: number;
  capacity: number;
  produce: Partial<Record<ResourceId, number>>;
}

/**
 * 부지 부속 건물·장식 (data/plotAddons). 완공된 것만 효과:
 * - 만족도·식단·곳간 용량·자작지 일 속도·수확·쌀 절약·수용 인원 (같은 종류는 가장 큰 값 하나, 서로 다른 건물끼리는 더한다)
 * - produce: 하루 양을 가구 곳간에 쌓는다 (곳간 용량까지) · neighbor: 반경 안 다른 가구 만족도
 */
export class AddonSystem implements System {
  readonly name = 'addons';
  private last = -1;
  /** 연구를 마쳤는가 (main: research) */
  researched: (id: string) => boolean = () => false;

  constructor(private state: GameState) {}

  private plotOf(h: Household): PlotState | undefined { return this.state.plots.find((p) => p.id === h.plot); }
  /** 부지 안 부속 건물 (완공만 · 전부) */
  inPlot(plotId: number, all = false): BuildingState[] {
    return this.state.buildings.filter((b) => b.plot === plotId && !!Registry.building(b.defId).addon && (all || b.status === 'complete'));
  }
  count(plotId: number, addonId: string) { return this.inPlot(plotId, true).filter((b) => Registry.building(b.defId).addon === addonId).length; }
  has(h: Household, ids: string[]) { return this.inPlot(h.plot).some((b) => ids.includes(Registry.building(b.defId).addon!)); }

  /** 가구 곳간 건물 (세금 자리 — 곳간·기와 곳간·헛간 중 용량이 가장 큰 것) */
  granaryBuilding(h: Household): BuildingState | undefined {
    let best: BuildingState | undefined, bc = -1;
    for (const b of this.inPlot(h.plot)) {
      const e = addonDef(Registry.building(b.defId).addon!)?.effects.find((x) => x.kind === 'granary') as Extract<AddonEffect, { kind: 'granary' }> | undefined;
      if (e && e.capacity > bc) { bc = e.capacity; best = b; }
    }
    return best;
  }

  totals(h: Household): AddonTotals { return this.totalsOf(h.plot); }
  totalsOf(plotId: number): AddonTotals {
    const t: AddonTotals = { satisfaction: 0, variety: 0, granary: 0, farmSpeed: 1, farmYield: 1, riceSaving: 1, capacity: 0, produce: {} };
    const seen = new Map<string, number>();
    for (const b of this.inPlot(plotId)) {
      const a = addonDef(Registry.building(b.defId).addon!);
      if (!a) continue;
      const n = (seen.get(a.id) ?? 0) + 1;
      seen.set(a.id, n);
      for (const e of a.effects) {
        // 같은 부속 건물을 여럿 지어도 효과는 한 번 (텃밭·닭장 생산은 더한다)
        if (n > 1 && e.kind !== 'produce') continue;
        switch (e.kind) {
          case 'satisfaction': t.satisfaction += e.value; break;
          case 'variety': t.variety += e.value; break;
          case 'granary': t.granary = Math.max(t.granary, e.capacity); break;
          case 'farmSpeed': t.farmSpeed *= e.value; break;
          case 'farmYield': t.farmYield *= e.research && this.researched(e.research) ? e.researchValue ?? e.value : e.value; break;
          case 'riceSaving': t.riceSaving *= e.value; break;
          case 'capacity': t.capacity += e.value; break;
          case 'produce': t.produce[e.res] = (t.produce[e.res] ?? 0) + e.perDay; break;
        }
      }
    }
    return t;
  }

  /** 이웃 효과: 반경 안 다른 가구 부지의 연못·정자 등 */
  neighbor(h: Household): number {
    const p = this.plotOf(h);
    if (!p) return 0;
    const [x, z] = centroid(p.poly);
    let s = 0;
    for (const b of this.state.buildings) {
      if (b.status !== 'complete' || b.plot === h.plot) continue;
      const id = Registry.building(b.defId).addon;
      if (!id) continue;
      for (const e of addonDef(id)?.effects ?? []) if (e.kind === 'neighbor' && Math.hypot(b.x - x, b.z - z) <= e.radius) s = Math.max(s, e.value);
    }
    return s;
  }

  /** 만족도 더하기 (부속 건물 + 이웃) */
  satisfaction(h: Household) { return this.totals(h).satisfaction + this.neighbor(h); }
  /** 가구 곳간 용량 (곳간 건물 + 기본) */
  granaryCap(h: Household) { return this.totals(h).granary + CROP.baseStore; }

  update(_dt: number): void {
    const t = this.state.time;
    if (this.last < 0 || t < this.last) { this.last = t; return; }
    const span = t - this.last;
    if (span < 0.05) return;
    this.last = t;
    for (const h of this.state.households) {
      const tot = this.totals(h);
      const cap = tot.granary + CROP.baseStore;
      for (const [res, perDay] of Object.entries(tot.produce) as [ResourceId, number][]) {
        const have = h.store?.[res] ?? 0;
        // 텃밭·닭장 것은 쌀과 따로 칸 (곳간 용량의 절반까지)
        const room = Math.max(0, cap * 0.5 - have);
        const add = Math.min(room, perDay * span);
        if (add > 1e-6) h.store = { ...h.store, [res]: have + add };
      }
    }
  }

  /** 부지 패널: 이 부지 종류에 지을 수 있는 것 */
  forPlot(p: PlotState) { return PLOT_ADDONS.filter((a) => a.plots.includes(p.type)); }

  reset() { this.last = -1; }
}
