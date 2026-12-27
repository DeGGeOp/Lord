import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { BRIDGE_SCENE as B } from '../data/bridgeScene';
import { bridgeDef } from '../data/bridges';
import type { P2 } from '../entities/BridgeGeom';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import type { BridgeSystem } from './BridgeSystem';
import { layBridge, type LaidBridge } from './BridgeTest';
import type { BridgeTraffic } from './BridgeTraffic';
import type { FerryPlan, FerrySystem } from './FerrySystem';
import { walk } from './Movement';
import { newPerson } from './People';
import type { RoadNetwork } from './RoadNetwork';
import type { Terrain } from '../world/Terrain';

interface Walker { u: UnitStateData; to: 0 | 1; rest: number }
interface Site {
  name: string; cart: boolean; ends: [P2, P2]; mid: P2; bridge?: LaidBridge; ferry?: BuildingState; go: Walker[];
  /** 건넌 사람 · 수레 · 병사 · 못 건너는 다리에 오른 수레 · 가장 긴 줄 */
  people: number; carts: number; men: number; wrong: number; line: number;
}
interface Hooks { ferry(p: FerryPlan): BuildingState | string; crew(b: BuildingState, n: number): void; spots(boat: 'small' | 'large', n: number): FerryPlan[] }

/** 디버그 장면 '다리 테스트': 개울·작은 강·큰 강에 다리와 나루를 놓고 사람·소달구지·병사가 끝없이 오간다 */
export class BridgeScene implements System {
  readonly name = 'bridgeScene';
  sites: Site[] = [];
  onLabel: (i: number, html: string, x: number, z: number) => void = () => {};
  constructor(private state: GameState, private sys: BridgeSystem, private ferries: FerrySystem, private roads: RoadNetwork, private traffic: BridgeTraffic, private terrain: Terrain, private half: number, private h: Hooks) {}

  /** 장면을 세운다. 놓지 못한 것의 이름을 돌려준다 */
  start(): string[] {
    this.stop();
    const miss: string[] = [];
    for (const { at, kind, wet } of B.lay) {
      const d = bridgeDef(kind), L = layBridge(this.sys, this.roads, this.terrain, this.half, kind, { wet, far: 34 });
      if (!L) { miss.push(`${at} ${d.name}`); continue; }
      const s = this.site(`${at} · ${d.name}`, d.cart, L.from, L.to); s.bridge = L;
      this.fill(s, B.people, B.carts, d.army ? B.men : 0);
    }
    for (const boat of B.ferries) if (!this.addFerry(boat, B.riders)) miss.push(boat === 'large' ? '큰 나루' : '나루');
    return miss;
  }
  /** 성능 장면: 다리와 나루를 이만큼 */
  many(bridges: number, ferries: number): string {
    this.stop(); let made = 0;
    for (let k = 0, dry = 0; made < bridges && dry < B.lay.length; k++) {
      const { kind, wet } = B.lay[k % B.lay.length], d = bridgeDef(kind), L = layBridge(this.sys, this.roads, this.terrain, this.half, kind, { wet, far: 26 });
      if (!L) { dry++; continue; }
      dry = 0; made++; const s = this.site(d.name, d.cart, L.from, L.to); s.bridge = L; this.fill(s, B.people, d.cart ? 1 : 0, 0);
    }
    let f = 0; while (f < ferries && this.addFerry(f % 2 ? 'large' : 'small', B.riders)) f++;
    return `다리 ${made} 나루 ${f}`;
  }
  private addFerry(boat: 'small' | 'large', n: number): boolean {
    for (const p of this.h.spots(boat, 60)) {
      const b = this.h.ferry(p); if (typeof b === 'string') continue;
      this.h.crew(b, 1);
      const out = (i: 0 | 1): P2 => { const e = p.shape!.ends[i], g = i ? 1 : -1; for (const k of [9, 6, 3, 0]) { const x = e.at[0] + p.shape!.dir[0] * g * k, z = e.at[1] + p.shape!.dir[1] * g * k; if (!this.terrain.isWater(x, z)) return [x, z]; } return e.at; };
      const s = this.site(p.shape!.boat.name, p.shape!.boat.cart, out(0), out(1)); s.ferry = b;
      this.fill(s, n, s.cart ? 1 : 0, 0);
      return true;
    }
    return false;
  }
  private site(name: string, cart: boolean, a: P2, b: P2): Site {
    const s: Site = { name, cart, ends: [a, b], mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], go: [], people: 0, carts: 0, men: 0, wrong: 0, line: 0 };
    this.sites.push(s); return s;
  }
  private fill(s: Site, people: number, carts: number, men: number) {
    for (const from of [0, 1] as const) for (let k = 0; k < people + carts + (from ? 0 : men); k++) {
      const [x, z] = s.ends[from], cart = k >= people && k < people + carts, man = k >= people + carts;
      const u: UnitStateData = { id: this.state.nextUnitId++, role: 'test', home: -2, x: x + (k % 3) * 0.5, z: z + Math.floor(k / 3) * 0.5, state: 'idle', timer: 0, ...newPerson('migrant'), ...(man ? { sex: 'm' as const, unitType: 'podol' as const } : {}) };
      if (cart) u.vehicle = 'ox_cart';
      this.state.units.push(u); s.go.push({ u, to: from ? 0 : 1, rest: s.ferry ? 0 : k * 1.2 });
    }
  }
  stop() {
    const ids = new Set(this.sites.flatMap((s) => s.go.map((g) => g.u.id)));
    if (ids.size) this.state.units = this.state.units.filter((u) => !ids.has(u.id));
    this.sites.forEach((_, i) => this.onLabel(i, '', 0, 0));
    this.sites = [];
  }

  update(dt: number): void {
    this.sites.forEach((s, i) => {
      const S = s.bridge && this.sys.shape(s.bridge.id);
      for (const g of s.go) {
        if (!s.cart && g.u.vehicle && S?.on(g.u.x, g.u.z)) s.wrong++;
        if ((g.rest -= dt) > 0) { g.u.state = 'idle'; continue; }
        g.u.state = 'wander'; const [x, z] = s.ends[g.to];
        if (!walk(g.u, x, z, dt)) continue;
        g.to = g.to ? 0 : 1; g.rest = B.rest; if (g.u.vehicle) s.carts++; else if (g.u.unitType) s.men++; else s.people++;
      }
      const q = s.bridge ? this.traffic.waiting(s.bridge.id) : s.ferry ? this.ferries.status(s.ferry).queue : [0, 0], n = q[0] + q[1];
      s.line = Math.max(s.line, n);
      this.onLabel(i, `<b>${s.name}</b><span>사람 ${s.people} · 수레 ${s.cart ? s.carts : `못 건넘${s.carts ? ` (돌아서 ${s.carts})` : ''}`}${s.men ? ` · 병사 ${s.men}` : ''}${n ? ` · 기다림 ${n}` : ''}</span>`, s.mid[0], s.mid[1]);
    });
  }

  /** 돌린 뒤 살필 것 */
  verdict(): string[] {
    const bad: string[] = [];
    for (const s of this.sites) {
      const say = (t: string) => bad.push(`${s.name}: ${t}`);
      if (!s.people) say('건넌 사람이 없음');
      if (s.wrong) say(`수레가 못 건너는 다리에 오름 (${s.wrong}틱)`);
      if (s.cart && !s.carts) say('건넌 수레가 없음');
      if (s.ferry && s.line < 2) say('나루에 줄이 서지 않음');
    }
    if (!this.sites.some((s) => s.men)) bad.push('다리를 건넌 병사가 없음');
    if (!this.sites.some((s) => s.bridge && s.cart && s.line)) bad.push('좁은 다리에서 기다린 수레가 없음');
    return bad;
  }
}
