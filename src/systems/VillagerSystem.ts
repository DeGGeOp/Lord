import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { isChild, personDefaults } from './People';

/**
 * 주민 (인구 시스템 전 임시):
 * - 모든 사람은 나이를 먹는다 (POPULATION.yearsPerSecond). 아이가 성인 나이가 되면 '쉬는 주민'이 된다.
 * - 가구(HouseholdSystem)가 사람을 들이고 내보낸다. 여기서는 나이와 돌아다니기만.
 * - 아이·쉬는 주민은 집 둘레를 돌아다닌다 (아이는 자주 뛴다). 일은 하지 않는다.
 */
export class VillagerSystem implements System {
  readonly name = 'villager';
  /** 디버그: 나이 먹는 배속 */
  ageSpeed = 1;

  constructor(private state: GameState) {}

  update(dt: number): void {
    const st = this.state;
    const P = POPULATION;
    const years = dt * P.yearsPerSecond * this.ageSpeed;
    for (const u of st.units) {
      personDefaults(u);
      u.age! += years;
      if (u.role === 'child' && !isChild(u)) u.role = 'villager';
    }
    // 가구 소속·집 배정·떠나기는 HouseholdSystem이 맡는다
    for (const u of st.units) if (u.role === 'child' || u.role === 'villager') this.wander(u, dt);
  }

  private wander(u: UnitStateData, dt: number) {
    const P = POPULATION;
    if (u.state === 'wander' && u.tx !== undefined && u.tz !== undefined) {
      const speed = u.run ? P.runSpeed / 2.4 : 1;
      if (walk(u, u.tx, u.tz, dt * speed)) {
        u.state = 'idle';
        u.timer = 1 + Math.random() * (u.role === 'child' ? 2.5 : 5);
      }
      return;
    }
    u.state = 'idle';
    u.timer -= dt;
    if (u.timer > 0) return;
    const r = P.wanderRadius * (u.role === 'child' ? 1 : 0.7);
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
    u.tx = (u.cx ?? u.x) + Math.cos(a) * d;
    u.tz = (u.cz ?? u.z) + Math.sin(a) * d;
    u.run = u.role === 'child' && Math.random() < 0.6;
    u.state = 'wander';
  }
}
