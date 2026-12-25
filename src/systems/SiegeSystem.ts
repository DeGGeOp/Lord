import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { hostile, COMBAT, strikeSpeed } from '../data/combat';
import { ECONOMY } from '../data/economy';
import { ENGINES, SIEGE, engineDef, type EngineId } from '../data/siege';
import { FORT_DEFENSE, FORT_PARTS, FORT_RULES, fortDef } from '../data/walls';
import type { BuildingState } from '../entities/Building';
import type { FortLine } from '../entities/Fort';
import type { SiegeCamp, SiegeEngine } from '../entities/Siege';
import type { SquadState } from '../entities/Squad';
import type { UnitStateData } from '../entities/Unit';
import type { CombatSystem } from './CombatSystem';
import { fortProfile, type FortSystem } from './FortSystem';
import type { MilitarySystem } from './MilitarySystem';
import { walk } from './Movement';
import type { WallTopSystem } from './WallTopSystem';

export type P3 = [number, number, number];
/** 떠 있는 돌 (투석기): 떨어질 때 판정 */
interface Shot { t: number; x: number; z: number; camp: number; fort: number; s: number; gate?: number; on: boolean; dmg: number; men: number; r: number }
type Job = { k: 'build'; e: number; i: number } | { k: 'chop' } | { k: 'load'; seg: number; step: 'dig' | 'go' | 'drop'; t: number } | { k: 'storm'; e: number; i: number } | { k: 'fire'; i: number; t: number; hit?: boolean } | { k: 'hand'; i: number; t: number; hit?: boolean } | { k: 'open'; t: number } | { k: 'guard'; i: number };

/** 사람 자리 (무기 안쪽 좌표: x 오른쪽 · z 앞) — render/SiegeRenderer의 모양과 맞춘다 */
export function crewSpot(kind: EngineId, i: number, state: SiegeEngine['state']): { x: number; z: number; act: string } {
  const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
  switch (kind) {
    case 'bije': return state === 'move' || state === 'ready' ? { x: side * 0.42, z: -2 + i * 1.35, act: 'haul' } : { x: side * 0.5, z: -0.35 - row * 0.5, act: 'raise' };
    case 'unje': return { x: side * 0.62, z: -1.5 + row * 0.95, act: 'push' };
    case 'nucha': return { x: ((i % 4) - 1.5) * 0.62, z: -1.1 + Math.floor(i / 4) * 0.95, act: 'push' };
    case 'dangcha': return { x: side * 0.72, z: -1.6 + row * 1.0, act: state === 'act' ? 'log' : 'push' };
    case 'bunoncha': return { x: side * 0.7, z: -1 + row * 0.9, act: 'push' };
    case 'tuseokgi': return state === 'act' ? (i === 0 ? { x: 0.9, z: -3.4, act: 'set' } : { x: (((i - 1) % 4) - 1.5) * 0.75, z: 2.1 + Math.floor((i - 1) / 4) * 0.8, act: 'pull' }) : { x: side * 1.55, z: -1.6 + row * 0.8, act: 'push' };
    default: return { x: side * 0.7, z: -1 + row * 0.8, act: 'push' };
  }
}

/**
 * 공성 (data/siege). 공격 부대(squad.siege)를 진(SiegeCamp) 하나가 맡는다.
 * - prep: 성벽 앞 진에서 공성 무기를 만든다. 싣고 온 목재를 쓰고, 모자라면 둘레 나무를 베어 온다(그루터기가 남는다).
 * - fill: 넘을 구간·성문 앞 해자를 흙으로 메운다 (병사가 흙을 지고 오가거나, 분온차 안에 숨어서).
 * - assault: 무기를 밀고 가서 쓴다. 사다리·운제·공성탑으로 통로에 올라 싸우고, 모이면 등성 계단으로 내려가 성문을 안에서 연다.
 *   당차는 성문을 치고, 투석기는 구간을 무너뜨린다. 불화살은 목책·성문·초가지붕에. 목책과 성문은 병사가 무기로도 부순다.
 * - in: 성문이 열리거나 성벽이 무너지면 부대는 안으로 들어가 목표 건물을 친다.
 * 지키는 쪽: 활·돌·사다리 밀기는 WallTopSystem, 나가서 태우기(sortie)는 여기.
 */
export class SiegeSystem implements System {
  readonly name = 'siege';
  private byId = new Map<number, UnitStateData>();
  private mine = new Set<number>();
  private jobs = new Map<number, Job>();
  private shots: Shot[] = [];
  private sorties = new Map<number, { e: number; t: number; back: { f: number; s: number } | null; cd: number }>();
  private sortieAt = new Map<number, number>();
  /** 불붙은 지붕 (건물 uid → 남은 초) */
  readonly roofs = new Map<number, number>();
  private openT = new Map<number, number>();
  private plan = new Map<number, number>();
  private clock = 0;
  private cutAt = new Map<number, [number, number]>();

  groundAt: (x: number, z: number) => number = () => 0;
  slopeAt: (x: number, z: number) => number = () => 0;
  isWater: (x: number, z: number) => boolean = () => false;
  inBounds: (x: number, z: number) => boolean = () => true;
  /** 가까운 서 있는 나무 */
  trees: (x: number, z: number, r: number) => { id: number; x: number; z: number }[] = () => [];
  /** 나무를 벤다 (그루터기가 남는다) */
  fell: (id: number) => void = () => {};
  /** 세력이 이 연구를 끝냈나 */
  hasTech: (faction: string | undefined, tech: string) => boolean = () => true;
  /** 초가지붕 건물 (불화살이 붙는 곳) */
  thatched: (x: number, z: number, r: number) => BuildingState[] = () => [];
  /** 성 안 목표 (진의 goal이 없을 때) */
  goalOf: (l: FortLine) => BuildingState | undefined = () => undefined;
  onEnter: (c: SiegeCamp) => void = () => {};
  onLift: (c: SiegeCamp, why: string) => void = () => {};
  notify: (msg: string, sec?: number) => void = () => {};

  constructor(private state: GameState, private bus: EventBus, private fort: FortSystem, private combat: CombatSystem, private mil: MilitarySystem, private top: WallTopSystem) {}

  get camps() { return this.state.siege.camps; }
  get engines() { return this.state.siege.engines; }
  engine(id: number | undefined) { return id == null ? undefined : this.engines.find((e) => e.id === id); }
  camp(id: number | undefined) { return id == null ? undefined : this.camps.find((c) => c.id === id); }
  private unit(id: number) { return this.byId.get(id); }
  /** 다른 시스템이 움직이지 않는다 */
  controls(u: UnitStateData) { return !!u.climb || u.engine != null || this.mine.has(u.id); }
  /** 싸울 상대를 찾지 않는다 (미는 중·오르는 중) */
  busy(u: UnitStateData) { return !!u.climb || u.engine != null; }

  // ── 진 ──

  /** 진을 친다 → 진 id (안 되면 null) */
  /** AI 진이 총공격할까: go 친다 · wait 굶기며 기다린다 · leave 물러난다 (main이 팔도 셈으로 잇는다) */
  mayAssault: (c: SiegeCamp, l: FortLine) => 'go' | 'wait' | 'leave' = () => 'go';
  startCamp(squads: SquadState[], l: FortLine, s: number, o: { faction?: string; auto?: boolean; raid?: boolean; goal?: number; ready?: EngineId[]; wood?: number; fire?: boolean } = {}): number | null {
    if (!squads.length) return null;
    const old = this.camps.find((c) => c.fort === l.id && squads.some((q) => q.siege === c.id));
    if (old) { old.s = this.fort.wrap(l, s); for (const q of squads) if (q.siege !== old.id) this.join(q, old); return old.id; }
    const men = squads.reduce((a, q) => a + q.members.length, 0);
    // 진 자리: 성벽 바깥 campDist — 물·맵 밖·가파른 곳을 피해 옆으로 옮긴다
    const D = o.raid ? 26 : SIEGE.campDist;
    let at: [number, number] | null = null, as = s;
    for (const ds of [0, 6, -6, 12, -12, 20, -20, 30, -30, 45, -45]) for (const k of [1, 0.8, 1.2]) {
      if (at) break;
      const q = this.fort.wrap(l, s + ds), p = this.fort.off(l, q, D * k);
      if (this.inBounds(p[0], p[1]) && !this.isWater(p[0], p[1]) && this.slopeAt(p[0], p[1]) < 0.3 && !this.fort.around(p[0], p[1], true)) { at = p; as = q; }
    }
    if (!at) at = this.fort.off(l, s, D * 0.6);
    const c: SiegeCamp = { id: this.state.siege.nextId++, faction: o.faction ?? squads[0].faction, squads: [], x: at[0], z: at[1], fort: l.id, wood: o.wood ?? Math.round(men * SIEGE.woodPerMan), queue: [], phase: 'prep', auto: o.auto ?? false, s: as, t: 0, raid: o.raid, goal: o.goal, fire: o.fire };
    this.camps.push(c);
    c.men0 = men;
    for (const q of squads) this.join(q, c);
    if (c.auto) this.think(c, l, true);
    for (const k of o.ready ?? []) { this.spawn(c, l, k, true); const i = c.queue.indexOf(k); if (i >= 0) c.queue.splice(i, 1); }
    this.bus.emit('siege:phase', { camp: c.id, phase: 'prep' });
    return c.id;
  }
  /** 나중에 온 부대를 진에 더한다 */
  addTo(c: SiegeCamp, squads: SquadState[]) { for (const q of squads) if (q.siege !== c.id) { this.join(q, c); c.men0 = (c.men0 ?? 0) + q.members.length; c.wood += Math.round(q.members.length * SIEGE.woodPerMan); } }
  private join(q: SquadState, c: SiegeCamp) { q.siege = c.id; q.target = undefined; q.wall = undefined; q.ordered = true; if (!c.squads.includes(q.id)) c.squads.push(q.id); }
  /** 만들 무기 더하기 (안 되면 까닭) */
  order(c: SiegeCamp, k: EngineId): string | null {
    const d = ENGINES[k];
    if (d.soon) return '아직 만들 수 없음';
    if (d.tech && !this.hasTech(c.faction, d.tech)) return '아직 연구하지 않음';
    if (c.phase === 'in') return '이미 성안으로 들어감';
    c.queue.push(k);
    return null;
  }
  assault(c: SiegeCamp): string | null {
    const l = this.fort.line(c.fort);
    if (!l) return '성벽 없음';
    if (c.phase !== 'prep') return '이미 공격하는 중';
    this.phase(c, this.toFill(c, l).length ? 'fill' : 'assault');
    return null;
  }
  lift(c: SiegeCamp, why = '진을 거둠') {
    for (const id of c.squads) { const s = this.state.squads.find((q) => q.id === id); if (s?.siege === c.id) { s.siege = undefined; for (const m of s.members) this.free(this.state.units.find((u) => u.id === m)); const z = this.mil.centroid(s); s.x = z[0]; s.z = z[1]; s.ordered = true; } }
    this.state.siege.camps = this.camps.filter((q) => q !== c);
    for (const e of this.engines) if (e.camp === c.id) { e.crew = []; if (e.state !== 'wreck') { e.state = e.state === 'build' ? 'wreck' : 'ready'; e.t = 0; } }
    this.bus.emit('siege:phase', { camp: c.id, phase: 'lift' });
    this.onLift(c, why);
  }
  private free(u: UnitStateData | undefined) { if (!u) return; this.jobs.delete(u.id); u.engine = undefined; u.fortAct = undefined; u.weapon = undefined; if (u.carry && u.carry.res === 'clay') u.carry = undefined; if (!u.climb) u.align = undefined; }
  private phase(c: SiegeCamp, p: SiegeCamp['phase']) {
    c.phase = p;
    for (const [id, j] of this.jobs) if (j.k !== 'storm' && c.squads.some((q) => this.state.squads.find((s) => s.id === q)?.members.includes(id))) this.jobs.delete(id);
    if (p === 'assault') this.aim(c);
    this.bus.emit('siege:phase', { camp: c.id, phase: p });
  }

  // ── 목표 자리 ──

  /** 무기마다 갈 자리를 정한다 */
  private aim(c: SiegeCamp) {
    const l = this.fort.line(c.fort)!;
    const mine = this.engines.filter((e) => e.camp === c.id && e.state !== 'wreck' && e.state !== 'build');
    const taken: number[] = mine.filter((e) => e.state !== 'ready' && e.s != null).map((e) => e.s!);
    for (const e of mine) {
      if (e.state !== 'ready') continue;
      const d = engineDef(e.kind);
      e.fort = l.id;
      if (d.use === 'ram') { const g = this.gateFor(c, l); if (!g) continue; e.gate = g.id; e.s = g.s; }
      else if (d.use === 'throw') { e.s = c.s; e.gate = undefined; const g = c.gate != null ? this.fort.gate(l, c.gate) : undefined; if (g && fortDef(l.type).topW > 0) { e.gate = g.id; e.s = g.s; } }
      else { const s = this.ladderSpot(l, c.s, taken, d.w); if (s == null) continue; e.s = s; taken.push(s); }
      e.state = 'move'; e.t = 0;
    }
  }
  private gateFor(c: SiegeCamp, l: FortLine) {
    const chosen = this.fort.gate(l, c.gate);
    if (chosen && chosen.hp !== 0) return chosen;
    return l.gates.filter((g) => g.hp !== 0 && g.stage >= 3).sort((a, b) => Math.abs(this.fort.delta(l, a.s, c.s)) + (a.ong ? 40 : 0) - Math.abs(this.fort.delta(l, b.s, c.s)) - (b.ong ? 40 : 0))[0];
  }
  /** 사다리를 걸 자리: 타구(여장 사이 틈)에 맞추고 성문·치·옹성·먼저 온 무기를 피한다 */
  ladderSpot(l: FortLine, s0: number, taken: number[], w: number): number | null {
    const L = this.fort.geo(l).len, P = fortDef(this.fort.typeAt(l, s0)).parapet?.len ?? 1.5;
    for (let k = 0; k < 24; k++) {
      const raw = this.fort.wrap(l, s0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.max(P, 3));
      const s = Math.min(L - 0.5, Math.max(0.5, Math.round(raw / P) * P));
      const seg = l.segs[this.fort.segAt(l, s)];
      if (!seg || seg.gate != null || !this.fort.blocks(l, seg)) continue;
      if (fortDef(l.type).topW > 0 && !this.fort.runAt(l, s)) continue;
      if (l.gates.some((g) => Math.abs(this.fort.delta(l, g.s, s)) < g.w / 2 + 3 + (g.ong ? FORT_PARTS.ongseong.r + 2 : 0))) continue;
      if (l.parts.some((p) => p.kind === 'chi' && Math.abs(this.fort.delta(l, p.s, s)) < FORT_PARTS.chi.w / 2 + w / 2 + 1.5)) continue;
      if (taken.some((t) => Math.abs(this.fort.delta(l, t, s)) < w / 2 + 2.4)) continue;
      const a = this.fort.off(l, s, 9), b = this.fort.off(l, s, 20);
      if (this.isWater(a[0], a[1]) || this.isWater(b[0], b[1]) || (w > 1 && this.slopeAt(a[0], a[1]) > 0.4)) continue;
      return s;
    }
    return null;
  }

  /** 해자를 메워야 할 구간들 */
  toFill(c: SiegeCamp, l: FortLine): number[] {
    if (!l.moat) return [];
    const out = new Set<number>(), L = this.fort.geo(l).len;
    const add = (s: number, w: number) => { for (const d of [-w, 0, w]) { let q = s + d; if (l.closed) q = this.fort.wrap(l, q); else q = Math.max(0, Math.min(L - 0.01, q)); const i = this.fort.segAt(l, q); if (this.fort.moatOpen(l, i) > 1 - SIEGE.fill.done) out.add(i); } };
    const taken: number[] = [];
    let any = false;
    for (const e of this.engines) {
      if (e.camp !== c.id || e.state === 'wreck' || e.state === 'build') continue;
      const d = engineDef(e.kind);
      if (d.use === 'ladder') { const s = e.s ?? this.ladderSpot(l, c.s, taken, d.w); if (s != null) { taken.push(s); add(s, d.w / 2 + 0.4); any = true; } }
      if (d.use === 'ram') { const g = this.gateFor(c, l); if (g) { add(g.s - (g.ong ? FORT_PARTS.ongseong.r + 3 : 0), 1.8); any = true; } }
    }
    if (!any) { const g = this.gateFor(c, l); if (g && !this.engines.some((e) => e.camp === c.id && e.kind === 'tuseokgi' && e.state !== 'wreck')) add(g.s, 1.6); }
    return [...out];
  }

  // ── AI ──

  /** 성벽에 맞는 무기를 고른다 (data/siege plan) */
  private think(c: SiegeCamp, l: FortLine, first = false) {
    const men = this.menOf(c).length, P = SIEGE.plan[this.fort.typeAt(l, c.s)], can = (k: EngineId) => !ENGINES[k].soon && (!ENGINES[k].tech || this.hasTech(c.faction, ENGINES[k].tech!));
    const type = this.fort.typeAt(l, c.s);
    if (c.raid) { if (first) { c.queue = Array.from({ length: Math.max(1, Math.min(3, Math.round(men / 5))) }, () => 'bije' as EngineId); c.fire = false; c.note = `${fortDef(type).name} — 비제 ${c.queue.length}개로 넘으려 함`; } return; }
    const n = Math.max(1, Math.min(SIEGE.ai.maxEngines, Math.ceil(men * SIEGE.ai.perMan)));
    const list: EngineId[] = [];
    if (l.moat && l.moat.prog > 0.3 && can('bunoncha') && n >= 3) list.push('bunoncha');
    for (const k of [...P.engines, ...P.engines]) { if (list.length >= n) break; if (can(k)) list.push(k); else if (ENGINES[k].use === 'ladder' && can('bije')) list.push('bije'); }
    if (!list.length) list.push('bije');
    c.queue = list;
    c.fire = P.fire;
    const g = this.gateFor(c, l);
    if (g) c.gate = g.id;
    const cnt = new Map<EngineId, number>();
    for (const k of list) cnt.set(k, (cnt.get(k) ?? 0) + 1);
    c.note = `${fortDef(type).name} 성벽 — ${[...cnt].map(([k, v]) => `${ENGINES[k].name} ${v}`).join(', ')}${P.fire ? ', 불화살' : ''}${l.moat ? ', 해자 먼저 메움' : ''}`;
  }

  // ── 매 틱 ──

  private menOf(c: SiegeCamp): UnitStateData[] {
    const out: UnitStateData[] = [];
    for (const id of c.squads) { const s = this.state.squads.find((q) => q.id === id); if (s?.siege === c.id) for (const m of s.members) { const u = this.byId.get(m) ?? this.state.units.find((q) => q.id === m); if (u && !u.fallen) out.push(u); } }
    return out;
  }

  update(dt: number): void {
    const st = this.state;
    if (!st.siege.camps.length && !st.siege.engines.length && !this.roofs.size && !this.sorties.size) { if (this.mine.size) this.mine.clear(); if (this.jobs.size) this.jobs.clear(); this.strays(dt); return; }
    this.clock += dt;
    this.byId.clear();
    for (const u of st.units) this.byId.set(u.id, u);
    this.mine.clear();
    for (const c of [...st.siege.camps]) this.tickCamp(c, dt);
    this.tickSorties(dt);
    for (const e of [...st.siege.engines]) this.tickEngine(e, dt);
    this.tickShots(dt);
    this.tickRoofs(dt);
    this.strays(dt);
    for (const id of this.jobs.keys()) if (!this.mine.has(id)) this.jobs.delete(id);
  }

  /** 사다리가 사라진 뒤 매달린 사람 */
  private strays(dt: number) {
    for (const u of this.state.units) {
      if (u.climb) this.climb(u, dt);
      else if (u.engine != null) { const e = this.engine(u.engine); if (!e || !e.crew.includes(u.id)) { u.engine = undefined; u.fortAct = undefined; } }
    }
  }

  private squadsOf(c: SiegeCamp) { return c.squads.map((id) => this.state.squads.find((s) => s.id === id)).filter((s): s is SquadState => !!s && s.siege === c.id && !s.rout && s.members.length > 0); }

  private tickCamp(c: SiegeCamp, dt: number) {
    c.t += dt;
    const l = this.fort.line(c.fort), squads = this.squadsOf(c);
    for (const id of c.squads) { const s = this.state.squads.find((q) => q.id === id); if (s?.rout && s.siege === c.id) { s.siege = undefined; for (const m of s.members) this.free(this.unit(m)); } }
    if (!squads.length || !l) { this.lift(c, squads.length ? '성벽이 사라짐' : '진이 무너짐'); return; }
    c.squads = squads.map((s) => s.id);
    // 성이 뚫렸거나 성문이 열렸다
    if (c.phase !== 'in' && l.closed && !this.fort.closable(l) && this.fort.progress(l) > 0.3) { this.enter(c, l); return; }
    const men: { u: UnitStateData; s: SquadState }[] = [];
    for (const s of squads) { s.ordered = true; s.x = c.x; s.z = c.z; for (const m of s.members) { const u = this.unit(m); if (u && !u.fallen) { men.push({ u, s }); this.mine.add(u.id); if (u.duty !== 'military') u.duty = 'military'; } } }
    if (c.auto && c.men0 && men.length < c.men0 * SIEGE.ai.giveUp) { this.lift(c, '사람을 많이 잃음'); return; }
    const p = this.fort.at(l, c.s);
    for (const s of squads) { s.dirX = -p.nx; s.dirZ = -p.nz; }
    // 싸우는 중인 사람은 CombatSystem이 맡는다
    const free = men.filter(({ u }) => !u.climb && u.engine == null && !u.wall && !this.combat.fighting(u.id));
    for (const { u } of men) if (this.combat.fighting(u.id) && !u.climb) { this.mine.delete(u.id); u.fortAct = undefined; this.jobs.delete(u.id); }
    const inside = free.filter(({ u }) => this.fort.inside(l, u.x, u.z)), out = free.filter((q) => !inside.includes(q));
    const tops = men.filter(({ u }) => u.wall && !u.climb && !this.combat.fighting(u.id));
    if (c.phase === 'prep') this.prep(c, l, out, dt);
    else if (c.phase === 'fill') this.fill(c, l, out, dt);
    else this.storm(c, l, out, dt);
    this.onTop(c, l, tops, men, dt);
    this.openGate(c, l, inside, dt);
  }

  /** 자리로 걸어가 동작하기. 서 있으면 참 */
  private stand(u: UnitStateData, s: SquadState, x: number, z: number, act: string | null, fx: number, fz: number, dt: number, tol = 0.45, mul = 1): boolean {
    const d = Math.hypot(u.x - x, u.z - z);
    if (d > tol) { u.state = 'wander'; u.action = undefined; u.align = undefined; if (u.fortAct !== 'haul') u.fortAct = undefined; walk(u, x, z, dt * this.mil.stat(s.unit, 'speed') * mul); return false; }
    u.state = 'work'; u.align = true; u.fx = fx; u.fz = fz;
    if (act) { u.fortAct = act; u.action = undefined; } else { u.fortAct = undefined; u.action = 'attention'; }
    return true;
  }

  // ── 준비: 무기 만들기 ──

  private spawn(c: SiegeCamp, l: FortLine, k: EngineId, ready = false) {
    const p = this.fort.at(l, c.s), d = engineDef(k);
    const used = this.engines.filter((e) => e.camp === c.id && (e.state === 'build' || e.state === 'ready'));
    let slot = 0;
    const at = (i: number): [number, number] => { const o = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 7; return [c.x + p.tx * o - p.nx * 7, c.z + p.tz * o - p.nz * 7]; };
    while (slot < 12) { const [x, z] = at(slot); if (!used.some((e) => Math.hypot(e.x - x, e.z - z) < 4.5) && !this.isWater(x, z)) break; slot++; }
    const [x, z] = at(slot);
    for (const t of this.trees(x, z, 3.5)) this.fell(t.id);
    const e: SiegeEngine = { id: this.state.siege.nextId++, kind: k, camp: c.id, x, z, rot: Math.atan2(-p.nx, -p.nz), state: ready ? 'ready' : 'build', stage: ready ? d.stages.length : 0, work: 0, hp: d.hp, crew: [], t: 0, cd: 0 };
    this.engines.push(e);
    return e;
  }

  private prep(c: SiegeCamp, l: FortLine, men: { u: UnitStateData; s: SquadState }[], dt: number) {
    const making = this.engines.filter((e) => e.camp === c.id && e.state === 'build');
    if (c.queue.length && making.length < SIEGE.buildAtOnce && c.wood >= engineDef(c.queue[0]).wood) { c.wood -= engineDef(c.queue[0]).wood; making.push(this.spawn(c, l, c.queue.shift()!)); }
    const needWood = c.queue.length > 0 && c.wood < engineDef(c.queue[0]).wood;
    // 일 나누기 (사람 차례 그대로 — 자리가 흔들리지 않게)
    const per = Math.max(2, Math.min(SIEGE.buildMen, Math.floor((men.length * (needWood ? 0.65 : 0.9)) / Math.max(1, making.length))));
    let k = 0;
    for (const e of making) {
      const d = engineDef(e.kind);
      let here = 0;
      const crew = men.slice(k, k + per);
      k += crew.length;
      crew.forEach(({ u, s }, i) => {
        const a = (i / Math.max(1, crew.length)) * Math.PI * 2 + 0.4, rx = d.w / 2 + 0.75, rz = d.len / 2 + 0.6;
        const [x, z] = this.toWorld(e, Math.cos(a) * rx, Math.sin(a) * rz * 0.85);
        const acts = e.stage === 0 ? ['axe', 'mallet', 'tap', 'axe'] : ['mallet', 'raise', 'tap', 'mallet'];
        if (this.stand(u, s, x, z, acts[i % 4], e.x, e.z, dt)) here++;
      });
      const st = d.stages[e.stage];
      if (st) e.work += (here * dt * SIEGE.workRate) / Math.max(1, d.labor * st.share);
      if (e.work >= 1) { e.work = 0; e.stage++; if (e.stage >= d.stages.length) { e.state = 'ready'; e.t = 0; this.bus.emit('siege:engine', { id: e.id, what: 'made' }); } }
    }
    // 나무 베기
    if (needWood) {
      let t = c.chop && this.trees(c.x, c.z, SIEGE.chop.r).find((q) => q.id === c.chop!.node);
      if (!t) { t = this.trees(c.x, c.z, SIEGE.chop.r).filter((q) => !this.fort.inside(l, q.x, q.z) && this.fort.nearest(l, q.x, q.z).d > 22).sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0]; c.chop = t ? { node: t.id, w: 0 } : undefined; }
      if (t && c.chop) {
        const cut = men.slice(k, k + 4); k += cut.length;
        let here = 0;
        cut.forEach(({ u, s }, i) => { const a = i * 1.9 + 0.5; if (this.stand(u, s, t!.x + Math.cos(a) * 1.05, t!.z + Math.sin(a) * 1.05, 'axe', t!.x, t!.z, dt, 0.7)) here++; });
        c.chop.w += (here * dt) / SIEGE.chop.labor;
        if (c.chop.w >= 1) { this.fell(t.id); c.wood += SIEGE.chop.wood; c.chop = undefined; }
      } else if (!making.length) { c.queue.shift(); } // 벨 나무가 없다
    }
    this.guard(c, l, men.slice(k), dt);
    // AI: 다 만들었으면 총공격 — 이길 만하지 않으면 진을 친 채 굶기기를 기다린다 (mayAssault, 팔도의 이길 셈)
    if (c.auto && ((!c.queue.length && !making.length) || c.t > SIEGE.ai.prepMax)) {
      if (Math.floor(c.t) === Math.floor(c.t - dt)) return; // 셈은 1초에 한 번
      const go = this.mayAssault(c, l);
      if (go === 'go') { c.queue = []; this.phase(c, this.toFill(c, l).length ? 'fill' : 'assault'); }
      else if (go === 'leave') this.lift(c, '군량이 떨어짐');
    }
  }

  /** 진 앞에 줄지어 서기 */
  private guard(c: SiegeCamp, l: FortLine, men: { u: UnitStateData; s: SquadState }[], dt: number, back = 0) {
    const p = this.fort.at(l, c.s), cols = Math.max(4, Math.ceil(Math.sqrt(men.length) * 1.8));
    men.forEach(({ u, s }, i) => {
      const r = Math.floor(i / cols), k = (i % cols) - (Math.min(cols, men.length - r * cols) - 1) / 2;
      const x = c.x + p.tx * k * 1.5 + p.nx * (r * 1.5 + back), z = c.z + p.tz * k * 1.5 + p.nz * (r * 1.5 + back);
      this.stand(u, s, x, z, null, x - p.nx * 5, z - p.nz * 5, dt, 0.6);
    });
  }

  // ── 해자 메우기 ──

  private fill(c: SiegeCamp, l: FortLine, men: { u: UnitStateData; s: SquadState }[], dt: number) {
    const segs = this.toFill(c, l);
    if (!segs.length) { for (const { u } of men) this.free(u); for (const e of this.engines) if (e.camp === c.id && e.kind === 'bunoncha' && e.state !== 'wreck' && e.state !== 'build') { e.state = 'ready'; e.t = 1e3; e.crew = []; } this.phase(c, 'assault'); return; }
    const sp = this.fort.moatSpan(l), cover = this.engines.find((e) => e.camp === c.id && e.kind === 'bunoncha' && e.state !== 'wreck' && e.state !== 'build');
    let list = men;
    if (cover) {
      const sg = l.segs[segs[0]];
      cover.fort = l.id; cover.s = (sg.s0 + sg.s1) / 2;
      if (cover.state === 'ready') { cover.state = 'move'; cover.t = 0; }
      list = this.staff(cover, men);
      if (cover.state === 'act') { cover.cd -= dt; if (cover.cd <= 0) { cover.cd = SIEGE.fill.load / Math.max(1, cover.crew.length); this.fort.fillMoat(l, segs[0], SIEGE.fill.perLoad * SIEGE.fill.cover); } }
    }
    // 흙 지고 오가기
    list.forEach(({ u, s }, i) => {
      let j = this.jobs.get(u.id);
      if (!j || j.k !== 'load' || !segs.includes(j.seg)) { j = { k: 'load', seg: segs[i % segs.length], step: u.carry?.res === 'clay' ? 'go' : 'dig', t: 0 }; this.jobs.set(u.id, j); }
      const sg = l.segs[j.seg], sm = (sg.s0 + sg.s1) / 2 + (((u.id * 7) % 5) - 2) * 0.55;
      if (j.step === 'dig') {
        const [x, z] = this.fort.off(l, sm + (((u.id * 3) % 7) - 3) * 1.1, sp.b + 11 + (u.id % 3));
        if (this.stand(u, s, x, z, 'dig', x + 1, z, dt, 0.8) && (j.t += dt) > 3) { j.step = 'go'; j.t = 0; u.carry = { res: 'clay', amt: 4 }; u.fortAct = undefined; }
      } else if (j.step === 'go') {
        const [x, z] = this.fort.off(l, sm, sp.b + 0.5), [fx, fz] = this.fort.off(l, sm, sp.c);
        u.fortAct = undefined;
        if (this.stand(u, s, x, z, null, fx, fz, dt, 0.7)) { j.step = 'drop'; j.t = 0; }
      } else {
        const [fx, fz] = this.fort.off(l, sm, sp.c);
        u.state = 'work'; u.align = true; u.fortAct = 'set'; u.action = undefined; u.fx = fx; u.fz = fz;
        if ((j.t += dt) > 0.9) { u.carry = undefined; u.fortAct = undefined; this.fort.fillMoat(l, j.seg, SIEGE.fill.perLoad); j.step = 'dig'; j.t = 0; this.jobs.set(u.id, { ...j, seg: segs[(segs.indexOf(j.seg) + 1) % segs.length] }); }
      }
    });
  }

  // ── 총공격 ──

  private storm(c: SiegeCamp, l: FortLine, men: { u: UnitStateData; s: SquadState }[], dt: number) {
    const mine = this.engines.filter((e) => e.camp === c.id && e.state !== 'wreck' && e.state !== 'build');
    for (const e of mine) if (e.state === 'ready' && e.t < 900) { this.aim(c); break; }
    let free = men;
    for (const e of mine) if (e.state !== 'ready') free = this.staff(e, free);
    const lads = mine.filter((e) => engineDef(e.kind).use === 'ladder' && (e.state === 'act' || e.state === 'raise'));
    const D = fortDef(this.fort.typeAt(l, c.s)), soft = D.topW <= 0;
    const rams = mine.some((e) => engineDef(e.kind).use === 'ram' && e.state !== 'ready');
    const g = this.gateFor(c, l);
    // 불화살
    if (c.fire) {
      const n = Math.min(Math.ceil(free.length * 0.4), 10);
      free.slice(0, n).forEach(({ u, s }, i) => this.fireArrow(c, l, u, s, i, n, dt));
      free = free.slice(n);
    }
    // 사다리 앞에 모여 차례로
    if (lads.length) {
      const q = free.slice(0, Math.max(lads.length * 6, Math.ceil(free.length * 0.75)));
      free = free.slice(q.length);
      q.forEach(({ u, s }, i) => {
        const e = lads[i % lads.length], k = Math.floor(i / lads.length), path = this.path(e, l);
        const [a, b] = [path[0], path[1]], dx = a[0] - b[0], dz = a[2] - b[2], dl = Math.hypot(dx, dz) || 1;
        const w = this.fort.at(l, e.s!);
        const row = Math.floor(k / 2), sd = k === 0 ? 0 : (k % 2 ? 1 : -1) * 0.55;
        const x = a[0] + (dx / dl) * (0.35 + row * 0.85) + w.tx * sd, z = a[2] + (dz / dl) * (0.35 + row * 0.85) + w.tz * sd;
        const here = this.stand(u, s, x, z, null, b[0], b[2], dt, 0.6);
        if (k === 0 && here && e.state === 'act' && (e.next ?? 0) <= 0) { e.next = engineDef(e.kind).climb!.every; u.climb = { e: e.id, d: 0, y: a[1] }; u.fortAct = 'climb'; this.jobs.delete(u.id); }
      });
    }
    // 맨손으로: 목책 · 성문 (당차가 없을 때)
    const waiting = mine.some((e) => e.state === 'move' && engineDef(e.kind).use === 'ladder');
    if (free.length && (soft || (g && !rams && !waiting && !lads.length))) {
      const at = g && (!soft || Math.abs(this.fort.delta(l, g.s, c.s)) < 30) ? g : null;
      const n = Math.min(free.length, at ? 6 : 12);
      const s0 = at ? at.s : (this.ladderSpot(l, c.s, [], 1) ?? c.s);
      free.slice(0, n).forEach(({ u, s }, i) => this.hack(l, u, s, at?.id, at ? s0 + ((i % 3) - 1) * 0.95 : s0 + (i - (n - 1) / 2) * 0.85, at ? Math.floor(i / 3) * 0.9 : 0, dt));
      free = free.slice(n);
    }
    // 나머지는 활이 닿지 않는 곳에서 기다린다
    this.guard(c, l, free, dt);
    // 무기도 사다리도 없으면 다시 만들거나 물러난다
    if (c.auto && !mine.some((e) => e.state !== 'ready' || e.t < 900) && !soft && c.t > 30) { c.t = 0; if (this.menOf(c).length >= 5) { this.think(c, l, true); this.phase(c, 'prep'); } else this.lift(c, '사람이 모자라 물러남'); }
  }

  /** 무기에 사람 붙이기 → 남은 사람 */
  private staff(e: SiegeEngine, men: { u: UnitStateData; s: SquadState }[]) {
    // 걸어 놓은 사다리·다리는 둘이 붙들고 나머지는 오른다
    const d = engineDef(e.kind), hold = d.use === 'ladder' && (e.state === 'act' || (e.kind === 'bije' && e.state === 'raise'));
    const need = hold ? 2 : d.crew;
    e.crew = e.crew.filter((id) => { const u = this.unit(id); return !!u && !u.fallen && u.engine === e.id && !u.climb; });
    while (e.crew.length > need) { const u = this.unit(e.crew.pop()!); if (u) { u.engine = undefined; u.fortAct = undefined; u.align = undefined; } }
    // 곁에 적이 있으면 붙이지 않는다 (싸운다)
    if (this.threat(e)) { for (const id of e.crew) { const u = this.unit(id); if (u) { u.engine = undefined; u.fortAct = undefined; u.align = undefined; } } e.crew = []; return men; }
    let rest = men;
    if (e.crew.length < need && men.length) {
      const near = [...men].sort((a, b) => Math.hypot(a.u.x - e.x, a.u.z - e.z) - Math.hypot(b.u.x - e.x, b.u.z - e.z)).slice(0, need - e.crew.length);
      for (const { u } of near) { u.engine = e.id; e.crew.push(u.id); this.jobs.delete(u.id); if (u.carry?.res === 'clay') u.carry = undefined; }
      rest = men.filter((m) => !near.includes(m));
    }
    return rest;
  }
  private threat(e: SiegeEngine) {
    const f = this.camp(e.camp)?.faction;
    for (const s of this.state.squads) if (hostile(s.faction, f) && !s.wall) for (const id of s.members) { const u = this.unit(id); if (u && !u.fallen && !u.wall && Math.hypot(u.x - e.x, u.z - e.z) < 6 && !this.combat.barrier(u.x, u.z, e.x, e.z)) return true; }
    return false;
  }

  /** 불화살: 목책·성문·초가지붕에 */
  private fireArrow(c: SiegeCamp, l: FortLine, u: UnitStateData, s: SquadState, i: number, n: number, dt: number) {
    const F = SIEGE.fire, sa = this.fort.wrap(l, c.s + (i - (n - 1) / 2) * 1.6), [x, z] = this.fort.off(l, sa, F.range - 3), w = this.fort.at(l, sa);
    let j = this.jobs.get(u.id);
    if (!j || j.k !== 'fire') { j = { k: 'fire', i, t: Math.random() * F.interval }; this.jobs.set(u.id, j); }
    if (!this.stand(u, s, x, z, null, w.x, w.z, dt, 0.7)) { u.weapon = undefined; return; }
    const S = COMBAT.strike, sp = strikeSpeed(u.seed ?? u.id);
    u.weapon = FORT_DEFENSE.bow.weapon; u.fortAct = undefined;
    j.t += dt;
    const k = j.t - F.interval;
    if (k < 0) { u.action = 'guard'; return; }
    u.action = 'strike'; u.actT = k;
    if (!j.hit && k >= S.windup * sp) {
      j.hit = true;
      const roofs = Math.random() < 0.3 ? this.thatched(w.x, w.z, 34) : [];
      const y0 = this.groundAt(u.x, u.z) + 1.3;
      const g = this.gateFor(c, l);
      if (roofs.length) { const b = roofs[Math.floor(Math.random() * roofs.length)]; this.bus.emit('siege:missile', { kind: 'fire', ax: u.x, ay: y0, az: u.z, bx: b.x, by: this.groundAt(b.x, b.z) + 2.4, bz: b.z }); if (Math.random() < F.chance) this.roofs.set(b.uid, F.burnSec); }
      else if (g && Math.random() < 0.25 && Math.abs(this.fort.delta(l, g.s, sa)) < 22) { const q = this.fort.at(l, g.s); this.bus.emit('siege:missile', { kind: 'fire', ax: u.x, ay: y0, az: u.z, bx: q.x + q.nx * 0.4, by: q.gy + 1.4, bz: q.z + q.nz * 0.4 }); if (!g.burn && Math.random() < F.gateChance) { g.burn = F.burnSec; this.bus.emit('fort:progress', { line: l.id, seg: this.fort.segAt(l, g.s) }); } }
      else { const t = this.fort.wrap(l, sa + (Math.random() - 0.5) * 3), q = this.fort.at(l, t), D = fortDef(this.fort.typeAt(l, t)); this.bus.emit('siege:missile', { kind: 'fire', ax: u.x, ay: y0, az: u.z, bx: q.x + q.nx * 0.3, by: q.gy + D.height * (0.4 + Math.random() * 0.5), bz: q.z + q.nz * 0.3 }); this.fort.ignite(l, this.fort.segAt(l, t), F.chance, F.burnSec); }
    }
    if (k >= (S.windup + S.recover) * sp) { j.t = Math.random(); j.hit = false; }
  }

  /** 무기로 성문·목책 치기 */
  private hack(l: FortLine, u: UnitStateData, s: SquadState, gate: number | undefined, at: number, back: number, dt: number) {
    const H = SIEGE.hand, D = fortDef(this.fort.typeAt(l, at)), P = fortProfile(D);
    const q = this.fort.wrap(l, at), [x, z] = this.fort.off(l, q, (gate != null ? P.outTop : P.outBase) + 1.35 + back), w = this.fort.at(l, q);
    let j = this.jobs.get(u.id);
    if (!j || j.k !== 'hand') { j = { k: 'hand', i: 0, t: Math.random() * H.interval }; this.jobs.set(u.id, j); }
    if (!this.stand(u, s, x, z, null, w.x, w.z, dt, 0.5)) return;
    const S = COMBAT.strike, sp = strikeSpeed(u.seed ?? u.id);
    j.t += dt;
    const k = j.t - H.interval + 0.7;
    if (k < 0) { u.action = 'guard'; return; }
    u.action = 'strike'; u.actT = k;
    if (!j.hit && k >= S.windup * sp) {
      j.hit = true;
      const a = this.mil.stat(s.unit, 'attack') * H.mul, g = gate != null ? this.fort.gate(l, gate) : undefined;
      if (g) this.fort.damageGate(l, g, a * H.gateMul); else this.fort.damage(l, this.fort.segAt(l, q), a, 'hand');
      this.bus.emit('siege:hit', { kind: 'burn', x: w.x + w.nx * 0.4, y: w.gy + 1.1, z: w.z + w.nz * 0.4 });
    }
    if (k >= (S.windup + S.recover) * sp) { j.t = Math.random() * 0.3; j.hit = false; }
  }

  // ── 통로에 올라선 사람 · 안에서 성문 열기 ──

  private onTop(c: SiegeCamp, l: FortLine, tops: { u: UnitStateData; s: SquadState }[], men: { u: UnitStateData }[], dt: number) {
    const total = men.filter(({ u }) => u.wall).length;
    const climbing = this.engines.some((e) => e.camp === c.id && engineDef(e.kind).use === 'ladder' && e.state === 'act');
    const key = c.id;
    // 다섯이 모이거나, 더 오를 사람이 없으면 내려가 성문을 연다
    const more = climbing && men.some(({ u }) => !u.wall && (u.climb != null || (u.engine == null && !this.fort.inside(l, u.x, u.z))));
    if (total >= SIEGE.topGather || (total > 0 && !more)) this.plan.set(key, 1);
    if (!total) this.plan.delete(key);
    const down = this.plan.has(key);
    // 통로에 남은 적
    const foes: UnitStateData[] = [];
    for (const s of this.state.squads) if (hostile(s.faction, c.faction)) for (const id of s.members) { const u = this.unit(id); if (u?.wall && !u.fallen && u.wall.f === l.id && u.wall.c == null) foes.push(u); }
    for (const { u, s } of tops) {
      const sp = this.mil.stat(s.unit, 'speed');
      if (u.wall!.c != null) { this.top.climbStair(u, l, -1, dt, sp); continue; }
      const f = foes.map((e) => ({ e, d: this.fort.along(l, u.wall!.s, e.wall!.s) })).filter((q) => q.d != null && Math.abs(q.d) < 14).sort((a, b) => Math.abs(a.d!) - Math.abs(b.d!))[0];
      if (f && (!down || Math.abs(f.d!) < 7)) { u.state = 'wander'; u.action = 'engage'; u.fortAct = undefined; this.top.stepTop(u, this.fort.wrap(l, f.e.wall!.s - Math.sign(f.d!) * 1.8), u.wall!.u, dt * sp * 1.8, 0.1); continue; }
      if (down) { this.top.goDown(u, dt, sp); continue; }
      u.state = 'work'; u.action = 'guard'; u.fortAct = undefined; u.align = true;
      const p = this.fort.at(l, u.wall!.s); u.fx = u.x - p.nx * 4; u.fz = u.z - p.nz * 4;
      // 올라오는 자리를 비켜 준다
      const e = this.engines.find((q) => q.camp === c.id && q.s != null && q.state === 'act' && Math.abs(this.fort.delta(l, q.s, u.wall!.s)) < 1.3 && engineDef(q.kind).use === 'ladder');
      if (e) { u.state = 'wander'; this.top.stepTop(u, this.fort.wrap(l, e.s! + (u.id % 2 ? 1 : -1) * (1.6 + (u.id % 3) * 0.8)), u.wall!.u - 0.4, dt * sp * 1.6, 0.1); }
    }
  }

  private openGate(c: SiegeCamp, l: FortLine, men: { u: UnitStateData; s: SquadState }[], dt: number) {
    if (!men.length) { this.openT.delete(c.id); return; }
    const g = [...l.gates].filter((q) => q.stage >= 3).sort((a, b) => { const p = this.fort.at(l, a.s), q = this.fort.at(l, b.s), u = men[0].u; return Math.hypot(p.x - u.x, p.z - u.z) - Math.hypot(q.x - u.x, q.z - u.z); })[0];
    if (!g) { this.enter(c, l); return; }
    const P = fortProfile(fortDef(this.fort.typeAt(l, g.s)));
    let here = 0;
    men.forEach(({ u, s }, i) => {
      const [x, z] = this.fort.off(l, g.s + ((i % 3) - 1) * 0.9, (i < 3 ? Math.min(-0.4, this.fort.doorU(l, g.s) - 1) : P.inBase - 1.2 - Math.floor(i / 3) * 0.9)), [fx, fz] = this.fort.off(l, g.s, P.outTop + 2);
      if (this.stand(u, s, x, z, i < 3 ? 'raise' : null, fx, fz, dt, 0.7) && i < 3) here++;
    });
    const t = (this.openT.get(c.id) ?? 0) + (here ? dt : 0);
    this.openT.set(c.id, t);
    if (t >= SIEGE.openGate) { g.forced = true; g.manual = undefined; this.openT.delete(c.id); this.notify(c.faction && c.faction !== 'player' ? '성안에 든 적이 <b>성문을 열었습니다</b>' : '성안에 든 우리 병사가 <b>성문을 열었습니다</b>', 4); this.enter(c, l); }
  }

  /** 성이 뚫렸다: 부대를 풀어 안으로 */
  private enter(c: SiegeCamp, l: FortLine) {
    c.phase = 'in';
    const goal = (c.goal != null ? this.state.building(c.goal) : undefined) ?? this.goalOf(l);
    for (const s of this.squadsOf(c)) {
      s.siege = undefined; s.ordered = true;
      for (const m of s.members) this.free(this.unit(m));
      if (goal) s.target = { kind: 'building', id: goal.uid }; else { const p = l.pts.reduce((a, q) => [a[0] + q[0] / l.pts.length, a[1] + q[1] / l.pts.length], [0, 0]); s.x = p[0]; s.z = p[1]; }
    }
    for (const e of this.engines) if (e.camp === c.id) { e.crew = []; if (e.state !== 'wreck' && !(engineDef(e.kind).use === 'ladder' && e.state === 'act')) { e.state = e.state === 'build' ? 'wreck' : 'ready'; e.t = 1e3; } }
    this.state.siege.camps = this.camps.filter((q) => q !== c);
    this.bus.emit('siege:phase', { camp: c.id, phase: 'in' });
    this.onEnter(c);
  }

  // ── 무기 ──

  toWorld(e: { x: number; z: number; rot: number }, lx: number, lz: number): [number, number] {
    const c = Math.cos(e.rot), s = Math.sin(e.rot);
    return [e.x + lx * c + lz * s, e.z - lx * s + lz * c];
  }
  /** 무기가 설 자리 (가운데) 와 성벽을 향한 방향 */
  station(e: SiegeEngine, l: FortLine): { x: number; z: number; rot: number } {
    const d = engineDef(e.kind), s = e.s!, D = fortDef(this.fort.typeAt(l, s)), P = fortProfile(D), w = this.fort.at(l, s);
    const rot = Math.atan2(-w.nx, -w.nz);
    let u = P.outBase;
    if (d.use === 'ladder') u += e.kind === 'bije' ? Math.max(0.45, D.height * 0.2) : e.kind === 'unje' ? 0.9 + d.len / 2 : 0.75 + d.len / 2;
    else if (d.use === 'ram') u = P.outTop + 0.55 + d.len / 2;
    else if (d.use === 'fill') u = this.fort.moatSpan(l).b + 0.7 + d.len / 2;
    else u += Math.max(d.shot!.min + 6, Math.min(d.shot!.max - 6, SIEGE.campDist - 6));
    return { x: w.x + w.nx * u, z: w.z + w.nz * u, rot };
  }
  /** 가는 길: 앞에 줄을 맞춘 뒤 곧장. 옹성이 있으면 트인 옆으로 돌아 들어간다 */
  private route(e: SiegeEngine, l: FortLine): [number, number][] {
    const st = this.station(e, l), g = this.fort.gate(l, e.gate), w = this.fort.at(l, e.s!);
    if (engineDef(e.kind).use === 'throw') return [[st.x, st.z]];
    if (g && (g.ong ?? 0) > 0 && engineDef(e.kind).use === 'ram') {
      const R = FORT_PARTS.ongseong.r, u0 = Math.hypot(st.x - w.x, st.z - w.z), a = this.fort.off(l, e.s! - R - 12, u0 + 14), b = this.fort.off(l, e.s! - R - 5, u0 + 1.4), c2 = this.fort.off(l, e.s! - 1.2, u0 + 1.2);
      return [a, b, c2, [st.x, st.z]];
    }
    const far = 13 + engineDef(e.kind).len / 2;
    return [[w.x + w.nx * far, w.z + w.nz * far], [st.x, st.z]];
  }
  private legs = new Map<number, { i: number; key: string }>();

  private tickEngine(e: SiegeEngine, dt: number) {
    const d = engineDef(e.kind), c = this.camp(e.camp);
    if (e.state === 'wreck') { e.t += dt; this.drop(e); if (e.t > 60) this.state.siege.engines = this.engines.filter((q) => q !== e); return; }
    if (e.burn) {
      e.burn = Math.max(0, e.burn - dt) || undefined;
      e.hp -= dt * d.hp * 0.022 * (1 - d.wet * 0.7);
    }
    if (e.hp <= 0) { this.wreck(e); return; }
    if (!c) { e.t += dt; e.crew = []; if (e.t > 1090 || (e.t > 90 && e.t < 900)) this.wreck(e, true); else if (d.use === 'ladder' && e.state === 'act') { e.next = 9; if (!this.state.units.some((u) => u.climb?.e === e.id)) { e.state = 'ready'; e.t = 1e3; } } return; }
    const l = this.fort.line(e.fort ?? c.fort);
    if (!l) return;
    // 사람 자리
    let here = 0;
    for (let i = 0; i < e.crew.length; i++) {
      const u = this.unit(e.crew[i]);
      if (!u || u.engine !== e.id) continue;
      const q = crewSpot(e.kind, i, e.state), [x, z] = this.toWorld(e, q.x, q.z), sq = this.state.squads.find((s) => s.id === u.soldier?.squad) ?? this.state.squads.find((s) => s.members.includes(u.id));
      if (!sq) continue;
      const far = Math.hypot(u.x - x, u.z - z);
      if (far > 1.1) { u.state = 'wander'; u.action = undefined; u.align = undefined; u.fortAct = undefined; walk(u, x, z, dt * this.mil.stat(sq.unit, 'speed') * 1.15); continue; }
      here++;
      const k = Math.min(1, (dt * 3.2) / Math.max(0.01, far));
      u.x += (x - u.x) * k; u.z += (z - u.z) * k;
      u.align = true; u.fortAct = q.act; u.action = undefined;
      const [fx, fz] = this.toWorld(e, q.x * 0.6, q.z + 5);
      u.fx = fx; u.fz = fz;
      u.state = e.state === 'move' && this.rolling.has(e.id) ? 'wander' : 'work';
      if (q.act === 'log') u.actT = 1 - Math.max(0, Math.min(1, e.cd / d.hit!.every));
      if (q.act === 'pull') u.actT = e.t < 1.2 ? e.t / 1.2 : 0;
    }
    e.t += dt;
    if (e.state === 'move') { this.roll(e, l, d, here, dt); return; }
    if (e.state === 'raise') { if (here || d.wheels) { if (e.t >= (d.climb?.raise ?? 1)) { e.state = 'act'; e.t = 0; e.next = 0.4; this.bus.emit('siege:engine', { id: e.id, what: 'up' }); } } else e.t -= dt; return; }
    if (e.state === 'down') { if (e.t >= (d.climb?.reset ?? 5) && (here >= 2 || d.wheels)) { e.state = 'raise'; e.t = 0; } return; }
    if (e.state !== 'act') return;
    // 걸어 둔 구간이 무너졌으면 다른 곳으로
    if (d.use === 'ladder') { e.next = (e.next ?? 0) - dt; if (!this.fort.blocks(l, l.segs[this.fort.segAt(l, e.s!)])) { e.state = 'ready'; e.t = 1e3; } return; }
    if (d.use === 'ram') {
      const g = this.fort.gate(l, e.gate);
      if (!g || g.hp === 0) { e.state = 'ready'; e.t = 1e3; return; }
      e.cd -= dt * Math.min(1, here / Math.max(1, d.crew * 0.6));
      if (e.cd <= 0 && here >= 3) {
        e.cd = d.hit!.every;
        const w = this.fort.at(l, g.s), P = fortProfile(fortDef(this.fort.typeAt(l, g.s)));
        this.fort.damageGate(l, g, d.hit!.dmg * (0.85 + Math.random() * 0.3));
        this.bus.emit('siege:hit', { kind: 'ram', x: w.x + w.nx * P.outTop, y: w.gy + 1.3, z: w.z + w.nz * P.outTop });
      }
      return;
    }
    if (d.use === 'throw') {
      e.cd -= dt * Math.min(1, here / Math.max(1, d.crew * 0.7));
      if (e.cd <= 0 && here >= 4) { e.cd = d.shot!.every * (0.9 + Math.random() * 0.2); e.t = 0; this.launch(e, l, c); }
    }
  }
  private rolling = new Set<number>();
  /** 밀고 가기 */
  private roll(e: SiegeEngine, l: FortLine, d: ReturnType<typeof engineDef>, here: number, dt: number) {
    this.rolling.delete(e.id);
    const R = this.route(e, l), key = `${e.fort}:${e.s}:${e.gate}`;
    let g = this.legs.get(e.id);
    if (!g || g.key !== key) this.legs.set(e.id, (g = { i: 0, key }));
    if (here < Math.ceil(d.crew * 0.5)) return;
    const last = g.i >= R.length - 1, [tx, tz] = R[Math.min(g.i, R.length - 1)];
    const dx = tx - e.x, dz = tz - e.z, D = Math.hypot(dx, dz);
    const slope = this.slopeAt(e.x, e.z);
    let v = ECONOMY.walkSpeed * d.speed * (0.55 + 0.45 * (here / d.crew)) * (slope > d.maxSlope ? 0.25 : 1 - (slope / d.maxSlope) * 0.4);
    const st = this.station(e, l);
    const want = last ? st.rot : D > 0.4 ? Math.atan2(dx, dz) : e.rot;
    let dr = ((want - e.rot + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    e.rot += Math.sign(dr) * Math.min(Math.abs(dr), dt * (d.wheels ? 0.5 : 1.2));
    if (Math.abs(dr) > 0.5 && !last) v *= 0.3;
    if (last && Math.abs(dr) > 0.25) v *= 0.35;
    if (D > Math.max(0.03, v * dt)) {
      e.x += (dx / D) * v * dt; e.z += (dz / D) * v * dt; this.rolling.add(e.id);
      const at = this.cutAt.get(e.id);
      if (!at || Math.hypot(at[0] - e.x, at[1] - e.z) > 1) { this.cutAt.set(e.id, [e.x, e.z]); for (const t of this.trees(e.x, e.z, d.w / 2 + 2.2)) this.fell(t.id); }
      return;
    }
    if (!last) { g.i++; return; }
    if (Math.abs(dr) > 0.03) return;
    e.x = tx; e.z = tz; e.rot = st.rot; e.t = 0;
    this.legs.delete(e.id);
    e.state = d.use === 'ladder' ? 'raise' : 'act';
    e.cd = d.hit?.every ?? (d.shot ? 3 : 0);
  }

  private wreck(e: SiegeEngine, quiet = false) {
    e.state = 'wreck'; e.t = 0; e.hp = 0; e.crew = [];
    this.drop(e);
    for (const u of this.state.units) if (u.engine === e.id) { u.engine = undefined; u.fortAct = undefined; u.align = undefined; }
    if (!quiet) this.bus.emit('siege:engine', { id: e.id, what: 'wreck' });
  }
  /** 매달린 사람 떨어뜨리기 */
  private drop(e: SiegeEngine) {
    const l = this.fort.line(e.fort);
    for (const u of this.state.units) {
      if (u.climb?.e !== e.id) continue;
      const h = Math.max(0, u.climb.y - this.groundAt(u.x, u.z));
      u.climb = undefined; u.fortAct = undefined; u.align = undefined;
      if (l) { const n = this.fort.nearest(l, u.x, u.z), [x, z] = this.fort.off(l, n.s + (Math.random() - 0.5) * 1.6, Math.max(n.u, fortProfile(fortDef(l.type)).outBase) + 0.8 + Math.random()); u.x = x; u.z = z; }
      if (h > 1.2) this.combat.hurt(u, this.top.fallDamage(h), u.x + 1, u.z, '떨어짐');
    }
  }
  /** 수비병이 사다리를 밀어 넘겼다 */
  pushed(id: number) {
    const e = this.engine(id);
    if (!e || e.state !== 'act') return;
    e.state = 'down'; e.t = 0; e.falls = (e.falls ?? 0) + 1;
    if (e.kind === 'bije') e.hp -= 18;
    this.drop(e);
    this.bus.emit('siege:hit', { kind: 'push', x: e.x, y: this.groundAt(e.x, e.z) + 1, z: e.z });
    this.bus.emit('siege:engine', { id: e.id, what: 'down' });
  }
  /** 지키는 쪽이 무기를 때린다 (불화살·돌·횃불) */
  hit(e: SiegeEngine, dmg: number, fire: number) {
    e.hp -= dmg;
    if (fire && !e.burn && Math.random() < fire * (1 - engineDef(e.kind).wet)) e.burn = 40;
  }
  /** 사다리들 (WallTopSystem.ladders) */
  ladders(f: number) {
    const out: { id: number; f: number; s: number; push: number; x: number; z: number }[] = [];
    for (const e of this.engines) if (e.fort === f && e.state === 'act' && e.s != null) { const c = engineDef(e.kind).climb; if (c) out.push({ id: e.id, f, s: e.s, push: c.push, x: e.x, z: e.z }); }
    return out;
  }
  /** 무기 안에 숨은 정도 (화살·돌이 막힐 확률) */
  cover(u: UnitStateData) { const e = this.engine(u.engine ?? u.climb?.e); return e && e.state !== 'build' ? engineDef(e.kind).cover : 0; }

  // ── 오르기 ──

  /** 오르는 길: 들어가는 자리 → 발판 → 꼭대기 → 내려서는 자리 (render/SiegeRenderer도 쓴다) */
  path(e: SiegeEngine, l: FortLine): P3[] {
    const s = e.s!, D = fortDef(this.fort.typeAt(l, s)), P = fortProfile(D), w = this.fort.at(l, s), top = w.gy + D.height;
    const pt = (u: number, y: number): P3 => [w.x + w.nx * u, y, w.z + w.nz * u];
    const gy = (u: number) => this.groundAt(w.x + w.nx * u, w.z + w.nz * u);
    const uc = (e.x - w.x) * w.nx + (e.z - w.z) * w.nz, d = engineDef(e.kind);
    const walkTop = D.topW > 0;
    const land: P3 = walkTop ? pt(this.top.lane(l, s) - 0.1, top) : pt(-(D.baseW / 2 + 0.75), gy(-(D.baseW / 2 + 0.75)));
    const lip = P.outTop + 0.12, over: P3[] = walkTop ? [pt(lip, top + 0.12), pt(P.outTop - (D.parapet?.thick ?? 0) - 0.15, top + 0.12)] : [pt(lip, top - 0.35), pt(0, top + 0.12), pt(-(D.baseW / 2 + 0.3), top - 0.5)];
    if (e.kind === 'bije') return [pt(uc, gy(uc)), ...over, land];
    if (e.kind === 'unje') { const b = uc + d.len / 2, g = gy(uc); return [pt(b + 0.7, gy(b + 0.7)), pt(b - 0.5, g + 0.95), ...over, land]; }
    // 공성탑: 뒤로 들어가 안 사다리를 오르고, 다리판으로 여장 위를 건넌다
    const g = gy(uc), deck = top + (D.parapet?.h ?? 0.3) + 0.14, b = uc + d.len / 2;
    return [pt(b + 0.8, gy(b + 0.8)), pt(uc + 1.25, g + 0.7), pt(uc + 0.7, deck), pt(uc - d.len / 2 + 0.1, deck), pt(walkTop ? P.outTop - (D.parapet?.thick ?? 0) - 0.1 : -(D.baseW / 2 + 0.2), deck), land];
  }

  private climb(u: UnitStateData, dt: number) {
    const cl = u.climb!, e = this.engine(cl.e), l = e && this.fort.line(e.fort);
    if (!e || !l || e.state !== 'act' || u.fallen) { if (e && !u.fallen) this.drop(e); else u.climb = undefined; return; }
    const path = this.path(e, l), sq = this.state.squads.find((s) => s.members.includes(u.id));
    let L = 0;
    const seg: number[] = [];
    for (let i = 0; i + 1 < path.length; i++) { const q = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1], path[i + 1][2] - path[i][2]); seg.push(q); L += q; }
    const landAt = L - seg[seg.length - 1];
    let v = engineDef(e.kind).climb!.speed;
    // 앞사람 뒤에 붙어 기다린다
    if (this.state.units.some((o) => o !== u && o.climb?.e === e.id && o.climb.d > cl.d && o.climb.d - cl.d < 0.85)) v = 0;
    // 꼭대기를 수비병이 막고 있으면 밀고 들어갈 틈을 기다린다
    if (cl.d > landAt - 0.5 && cl.d < landAt + 0.05 && v > 0) {
      const w = this.fort.at(l, e.s!);
      const near = this.state.units.filter((o) => !o.fallen && o.soldier && hostile(o.faction, u.faction) && !o.climb && (o.wall ? o.wall.f === l.id && o.wall.c == null && Math.abs(this.fort.delta(l, o.wall.s, e.s!)) < 0.8 : fortDef(l.type).topW <= 0 && Math.hypot(o.x - w.x, o.z - w.z) < 1.3)).length;
      if (near && Math.random() > dt * (near > 1 ? 0.22 : 0.5)) v = 0;
    }
    cl.d += v * dt;
    let r = cl.d, i = 0;
    while (i < seg.length - 1 && r > seg[i]) { r -= seg[i]; i++; }
    const a = path[i], b = path[i + 1], k = Math.min(1, r / Math.max(1e-6, seg[i]));
    u.x = a[0] + (b[0] - a[0]) * k; u.z = a[2] + (b[2] - a[2]) * k; cl.y = a[1] + (b[1] - a[1]) * k;
    const steep = Math.abs(b[1] - a[1]) > Math.hypot(b[0] - a[0], b[2] - a[2]) * 0.8;
    u.state = v > 0 && !steep ? 'wander' : 'work'; u.action = undefined; u.align = true; u.fortAct = steep ? 'climb' : undefined; if (!steep && v <= 0) u.action = 'guard';
    const w = this.fort.at(l, e.s!); u.fx = u.x - w.nx * 3; u.fz = u.z - w.nz * 3;
    if (cl.d < L) return;
    u.climb = undefined; u.fortAct = undefined; u.align = undefined;
    if (fortDef(this.fort.typeAt(l, e.s!)).topW > 0) { u.wall = { f: l.id, s: e.s!, u: this.top.lane(l, e.s!) - 0.1 }; this.top.place(u); if (!sq?.siege) u.duty = 'military'; }
  }

  // ── 투석 ──

  private launch(e: SiegeEngine, l: FortLine, c: SiegeCamp) {
    const S = engineDef(e.kind).shot!, s = e.gate != null && this.fort.gate(l, e.gate)?.hp !== 0 ? e.s! : c.s;
    const D = fortDef(this.fort.typeAt(l, s)), on = Math.random() < 0.72;
    const t = this.fort.wrap(l, s + (Math.random() - 0.5) * 2 * S.spread), P = fortProfile(D);
    // 빗나가면 앞이나 성안에
    const u = on ? P.outTop + 0.1 : Math.random() < 0.4 ? P.outBase + 1 + Math.random() * 6 : -(4 + Math.random() * 16);
    const [x, z] = this.fort.off(l, t, u), y = on ? this.fort.at(l, t).gy + D.height * (0.35 + Math.random() * 0.5) : this.groundAt(x, z);
    const [ax, az] = this.toWorld(e, 0, -0.6), ay = this.groundAt(e.x, e.z) + 5.2;
    const dist = Math.hypot(x - ax, z - az), time = SIEGE.boulder.base + dist / SIEGE.boulder.speed;
    this.bus.emit('siege:missile', { kind: 'boulder', ax, ay, az, bx: x, by: y, bz: z });
    this.shots.push({ t: time, x, z, camp: c.id, fort: l.id, s: t, gate: e.gate, on, dmg: S.dmg, men: S.men, r: S.menR });
  }
  private tickShots(dt: number) {
    for (const q of this.shots) q.t -= dt;
    for (const q of this.shots.filter((x) => x.t <= 0)) {
      const l = this.fort.line(q.fort);
      this.bus.emit('siege:hit', { kind: 'boulder', x: q.x, y: this.groundAt(q.x, q.z) + (q.on ? 2 : 0.2), z: q.z });
      if (l && q.on) { const i = this.fort.segAt(l, q.s), g = l.segs[i].gate != null ? this.fort.gate(l, l.segs[i].gate) : undefined; if (g) this.fort.damageGate(l, g, q.dmg * 0.5); else this.fort.damage(l, i, q.dmg, 'catapult'); }
      const f = this.camp(q.camp)?.faction;
      for (const u of this.state.units) if (u.soldier && !u.fallen && Math.hypot(u.x - q.x, u.z - q.z) < q.r + 0.4) this.combat.hurt(u, q.men * (0.7 + Math.random() * 0.6), q.x, q.z, '투석');
      if (!q.on) for (const b of this.state.buildings) if (hostile(b.faction, f) && Math.hypot(b.x - q.x, b.z - q.z) < 6) { const p = this.combat.edgePoint(b, q.x, q.z); if (Math.hypot(p[0] - q.x, p[1] - q.z) < 1.2 || Math.hypot(b.x - q.x, b.z - q.z) < 2.5) { this.combat.damageBuilding(b, q.dmg * 0.5); break; } }
    }
    this.shots = this.shots.filter((x) => x.t > 0);
  }
  private tickRoofs(dt: number) {
    for (const [uid, t] of [...this.roofs]) {
      const b = this.state.building(uid);
      if (!b || t <= dt) { this.roofs.delete(uid); continue; }
      this.roofs.set(uid, t - dt);
      this.combat.damageBuilding(b, this.combat.maxHp(b) * SIEGE.fire.roofPerSec * dt);
    }
  }

  // ── 나가서 태우기 ──

  /** 부대가 나가 공성 무기를 태운다 (안 되면 까닭) */
  burn(s: SquadState, engine: number): string | null {
    const e = this.engine(engine);
    if (!e || e.state === 'wreck') return '무기 없음';
    if (s.rout || s.siege != null) return '지금은 안 됨';
    this.sorties.set(s.id, { e: e.id, t: 0, back: s.wall ? { ...s.wall } : null, cd: 0 });
    s.wall = undefined; s.target = undefined; s.ordered = true;
    return null;
  }
  /** 나가서 태우는 중인 부대인가 */
  sortie(squad: number) { return this.sorties.has(squad); }
  private tickSorties(dt: number) {
    const D = FORT_DEFENSE.sortie;
    // AI 수비: 무기가 다 되어 가면 나간다
    for (const c of this.camps) {
      const l = this.fort.line(c.fort);
      if (!l?.faction || c.t < 25 || this.clock - (this.sortieAt.get(l.id) ?? -1e9) < D.cool) continue;
      const tg = this.engines.filter((e) => e.camp === c.id && engineDef(e.kind).wheels > 0 && (e.state === 'move' || e.state === 'ready' || e.state === 'act') && this.fort.nearest(l, e.x, e.z).d < D.r)[0];
      const own = this.state.squads.filter((s) => s.faction === l.faction && !s.rout && s.members.length);
      const men = own.reduce((a, s) => a + s.members.length, 0), foe = this.menOf(c).length;
      if (!tg || men < D.minMen || men < foe * 0.55 || own.length < 2) continue;
      this.sortieAt.set(l.id, this.clock);
      this.burn(own.sort((a, b) => b.members.length - a.members.length)[own.length - 1], tg.id);
      this.notify('성안의 적이 <b>공성 무기를 태우러</b> 나왔습니다', 4);
    }
    for (const [id, q] of [...this.sorties]) {
      const s = this.state.squads.find((x) => x.id === id), e = this.engine(q.e);
      q.t += dt;
      if (!s || s.rout || s.siege != null || s.wall || s.target) { this.sorties.delete(id); if (s) for (const m of s.members) { const u = this.unit(m); if (u) u.fortAct = undefined; } continue; }
      if (!e || e.state === 'wreck' || q.t > 100 || this.combat.moraleOf(s) < 0.35) {
        // 다음 무기, 없으면 돌아간다
        const next = e && e.state !== 'wreck' ? undefined : this.engines.find((x) => x.state !== 'wreck' && x.state !== 'build' && engineDef(x.kind).wheels > 0 && e && Math.hypot(x.x - e.x, x.z - e.z) < 14);
        for (const m of s.members) { const u = this.unit(m); if (u) u.fortAct = undefined; }
        if (next && q.t < 80) { q.e = next.id; continue; }
        this.sorties.delete(id);
        const l = q.back && this.fort.line(q.back.f);
        if (l) this.top.post(s, l, q.back!.s); else this.mil.returnHome(s.id);
        continue;
      }
      q.cd -= dt;
      const strike = q.cd <= 0;
      if (strike) q.cd = SIEGE.burn.interval;
      const d = engineDef(e.kind);
      s.x = e.x; s.z = e.z;
      s.members.forEach((m, i) => {
        const u = this.unit(m);
        if (!u || u.fallen || u.wall || this.combat.fighting(m)) return;
        this.mine.add(m);
        if (u.duty !== 'military') u.duty = 'military';
        const a = (i / s.members.length) * Math.PI * 2, [x, z] = this.toWorld(e, Math.cos(a) * (d.w / 2 + 0.7), Math.sin(a) * (d.len / 2 + 0.6));
        if (this.stand(u, s, x, z, 'mallet', e.x, e.z, dt, 0.7, 1.2) && strike) this.hit(e, SIEGE.burn.dmg, SIEGE.burn.fire);
      });
    }
  }

  // ── 검사 · 저장 ──

  /** 화면 검사: 무기·사다리·오르는 사람이 성벽과 여장을 뚫는가 (디버그 '공성 테스트' — 목표 0) */
  clipCheck(): string[] {
    const out: string[] = [];
    for (const e of this.engines) {
      const l = this.fort.line(e.fort);
      if (!l || e.s == null || e.state === 'wreck' || e.state === 'build' || e.state === 'ready') continue;
      const d = engineDef(e.kind);
      if (e.kind !== 'bije' || e.state === 'move') for (const lx of [-d.w / 2, 0, d.w / 2]) for (const lz of e.kind === 'bije' ? [0] : [d.len / 2, -d.len / 2]) {
        const [x, z] = this.toWorld(e, lx, lz), n = this.fort.nearest(l, x, z), D = fortDef(this.fort.typeAt(l, n.s)), P = fortProfile(D);
        const inGate = l.gates.some((g) => g.id === e.gate && Math.abs(this.fort.delta(l, g.s, n.s)) < g.w / 2);
        if (n.u < (inGate ? P.outTop : P.outBase) - 0.02 && n.u > P.inBase) out.push(`${d.name} #${e.id} 몸체가 성벽 안 (${(P.outBase - n.u).toFixed(2)}m)`);
      }
      if (d.use === 'ladder' && e.state === 'act') {
        const path = this.path(e, l), w = this.fort.at(l, e.s), D = fortDef(this.fort.typeAt(l, e.s)), P = fortProfile(D), top = w.gy + D.height;
        const N = D.parapet ? Math.abs(e.s - Math.round(e.s / D.parapet.len) * D.parapet.len) : 0;
        for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k <= 1; k += 0.1) {
          const x = path[i][0] + (path[i + 1][0] - path[i][0]) * k, y = path[i][1] + (path[i + 1][1] - path[i][1]) * k, z = path[i][2] + (path[i + 1][2] - path[i][2]) * k;
          const u = (x - w.x) * w.nx + (z - w.z) * w.nz, h = Math.max(0, y - w.gy), face = P.outBase + (P.outTop - P.outBase) * Math.min(1, h / D.height);
          if (y < top - 0.02 && u < face - 0.02 && u > P.inBase && D.topW > 0) out.push(`${d.name} #${e.id} 사다리가 성벽 안 (${(face - u).toFixed(2)}m)`);
          if (D.parapet && y > top && y < top + D.parapet.h && u < P.outTop && u > P.outTop - D.parapet.thick && N > FORT_RULES.notch / 2 - 0.2) out.push(`${d.name} #${e.id}이 여장을 뚫음 (틈에서 ${N.toFixed(2)}m)`);
        }
      }
    }
    return out;
  }
  /** 읽기용: 진 상태 한 줄 (패널·AI 관찰) */
  describe(c: SiegeCamp) {
    const E = this.engines.filter((e) => e.camp === c.id && e.state !== 'wreck'), made = E.filter((e) => e.state !== 'build').length;
    const P = { prep: '공성 무기 제작', fill: '해자 메우기', assault: '총공격', in: '성안으로' }[c.phase];
    return `${P} · 무기 ${made}/${E.length + c.queue.length} · 목재 ${Math.floor(c.wood)} · 병사 ${this.menOf(c).length}명`;
  }
  /** 진행 0~1 (제작) */
  progress(e: SiegeEngine) { const S = engineDef(e.kind).stages; let p = 0; S.forEach((s, i) => { p += i < e.stage ? s.share : i === e.stage ? s.share * e.work : 0; }); return Math.min(1, p); }

  cleanLoaded() {
    this.jobs.clear(); this.mine.clear(); this.shots = []; this.sorties.clear(); this.roofs.clear(); this.openT.clear(); this.plan.clear(); this.legs.clear();
    for (const u of this.state.units) { u.engine = undefined; u.climb = undefined; if (u.faction && u.carry?.res === 'clay') u.carry = undefined; }
    for (const e of this.engines) { e.crew = []; if (e.state === 'act' || e.state === 'raise' || e.state === 'down') e.state = engineDef(e.kind).use === 'ladder' ? 'raise' : e.state; }
    for (const s of this.state.squads) if (s.siege != null && !this.camp(s.siege)) s.siege = undefined;
  }
  reset() { this.jobs.clear(); this.mine.clear(); this.shots = []; this.sorties.clear(); this.sortieAt.clear(); this.roofs.clear(); this.openT.clear(); this.plan.clear(); this.legs.clear(); }
}
