import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { samplesIn } from '../core/geom';
import { ACTIONS } from '../data/fidget';
import { LABOR } from '../data/labor';
import type { PlotState } from '../entities/Plot';
import type { LaborSystem } from './Labor';
import { walk } from './Movement';

/**
 * 논·밭 일꾼 (role 'farm', home = 부지 id). 배정은 LaborSystem (농사 자격: 성인·남자아이).
 * 부지 안 아무 자리로 걸어가 김을 매고(괭이질), 가끔 서서 쉰다. 생산은 경제 단계에서.
 */
export class FarmSystem implements System {
  readonly name = 'farm';
  private spots = new Map<number, { key: string; pts: [number, number][] }>();
  plots: () => PlotState[] = () => [];

  constructor(private state: GameState, private labor: LaborSystem) {}
  /** 농사일 속도 배율 (수정자 farm.speed — main이 잇는다) */
  speed: () => number = () => 1;
  /** 김매기 자리 (main: LandSystem.statePoints — 자작지 안은 뺀다) */
  points: ((p: PlotState) => [number, number][]) | null = null;
  /** 김매기 한 번 (main: LandSystem.fieldWork — 나라 땅 곡식이 자라고 거둔다) */
  onWork: (p: PlotState, w: number) => void = () => {};

  private pts(p: PlotState): [number, number][] {
    const key = p.poly.map((q) => q.join(',')).join(';');
    const hit = this.spots.get(p.id);
    if (hit && hit.key === key) return hit.pts;
    const pts = samplesIn(p.poly, 1.6) as [number, number][];
    this.spots.set(p.id, { key, pts: pts.length ? pts : [[p.poly[0][0], p.poly[0][1]]] });
    return this.spots.get(p.id)!.pts;
  }

  update(dt: number): void {
    const F = LABOR.farm;
    const byId = new Map(this.plots().map((p) => [p.id, p]));
    for (const u of this.state.units) {
      if (u.role !== 'farm') continue;
      const p = byId.get(u.home);
      if (!p) continue;
      switch (u.state) {
        case 'toSpot':
          if (u.tx !== undefined && u.tz !== undefined && walk(u, u.tx, u.tz, dt)) {
            u.state = 'work';
            u.timer = 0;
          }
          break;
        case 'work': {
          const eff = ACTIONS[u.action ?? '']?.work ? Math.max(0.2, this.labor.efficiency(u, 'farming')) * this.speed() : 0;
          u.timer += dt * (eff || 1);
          if (eff) this.onWork(p, dt * eff);
          if (u.timer < (u.dur ?? 5)) break;
          if (u.action === 'hoe_field' && simRandom() < F.restChance) {
            u.action = 'rest';
            u.dur = F.restTime[0] + simRandom() * (F.restTime[1] - F.restTime[0]);
            u.timer = 0;
            break;
          }
          u.state = 'idle';
          break;
        }
        default: {
          const pts = this.points?.(p) ?? this.pts(p);
          const [x, z] = pts[Math.floor(simRandom() * pts.length)];
          u.tx = x; u.tz = z;
          // 이랑 방향으로 앞을 본다
          u.fx = x + Math.cos(u.id) * 2; u.fz = z + Math.sin(u.id) * 2;
          u.action = 'hoe_field';
          u.dur = F.workTime[0] + simRandom() * (F.workTime[1] - F.workTime[0]);
          u.state = 'toSpot';
        }
      }
    }
  }

  /** 디버그 (외부에서 부지 바뀜) */
  forget(id: number) { this.spots.delete(id); }
}
