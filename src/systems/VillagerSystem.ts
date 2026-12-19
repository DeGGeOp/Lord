import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { mulberry32 } from '../core/rng';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { isChild, newPerson, personDefaults } from './People';
import { doorPoint } from './Stockpile';

/**
 * 주민 (인구 시스템 전 임시):
 * - 모든 사람은 나이를 먹는다 (POPULATION.yearsPerSecond). 아이가 성인 나이가 되면 '쉬는 주민'이 된다.
 * - 완공된 초가집은 처음 한 번 아이 0~2명을 들인다 (집 시드로 결정).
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
    // 집이 처음 완공되면 아이를 들인다
    for (const b of st.buildings) {
      if (b.defId !== 'choga_house' || b.status !== 'complete' || b.family) continue;
      b.family = true;
      const rand = mulberry32((b.seed ?? 0) * 7919 + b.uid * 131 + 7);
      const [lo, hi] = P.childrenPerHouse;
      const n = lo + Math.floor(rand() * (hi - lo + 1));
      const [x, z] = doorPoint(b, 2);
      for (let i = 0; i < n; i++) {
        st.units.push({ id: st.nextUnitId++, role: 'child', home: b.uid, x: x + i * 0.6, z, state: 'idle', timer: rand() * 2, cx: x, cz: z, ...newPerson('child', rand) });
      }
    }
    // 집이 없어진 아이·주민은 떠난다 (home -1 = 디버그 군중)
    st.units = st.units.filter((u) => (u.role !== 'child' && u.role !== 'villager') || u.home < 0 || st.building(u.home));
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
