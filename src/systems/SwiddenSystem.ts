import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { SWIDDEN as S } from '../data/earthworks';
import type { P2, PlotState } from '../entities/Plot';

/** 화전 단계: 나무 베어 눕히기 → 태우기 → 밭 */
export interface Swid { s: 'cut' | 'burn' | 'ok'; /** 단계 진행 0~1 */ t: number; /** 땅심 */ fert: number; trees: number }
export const isSwidden = (p: PlotState) => p.type === 'hwajeon';

/**
 * 화전 (data/earthworks SWIDDEN): 비탈 숲을 베어 말리고 태워 밭으로 만든다. 기술이 필요 없다.
 * 재 거름 덕에 처음 땅심이 높지만 거둘 때마다 줄고, 일꾼을 빼 묵히면 천천히 돌아온다.
 */
export class SwiddenSystem implements System {
  readonly name = 'swidden';
  /** 태우는 불이 지나간 몫이 바뀔 때 (main: 나무 치우기) */
  onFront: (p: PlotState, k: number) => void = () => {};
  onReady: (p: PlotState) => void = () => {};
  /** 부지 안 나무 수 */
  trees: (p: PlotState) => number = () => 0;
  /** 일구는 사람이 있나 */
  worked: (p: PlotState) => boolean = () => false;
  daySec = 720;
  private shown = new Map<number, number>();

  constructor(private state: GameState, private bus: EventBus) {}

  init(p: PlotState): Swid { return (p.swid ??= { s: 'cut', t: 0, fert: 1, trees: this.trees(p) }); }
  /** 바로 밭으로 (간추린 지역·디버그) */
  finish(p: PlotState, fert = 1) { this.onFront(p, 1); p.swid = { s: 'ok', t: 0, fert, trees: 0 }; this.bus.emit('plots:changed', { id: p.id }); }
  ready(p: PlotState) { return !isSwidden(p) || p.swid?.s === 'ok'; }
  /** 수확 배율 (땅심) */
  fert(p: PlotState | undefined) { return p && isSwidden(p) ? p.swid?.fert ?? 1 : 1; }
  harvested(p: PlotState) {
    const w = p.swid;
    if (!isSwidden(p) || !w) return;
    w.fert = Math.max(S.min, w.fert - S.lossPerHarvest);
    this.bus.emit('swidden:changed', { id: p.id });
  }

  update(dt: number) {
    const d = dt / this.daySec;
    for (const p of this.state.plots) {
      if (!isSwidden(p)) continue;
      const w = this.init(p);
      if (w.s === 'ok') {
        if (w.fert < 1 && !this.worked(p)) w.fert = Math.min(1, w.fert + S.restPerDay * d);
        continue;
      }
      w.t += d / (w.s === 'cut' ? S.cutDays : S.burnDays);
      if (w.s === 'burn') {
        const k = Math.floor(Math.min(1, w.t) * 10);
        if (k !== this.shown.get(p.id)) { this.shown.set(p.id, k); this.onFront(p, k / 10); this.bus.emit('swidden:changed', { id: p.id }); }
      }
      if (w.t < 1) continue;
      if (w.s === 'cut') { w.s = 'burn'; w.t = 0; } else {
        this.onFront(p, 1);
        w.s = 'ok'; w.t = 0; w.fert = Math.min(S.max, 1 + w.trees * S.ashPerTree);
        this.shown.delete(p.id);
        this.onReady(p);
      }
      this.bus.emit('swidden:changed', { id: p.id });
    }
  }
}

/** 불이 번지는 차례: 부지 안 점의 순서 0~1 (낮은 쪽에서 오르막으로) */
export function frontOf(poly: readonly P2[], ux: number, uz: number): (x: number, z: number) => number {
  const ds = poly.map(([x, z]) => x * ux + z * uz), lo = Math.min(...ds), hi = Math.max(...ds);
  return (x, z) => (x * ux + z * uz - lo) / Math.max(1e-6, hi - lo);
}
