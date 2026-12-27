import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { simRandom } from '../core/simRng';
import { bridgeDef, type BridgeId } from '../data/bridges';
import { BRIDGE_WAR as K, frontOf } from '../data/bridgeWar';
import { COMBAT, hostile, strikeSpeed } from '../data/combat';
import { FORT_DEFENSE } from '../data/walls';
import type { BuildingState } from '../entities/Building';
import type { BridgeShape, BridgeState } from '../entities/BridgeGeom';
import type { SquadState } from '../entities/Squad';
import type { UnitStateData } from '../entities/Unit';
import type { BridgeOption, BridgeSystem } from './BridgeSystem';
import type { CombatSystem } from './CombatSystem';
import type { FerrySystem } from './FerrySystem';
import type { MilitarySystem } from './MilitarySystem';
import { walk } from './Movement';
import type { Pathfinder } from './Pathfinder';

type Pt = [number, number];
type Job = NonNullable<SquadState['bridge']>;
/** 다리 좌표로 본 사람: at = a에서 잰 거리 · v = 옆 */
interface Man { u: UnitStateData; s: SquadState; at: number; v: number; on: boolean }
const ACTS = ['mallet', 'raise', 'mallet', 'tap'];

/**
 * 전쟁 때의 다리와 나루 (data/bridgeWar).
 * - 다리 위에서는 바닥 폭만큼만 맞붙고 나머지는 뒤에서 기다린다. 다리머리를 지키는 부대는 에워싸고 서서 나오는 적을 친다
 * - 부대가 하는 일(SquadState.bridge): 헐기 · 횃불이나 불화살로 태우기 · 임시 다리 놓기 · 나룻배 빼앗기
 * - 물에 막힌 다른 세력의 부대는 나룻배 → 임시 다리 → 헤엄 차례로 건널 길을 찾는다
 * 명령은 FactionController를 거친다 (사람도 AI도 order · lay · seize).
 */
export class BridgeWar implements System {
  readonly name = 'bridgeWar';
  /** main이 잇는다: 물에 든 정도 (Mover.wade) · 막힌 자리 · 그 세력이 아는 연구 · 그 세력의 통나무 (spend면 쓴다) · 알림 */
  wade: (x: number, z: number) => number = () => 0;
  /** 나무나 집에 막힌 자리 */
  blocked: (x: number, z: number) => boolean = () => false;
  tech: (faction: string | undefined, id: string) => boolean = () => true;
  timber: (faction: string | undefined, n: number, spend: boolean) => boolean = () => true;
  say: (text: string) => void = () => {};
  /** 횃불을 든 사람들 (그림) */
  torches: Pt[] = [];
  private mine = new Set<number>();
  private was = new Set<number>();
  /** 다리 위에서 차례를 기다리거나 다리머리를 지키는 사람 — 싸울 상대를 찾지 않는다 */
  private bench = new Set<number>();
  private shots = new Map<number, { t: number; hit: boolean }>();
  private looked = new Map<number, { at: number; ver: number; gx: number; gz: number; ok: boolean; lost: number }>();
  private layers = new Map<number, number>();
  /** 다리머리를 에워싸고 서는 자리 (마른 땅만, 앞줄부터) — 길이 바뀌면 다시 잰다 */
  private arcs = new Map<string, { ver: number; spots: Pt[] }>();
  private clock = 0;
  /** 우리 인부가 불을 놓을 다리 → 기다린 시간 (초) */
  private lit = new Map<number, number>();

  constructor(private state: GameState, private bridges: BridgeSystem, private ferries: FerrySystem, private pf: Pathfinder, private mil: MilitarySystem, private combat: CombatSystem, private bus: EventBus) {}

  reset() { this.arcs.clear(); this.mine.clear(); this.was.clear(); this.bench.clear(); this.shots.clear(); this.looked.clear(); this.lit.clear(); this.torches = []; }
  /** 이 틱에 이 시스템이 움직이는 사람 · 싸울 상대를 찾지 않는 사람 */
  controls(u: UnitStateData) { return this.mine.has(u.id); }
  benched(u: UnitStateData) { return this.bench.has(u.id); }

  private sq(id: number) { return this.state.squads.find((s) => s.id === id); }
  private to(S: BridgeShape, s: number, v: number): Pt { return [S.a[0] + S.dir[0] * s - S.dir[1] * v, S.a[1] + S.dir[1] * s + S.dir[0] * v]; }
  private local(S: BridgeShape, x: number, z: number): Pt { const dx = x - S.a[0], dz = z - S.a[1]; return [dx * S.dir[0] + dz * S.dir[1], -dx * S.dir[1] + dz * S.dir[0]]; }
  /** 지금 부릴 수 있는 사람 (집에 있는 포졸은 군영 일과가 데려올 때까지 뺀다) */
  private men(s: SquadState) { return s.members.map((id) => this.state.unit(id)).filter((u): u is UnitStateData => !!u && !u.fallen && (u.duty === 'military' || u.role === 'warrior') && !u.wall && !u.climb && !this.ferries.aboard(u.id)); }
  /** 그 자리에 서서 하는 짓 (자리에 닿았으면 참) */
  private stand(u: UnitStateData, s: SquadState, [x, z]: Pt, act: string | null, [fx, fz]: Pt, dt: number, tol = 0.6): boolean {
    this.mine.add(u.id);
    if (u.duty !== 'military') u.duty = 'military';
    if (Math.hypot(u.x - x, u.z - z) > tol) { u.state = 'wander'; u.action = undefined; u.align = undefined; u.fortAct = undefined; u.weapon = undefined; walk(u, x, z, dt * this.mil.stat(s.unit, 'speed')); return false; }
    u.state = 'work'; u.align = true; u.fx = fx; u.fz = fz;
    if (act) { u.fortAct = act; u.action = undefined; } else { u.fortAct = undefined; u.action = 'attention'; }
    return true;
  }

  update(dt: number) {
    this.clock += dt;
    [this.mine, this.was] = [this.was, this.mine];
    this.mine.clear(); this.bench.clear(); this.layers.clear();
    if (this.torches.length) this.torches = [];
    const L = this.state.squads;
    if (L.length) {
      if (this.bridges.list.length) this.fronts(dt);
      for (const s of L) if (s.bridge) this.job(s, s.bridge, dt);
      this.scout();
    }
    this.orphans();
    this.workers(dt);
    // 놓아준 사람은 다리 일의 몸짓을 푼다
    for (const id of this.was) if (!this.mine.has(id)) { const u = this.state.unit(id); this.shots.delete(id); if (u && !u.fallen && !this.combat.fighting(id)) { u.fortAct = undefined; u.weapon = undefined; } }
  }

  // ── 좁은 다리의 싸움 ─────────────────

  /** 공격하러 나서지 않고 자리를 지키는 부대인가 */
  private holding(s: SquadState) {
    if (s.target || s.rout || s.withdraw || s.bridge) return false;
    const c = this.mil.centroid(s);
    return Math.hypot(c[0] - s.x, c[1] - s.z) < 10;
  }
  /** 다리나 다리머리 둘레인가 */
  private atBridge(x: number, z: number) {
    const R = K.guard.reach;
    return this.bridges.list.some((b) => { const S = this.bridges.shape(b.id); if (!S || !this.bridges.done(b)) return false; const [s, v] = this.local(S, x, z); return s > -R && s < S.len + R && Math.abs(v) < S.hw + R; });
  }
  /** 맞는 사람의 방어 배율: 물에 든 사람은 낮고, 다리를 지키는 부대는 높다 */
  defense(u: UnitStateData): number {
    const k = this.wade(u.x, u.z), W = K.wade;
    if (k) return k === 1 ? W.stream : k === 2 ? W.ford : k === 3 ? W.deep : 1;
    const s = u.soldier && this.sq(u.soldier.squad);
    return s && this.holding(s) && this.atBridge(u.x, u.z) ? K.guard.defense : 1;
  }
  /** 두 자리 사이를 깊은 물이 가르는가 (다리 위는 땅이다) — 곧장 걷거나 밀려나지 않게 */
  gap(x0: number, z0: number, x1: number, z1: number): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.6));
    for (let k = 1; k <= n; k++) if (this.wade(x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n) === 3) return true;
    return false;
  }

  private fronts(dt: number) {
    const L = this.state.squads.filter((s) => s.members.length && !s.rout), at = new Map(L.map((s) => [s.id, this.mil.centroid(s)]));
    for (const b of this.bridges.list) {
      const S = this.bridges.shape(b.id);
      if (!S || !this.bridges.done(b)) continue;
      const mx = (S.a[0] + S.b[0]) / 2, mz = (S.a[1] + S.b[1]) / 2, R = S.len / 2 + 24;
      const near = L.filter((s) => { const c = at.get(s.id)!; return Math.hypot(c[0] - mx, c[1] - mz) < R + s.width; });
      if (!near.some((p, i) => near.slice(i + 1).some((q) => hostile(p.faction, q.faction)))) continue;
      const all: Man[] = [];
      for (const s of near) for (const u of this.men(s)) {
        const [a, v] = this.local(S, u.x, u.z);
        if (a > -18 && a < S.len + 18 && Math.abs(v) < S.hw + 12) all.push({ u, s, at: a, v, on: a >= 0 && a <= S.len && Math.abs(v) <= S.hw + 0.3 });
      }
      for (const F of new Set(near.map((s) => s.faction ?? 'player'))) {
        const own = all.filter((m) => (m.s.faction ?? 'player') === F), foes = all.filter((m) => hostile(m.s.faction, F));
        if (own.length && foes.length) { this.queue(S, own.filter((m) => m.on && m.s.siege == null), foes, dt); this.ring(b.id, S, own.filter((m) => !m.on && m.s.siege == null), foes, dt); }
      }
    }
  }
  /** 다리 위: 적에게 가까운 순서로 폭만큼만 싸우고 나머지는 그 뒤에 줄을 선다 */
  private queue(S: BridgeShape, own: Man[], foes: Man[], dt: number) {
    const n = frontOf(S.hw * 2), lane = foes.filter((m) => Math.abs(m.v) < S.hw + 3 && m.at > -7 && m.at < S.len + 7);
    if (own.length <= n || !lane.length) return;
    const mean = (l: Man[]) => l.reduce((t, m) => t + m.at, 0) / l.length, dir = Math.sign(mean(lane) - mean(own)) || 1;
    // 적에게 남은 거리 (다리를 따라). 싸우던 사람이 자리를 지킨다
    const left = own.map((m) => ({ m, d: Math.min(...lane.map((e) => (e.at - m.at) * dir)) - (this.combat.fighting(m.u.id) ? 1.2 : 0) })).sort((p, q) => p.d - q.d);
    if (left[0].d > 9) return;
    const line = left.slice(0, n).reduce((t, q) => t + q.m.at, 0) / n;
    left.slice(n).forEach(({ m }, i) => {
      const row = Math.floor(i / n) + 1, v = ((i % n) - (n - 1) / 2) * K.slot, s = line - dir * row * K.row - dir * 0.6;
      this.bench.add(m.u.id);
      this.stand(m.u, m.s, this.to(S, s, Math.max(-S.hw + 0.35, Math.min(S.hw - 0.35, v))), null, this.to(S, s + dir * 6, v), dt, 0.45);
    });
  }
  /** 다리머리를 지키는 부대: 반원으로 둘러서서 나오는 적만 친다 (다리 위로 달려들지 않는다) */
  private arc(id: number, S: BridgeShape, end: 0 | 1): Pt[] {
    const key = `${id}:${end}`, hit = this.arcs.get(key);
    if (hit && hit.ver === this.pf.ver) return hit.spots;
    const spots: Pt[] = [], head = end ? S.len : 0, out = end ? 1 : -1, from = this.to(S, head + out * 1.2, 0);
    for (let row = 0; row < 4 && spots.length < 24; row++) {
      const r = K.guard.arc + row * K.row, n = 7 + row * 3;
      // 가운데부터 양옆으로
      for (let i = 0; i < n; i++) {
        const k = (i % 2 ? 1 : -1) * Math.ceil(i / 2), a = (k / (n - 1)) * Math.PI * 0.94, p = this.to(S, head + out * Math.cos(a) * r, Math.sin(a) * (S.hw + r * 0.75));
        if (!this.wade(...p) && !this.gap(from[0], from[1], p[0], p[1]) && !this.blocked(...p)) spots.push(p);
      }
    }
    this.arcs.set(key, { ver: this.pf.ver, spots });
    return spots;
  }
  private ring(id: number, S: BridgeShape, own: Man[], foes: Man[], dt: number) {
    for (const end of [0, 1] as const) {
      const head = end ? S.len : 0, out = end ? 1 : -1, here = own.filter((m) => (m.at - head) * out > -0.4 && (m.at - head) * out < 14 && this.holding(m.s));
      if (!here.length) continue;
      const come = foes.filter((m) => m.on || (m.at - head) * out < -S.len + 1), out0 = foes.some((m) => (m.at - head) * out > 1.5 && !m.on);
      // 이미 건너온 적이 있으면 보통처럼 싸운다
      if (!come.length || out0) continue;
      const dist = (m: Man) => Math.hypot((m.at - head) * out, m.v);
      const spots = this.arc(id, S, end);
      here.sort((p, q) => dist(p) - dist(q)).slice(0, spots.length).forEach((m, i) => {
        const reach = this.mil.stat(m.s.unit, 'reach');
        if (come.some((e) => Math.hypot(e.u.x - m.u.x, e.u.z - m.u.z) < reach + 0.7)) return;
        this.bench.add(m.u.id);
        this.stand(m.u, m.s, spots[i], null, this.to(S, head - out * 2, 0), dt, 0.5);
      });
    }
  }

  // ── 부대의 일 ────────────────────────

  /** 다리 헐기 · 태우기 (돌려주는 글 = 안 되는 까닭, 되면 null) */
  order(squads: number[], act: 'cut' | 'burn', id: number): string | null {
    const b = this.bridges.get(id), S = this.bridges.shape(id), L = squads.map((q) => this.sq(q)).filter((s): s is SquadState => !!s && !s.rout && s.members.length > 0);
    if (!b || !S || !this.bridges.done(b)) return '서 있는 다리가 아님';
    if (!L.length) return '보낼 부대가 없음';
    if (act === 'burn' && !bridgeDef(b.kind).fire) return '돌다리는 타지 않음 — 헐어야 한다';
    if (act === 'burn' && b.burn) return '이미 불타는 중';
    for (const s of L) this.begin(s, { act, id, back: this.keep(s) });
    return null;
  }
  private keep(s: SquadState): Job['back'] { return s.target || s.faction ? { x: s.x, z: s.z, ...(s.target ? { target: s.target } : {}) } : undefined; }
  private begin(s: SquadState, j: Job) { s.bridge = j; s.ordered = true; s.target = undefined; s.wall = undefined; s.siege = undefined; }
  /** 이 다리에서 하던 부대 일을 거둔다 */
  callOff(id: number) { for (const s of this.state.squads) if (s.bridge?.id === id && s.bridge.act !== 'seize') this.finish(s); }
  private finish(s: SquadState) {
    const j = s.bridge, k = j?.back;
    s.bridge = undefined;
    if (k) { s.x = k.x; s.z = k.z; s.target = k.target; } else { const c = this.mil.centroid(s); s.x = c[0]; s.z = c[1]; }
    this.looked.delete(s.id);
  }
  /** 걸어서 닿는 가까운 다리머리 (0 a · 1 b, 둘 다 못 가면 null) */
  private nearEnd(c: Pt, S: BridgeShape): 0 | 1 | null {
    const L = ([0, 1] as const).map((e) => ({ e, p: this.to(S, e ? S.len + 1 : -1, 0) })).sort((p, q) => Math.hypot(p.p[0] - c[0], p.p[1] - c[1]) - Math.hypot(q.p[0] - c[0], q.p[1] - c[1]));
    return L.find((q) => this.pf.byLand(c, q.p, 'foot'))?.e ?? null;
  }

  private job(s: SquadState, j: Job, dt: number) {
    if (s.rout || !s.members.length) { s.bridge = undefined; return; }
    if (j.act === 'seize') { this.seize(s, j, dt); return; }
    const b = this.bridges.get(j.id), S = this.bridges.shape(j.id);
    if (!b || !S || b.down) { this.finish(s); return; }
    if (j.act === 'lay') { if (this.bridges.done(b)) this.finish(s); else this.laying(s, j, b, S, dt); return; }
    if (!this.bridges.done(b) || (j.act === 'burn' && b.burn)) { this.finish(s); return; }
    if (j.side === undefined) {
      const c = this.mil.centroid(s), e = this.nearEnd(c, S);
      j.far = j.act === 'burn' && (e === null || this.mil.stat(s.unit, 'reach') > 8 || this.foeNear(this.to(S, e ? S.len : 0, 0), s, 9));
      if (e === null && !j.far) { if (!s.faction) this.say('다리에 닿을 길이 없습니다'); this.finish(s); return; }
      j.side = e ?? (this.local(S, c[0], c[1])[0] > S.len / 2 ? 1 : 0);
    }
    if (j.far) { this.arrows(s, j, b, S, dt); return; }
    const L = this.men(s).filter((u) => !this.combat.fighting(u.id)), cap = j.act === 'cut' ? K.cut.men : K.torch.men, at = this.atHead(b.id, L, s, j.side, S, cap, j.act === 'cut' ? null : 'set', dt);
    if (j.act === 'cut') {
      if (!at.length) return;
      if (!b.take) this.bridges.takeDown(b.id, 'cut');
      if (b.by === undefined) this.bridges.assign(b.id, s.id);
      this.bridges.work(b.id, at.length * K.cut.power, dt);
      return;
    }
    for (const u of at) this.torches.push([u.x, u.z]);
    if (at.length) j.t = (j.t ?? 0) + dt;
    if ((j.t ?? 0) >= K.torch.sec / bridgeDef(b.kind).fire) { this.bridges.ignite(b.id, j.side ? S.len : 0); this.finish(s); }
  }
  /** 다리머리에서 일하는 자리: 양옆부터, 마른 땅만 */
  private headSpots(id: number, S: BridgeShape, side: 0 | 1): Pt[] {
    const key = `${id}:w${side}`, hit = this.arcs.get(key);
    if (hit && hit.ver === this.pf.ver) return hit.spots;
    const spots: Pt[] = [], g = side ? 1 : -1, head = side ? S.len : 0, from = this.to(S, head + g * 0.6, 0);
    for (let k = 0; k < 7 && spots.length < 12; k++) for (const v of [S.hw + 0.5, -S.hw - 0.5, S.hw - 0.5, 0.5 - S.hw]) {
      if (S.hw < 0.9 && Math.abs(v) < S.hw) continue;
      const p = this.to(S, head + g * (0.35 + k * 0.95), v);
      if (!this.wade(...p) && !this.gap(from[0], from[1], p[0], p[1]) && !this.blocked(...p)) spots.push(p);
    }
    if (!spots.length) spots.push(from);
    this.arcs.set(key, { ver: this.pf.ver, spots });
    return spots;
  }
  /** 다리머리 양옆에 서서 일하는 사람 (닿은 사람들). 나머지는 뒤에서 바깥을 보고 지킨다 */
  private atHead(id: number, L: UnitStateData[], s: SquadState, side: 0 | 1, S: BridgeShape, most: number, act: string | null, dt: number): UnitStateData[] {
    const g = side ? 1 : -1, head = side ? S.len : 0, out: UnitStateData[] = [], spots = this.headSpots(id, S, side), rear = this.arc(id, S, side), cap = Math.min(most, spots.length);
    L.forEach((u, i) => {
      if (i >= cap) { const p = rear[rear.length - 1 - ((i - cap) % Math.max(1, rear.length))] ?? spots[0]; this.stand(u, s, p, null, [p[0] + g * S.dir[0] * 4, p[1] + g * S.dir[1] * 4], dt, 1); return; }
      if (this.stand(u, s, spots[i], act ?? ACTS[i % ACTS.length], this.to(S, head - g * 0.8, 0), dt, 0.9)) out.push(u);
    });
    return out;
  }
  private foeNear([x, z]: Pt, s: SquadState, r: number) { return this.state.units.some((u) => u.soldier && !u.fallen && hostile(u.faction, s.faction) && Math.hypot(u.x - x, u.z - z) < r); }

  /** 불화살: 사거리 안에서 다리를 쏜다 (공성 때처럼 누구나 활을 든다) */
  private arrows(s: SquadState, j: Job, b: BridgeState, S: BridgeShape, dt: number) {
    const A = K.arrow, L = this.men(s).filter((u) => !this.combat.fighting(u.id)), c = this.mil.centroid(s), fire = bridgeDef(b.kind).fire;
    const near = (x: number, z: number): Pt => this.to(S, Math.max(S.s0, Math.min(S.s1, this.local(S, x, z)[0])), 0);
    const p0 = near(...c), d = Math.hypot(c[0] - p0[0], c[1] - p0[1]) || 1, nx = (c[0] - p0[0]) / d, nz = (c[1] - p0[1]) / d;
    let on = 0;
    L.forEach((u, i) => {
      const q = near(u.x, u.z), k = (i % A.men) - (Math.min(L.length, A.men) - 1) / 2, r = A.range - 5 + Math.floor(i / A.men) * 1.5;
      if (Math.hypot(u.x - q[0], u.z - q[1]) > A.range) { this.stand(u, s, [p0[0] + nx * r - nz * k * 1.5, p0[1] + nz * r + nx * k * 1.5], null, p0, dt, 0.8); this.shots.delete(u.id); return; }
      if (i >= A.men) { this.stand(u, s, [u.x, u.z], null, p0, dt); return; }
      on++;
      this.stand(u, s, [u.x, u.z], null, q, dt);
      let f = this.shots.get(u.id);
      if (!f) this.shots.set(u.id, (f = { t: simRandom() * A.interval, hit: false }));
      const C = COMBAT.strike, sp = strikeSpeed(u.seed ?? u.id), T = (f.t += dt) - A.interval;
      u.weapon = FORT_DEFENSE.bow.weapon;
      if (T < 0) { u.action = 'guard'; return; }
      u.action = 'strike'; u.actT = T;
      if (!f.hit && T >= C.windup * sp) {
        f.hit = true;
        const e = this.to(S, S.s0 + simRandom() * Math.max(0.5, S.s1 - S.s0), (simRandom() - 0.5) * S.hw * 1.6), y = S.yAt(...e);
        this.bus.emit('siege:missile', { kind: 'fire', ax: u.x, ay: this.combat.heightAt(u.x, u.z) + 1.3, az: u.z, bx: e[0], by: y + 0.05, bz: e[1] });
        if (simRandom() < A.chance * fire) this.bridges.ignite(b.id, this.local(S, e[0], e[1])[0]);
      }
      if (T >= (C.windup + C.recover) * sp) { f.t = 0; f.hit = false; }
    });
    // 물에 막혀 닿지 못하면 그만둔다
    if (!on && (j.t = (j.t ?? 0) + dt) > 60) { if (!s.faction) this.say('불화살이 닿는 곳까지 갈 수 없습니다'); this.finish(s); }
  }

  // ── 임시 다리 ────────────────────────

  /**
   * 부대가 goal로 건너가게 임시 다리를 놓는다 (섶다리, 물이 넓거나 깊으면 배다리). 놓는 동안 부대는 멈춘다.
   * 돌려주는 글 = 안 되는 까닭, 되면 null
   */
  lay(squads: number[], x: number, z: number): string | null {
    const L = squads.map((q) => this.sq(q)).filter((s): s is SquadState => !!s && !s.rout && s.members.length > 0), T = K.temp;
    if (!L.length) return '보낼 부대가 없음';
    const f = L[0].faction;
    if (!this.tech(f, T.tech)) return '임시 다리는 \'나루와 배다리\'를 익혀야 놓는다';
    const p = this.site(this.mil.centroid(L[0]), [x, z]);
    if (typeof p === 'string') return p;
    const wood = this.woodFor(p.kind, p.len);
    if (!this.timber(f, wood, false)) return `통나무가 모자람 (${wood} 필요)`;
    const id = this.bridges.build(p.kind, p.a, p.b, false, { squad: L[0].id, faction: f });
    if (id < 0) return '이 자리에는 놓을 수 없음';
    this.timber(f, wood, true);
    for (const s of L) this.begin(s, { act: 'lay', id, side: 0, back: { x, z, ...(s.target ? { target: s.target } : {}) } });
    return null;
  }
  woodFor(kind: BridgeId, len: number) { return Math.ceil((K.temp.wood[kind] ?? 1) * len); }
  /** c에서 goal로 갈 때 처음 막히는 깊은 물의 임시 다리 자리 (a = 이쪽) */
  site(c: Pt, goal: Pt): BridgeOption | string {
    const L = Math.hypot(goal[0] - c[0], goal[1] - c[1]) || 1, dx = (goal[0] - c[0]) / L, dz = (goal[1] - c[1]) / L, T = K.temp;
    let s0 = -1, s1 = L;
    for (let s = 0; s <= L; s += 1.5) { const deep = this.wade(c[0] + dx * s, c[1] + dz * s) === 3; if (deep && s0 < 0) s0 = s; else if (!deep && s0 >= 0) { s1 = s; break; } }
    if (s0 < 0) return '그 사이에 막힌 물이 없음 — 걸어서 갈 수 있다';
    const mid = (s0 + s1) / 2, good: { o: BridgeOption; d: number }[] = [];
    let why = '';
    for (let k = 0; k <= T.near[0]; k += T.near[1]) for (const g of k ? [1, -1] : [1]) {
      if (good.length >= 5) break;
      // 물가를 따라 옮겨 가며 물을 찾는다
      const ox = c[0] - dz * k * g, oz = c[1] + dx * k * g;
      let m = -1;
      for (let s = mid, e = 1; Math.abs(s - mid) <= 40; s = mid + e * Math.ceil(Math.abs(s - mid) + (e > 0 ? 2 : 0)), e = -e) if (this.wade(ox + dx * s, oz + dz * s) === 3) { m = s; break; }
      if (m < 0) continue;
      const x = this.bridges.crossing([ox + dx * m, oz + dz * m], [dx, dz], 1.5);
      if (x.why && !/여울/.test(x.why)) { why ||= x.why; continue; }
      const kinds: BridgeId[] = x.wet <= T.seop.wet && x.depth <= T.seop.depth ? ['seop'] : ['bae', 'seop'];
      const o = kinds.map((q) => this.bridges.option(x, bridgeDef(q), undefined, true)).find((q) => q.ok);
      if (!o) { why ||= this.bridges.option(x, bridgeDef(kinds[0]), undefined, true).why; continue; }
      // 이쪽 머리가 a가 되게
      const near = Math.hypot(o.a[0] - c[0], o.a[1] - c[1]) <= Math.hypot(o.b[0] - c[0], o.b[1] - c[1]) ? o : { ...o, a: o.b, b: o.a };
      good.push({ o: near, d: Math.hypot(near.a[0] - c[0], near.a[1] - c[1]) + Math.hypot(near.b[0] - goal[0], near.b[1] - goal[1]) + near.len * 2 });
    }
    good.sort((p, q) => p.d - q.d);
    const out = (o: BridgeOption, g: number): Pt => { const [p, q] = g ? [o.b, o.a] : [o.a, o.b]; return [p[0] + ((p[0] - q[0]) / o.len) * 1.2, p[1] + ((p[1] - q[1]) / o.len) * 1.2]; };
    const can = good.filter((q) => this.pf.byLand(c, out(q.o, 0), 'foot'));
    return (can.find((q) => this.pf.byLand(out(q.o, 1), goal, 'foot')) ?? can[0])?.o ?? (why || '다리를 놓을 만한 물가가 없음');
  }
  private laying(s: SquadState, j: Job, b: BridgeState, S: BridgeShape, dt: number) {
    const T = K.temp, used = this.layers.get(b.id) ?? 0, L = this.men(s).filter((u) => !this.combat.fighting(u.id));
    const at = this.atHead(b.id, L, s, 0, S, Math.max(0, Math.min(8, T.men - used)), null, dt).length;
    this.layers.set(b.id, used + at);
    // 통나무를 나르고 줄을 당기는 사람까지 함께 일한다
    const hands = at ? Math.min(T.men - used, L.length) : 0;
    if (hands > 0) this.bridges.work(b.id, hands * T.power, dt);
    if (!at && (j.t = (j.t ?? 0) + dt) > 90) this.finish(s);
  }

  // ── 나루 ─────────────────────────────

  /** 나룻배 감추기 (side = 묶어 둘 쪽, 없으면 다시 띄운다) */
  hideBoat(uid: number, side: 0 | 1 | undefined): string | null {
    const b = this.state.building(uid);
    if (!b?.ferry || b.status !== 'complete') return '나루가 아님';
    if (this.ferries.taken(b)) return '적이 배를 차지하고 있음';
    this.ferries.hide(b, side);
    return null;
  }
  /** 적이 가까운 쪽의 반대편 (감출 쪽). 적이 없으면 움막 쪽 */
  safeSide(b: BuildingState): 0 | 1 {
    const S = this.ferries.shape(b)!, d = S.ends.map((e) => this.state.units.reduce((m, u) => (u.soldier && !u.fallen && hostile(u.faction, b.faction) ? Math.min(m, Math.hypot(u.x - e.at[0], u.z - e.at[1])) : m), Infinity));
    return Number.isFinite(Math.min(...d)) && d[0] < d[1] ? 1 : 0;
  }
  /** 이 부대가 나룻배를 빼앗거나 되찾으러 간다 */
  take(squads: number[], uid: number): string | null {
    const b = this.state.building(uid), L = squads.map((q) => this.sq(q)).filter((s): s is SquadState => !!s && !s.rout && s.members.length > 0);
    if (!b?.ferry || b.status !== 'complete') return '나루가 아님';
    if (!L.length) return '보낼 부대가 없음';
    if (this.ferries.holder(b) === (L[0].faction ?? '')) return '이미 우리가 쓰는 배';
    const side = this.dockFor(this.mil.centroid(L[0]), b);
    if (side === null) return '나루에 닿을 길이 없음';
    for (const s of L) this.begin(s, { act: 'seize', id: uid, side, back: this.keep(s) });
    return null;
  }
  private dockFor(c: Pt, b: BuildingState): 0 | 1 | null {
    const S = this.ferries.shape(b)!, L = ([0, 1] as const).filter((e) => this.pf.byLand(c, S.ends[e].at, 'foot'));
    return L.length ? L.sort((p, q) => Math.hypot(S.ends[p].at[0] - c[0], S.ends[p].at[1] - c[1]) - Math.hypot(S.ends[q].at[0] - c[0], S.ends[q].at[1] - c[1]))[0] : null;
  }
  private seize(s: SquadState, j: Job, dt: number) {
    const b = this.state.building(j.id), S = b && this.ferries.shape(b), F = K.ferry;
    if (!b || !S || this.ferries.holder(b) === (s.faction ?? '')) { this.finish(s); return; }
    const e = S.ends[j.side ?? 0], L = this.men(s).filter((u) => !this.combat.fighting(u.id));
    let at = 0;
    L.forEach((u, i) => {
      const a = (i / Math.max(1, L.length)) * Math.PI * 2, r = 1.6 + (i % 3) * 0.9, p: Pt = [e.at[0] + Math.cos(a) * r, e.at[1] + Math.sin(a) * r];
      this.stand(u, s, this.wade(...p) ? [e.at[0] + (i % 3) * 0.6, e.at[1]] : p, null, [S.a[0] + (S.b[0] - S.a[0]) / 2, S.a[1] + (S.b[1] - S.a[1]) / 2], dt, 1.6);
      if (Math.hypot(u.x - e.at[0], u.z - e.at[1]) < F.reach) at++;
    });
    if (at < Math.min(F.men, L.length) || !at) return;
    // 배가 이쪽에 닿아 있고 지키는 병사가 곁에 없어야 빼앗는다. 건너편에 묶여 있으면 어쩌지 못한다
    const here = this.ferries.sideOf(b) === (j.side ?? 0), guard = this.foeNear(e.at, s, F.reach);
    j.t = (j.t ?? 0) + (here && !guard ? dt : 0);
    if (j.t >= F.seize) { this.ferries.capture(b, s.faction ?? 'player'); this.bus.emit('ferry:taken', { uid: b.uid, faction: s.faction }); this.finish(s); return; }
    if (!here || guard) { const L2 = this.looked.get(s.id); if (L2) { L2.lost += dt; if (L2.lost > F.seize * 3) { L2.lost = 0; if (!s.faction) this.say('배가 건너편에 있어 빼앗지 못합니다'); this.finish(s); this.looked.set(s.id, { ...L2, lost: K.plan.swim, at: this.clock }); } } else this.looked.set(s.id, { at: this.clock, ver: -1, gx: 0, gz: 0, ok: false, lost: 0 }); }
  }

  // ── 물에 막힌 다른 세력 부대 ─────────

  private goalOf(s: SquadState, c: Pt): Pt | null {
    if (s.target?.kind === 'squad') { const e = this.sq(s.target.id); return e ? this.mil.centroid(e) : null; }
    if (s.target?.kind === 'building') { const b = this.state.building(s.target.id); return b ? this.combat.edgePoint(b, c[0], c[1]) : null; }
    return s.withdraw && s.base ? [s.base[0], s.base[1]] : s.ordered ? [s.x, s.z] : null;
  }
  private turn = 0;
  /** 한 틱에 부대 하나씩 살핀다 */
  private scout() {
    const L = this.state.squads, n = L.length;
    for (let k = 0; k < n; k++) {
      const s = L[(this.turn = (this.turn + 1) % n)];
      if (!s.faction || s.faction === 'player' || s.bridge || s.rout || s.siege != null || !s.members.length) continue;
      const w = this.looked.get(s.id);
      if (w && this.clock - w.at < K.plan.every) continue;
      this.plan(s, w);
      return;
    }
  }
  private plan(s: SquadState, w: { ver: number; gx: number; gz: number; ok: boolean; lost: number } | undefined) {
    const c = this.mil.centroid(s), g = this.goalOf(s, c);
    if (!g || Math.hypot(g[0] - c[0], g[1] - c[1]) < 6) { this.looked.set(s.id, { at: this.clock, ver: -1, gx: 0, gz: 0, ok: true, lost: 0 }); return; }
    // 지난번에 닿던 길이 그대로면 다시 셈하지 않는다
    const same = w?.ok && w.ver === this.pf.ver && Math.hypot(w.gx - g[0], w.gz - g[1]) < 8, ok = same || !!this.pf.find(c[0], c[1], g[0], g[1], 'foot', true, s.faction);
    const now = { at: this.clock, ver: this.pf.ver, gx: g[0], gz: g[1], ok, lost: ok ? 0 : w?.lost ?? 0 };
    this.looked.set(s.id, now);
    if (ok) { delete s.swim; return; }
    if (s.swim) return;
    // 곁의 같은 편이 이미 길을 내고 있으면 함께 한다
    const mate = this.state.squads.find((q) => q !== s && q.faction === s.faction && (q.bridge?.act === 'lay' || q.bridge?.act === 'seize') && Math.hypot(...((m) => [m[0] - c[0], m[1] - c[1]])(this.mil.centroid(q)) as Pt) < 90);
    if (mate) { this.begin(s, { act: mate.bridge!.act, id: mate.bridge!.id, side: mate.bridge!.side, back: this.keep(s) }); return; }
    if (now.lost < K.plan.swim) {
      const f = this.ferries.list().filter((b) => b.status === 'complete' && b.ferry!.hide === undefined && this.ferries.holder(b) !== s.faction).map((b) => ({ b, e: this.dockFor(c, b) })).find((q) => q.e !== null && this.pf.byLand(this.ferries.shape(q.b)!.ends[q.e ? 0 : 1].at, g, 'foot'));
      if (f && this.take([s.id], f.b.uid) === null) return;
      if (this.lay([s.id], g[0], g[1]) === null) { this.bus.emit('war:temp', { faction: s.faction! }); return; }
    }
    now.lost += K.plan.every;
    if (now.lost > K.plan.swim) s.swim = true;
  }

  /** 쳐들어온 부대들 가운데 하나를 우리 나무 다리를 끊으러 보낸다 (제가 건널 다리는 놔둔다). 보낸 부대와 다리 */
  raid(squads: number[], hall: Pt): { squad: number; id: number } | null {
    if (squads.length < K.raid.squads || simRandom() > K.raid.chance) return null;
    const s = this.sq(squads[squads.length - 1]);
    if (!s) return null;
    const c = this.mil.centroid(s), way = this.pf.find(c[0], c[1], hall[0], hall[1], 'foot', true, s.faction) ?? [];
    const L = this.bridges.list.filter((b) => !b.faction && this.bridges.open(b) && bridgeDef(b.kind).fire > 0).map((b) => ({ b, S: this.bridges.shape(b.id)! }))
      .filter(({ S }) => Math.hypot((S.a[0] + S.b[0]) / 2 - hall[0], (S.a[1] + S.b[1]) / 2 - hall[1]) < K.raid.reach && !crosses(way, S))
      .sort((p, q) => Math.hypot(p.S.a[0] - c[0], p.S.a[1] - c[1]) - Math.hypot(q.S.a[0] - c[0], q.S.a[1] - c[1]));
    const t = L.find(({ S }) => this.nearEnd(c, S) !== null);
    return t && this.order([s.id], 'burn', t.b.id) === null ? { squad: s.id, id: t.b.id } : null;
  }

  // ── 뒤처리 ───────────────────────────

  /** 맡은 부대가 사라졌거나 다른 명령을 받은 다리 일 */
  private orphans() {
    for (const b of [...this.bridges.list]) {
      if (b.faction && !this.state.squads.some((s) => s.faction === b.faction && s.members.length)) { delete b.faction; this.bus.emit('bridges:changed', { ids: [b.id] }); }
      if (b.by === undefined) continue;
      const act = b.stage !== undefined ? 'lay' : 'cut', L = this.state.squads.filter((s) => s.bridge?.id === b.id && s.bridge.act === act && s.members.length && !s.rout);
      if (L.some((s) => s.id === b.by)) continue;
      if (L.length) { this.bridges.assign(b.id, L[0].id); continue; }
      this.bridges.assign(b.id, undefined);
      if (act === 'lay') this.bridges.remove(b.id);
      else if (b.take && this.bridges.stopTake(b.id)) this.bridges.fell(b.id, 'cut');
    }
  }

  /** 우리 다리를 인부가 태운다: 다리 위 사람이 내려온 뒤 불을 놓는다 */
  torch(id: number): string | null {
    const b = this.bridges.get(id);
    if (!b || !this.bridges.done(b)) return '서 있는 다리가 아님';
    if (b.faction) return '적이 놓은 다리 — 병사를 보내야 한다';
    if (!bridgeDef(b.kind).fire) return '돌다리는 타지 않음 — 헐어야 한다';
    if (b.burn || this.lit.has(id)) return '이미 불을 놓는 중';
    this.lit.set(id, 0);
    return null;
  }
  private workers(dt: number) {
    for (const [id, t] of this.lit) {
      const b = this.bridges.get(id), S = this.bridges.shape(id);
      if (!b || !S || !this.bridges.done(b)) { this.lit.delete(id); continue; }
      this.lit.set(id, t + dt);
      if (t + dt < K.torch.sec || (this.bridges.busy(S) && t < K.torch.sec * 4)) continue;
      this.lit.delete(id);
      this.bridges.ignite(id, 0);
    }
  }
  /** 형편 글 (패널·깃발) */
  jobText(s: SquadState): string {
    const j = s.bridge;
    return !j ? '' : { cut: '다리 헐기', burn: '다리 태우기', lay: '임시 다리', seize: '배 빼앗기' }[j.act];
  }
}
/** 이 경로가 다리 위를 지나는가 */
export const crosses = (p: Pt[], S: { on(x: number, z: number): boolean }) => p.some((b, i) => {
  if (!i) return false;
  const a = p[i - 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
  for (let k = 0; k <= n; k++) if (S.on(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n)) return true;
  return false;
});
