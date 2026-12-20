import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { isChild, personDefaults } from './People';
import { LABOR } from '../data/labor';
import { pickWeighted } from '../data/workMotion';

/**
 * 주민 (인구 시스템 전 임시):
 * - 모든 사람은 나이를 먹는다 (POPULATION.yearsPerSecond). 아이가 성인 나이가 되면 '쉬는 주민'이 된다.
 * - 가구(HouseholdSystem)가 사람을 들이고 내보낸다. 여기서는 나이와 돌아다니기만.
 * - 아이·쉬는 주민은 집 둘레를 돌아다닌다 (아이는 자주 뛴다). 일이 없는 사람은 가끔 집 앞에서 집안일을 한다 (LABOR.chore).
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
    if (u.state === 'chore') {
      u.timer -= dt;
      if (u.timer <= 0) { u.state = 'idle'; u.action = undefined; u.timer = 1 + Math.random() * 3; }
      return;
    }
    if (u.state === 'wander' && u.tx !== undefined && u.tz !== undefined) {
      const speed = u.run ? P.runSpeed / 2.4 : 1;
      if (walk(u, u.tx, u.tz, dt * speed)) {
        // 집안일 자리에 닿았으면 일을 시작한다
        if (u.action) { u.state = 'chore'; u.timer = u.dur ?? 5; return; }
        u.state = 'idle';
        u.timer = 1 + Math.random() * (u.role === 'child' ? 2.5 : 5);
      }
      return;
    }
    u.state = 'idle';
    u.action = undefined;
    u.timer -= dt;
    if (u.timer > 0) return;
    // 일 없는 사람의 집안일 (데이터: 누가·얼마나 자주·어떤 동작)
    const C = LABOR.chore;
    const g = isChild(u) ? 'child' : 'adult';
    if (u.cx !== undefined && C.who.some((r) => (!r.age || r.age === g) && (!r.sex || r.sex === u.sex)) && Math.random() < C.chance) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * C.radius;
      u.tx = u.cx + Math.cos(a) * d;
      u.tz = (u.cz ?? u.z) + Math.sin(a) * d;
      u.action = pickWeighted(C.actions, Math.random());
      u.dur = C.time[0] + Math.random() * (C.time[1] - C.time[0]);
      u.run = false;
      u.state = 'wander';
      return;
    }
    const r = P.wanderRadius * (u.role === 'child' ? 1 : 0.7);
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
    u.tx = (u.cx ?? u.x) + Math.cos(a) * d;
    u.tz = (u.cz ?? u.z) + Math.sin(a) * d;
    u.run = u.role === 'child' && Math.random() < 0.6;
    u.state = 'wander';
  }
}
