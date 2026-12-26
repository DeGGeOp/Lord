import { seasonOf } from '../data/calendar';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { pointInPoly } from '../core/geom';
import { ECOLOGY, speciesOf, type Habitat } from '../data/species';
import type { HabitatZone, SpeciesPop } from '../entities/Habitat';
import type { FactionController } from './FactionController';

/** 구역·종 상태 (오버레이) */
export type PopStatus = 'rich' | 'ok' | 'low' | 'danger' | 'extinct';

/**
 * 생태: 서식 구역마다 종별 개체 수를 고정 간격으로 계산한다 (data/species ECOLOGY).
 *  - 로지스틱 증가 r·n·(1 − n/cap) × 철 × 휴식 회복 × 수정자 eco.growth.<종>
 *  - 잡으면(take) 줄고 휴식 시계가 0으로. restDays 동안 안 잡으면 번식 ×restBonus
 *  - extinctBelow 밑이면 멸종 → 재등장 시계(이웃 구역에 같은 종이 많을수록 빨리)가 respawnDays를 채우면 respawnN마리로
 * 시간은 state.time(날)의 흐름 × 생태 배속(디버그).
 */
export class EcologySystem implements System {
  readonly name = 'ecology';
  /** 디버그: 생태 시간 배속 */
  speed = 1;
  private acc = 0;
  private last: number | null = null;
  /** 추세 (마리/날, 저장 안 함): 구역 id → 종 → 값 */
  private trendMap = new Map<number, Record<string, number>>();

  constructor(private state: GameState, private faction: FactionController) {}

  get zones(): HabitatZone[] { return this.state.habitats; }

  zone(id: number): HabitatZone | undefined { return this.state.habitats.find((z) => z.id === id); }

  /** 이 점을 품은 구역 */
  zoneAt(x: number, z: number, kind?: Habitat): HabitatZone | undefined {
    for (const h of this.state.habitats) {
      if (kind && h.kind !== kind) continue;
      if (Math.abs(x - h.cx) > 200 || Math.abs(z - h.cz) > 200) continue;
      if (pointInPoly(x, z, h.poly)) return h;
    }
    return undefined;
  }

  /** 지금 철 (0 봄 · 1 여름 · 2 가을 · 3 겨울) */
  season(): number { return seasonOf(this.state.time); }
  /** 철 배율 */
  seasonGrowth(kind: Habitat) { return ECOLOGY.season[kind].growth[this.season()]; }
  /** 고기 양 (땅) · 낚시 확률 (물) 철 배율 — 사냥막·낚시터가 쓴다 */
  yieldMul() { return ECOLOGY.season.land.yield[this.season()]; }
  catchMul() { return ECOLOGY.season.water.catch[this.season()]; }

  ratio(p: SpeciesPop) { return p.extinctAt !== undefined ? 0 : p.cap > 0 ? p.n / p.cap : 0; }

  statusOf(p: SpeciesPop): PopStatus {
    if (p.extinctAt !== undefined) return 'extinct';
    const r = this.ratio(p);
    return r >= ECOLOGY.bands[0].min ? 'rich' : r >= ECOLOGY.bands[1].min ? 'ok' : r >= ECOLOGY.bands[2].min ? 'low' : 'danger';
  }

  /** 구역 전체 비율 (수용력 가중 평균, 멸종 종은 0) */
  zoneRatio(z: HabitatZone) {
    let n = 0, c = 0;
    for (const p of Object.values(z.pop)) { n += p.extinctAt !== undefined ? 0 : p.n; c += p.cap; }
    return c > 0 ? n / c : 0;
  }
  zoneExtinct(z: HabitatZone) { return Object.values(z.pop).every((p) => p.extinctAt !== undefined); }

  resting(z: HabitatZone) { return z.rest >= ECOLOGY.restDays; }

  trend(z: HabitatZone, sp: string) { return this.trendMap.get(z.id)?.[sp] ?? 0; }

  /** 최근 하루 잡힌 수 (종별) */
  takenRecent(z: HabitatZone): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [, sp, k] of z.taken) out[sp] = (out[sp] ?? 0) + k;
    return out;
  }

  /** 재등장까지 남은 날 (지금 속도로) */
  respawnLeft(z: HabitatZone, sp: string): number {
    const p = z.pop[sp];
    if (!p || p.extinctAt === undefined) return 0;
    return Math.max(0, (ECOLOGY.respawnDays - (p.back ?? 0)) / this.respawnRate(z, sp));
  }

  /** 잡을 수 있는가 */
  canTake(z: HabitatZone, sp: string) { const p = z.pop[sp]; return !!p && p.extinctAt === undefined && p.n >= 1; }

  /**
   * 잡기: 개체 수를 k만큼 줄이고 휴식 시계를 0으로. 실제로 잡힌 수를 돌려준다.
   * 기준 밑으로 떨어지면 멸종.
   */
  take(zoneId: number, sp: string, k = 1): number {
    const z = this.zone(zoneId), p = z?.pop[sp];
    if (!z || !p || p.extinctAt !== undefined) return 0;
    const got = Math.min(k, Math.floor(p.n));
    if (got <= 0) return 0;
    p.n -= got;
    z.lastTaken = this.state.time;
    z.rest = 0;
    z.taken.push([0, sp, got]);
    if (p.n < ECOLOGY.extinctBelow) this.extinct(z, sp);
    return got;
  }

  private extinct(z: HabitatZone, sp: string) {
    const p = z.pop[sp];
    p.n = 0;
    p.extinctAt = this.state.time;
    p.back = 0;
  }

  /** 재등장 시계 속도: 1 + 이웃 구역(같은 종)의 평균 비율 × neighborBoost */
  private respawnRate(z: HabitatZone, sp: string) {
    let s = 0, c = 0;
    for (const o of this.state.habitats) {
      if (o === z || o.kind !== z.kind || !o.pop[sp]) continue;
      if (Math.hypot(o.cx - z.cx, o.cz - z.cz) > ECOLOGY.neighborDist) continue;
      s += this.ratio(o.pop[sp]); c++;
    }
    return 1 + (c ? s / c : 0) * ECOLOGY.neighborBoost;
  }

  update(dt: number): void {
    const t = this.state.time;
    if (this.last === null || t < this.last) { this.last = t; return; }
    this.acc += dt;
    if (this.acc < ECOLOGY.tick) return;
    this.acc = 0;
    const days = (t - this.last) * this.speed;
    this.last = t;
    if (days <= 0) return;
    this.step(days);
  }

  /** 생태 시간 days만큼 진행 */
  step(days: number) {
    const E = ECOLOGY;
    for (const z of this.state.habitats) {
      z.rest += days;
      // 잡힌 기록은 생태 날로 나이를 먹는다
      for (const e of z.taken) e[0] += days;
      const bonus = z.rest >= E.restDays ? E.restBonus : 1;
      const season = this.seasonGrowth(z.kind);
      const tr = this.trendMap.get(z.id) ?? {};
      for (const [sp, p] of Object.entries(z.pop)) {
        if (p.extinctAt !== undefined) {
          p.back = (p.back ?? 0) + days * this.respawnRate(z, sp);
          if (p.back >= E.respawnDays) { p.extinctAt = undefined; p.back = undefined; p.n = Math.min(p.cap, E.respawnN); }
          tr[sp] = 0;
          continue;
        }
        const r = speciesOf(sp).growth * season * bonus * this.faction.apply(`eco.growth.${sp}`, 1);
        const dn = r * p.n * (1 - p.n / p.cap) * days;
        p.n = Math.min(p.cap, Math.max(0, p.n + dn));
        // 추세: 번식 − 최근 하루 잡힌 수 (마리/날)
        let took = 0;
        for (const [, s2, k] of z.taken) if (s2 === sp) took += k;
        tr[sp] = dn / days - took / E.takenWindow;
      }
      this.trendMap.set(z.id, tr);
      // 최근 기록 창
      if (z.taken.length && z.taken[0][0] > E.takenWindow) z.taken = z.taken.filter((e) => e[0] <= E.takenWindow);
    }
  }

  // ── 디버그 ──
  setPop(zoneId: number, sp: string, n: number) {
    const z = this.zone(zoneId), p = z?.pop[sp];
    if (!z || !p) return;
    if (n < E_MIN()) { this.extinct(z, sp); return; }
    p.extinctAt = undefined; p.back = undefined;
    p.n = Math.min(p.cap, n);
  }
  extinctZone(zoneId: number) {
    const z = this.zone(zoneId);
    if (z) for (const sp of Object.keys(z.pop)) this.extinct(z, sp);
  }
  /** 재등장 타이머 건너뛰기 (멸종한 모든 종이 바로 다시 생긴다) */
  skipRespawn() {
    for (const z of this.state.habitats) for (const p of Object.values(z.pop)) if (p.extinctAt !== undefined) p.back = ECOLOGY.respawnDays;
    this.step(1e-6);
  }
  /** 잡기 흉내: 구역의 각 종을 비율 f만큼 */
  hunt(zoneId: number, f: number) {
    const z = this.zone(zoneId);
    if (!z) return;
    for (const [sp, p] of Object.entries(z.pop)) this.take(zoneId, sp, Math.max(1, Math.round(p.cap * f)));
  }
  reset() { this.last = null; this.trendMap.clear(); }
}

const E_MIN = () => ECOLOGY.extinctBelow;
