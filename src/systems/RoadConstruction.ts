import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { ROAD_RULES, roadGrade } from '../data/roads';
import type { ResourceId } from '../data/resources';
import type { RoadEdge } from '../entities/Road';
import type { DebugCrewSystem } from './DebugCrewSystem';
import type { RoadNetwork } from './RoadNetwork';
import type { Stockpile } from './Stockpile';

export type Materials = Partial<Record<ResourceId, number>>;

/**
 * 길 공사: 건물과 같은 가상 인부(DebugCrewSystem의 배속·자동 공급·노동량)를 길 간선마다 ROAD_RULES.crew명 둔다.
 * 인부는 안 끝난 구간을 앞에서부터 하나씩 맡는다. 구간마다 단계 노동·자재(길이 1m당)가 있고,
 * 노동은 들어온 자재 비율만큼만 들어간다 (자재가 없으면 멈춤).
 */
export class RoadConstruction implements System {
  readonly name = 'roadConstruction';

  constructor(_state: GameState, private net: RoadNetwork, private crew: DebugCrewSystem, private stock: Stockpile) {}

  /** 구간 i 길이 */
  segLen(e: RoadEdge, i: number) { const [a, b] = this.net.segRange(e, i); return b - a; }

  /** 지금 단계에 필요한 자재 (전체) */
  required(e: RoadEdge, i: number): Materials {
    const st = roadGrade(e.grade).stages[e.segs[i].stage];
    if (!st) return {};
    const L = this.segLen(e, i);
    const out: Materials = {};
    for (const [k, v] of Object.entries(st.materialsPerM) as [ResourceId, number][]) out[k] = v * L;
    return out;
  }

  missing(e: RoadEdge, i: number): Materials {
    const req = this.required(e, i), got = e.segs[i].delivered;
    const out: Materials = {};
    for (const [k, v] of Object.entries(req) as [ResourceId, number][]) {
      const m = v - (got[k] ?? 0);
      if (m > 1e-6) out[k] = m;
    }
    return out;
  }

  /** 자재가 들어온 비율 (노동 상한) */
  private ratio(e: RoadEdge, i: number) {
    let r = 1;
    for (const [k, v] of Object.entries(this.required(e, i)) as [ResourceId, number][]) if (v > 0) r = Math.min(r, (e.segs[i].delivered[k] ?? 0) / v);
    return r;
  }

  /** 간선 전체 진행 0..1 */
  progress(e: RoadEdge) {
    const stages = roadGrade(e.grade).stages;
    let done = 0, all = 0;
    for (let i = 0; i < e.segs.length; i++) {
      const L = this.segLen(e, i), s = e.segs[i];
      for (let k = 0; k < stages.length; k++) {
        const w = stages[k].workPerM * L;
        all += w;
        if (k < s.stage) done += w;
        else if (k === s.stage) done += Math.min(w, s.work);
      }
    }
    return all > 0 ? done / all : 1;
  }

  /** 자재가 없어 멈춘 구간 (인부가 맡은 구간 중 첫째) — 없으면 null */
  stall(e: RoadEdge): { seg: number; missing: Materials } | null {
    let hands = ROAD_RULES.crew;
    for (let i = 0; i < e.segs.length && hands > 0; i++) {
      if (this.net.segComplete(e, i)) continue;
      hands--;
      const miss = this.missing(e, i);
      if (Object.keys(miss).length && this.ratio(e, i) <= 1e-6) return { seg: i, missing: miss };
    }
    return null;
  }

  stalled(e: RoadEdge) { return !!this.stall(e); }

  update(dt: number): void {
    const k = dt * this.crew.speed;
    for (const e of this.net.roads.edges) {
      const stages = roadGrade(e.grade).stages;
      let hands = ROAD_RULES.crew;
      for (let i = 0; i < e.segs.length && hands > 0; i++) {
        const s = e.segs[i];
        if (s.stage >= stages.length) continue;
        hands--;
        // 자재 반입
        let budget = this.crew.carryRate * k;
        const miss = this.missing(e, i);
        for (const res of Object.keys(miss) as ResourceId[]) {
          if (budget <= 0) break;
          const want = Math.min(budget, miss[res]!);
          const got = this.crew.autoSupply ? want : this.stock.withdraw(res, want);
          if (got > 0) s.delivered[res] = (s.delivered[res] ?? 0) + got;
          budget -= got;
        }
        // 노동 (자재 비율까지만)
        const need = stages[s.stage].workPerM * this.segLen(e, i);
        const cap = need * this.ratio(e, i);
        s.work = Math.min(cap, s.work + this.crew.workRate * k);
        if (s.work >= need - 1e-6) {
          s.stage++;
          s.work = 0;
          s.delivered = {};
          this.net.progressed(e, i, s.stage >= stages.length);
        }
      }
    }
  }
}
