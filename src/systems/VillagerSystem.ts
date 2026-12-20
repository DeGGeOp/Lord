import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { POPULATION } from '../data/population';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './GatherSystem';
import { isChild, personDefaults } from './People';
import { pickWeighted } from '../data/fidget';
import { Registry } from '../core/Registry';
import { getLayout, localToWorld } from '../entities/BuildingLayout';

/**
 * 주민 (인구 시스템 전 임시):
 * - 모든 사람은 나이를 먹는다 (POPULATION.yearsPerSecond). 아이가 성인 나이가 되면 '쉬는 주민'이 된다.
 * - 가구(HouseholdSystem)가 사람을 들이고 내보낸다. 여기서는 나이와 돌아다니기만.
 * - 아이는 집 둘레를 뛰어다니며 논다. 일 없는 성인은 집 앞에서 서성이거나, 자기 집 마루에 걸터앉아 쉬거나,
 *   이웃 집 앞 근처를 천천히 걷는다 (POPULATION.idle).
 */
export class VillagerSystem implements System {
  readonly name = 'villager';
  /** 디버그: 나이 먹는 배속 */
  ageSpeed = 1;

  /** 걸터앉은 자리 (사람 → 자리) — 실행 중 값 */
  private seats = new Map<number, Seat>();
  /** 땅 높이 */
  heightAt: (x: number, z: number) => number = () => 0;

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
    // 일에 불려 갔거나 없어진 사람의 자리는 비운다
    if (this.seats.size) {
      for (const id of this.seats.keys()) {
        const u = st.units.find((x) => x.id === id);
        if (!u || u.role !== 'villager' || (u.state !== 'sit' && u.state !== 'wander')) { this.seats.delete(id); if (u && u.state !== 'sit') u.seatH = undefined; }
      }
    }
  }

  private wander(u: UnitStateData, dt: number) {
    const P = POPULATION, I = P.idle;
    // 걸터앉아 쉬는 중
    if (u.state === 'sit') {
      u.timer -= dt;
      if (u.timer <= 0) this.standUp(u);
      return;
    }
    if (u.state === 'wander' && u.tx !== undefined && u.tz !== undefined) {
      const seat = this.seats.get(u.id);
      // 마루 앞에 닿으면 마루 가장자리로 한 걸음 (곧장) → 앉기
      if (seat && seat.inStep) {
        if (stepTo(u, seat.rx, seat.rz, P.idle.strollSpeed * 1.1 * dt)) this.sitDown(u, seat);
        return;
      }
      const speed = u.run ? P.runSpeed / 2.4 : u.role === 'villager' && u.action === 'stroll' ? I.strollSpeed : 1;
      if (walk(u, u.tx, u.tz, dt * speed)) {
        if (seat) { seat.inStep = true; return; }
        u.state = 'idle';
        u.action = undefined;
        u.timer = u.role === 'child' ? 1 + Math.random() * 2.5 : I.loiterPause[0] + Math.random() * (I.loiterPause[1] - I.loiterPause[0]);
      }
      return;
    }
    u.state = 'idle';
    u.timer -= dt;
    if (u.timer > 0) return;
    if (u.role === 'child') { this.roam(u); return; }
    // 성인: 서성이기 / 마루에 걸터앉기 / 이웃 근처 걷기
    const pick = pickWeighted(Object.entries(I.weights) as ['loiter' | 'sit' | 'stroll', number][], Math.random());
    if (pick === 'sit' && this.goSit(u)) return;
    if (pick === 'stroll' && this.goStroll(u)) return;
    this.loiter(u);
  }

  /** 아이: 집 둘레를 뛰어다니며 논다 */
  private roam(u: UnitStateData) {
    const r = POPULATION.wanderRadius;
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
    u.tx = (u.cx ?? u.x) + Math.cos(a) * d;
    u.tz = (u.cz ?? u.z) + Math.sin(a) * d;
    u.run = Math.random() < 0.6;
    u.state = 'wander';
  }

  /** 성인: 집 앞·집 부지 안에서 서성이기 */
  private loiter(u: UnitStateData) {
    const I = POPULATION.idle;
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * I.loiterRadius;
    u.tx = (u.cx ?? u.x) + Math.cos(a) * d;
    u.tz = (u.cz ?? u.z) + Math.sin(a) * d;
    u.run = false;
    u.action = undefined;
    u.state = 'wander';
  }

  /** 성인: 이웃 집 앞 근처를 천천히 걷기 */
  private goStroll(u: UnitStateData): boolean {
    const I = POPULATION.idle;
    const cx = u.cx ?? u.x, cz = u.cz ?? u.z;
    const near = this.state.units.filter((o) => o.household !== undefined && o.household !== u.household && o.cx !== undefined
      && Math.hypot((o.cx ?? 0) - cx, (o.cz ?? 0) - cz) < I.strollRadius);
    if (!near.length) return false;
    const o = near[Math.floor(Math.random() * near.length)];
    const a = Math.random() * Math.PI * 2, d = Math.random() * I.strollNear;
    u.tx = o.cx! + Math.cos(a) * d;
    u.tz = o.cz! + Math.sin(a) * d;
    u.run = false;
    u.action = 'stroll';
    u.state = 'wander';
    return true;
  }

  /** 성인: 자기 집 툇마루·쪽마루 가장자리에 걸터앉으러 간다 (자리가 없거나 높이가 안 맞으면 false) */
  private goSit(u: UnitStateData): boolean {
    const b = u.home >= 0 ? this.state.building(u.home) : undefined;
    if (!b || b.status !== 'complete') return false;
    const I = POPULATION.idle;
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const zones = L.maru.filter((m) => m.n && m.kind !== 'daecheong');
    if (!zones.length) return false;
    const m = zones[Math.floor(Math.random() * zones.length)];
    const n = m.n!;
    const r = m.rect;
    // 가장자리 위 한 점 (모서리에서 조금 안쪽)
    const t = 0.2 + Math.random() * 0.6;
    const ex = n[0] > 0.5 ? r.x1 : n[0] < -0.5 ? r.x0 : r.x0 + (r.x1 - r.x0) * t;
    const ez = n[1] > 0.5 ? r.z1 : n[1] < -0.5 ? r.z0 : r.z0 + (r.z1 - r.z0) * t;
    const [rx, rz] = localToWorld(ex + n[0] * 0.08, ez + n[1] * 0.08, b.x, b.z, b.rot);
    const [sx, sz] = localToWorld(ex + n[0] * 1.1, ez + n[1] * 1.1, b.x, b.z, b.rot);
    const [fx, fz] = localToWorld(ex + n[0] * 3, ez + n[1] * 3, b.x, b.z, b.rot);
    const h = b.baseY + L.spec.foundation.height + L.maruHeight - this.heightAt(rx, rz);
    if (h < I.seatRange[0] || h > I.seatRange[1]) return false;
    // 다른 사람이 이미 앉은 자리 옆은 피한다
    for (const s of this.seats.values()) if (Math.hypot(s.rx - rx, s.rz - rz) < 0.7) return false;
    this.seats.set(u.id, { rx, rz, fx, fz, h, inStep: false });
    u.tx = sx; u.tz = sz;
    u.run = false;
    u.action = undefined;
    u.state = 'wander';
    return true;
  }

  private sitDown(u: UnitStateData, s: Seat) {
    const I = POPULATION.idle;
    u.state = 'sit';
    u.seatH = s.h;
    u.fx = s.fx; u.fz = s.fz;
    u.timer = I.sitTime[0] + Math.random() * (I.sitTime[1] - I.sitTime[0]);
  }

  private standUp(u: UnitStateData) {
    this.seats.delete(u.id);
    u.seatH = undefined;
    u.state = 'idle';
    u.timer = 0.6 + Math.random();
  }
}

interface Seat { rx: number; rz: number; fx: number; fz: number; h: number; inStep: boolean }

function stepTo(u: UnitStateData, tx: number, tz: number, step: number): boolean {
  const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
  if (d <= step) { u.x = tx; u.z = tz; return true; }
  u.x += (dx / d) * step;
  u.z += (dz / d) * step;
  return false;
}
