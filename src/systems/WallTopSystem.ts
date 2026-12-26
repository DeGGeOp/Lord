import { simRandom } from '../core/simRng';
import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { COMBAT, hostile, strikeSpeed } from '../data/combat';
import { FORT_DEFENSE, FORT_PARTS, FORT_RULES, fortDef } from '../data/walls';
import type { FortLine } from '../entities/Fort';
import type { SquadState } from '../entities/Squad';
import type { UnitStateData } from '../entities/Unit';
import type { CombatSystem } from './CombatSystem';
import { fortProfile, type FortSystem } from './FortSystem';
import type { MilitarySystem } from './MilitarySystem';
import { walk } from './Movement';

/** 성벽에 선 사람 하나의 순간 상태 (저장하지 않는다) */
interface Post {
  act: 'none' | 'bow' | 'throw' | 'shove';
  /** 동작이 흐른 초 · 판정했나 · 다음 동작까지 */
  t: number;
  hit: boolean;
  cd: number;
  foe?: number;
  eng?: number;
  ladder?: number;
  /** 밀기까지 */
  push: number;
}

/** 걸린 사다리 (systems/SiegeSystem이 알려 준다) */
export interface Ladder { id: number; f: number; s: number; push: number; x: number; z: number }

/**
 * 성벽 위 — 땅과 따로 도는 층 (data/walls FORT_DEFENSE).
 * - 사람의 자리는 u.wall = { 성벽, 선 위 거리 s, 바깥 거리 u }. 오르내리기는 등성 계단으로만: 계단 발치까지 땅길로 걷고(길찾기),
 *   u.wall.c 0→1로 오른 다음 통로를 따라 걷는다. 통로는 이어진 구간(FortSystem.runs) 안에서만 갈 수 있다.
 * - 부대를 세우면(squad.wall) 여장 뒤에 한 줄로 선다. 목책은 올라설 수 없어 뒤에 붙어 서고, 말뚝 너머로 찌른다 (CombatSystem.layer 'over').
 * - 수비 동작 차례: 다 올라온 적 찌르기 → 사다리 밀기 → 돌 던지기(돌무더기를 쓴다) → 활쏘기(높이만큼 멀리, 더 잘 맞는다).
 * - 치 가까이·옹성 안의 적은 더 크게 다친다 (hurtMul).
 */
export class WallTopSystem implements System {
  readonly name = 'wallTop';
  private posts = new Map<number, Post>();
  /** 계단을 쓰는 사람들 (줄:계단 → 오르는 정도) */
  private onStair = new Map<string, { id: number; c: number; dir: number }[]>();
  private slotOf = new Map<number, { f: number; s: number; u: number }>();
  private acc = 0;
  /** 걸린 사다리 목록 · 밀어 넘기기 (systems/SiegeSystem) */
  ladders: (f: number) => Ladder[] = () => [];
  onPush: (engine: number, by: UnitStateData) => void = () => {};
  /** 공성 무기를 불화살로 노리기: 자리와 때리기 */
  engines: (f: number) => { id: number; x: number; z: number; ram: boolean; wheels: boolean; hit: (dmg: number, fire: number) => void }[] = () => [];
  groundAt: (x: number, z: number) => number = () => 0;

  constructor(private state: GameState, private bus: EventBus, private fort: FortSystem, private combat: CombatSystem, private mil: MilitarySystem) {}

  private unit(id: number) { return this.state.units.find((u) => u.id === id); }

  /** MilitarySystem·CombatSystem이 이 사람을 움직이지 않는다 */
  controls(u: UnitStateData): boolean { return !!u.wall || this.slotOf.has(u.id); }

  // ── 세우기 ──

  /** 부대를 성벽에 세운다 (안 되면 까닭) */
  post(s: SquadState, l: FortLine, at: number): string | null {
    const seg = l.segs[this.fort.segAt(l, at)];
    if (!seg) return '성벽이 아님';
    const d = fortDef(seg.from ?? seg.type);
    if (d.topW > 0 && this.fort.walkable(l, seg)) {
      const st = this.fort.stairs(l).filter((q) => this.fort.along(l, q, at) != null);
      if (!st.length) return '이 구간으로 이어지는 등성 계단이 없음';
    } else if (d.topW > 0) return '아직 올라설 수 없는 구간';
    else if (!this.fort.blocks(l, seg)) return '아직 짓는 중인 구간';
    s.wall = { f: l.id, s: this.fort.wrap(l, at) };
    s.target = undefined; s.ordered = true; s.siege = undefined;
    return null;
  }
  /** 부대가 성벽을 떠난다 (내려오기는 저절로) */
  leave(s: SquadState) { s.wall = undefined; for (const id of s.members) this.slotOf.delete(id); }

  /** 통로에 서는 자리 (여장 바로 안쪽) */
  lane(l: FortLine, s: number, k = 0) {
    const d = fortDef(this.fort.typeAt(l, s)), P = fortProfile(d);
    if (d.topW <= 0) return -(d.baseW / 2 + 0.55 + k * 0.9);
    return P.outTop - (d.parapet?.thick ?? 0) - FORT_RULES.laneIn - k * FORT_DEFENSE.laneW;
  }
  lanes(l: FortLine, s: number) { const d = fortDef(this.fort.typeAt(l, s)); return Math.max(1, Math.floor((d.topW - (d.parapet?.thick ?? 0) - 0.5) / FORT_DEFENSE.laneW)); }

  private slots() {
    this.slotOf.clear();
    for (const s of this.state.squads) {
      if (!s.wall) continue;
      const l = this.fort.line(s.wall.f);
      if (!l) { s.wall = undefined; continue; }
      if (s.rout) { s.wall = undefined; continue; }
      const top = fortDef(this.fort.typeAt(l, s.wall.s)).topW > 0;
      const n = s.members.length, sp = FORT_RULES.postSpacing;
      let half = ((n - 1) / 2) * sp, c = s.wall.s, k2 = 1;
      const r = top ? this.fort.runAt(l, c) : null;
      if (top && !r) { s.wall = undefined; continue; } // 무너져 끊긴 통로
      const L = this.fort.geo(l).len, full = !!r && l.closed && r.b - r.a >= L - 0.05;
      const room = r && !full ? r.b - r.a - 1 : L;
      if (half * 2 > room) { k2 = Math.ceil((half * 2) / Math.max(sp, room)); half = room / 2; }
      if (r && !full) { let q = this.fort.wrap(l, c); if (q < r.a - 0.02) q += L; c = Math.max(r.a + 0.5 + half, Math.min(r.b - 0.5 - half, q)); }
      s.members.forEach((id, i) => {
        const col = Math.floor(i / k2), row = i % k2;
        const cols = Math.ceil(n / k2);
        const at = this.fort.wrap(l, c + (col - (cols - 1) / 2) * sp);
        this.slotOf.set(id, { f: l.id, s: at, u: this.lane(l, at, row) });
      });
      const p = this.fort.at(l, s.wall.s);
      s.x = p.x + p.nx * this.lane(l, s.wall.s); s.z = p.z + p.nz * this.lane(l, s.wall.s); s.dirX = p.nx; s.dirZ = p.nz;
    }
  }

  // ── 움직이기 (SiegeSystem도 쓴다) ──

  /** 성벽 위 자리를 땅 좌표로 */
  place(u: UnitStateData) {
    const w = u.wall!, l = this.fort.line(w.f);
    if (!l) { u.wall = undefined; return; }
    const [x, z] = this.fort.off(l, w.st ?? w.s, w.u);
    u.x = x; u.z = z;
  }
  /** 사람이 선 높이 (땅·계단·통로·사다리) */
  yOf(u: UnitStateData): number {
    if (u.climb) return u.climb.y;
    const w = u.wall, l = w && this.fort.line(w.f);
    if (!w || !l) return this.groundAt(u.x, u.z);
    if (w.c == null) return this.fort.topY(l, w.s);
    const S = this.fort.stairSpan(l, w.st ?? w.s), [fx, fz] = this.fort.off(l, w.st ?? w.s, S.foot);
    const g = this.groundAt(fx, fz), top = this.fort.topY(l, w.st ?? w.s);
    // 디딤 하나씩
    const n = Math.max(6, Math.round((top - g) / 0.24));
    return g + (top - g) * Math.min(1, Math.ceil(w.c * n - 0.35) / n);
  }

  /** 통로를 따라 목표 쪽으로 한 걸음. 닿으면 참 — 앞사람이 막으면 옆 줄로 비킨다 */
  stepTop(u: UnitStateData, s: number, lu: number, dist: number, stop = 0.05): boolean {
    const w = u.wall!, l = this.fort.line(w.f)!;
    const d = this.fort.along(l, w.s, s);
    if (d == null) return false;
    const du = lu - w.u;
    if (Math.abs(d) <= stop && Math.abs(du) <= 0.08) return true;
    let ds = Math.sign(d) * Math.min(Math.max(0, Math.abs(d) - stop * 0.5), dist);
    // 앞사람: 0.62m 안에 있으면 멈추고 빈 줄로 비킨다
    let side = 0;
    if (Math.abs(ds) > 1e-4) for (const o of this.near(w.f)) {
      if (o === u || !o.wall || o.wall.c != null || o.fallen) continue;
      const a = this.fort.delta(l, w.s, o.wall.s);
      if (Math.sign(a) !== Math.sign(d) || Math.abs(a) > 0.62 || Math.abs(o.wall.u - w.u) > 0.5) continue;
      ds = 0; side = o.wall.u > w.u ? -1 : 1;
      break;
    }
    w.s = this.fort.wrap(l, w.s + ds);
    const P = fortProfile(fortDef(this.fort.typeAt(l, w.s))), lo = P.inTop + 0.35, hi = this.lane(l, w.s) + 0.05;
    if (side) w.u = Math.max(lo, Math.min(hi, w.u + side * dist * 0.7));
    else w.u += Math.sign(du) * Math.min(Math.abs(du), dist * 0.5);
    if (side && (w.u <= lo + 0.01 || w.u >= hi - 0.01)) w.u = Math.max(lo, Math.min(hi, w.u + (simRandom() - 0.5) * 0.5));
    this.place(u);
    const p = this.fort.at(l, w.s);
    if (Math.abs(ds) > 1e-4) { u.fx = u.x + p.tx * Math.sign(d) * 3; u.fz = u.z + p.tz * Math.sign(d) * 3; }
    return false;
  }
  private topList = new Map<number, UnitStateData[]>();
  private near(f: number) { return this.topList.get(f) ?? []; }

  /** 이 틱에 막 계단에 들어선 사람도 줄에 넣는다 (여럿이 겹쳐 들어서지 않게) */
  private enter(f: number, st: number, id: number, c: number, dir: number) { const k = `${f}:${st.toFixed(1)}`, q = this.onStair.get(k); if (q) q.push({ id, c, dir }); else this.onStair.set(k, [{ id, c, dir }]); }
  /** 계단에서 앞사람과 띄우기 */
  private stairFree(f: number, st: number, u: UnitStateData, dir: number, c: number) {
    const q = this.onStair.get(`${f}:${st.toFixed(1)}`) ?? [];
    return !q.some((o) => o.id !== u.id && (o.dir !== dir ? (dir > 0 ? c < 0.06 : c > 0.94) : dir > 0 ? o.c > c && o.c - c < 0.13 : o.c < c && c - o.c < 0.13));
  }
  /** 땅 → 성벽 위 (가까운 계단으로). 올라섰으면 참 */
  goUp(u: UnitStateData, l: FortLine, s: number, dt: number, speed: number): boolean {
    if (u.wall && u.wall.c == null) return true;
    if (!u.wall) {
      let best: number | null = null, bd = Infinity, foot: [number, number] = [0, 0];
      for (const st of this.fort.stairs(l)) {
        const a = this.fort.along(l, st, s);
        if (a == null) continue;
        const S = this.fort.stairSpan(l, st), [x, z] = this.fort.off(l, st, S.foot - 0.35);
        const d = Math.hypot(x - u.x, z - u.z) + Math.abs(a);
        if (d < bd) { bd = d; best = st; foot = [x, z]; }
      }
      if (best == null) return false;
      u.state = 'wander'; u.action = undefined; u.align = undefined; u.fortAct = undefined;
      if (Math.hypot(foot[0] - u.x, foot[1] - u.z) > 0.7) { walk(u, foot[0], foot[1], dt * speed); return false; }
      const S = this.fort.stairSpan(l, best);
      if (!this.stairFree(l.id, best, u, 1, 0)) { u.state = 'work'; u.action = 'attention'; return false; }
      u.wall = { f: l.id, s: best, u: S.foot - 0.35, st: best, c: 0 };
      this.enter(l.id, best, u.id, 0, 1);
    }
    return this.climbStair(u, l, 1, dt, speed);
  }
  /** 계단 오르내리기 (dir 1 위로 / −1 아래로). 다 갔으면 참 (내려가면 u.wall이 없어진다) */
  climbStair(u: UnitStateData, l: FortLine, dir: 1 | -1, dt: number, speed: number): boolean {
    const w = u.wall!, st = w.st ?? w.s, S = this.fort.stairSpan(l, st);
    const len = Math.hypot(S.top - S.foot, fortDef(this.fort.typeAt(l, st)).height);
    u.state = 'wander'; u.action = undefined; u.align = true; u.fortAct = undefined;
    if (this.stairFree(w.f, st, u, dir, w.c ?? 0)) w.c = (w.c ?? 0) + (dir * dt * speed * FORT_DEFENSE.stairSpeed) / len;
    const c = Math.max(0, Math.min(1, w.c ?? 0));
    w.u = S.foot + (S.top - S.foot) * c;
    const p = this.fort.at(l, st);
    this.place(u);
    u.fx = u.x + p.nx * dir * 3; u.fz = u.z + p.nz * dir * 3;
    if (dir > 0 && w.c! >= 1) { w.c = undefined; w.st = undefined; w.s = st; w.u = S.top + 0.3; u.align = undefined; this.place(u); return true; }
    if (dir < 0 && w.c! <= 0) { const [x, z] = this.fort.off(l, st, S.foot - 0.4); u.x = x; u.z = z; u.wall = undefined; u.align = undefined; return true; }
    return false;
  }
  /** 성벽 위 → 땅 (가까운 계단으로). 내려섰으면 참 */
  goDown(u: UnitStateData, dt: number, speed: number): boolean {
    const w = u.wall;
    if (!w) return true;
    const l = this.fort.line(w.f);
    if (!l) { u.wall = undefined; return true; }
    if (w.c == null) {
      let best: number | null = null, bd = Infinity;
      for (const st of this.fort.stairs(l)) { const a = this.fort.along(l, w.s, st); if (a != null && Math.abs(a) < bd) { bd = Math.abs(a); best = st; } }
      // 계단이 없으면(무너져 끊김) 안쪽으로 미끄러져 내린다
      if (best == null) { const P = fortProfile(fortDef(this.fort.typeAt(l, w.s))); const [x, z] = this.fort.off(l, w.s, P.inBase - 0.8); u.x = x; u.z = z; u.wall = undefined; return true; }
      u.state = 'wander'; u.action = undefined; u.align = true; u.fortAct = undefined;
      const S = this.fort.stairSpan(l, best);
      if (!this.stepTop(u, best, S.top + 0.3, dt * speed * COMBAT_WALK, 0.25)) return false;
      if (!this.stairFree(l.id, best, u, -1, 1)) { u.state = 'work'; u.action = 'attention'; return false; }
      w.st = best; w.s = best; w.c = 1;
      this.enter(l.id, best, u.id, 1, -1);
    }
    return this.climbStair(u, l, -1, dt, speed);
  }

  // ── 매 틱 ──

  update(dt: number): void {
    this.topList.clear(); this.onStair.clear();
    for (const u of this.state.units) {
      if (!u.wall) continue;
      const w = u.wall;
      if (w.c != null) { const k = `${w.f}:${(w.st ?? w.s).toFixed(1)}`; const q = this.onStair.get(k); const e = { id: u.id, c: w.c, dir: this.slotOf.has(u.id) || u.climb ? 1 : -1 }; if (q) q.push(e); else this.onStair.set(k, [e]); }
      else { const q = this.topList.get(w.f); if (q) q.push(u); else this.topList.set(w.f, [u]); }
    }
    this.slots();
    this.acc += dt;
    for (const id of this.posts.keys()) if (!this.slotOf.has(id)) this.posts.delete(id);
    for (const s of this.state.squads) {
      const speed = this.mil.stat(s.unit, 'speed');
      for (const id of [...s.members]) {
        const u = this.unit(id);
        if (!u || u.fallen) continue;
        const slot = this.slotOf.get(id);
        if (!slot) { if (u.wall && s.siege == null && !this.combat.fighting(u.id)) { u.duty = 'military'; this.goDown(u, dt, speed * (s.rout ? 1.3 : 1)); } continue; }
        if (u.duty !== 'military') { if (u.inside != null || u.wounded != null) continue; u.duty = 'military'; }
        this.man(s, u, slot, dt, speed);
      }
    }
    // 부대에서 떨어진 사람 (다쳐 일어난 사람 등)이 성벽 위에 있으면 내려온다
    for (const u of this.state.units) if (u.wall && !u.fallen && !this.state.squads.some((s) => s.members.includes(u.id))) { u.duty = 'military'; if (this.goDown(u, dt, 0.8)) { u.duty = undefined; u.align = undefined; u.state = 'idle'; } }
  }

  /** 세운 사람 하나 */
  private man(s: SquadState, u: UnitStateData, slot: { f: number; s: number; u: number }, dt: number, speed: number) {
    const l = this.fort.line(slot.f)!;
    const top = fortDef(this.fort.typeAt(l, slot.s)).topW > 0;
    // 맞붙은 적이 있으면 CombatSystem이 움직인다
    if (this.combat.fighting(u.id)) { u.weapon = undefined; u.fortAct = undefined; return; }
    const P = this.fort.at(l, slot.s);
    if (top) {
      // 다른 성벽·끊긴 통로에 있으면 내려왔다가 다시 오른다
      if (u.wall && u.wall.c == null && (u.wall.f !== l.id || this.fort.along(l, u.wall.s, slot.s) == null)) { this.goDown(u, dt, speed); return; }
      if (!u.wall || u.wall.c != null) { u.weapon = undefined; this.goUp(u, l, slot.s, dt, speed); return; }
      u.align = true;
      const arrived = this.stepTop(u, slot.s, slot.u, dt * speed * COMBAT_WALK, 0.12);
      if (!arrived && Math.abs(this.fort.delta(l, u.wall.s, slot.s)) > 0.5) { u.state = 'wander'; u.action = undefined; u.weapon = undefined; u.fortAct = undefined; return; }
    } else {
      if (u.wall) { this.goDown(u, dt, speed); return; }
      const [x, z] = [P.x + P.nx * slot.u, P.z + P.nz * slot.u];
      if (Math.hypot(u.x - x, u.z - z) > 0.4) { u.state = 'wander'; u.action = undefined; u.align = undefined; u.weapon = undefined; u.fortAct = undefined; walk(u, x, z, dt * speed); return; }
      u.align = true;
    }
    u.state = 'work';
    this.defend(s, u, l, slot, P, dt);
  }

  /** 수비 동작 */
  private defend(s: SquadState, u: UnitStateData, l: FortLine, slot: { f: number; s: number; u: number }, P: { x: number; z: number; nx: number; nz: number }, dt: number) {
    const D = FORT_DEFENSE;
    let p = this.posts.get(u.id);
    if (!p) this.posts.set(u.id, (p = { act: 'none', t: 0, hit: false, cd: simRandom() * 2, push: simRandom() * D.push.every }));
    const calm = () => { p!.act = 'none'; u.fortAct = undefined; u.weapon = undefined; u.action = 'attention'; u.fx = u.x + P.nx * 4; u.fz = u.z + P.nz * 4; };
    if (p.act !== 'none') { this.act(s, u, l, p, dt); return; }
    p.cd -= dt; p.push -= dt;
    const su = u.wall?.s ?? slot.s;
    // 사다리를 다 올라온 적: 창으로 찌른다 (CombatSystem.layer 'climb'가 붙는다) · 걸린 사다리 밀기
    const lad = this.ladders(l.id).filter((q) => q.push > 0 && Math.abs(this.fort.delta(l, su, q.s)) < D.push.near);
    if (lad.length && p.push <= 0) {
      const q = lad.sort((a, b) => Math.abs(this.fort.delta(l, su, a.s)) - Math.abs(this.fort.delta(l, su, b.s)))[0];
      p.act = 'shove'; p.t = 0; p.hit = false; p.ladder = q.id; p.push = D.push.every;
      u.fx = q.x; u.fz = q.z; u.weapon = undefined; u.action = undefined;
      return;
    }
    if (p.cd > 0) { if (u.weapon === D.bow.weapon) { u.action = 'guard'; } else calm(); return; }
    const foe = this.pick(s, u, l, su);
    if (!foe) { p.cd = 0.4 + simRandom() * 0.4; calm(); return; }
    p.foe = foe.eng ? undefined : foe.id; p.eng = foe.eng ? foe.id : undefined; p.t = 0; p.hit = false;
    p.act = foe.stone ? 'throw' : 'bow';
    u.fx = foe.x; u.fz = foe.z;
  }

  /** 노릴 적: 돌이 닿으면 돌, 아니면 활 (성벽에 붙은 적·성문 앞 적 먼저) */
  private pick(s: SquadState, u: UnitStateData, l: FortLine, su: number): { id: number; x: number; z: number; stone: boolean; eng?: boolean } | null {
    const D = FORT_DEFENSE, h = fortDef(this.fort.typeAt(l, su)).topW > 0 ? fortDef(this.fort.typeAt(l, su)).height : 0;
    let R = D.bow.range + h * D.bow.perHeight;
    if (l.parts.some((q) => q.kind === 'mangru' && q.prog >= 1 && Math.abs(this.fort.delta(l, su, q.s)) < FORT_PARTS.mangru.r)) R *= FORT_PARTS.mangru.rangeMul;
    let best: { id: number; x: number; z: number; stone: boolean; eng?: boolean } | null = null, bs = Infinity;
    for (const e of this.state.squads) {
      if (!hostile(e.faction, s.faction)) continue;
      for (const id of e.members) {
        const v = this.unit(id);
        if (!v || v.fallen || v.wall) continue;
        const d = Math.hypot(v.x - u.x, v.z - u.z);
        if (d > R) continue;
        // 활: 성벽 밖의 적만 (안에 들어온 적은 가까우면)
        const stone = h > 0 && d < D.stone.range && (l.stones ?? 0) >= 1 && !v.climb;
        const sc = d + (stone ? -20 : 0) + (v.climb ? -10 : 0) + ((id * 7 + u.id * 13) % 10) * 0.6;
        if (sc < bs) { bs = sc; best = { id, x: v.x, z: v.z, stone }; }
      }
    }
    // 공성 무기: 불화살로 태우고, 성벽 아래까지 온 것은 돌로 (사람보다 뒤, 성문을 치는 당차는 먼저)
    for (const e of this.engines(l.id)) {
      if (!e.wheels) continue;
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      if (d > R) continue;
      const stone = h > 0 && d < D.stone.range + 1 && (l.stones ?? 0) >= 1, sc = d + (e.ram ? -16 : u.id % 3 === 0 ? -14 : 5) + ((e.id * 5 + u.id * 11) % 10);
      if (sc < bs) { bs = sc; best = { id: e.id, x: e.x, z: e.z, stone, eng: true }; }
    }
    return best;
  }

  /** 하고 있는 동작: 판정 순간에 맞힌다 */
  private act(s: SquadState, u: UnitStateData, l: FortLine, p: Post, dt: number) {
    const D = FORT_DEFENSE;
    p.t += dt;
    if (p.act === 'shove') {
      const T = 1.3, k = p.t / T;
      u.fortAct = 'shove'; u.actT = k; u.action = undefined;
      if (!p.hit && k >= 0.45) {
        p.hit = true;
        const q = this.ladders(l.id).find((x) => x.id === p.ladder);
        if (q && simRandom() < q.push) this.onPush(q.id, u);
      }
      if (k >= 1) { p.act = 'none'; u.fortAct = undefined; }
      return;
    }
    const e = p.foe != null ? this.unit(p.foe) : undefined;
    const E = p.eng != null ? this.engines(l.id).find((q) => q.id === p.eng) : undefined;
    if (e && !e.fallen) { u.fx = e.x; u.fz = e.z; } else if (E) { u.fx = E.x; u.fz = E.z; }
    if (p.act === 'throw') {
      const T = 1.5, k = p.t / T;
      u.fortAct = 'throw'; u.actT = k; u.action = undefined; u.weapon = undefined;
      if (!p.hit && k >= 0.5) {
        p.hit = true;
        if (E && (l.stones ?? 0) >= 1) { l.stones = (l.stones ?? 0) - 1; E.hit(D.stone.attack * 1.2, 0); this.bus.emit('siege:missile', { kind: 'stone', ax: u.x, ay: this.yOf(u) + 1.6, az: u.z, bx: E.x, by: this.groundAt(E.x, E.z) + 2, bz: E.z }); }
        else if (e && !e.fallen && (l.stones ?? 0) >= 1) {
          l.stones = (l.stones ?? 0) - 1;
          const y = this.yOf(u) + 1.6, ey = this.yOf(e) + 1.1;
          const dmg = this.combat.missile(u, e, s, { attack: D.stone.attack, mul: D.stone.mul, hit: 0.12 });
          this.bus.emit('siege:missile', { kind: 'stone', ax: u.x, ay: y, az: u.z, bx: e.x, by: dmg > 0 ? ey : this.groundAt(e.x, e.z), bz: e.z });
        }
      }
      if (k >= 1) { p.act = 'none'; u.fortAct = undefined; p.cd = D.stone.interval * (0.8 + simRandom() * 0.4) - T; }
      return;
    }
    // 활: 겨눔 → 놓기 (찌르기와 같은 시각 — render/people/dutyPoses strike)
    const S = COMBAT.strike, sp = strikeSpeed(u.seed ?? u.id);
    u.weapon = D.bow.weapon; u.fortAct = undefined;
    if (p.t < D.bow.draw) { u.action = 'guard'; return; }
    const k = p.t - D.bow.draw;
    u.action = 'strike'; u.actT = k;
    if (!p.hit && k >= S.windup * sp) {
      p.hit = true;
      if (e && !e.fallen) {
        const h = Math.max(0, this.yOf(u) - this.yOf(e));
        const dmg = this.combat.missile(u, e, s, { attack: D.bow.attack, mul: D.bow.mul, hit: Math.min(0.25, h * 0.02) + (h > 1 ? D.bow.hitBonus : 0) });
        this.bus.emit('combat:damage', { unit: u.id, target: e.id, amount: dmg });
      } else if (E) {
        E.hit(D.bow.attack, D.bow.fire);
        this.bus.emit('siege:missile', { kind: 'fire', ax: u.x, ay: this.yOf(u) + 1.3, az: u.z, bx: E.x + (simRandom() - 0.5), by: this.groundAt(E.x, E.z) + 1.2 + simRandom(), bz: E.z + (simRandom() - 0.5) });
      }
    }
    if (k >= (S.windup + S.recover) * sp) { p.act = 'none'; u.action = 'guard'; p.cd = D.bow.interval * (0.8 + simRandom() * 0.5) - (S.windup + S.recover) - D.bow.draw; }
  }

  /** 성벽 가까이 적이 더 다치는 배율: 치 둘레 · 옹성 안 */
  hurtMul(e: UnitStateData): number {
    if (e.wall) return 1;
    let m = 1;
    for (const l of this.fort.lines) {
      const B = this.fort.geo(l).box, R = 14;
      if (e.x < B.x0 - R || e.x > B.x1 + R || e.z < B.z0 - R || e.z > B.z1 + R) continue;
      if (!hostile(l.faction, e.faction)) continue;
      const n = this.fort.nearest(l, e.x, e.z);
      if (n.u < 0 || n.u > R) continue;
      if (l.parts.some((q) => q.kind === 'chi' && q.prog >= 1 && Math.abs(this.fort.delta(l, n.s, q.s)) < FORT_PARTS.chi.flankR)) m = Math.max(m, FORT_PARTS.chi.flankMul);
      if (l.gates.some((g) => (g.ong ?? 0) >= 1 && Math.abs(this.fort.delta(l, n.s, g.s)) < FORT_PARTS.ongseong.r && n.u < FORT_PARTS.ongseong.r + 2)) m = Math.max(m, FORT_PARTS.ongseong.insideMul);
    }
    return m;
  }

  /** 성벽을 사이에 둔 두 사람: 칠 수 있는 방식 (CombatSystem.layer) */
  layer(a: UnitStateData, b: UnitStateData, reach: number): 'ground' | 'top' | 'over' | 'climb' | 'no' {
    if (a.climb || (a.wall && a.wall.c != null)) return 'no';
    if (b.wall && b.wall.c != null) return 'no';
    if (a.wall && b.wall) { const l = this.fort.line(a.wall.f); return l && a.wall.f === b.wall.f && this.fort.along(l, a.wall.s, b.wall.s) != null ? 'top' : 'no'; }
    if (b.climb) {
      // 사다리를 거의 다 올라온 적은 위에서 찌른다 (목책은 뒤에서)
      const ya = this.yOf(a) , d = Math.hypot(a.x - b.x, a.z - b.z);
      return d < reach + 0.4 && b.climb.y > ya - (a.wall ? 1.9 : 0.2) && (a.wall || d < reach) ? 'climb' : 'no';
    }
    if (a.wall || b.wall) return 'no';
    const c = this.fort.crosses(a.x, a.z, b.x, b.z);
    if (!c) return 'ground';
    if (fortDef(this.fort.typeAt(c.line, c.s)).topW <= 0 && Math.hypot(a.x - b.x, a.z - b.z) <= reach + 0.45) return 'over';
    // 성문이 열렸거나 무너진 곳이 있으면 돌아갈 수 있다
    return this.fort.isSealed(c.line) ? 'no' : 'ground';
  }

  /** 빈 자리를 채워 AI 부대를 세운다: 적이 오는 쪽부터 (성문 · 가까운 구간) */
  autoPost(l: FortLine, squads: SquadState[], foe: [number, number]) {
    const n = this.fort.nearest(l, foe[0], foe[1]);
    const gates = l.gates.map((g) => g.s).sort((a, b) => Math.abs(this.fort.delta(l, a, n.s)) - Math.abs(this.fort.delta(l, b, n.s)));
    const spots = [n.s, ...gates, ...[1, -1, 2, -2, 3, -3].map((k) => n.s + k * 16)];
    let k = 0;
    for (const s of squads) {
      if (s.wall?.f === l.id && Math.abs(this.fort.delta(l, s.wall.s, spots[Math.min(k, spots.length - 1)])) < 30) { k++; continue; }
      while (k < spots.length) { const err = this.post(s, l, spots[k++]); if (!err) break; }
    }
  }

  /** 불러온 뒤 */
  cleanLoaded() {
    this.posts.clear(); this.slotOf.clear();
    for (const u of this.state.units) { u.weapon = undefined; u.fortAct = undefined; if (u.wall && !this.fort.line(u.wall.f)) u.wall = undefined; if (u.climb) u.climb = undefined; }
    for (const s of this.state.squads) if (s.wall && !this.fort.line(s.wall.f)) s.wall = undefined;
  }
  /** 성벽 높이에서 떨어진 피해 */
  fallDamage(h: number) { return h * FORT_DEFENSE.fallPerM; }
}

/** 통로 걷기 빠르기 (m/s, 도보 × 이것) */
const COMBAT_WALK = 2.2;
