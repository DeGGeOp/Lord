import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { JOIN_TEST, type JoinCase } from '../data/roadJoinTest';
import type { UnitStateData } from '../entities/Unit';
import { walk } from './Movement';
import { newPerson } from './People';
import type { RoadNetwork } from './RoadNetwork';
import type { EventBus } from '../core/EventBus';
import type { Terrain } from '../world/Terrain';

interface Runner { uid: number; from: [number, number]; to: [number, number]; rest: number }

/**
 * 디버그: 길 연결 테스트 장면.
 * 교차 모양(T·십자·곡선 진입·곡선×곡선·끝과 끝·등급 섞임·5갈래·좁은 각)을 칸마다 놓고
 * 사람·소달구지가 실제 길찾기로 교차점을 지나 오간다.
 */
export class RoadJoinTest implements System {
  readonly name = 'joinTest';
  private runners: Runner[] = [];
  /** 깐 칸들 (지울 때 이 안의 길을 지운다 — 교차로 나뉘면 간선 id가 바뀌므로) */
  private boxes: [number, number, number, number][] = [];
  /** 칸 이름표: (칸 번호, html, x, z) */
  onLabel: (i: number, html: string, x: number, z: number) => void = () => {};
  onClearLabels: () => void = () => {};

  constructor(private state: GameState, private net: RoadNetwork, private terrain: Terrain, private bus: EventBus, private occupied: (x: number, z: number) => boolean) {}

  /** 장면을 깐다 — 칸마다 따로 빈 자리를 찾아 평평하게 고른다. 성공하면 칸들의 가운데 */
  start(cx: number, cz: number): [number, number] | null {
    this.stop();
    const T = JOIN_TEST, c = T.cell, m = T.levelMargin;
    const spots: [number, number][] = [];
    for (const [i, kase] of T.cases.entries()) {
      let found: [number, number] | null = null;
      for (let r = 0; r < T.searchRings && !found; r++) {
        const n = Math.max(1, r * 6);
        for (let k = 0; k < n && !found; k++) {
          const a = (k / n) * Math.PI * 2 + r * 0.37;
          const x = Math.round(cx + Math.cos(a) * r * T.searchStep), z = Math.round(cz + Math.sin(a) * r * T.searchStep);
          if (spots.some(([sx, sz]) => Math.abs(sx - x) < c + m && Math.abs(sz - z) < c + m)) continue;
          if (!this.clear(x - c / 2, z - c / 2, c, c)) continue;
          this.level(x - c / 2, z - c / 2, c, c);
          if (this.fits(kase, [x, z])) found = [x, z];
        }
      }
      if (!found) continue;
      spots.push(found);
      this.build(kase, found, i);
    }
    if (!spots.length) return null;
    return [spots.reduce((t, p) => t + p[0], 0) / spots.length, spots.reduce((t, p) => t + p[1], 0) / spots.length];
  }

  /** 물·건물이 없는 자리인가 */
  private clear(ox: number, oz: number, w: number, h: number) {
    const m = JOIN_TEST.levelMargin;
    if (!this.terrain.inBounds(ox - m, oz - m) || !this.terrain.inBounds(ox + w + m, oz + h + m)) return false;
    for (let x = ox - m; x <= ox + w + m; x += 4)
      for (let z = oz - m; z <= oz + h + m; z += 4)
        if (this.terrain.isWater(x, z) || this.occupied(x, z)) return false;
    return true;
  }

  /** 자리를 평평하게 (가장자리는 원래 땅으로 부드럽게) */
  private level(ox: number, oz: number, w: number, h: number) {
    const t = this.terrain, m = JOIN_TEST.levelMargin, half = t.half;
    let sum = 0, n = 0;
    for (let x = ox; x <= ox + w; x += 4) for (let z = oz; z <= oz + h; z += 4) { sum += t.heightAt(x, z); n++; }
    const target = Math.max(JOIN_TEST.minHeight, sum / n);
    const i0 = Math.max(0, Math.floor((ox - m + half) / t.cell)), i1 = Math.min(t.res - 1, Math.ceil((ox + w + m + half) / t.cell));
    const j0 = Math.max(0, Math.floor((oz - m + half) / t.cell)), j1 = Math.min(t.res - 1, Math.ceil((oz + h + m + half) / t.cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = i * t.cell - half, z = j * t.cell - half;
        const dx = Math.max(ox - x, 0, x - (ox + w)), dz = Math.max(oz - z, 0, z - (oz + h));
        const d = Math.hypot(dx, dz);
        if (d >= m) continue;
        const f = d / m, wgt = 1 - f * f * (3 - 2 * f);
        const k = j * t.res + i;
        t.setVertexY(k, t.vertexY(k) + (target - t.vertexY(k)) * wgt);
      }
    this.bus.emit('terrain:changed', { x0: ox - m, z0: oz - m, x1: ox + w + m, z1: oz + h + m });
  }

  /** 서로 닿지 않는 각 길을 따로 계획해 본다 (뒤 길은 앞 길에 붙으므로 첫 길 + 모든 길 각각의 지형만 본다) */
  private fits(c: JoinCase, [x, z]: [number, number]) {
    return c.roads.every((r) => {
      const p = this.net.plan(r.pts.map(([a, b]) => [a + x, b + z] as [number, number]), r.grade, { snapEnds: false });
      return p.ok;
    });
  }

  private build(c: JoinCase, [x, z]: [number, number], i: number) {
    const off = (p: [number, number]): [number, number] => [p[0] + x, p[1] + z];
    const hc = JOIN_TEST.cell / 2;
    this.boxes.push([x - hc, z - hc, x + hc, z + hc]);
    const fails: string[] = [];
    for (const r of c.roads) {
      const pts = r.pts.map(off);
      const plan = this.net.plan(pts, r.grade);
      if (!plan.ok) { fails.push(plan.reason); continue; }
      this.net.commit(pts, r.grade);
    }
    let note = '';
    if (c.probe) {
      const p = this.net.plan(c.probe.pts.map(off), c.probe.grade);
      note = p.ok ? ' · 15°: 놓임(?)' : ` · 15°: ${p.reason}`;
    }
    if (fails.length) note += ` · 실패: ${fails.join(', ')}`;
    this.onLabel(i, `<b>${c.name}</b><span>사람·소달구지 왕복${note}</span>`, x, z - JOIN_TEST.cell * 0.42);
    const spawn = (route: [[number, number], [number, number]], cart: boolean) => {
      const [a, b] = [off(route[0]), off(route[1])];
      const u: UnitStateData = { id: this.state.nextUnitId++, role: 'test', home: -2, x: a[0], z: a[1], state: 'idle', timer: 0, ...newPerson('migrant'), sex: 'm' };
      if (cart) u.vehicle = 'ox_cart';
      this.state.units.push(u);
      this.runners.push({ uid: u.id, from: a, to: b, rest: 0 });
    };
    spawn(c.walker, false);
    if (c.cart) spawn(c.cart, true);
  }

  stop() {
    const ids = new Set(this.runners.map((r) => r.uid));
    this.state.units = this.state.units.filter((u) => !ids.has(u.id));
    this.runners = [];
    const inside = (p: [number, number]) => this.boxes.some((b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
    for (const e of this.net.roads.edges.slice()) if (inside(e.pts[e.pts.length >> 1])) this.net.remove(e.id);
    this.boxes = [];
    this.onClearLabels();
  }

  update(dt: number): void {
    for (const r of this.runners) {
      const u = this.state.units.find((x) => x.id === r.uid);
      if (!u) continue;
      if (r.rest > 0) { r.rest -= dt; continue; }
      if (walk(u, r.to[0], r.to[1], dt)) {
        [r.from, r.to] = [r.to, r.from];
        r.rest = JOIN_TEST.pause;
      }
    }
  }
}
