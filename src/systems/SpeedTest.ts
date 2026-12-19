import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { ROAD_RULES, type RoadGradeId } from '../data/roads';
import { SPEED_TEST } from '../data/movement';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './Movement';
import { newPerson } from './People';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from '../world/Terrain';

/** 속도 비교 줄 하나 */
interface Lane { name: string; grade?: RoadGradeId; cart?: boolean; uid: number; t: number; best?: number; rest: number }

/** 디버그: 맨땅·소로·중로·대로 걷기와 소달구지(중로)를 나란히 출발시켜 걸린 시간을 잰다 */
export class SpeedTest implements System {
  readonly name = 'speedTest';
  lanes: Lane[] = [];
  private x0 = 0;
  private x1 = 0;
  private zs: number[] = [];
  onLabel: (i: number, html: string, x: number, z: number) => void = () => {};

  constructor(private state: GameState, private terrain: Terrain, private net: RoadNetwork) {}

  /** 평평한 자리를 찾아 길 4줄을 완공 상태로 깔고 달리기를 시작한다. 성공하면 중심 */
  start(cx: number, cz: number): [number, number] | null {
    const T = SPEED_TEST;
    const defs: Omit<Lane, 'uid' | 't' | 'rest'>[] = [
      { name: '맨땅' }, { name: '소로', grade: 'small' }, { name: '중로', grade: 'medium' }, { name: '대로', grade: 'large' }, { name: '소달구지 (중로)', grade: 'medium', cart: true },
    ];
    for (let r = 0; r < 8; r++) {
      for (let k = 0; k < Math.max(1, r * 6); k++) {
        const a = (k / Math.max(1, r * 6)) * Math.PI * 2;
        const x = Math.round(cx + Math.cos(a) * r * 25), z = Math.round(cz + Math.sin(a) * r * 25);
        const zs = defs.map((_, i) => z + (i - (defs.length - 1) / 2) * T.gap);
        const x0 = x - T.length / 2, x1 = x + T.length / 2;
        const ok = defs.every((d, i) => {
          const line: [number, number][] = [[x0 - 2, zs[i]], [x1 + 2, zs[i]]];
          if (d.grade) return this.net.plan(line, d.grade).ok;
          for (let s = x0; s <= x1; s += 2) if (this.terrain.isWater(s, zs[i]) || this.terrain.slopeAt(s, zs[i]) > ROAD_RULES.maxSlope) return false;
          return true;
        });
        if (!ok) continue;
        this.stop();
        this.x0 = x0; this.x1 = x1; this.zs = zs;
        const made: number[] = [];
        defs.forEach((d, i) => { if (d.grade) made.push(...this.net.commit([[x0 - 2, zs[i]], [x1 + 2, zs[i]]], d.grade)); });
        this.net.completeAll(made);
        this.lanes = defs.map((d, i) => {
          const u: UnitStateData = { id: this.state.nextUnitId++, role: 'test', home: -2, x: x0, z: zs[i], state: 'idle', timer: 0, direct: true, ...newPerson('migrant'), sex: 'm' };
          if (d.cart) u.vehicle = 'ox_cart';
          this.state.units.push(u);
          return { ...d, uid: u.id, t: 0, rest: 0 };
        });
        return [x, z];
      }
    }
    return null;
  }

  stop() {
    const ids = new Set(this.lanes.map((l) => l.uid));
    this.state.units = this.state.units.filter((u) => !ids.has(u.id));
    this.lanes = [];
  }

  update(dt: number): void {
    this.lanes.forEach((l, i) => {
      const u = this.state.units.find((x) => x.id === l.uid);
      if (!u) return;
      if (l.rest > 0) {
        l.rest -= dt;
        if (l.rest <= 0) { u.x = this.x0; u.z = this.zs[i]; l.t = 0; }
        return;
      }
      l.t += dt;
      // 수레는 앞에 소가 있으므로 수레 가운데가 끝선 앞에서 멈춘다
      if (walk(u, this.x1 - (l.cart ? 2.4 : 0), this.zs[i], dt)) {
        l.best = l.t;
        l.rest = SPEED_TEST.pause;
      }
      this.onLabel(i, `<b>${l.name}</b><span>${l.t.toFixed(1)}초${l.best ? ` · 지난번 ${l.best.toFixed(1)}초` : ''}</span>`, u.x, u.z);
    });
  }
}
