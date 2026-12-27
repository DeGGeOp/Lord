import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { BOATS, FERRY, ferryTime, type BoatDef, type BoatId } from '../data/ferries';
import type { BuildingState, FerryRun } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import type { Terrain } from '../world/Terrain';
import type { BridgeSystem, Crossing } from './BridgeSystem';
import { walk } from './Movement';
import type { Footprint } from './Occupancy';
import type { BoatLink, Pt } from './Pathfinder';

/** 한쪽 선착장: 물가에서 물 안으로 (나루 좌표 s) */
export interface Landing {
  /** 뭍 쪽 끝 · 물 쪽 끝 · 손님이 서는 뿌리 · 배가 닿는 가운데 */
  s0: number; s1: number; root: number; berth: number;
  /** 뭍 쪽·물 쪽 끝의 널 높이 */
  y0: number; y1: number;
  /** 뿌리 (월드) */
  at: Pt;
}
/** 나루 모양 (건물 자리에서 다시 셈한다 — 저장하지 않는다). 좌표: a에서 b로 s, 옆으로 v */
export interface FerryShape { a: Pt; b: Pt; dir: Pt; len: number; water: number; ends: [Landing, Landing]; boat: BoatDef }
export interface FerryPlan { ok: boolean; why: string; cross: Crossing; shape: FerryShape | null; hut: { fp: Footprint; baseY: number } | null; boat: BoatId }

/** 두 물가 사이의 나루 모양 (땅과 물에서 셈한다) */
export function ferryShape(t: Terrain, boat: BoatDef, a: Pt, b: Pt): FerryShape {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], D = FERRY.dock;
  const S = { a, b, dir, len, boat, water: t.waterY((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) } as FerryShape;
  const land = (g: 1 | -1): Landing => {
    const W = (o: number) => (g > 0 ? o : len - o);
    let out = 1;
    // 배가 뜰 만큼 깊어질 때까지 (물이 좁으면 셋에 하나까지만)
    const most = Math.min(D.out, len * 0.34);
    while (out < most) { const [x, z] = FerrySystem.world(S, W(out + 1), 0); if (t.isWater(x, z, true) && t.waterY(x, z) - t.groundAt(x, z) >= D.float) break; out += 0.25; }
    const root = W(-D.land - FERRY.root), at = FerrySystem.world(S, root, 0), [hx, hz] = FerrySystem.world(S, W(-D.land), 0);
    return { s0: W(-D.land), s1: W(out + 0.8), root, berth: W(out + 0.9 + boat.len / 2), at, y0: t.groundAt(hx, hz) + 0.08, y1: S.water + D.over };
  };
  S.ends = [land(1), land(-1)];
  return S;
}

type Phase = 'board' | 'seat' | 'land';
interface Rider { id: number; phase: Phase; seat: [number, number]; /** 오르내리는 길에서 온 거리 */ d: number; crew: boolean }
interface Waiter { id: number; tx: number; tz: number; seen: number; cart: boolean }
interface Run {
  /** 배 자리 0(움막 쪽)~1 · 닿아 있는 쪽 (가는 중이면 null) · 가는 쪽 */
  s: number; side: 0 | 1 | null; to: 0 | 1; t: number; quiet: number;
  riders: Rider[]; queue: [Waiter[], Waiter[]]; trips: number; carried: number;
  /** 사공이 배를 부르는 쪽 (배에 사공이 없을 때) */
  call: 0 | 1 | null;
}
/** 화면·패널이 보는 형편 */
export interface FerryStatus { crew: number; aboard: number; seats: number; queue: [number, number]; state: string; trips: number; carried: number }

/**
 * 나루: 배가 두 선착장을 오가며 줄 선 사람을 태워 나른다. 걷는 쪽(Mover)은 길에 든 뱃길 두 점에서 board()를 부르고,
 * 내릴 때까지 hold()가 참이다. 사공은 나루 건물에 배정된 주민이다 — 하나도 없으면 배가 뜨지 않는다.
 */
export class FerrySystem implements System {
  readonly name = 'ferry';
  private runs = new Map<number, Run>();
  private shapes = new Map<number, { key: string; S: FerryShape }>();
  /** 줄 섰거나 탄 사람 → 나루 */
  private who = new Map<number, number>();
  private now = 0;
  private open = '';
  /** main이 잇는다: 쓸 수 있는 나루가 바뀜 (길찾기를 비운다) · 건물 자리 재기 · 그 자리가 막혔는가 */
  onOpen: () => void = () => {};
  site: (defId: string, x: number, z: number, face: Pt) => { fp: Footprint; baseY: number } | null = () => null;
  blocked: (x: number, z: number) => boolean = () => false;
  forget: (unit: number) => void = () => {};
  /** 큰물인가 (배가 느려진다) */
  flooded: () => boolean = () => false;
  /** 큰물에 느려지는 몫 */
  slow() { return this.flooded() ? FERRY.flood : 1; }
  /** 물이 불어 배가 떠오른 높이 */
  rise(S: FerryShape) { return this.terrain.swell ? this.terrain.waterRise((S.a[0] + S.b[0]) / 2, (S.a[1] + S.b[1]) / 2) : 0; }

  constructor(private state: GameState, private terrain: Terrain, private bridges: BridgeSystem) {}

  // ── 자리 ──────────────────────────

  static defOf(boat: BoatId) { return boat === 'large' ? 'ferry_large' : 'ferry'; }
  boatOf(b: BuildingState): BoatDef | null { const r = Registry.building(b.defId).role; return r.type === 'ferry' ? BOATS[r.boat] : null; }
  isFerry(b: BuildingState) { return !!b.ferry && !!this.boatOf(b); }
  list(): BuildingState[] { return this.state.buildings.filter((b) => this.isFerry(b)); }
  shape(b: BuildingState): FerryShape | null {
    const boat = this.boatOf(b);
    if (!boat || !b.ferry) return null;
    const key = `${b.ferry.a}|${b.ferry.b}`, c = this.shapes.get(b.uid);
    if (c && c.key === key) return c.S;
    const S = this.make(boat, b.ferry.a, b.ferry.b);
    this.shapes.set(b.uid, { key, S });
    return S;
  }
  static world(S: FerryShape, s: number, v: number): Pt { return [S.a[0] + S.dir[0] * s - S.dir[1] * v, S.a[1] + S.dir[1] * s + S.dir[0] * v]; }
  static local(S: FerryShape, x: number, z: number): Pt { const dx = x - S.a[0], dz = z - S.a[1]; return [dx * S.dir[0] + dz * S.dir[1], -dx * S.dir[1] + dz * S.dir[0]]; }

  private make(boat: BoatDef, a: Pt, b: Pt): FerryShape { return ferryShape(this.terrain, boat, a, b); }

  /** 두 물가를 찍어 나루를 놓으면. 물이 없거나 둘이면 글 */
  between(boat: BoatId, p: Pt, q: Pt): FerryPlan | string { const c = this.bridges.between(p, q); return typeof c === 'string' ? c : this.plan(boat, c); }
  /** 미리보기에서 정한 두 물가 그대로 (방향을 다시 맞추지 않는다) */
  exact(boat: BoatId, a: Pt, b: Pt): FerryPlan | string {
    const snap = this.bridges.snap;
    this.bridges.snap = false;
    try { const c = this.bridges.between(a, b); return typeof c === 'string' ? c : this.plan(boat, { ...c, a, b }); } finally { this.bridges.snap = snap; }
  }
  plan(boat: BoatId, cross: Crossing): FerryPlan {
    const B = BOATS[boat], out: FerryPlan = { ok: false, why: '', cross, shape: null, hut: null, boat };
    // 바다·부두 같은 까닭은 다리와 같다. 여울 곁이어도 배는 띄울 수 있다
    const why = !cross.wet ? cross.why : cross.why && !/여울/.test(cross.why) ? cross.why : cross.wet > FERRY.maxWet ? `너무 넓음 (${FERRY.maxWet}m까지)`
      : cross.wet < B.minWet ? `물이 좁음 — 다리가 낫다 (${B.minWet}m부터)` : cross.depth < FERRY.minDepth ? '얕아서 배가 뜨지 않음' : '';
    if (why) { out.why = why; return out; }
    const S = (out.shape = this.make(B, cross.a, cross.b)), t = this.terrain;
    // 배는 고물이나 이물을 선착장에 대고 선다
    if (S.ends[1].berth - S.ends[0].berth < 2) { out.why = '물이 좁음 — 다리가 낫다'; return out; }
    for (const e of S.ends) {
      for (const v of [-0.8, 0, 0.8]) { const [x, z] = FerrySystem.world(S, e.root, v); if (t.isWater(x, z)) { out.why = '물가가 고르지 않음'; return out; } if (t.slopeAt(x, z) > 0.9) { out.why = '물가가 너무 가파름'; return out; } if (this.blocked(x, z)) { out.why = '선착장 앞이 막힘'; return out; } }
      if (Math.abs(e.y0 - e.y1) > Math.abs(e.s1 - e.s0) * 0.5) { out.why = '물가가 너무 높음'; return out; }
    }
    if (this.crowded(S)) { out.why = '다른 다리나 나루와 너무 가까움'; return out; }
    out.hut = this.hutFor(S, FerrySystem.defOf(boat));
    if (!out.hut) out.why = '사공 움막을 지을 자리가 없음';
    out.ok = !out.why;
    return out;
  }
  private crowded(S: FerryShape): boolean {
    const half = S.boat.width + S.boat.dock, n = Math.ceil(S.len / 2), lines: { a: Pt; b: Pt; w: number }[] = [
      ...this.bridges.list.map((o) => ({ a: o.a, b: o.b, w: 3 })), ...this.list().map((o) => ({ a: o.ferry!.a, b: o.ferry!.b, w: 3 }))];
    for (const l of lines) for (let k = 0; k <= n; k++) {
      const [x, z] = FerrySystem.world(S, (S.len * k) / n, 0), dx = l.b[0] - l.a[0], dz = l.b[1] - l.a[1], f = Math.max(0, Math.min(1, ((x - l.a[0]) * dx + (z - l.a[1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - l.a[0] - dx * f, z - l.a[1] - dz * f) < half + l.w + FERRY.gap) return true;
    }
    return false;
  }
  /** 움막: 먼저 찍은 쪽 선착장 뒤 옆. 문은 선착장을 본다 */
  private hutFor(S: FerryShape, defId: string) {
    const r = S.ends[0].root;
    for (const back of FERRY.hut.back) for (const side of FERRY.hut.side) for (const g of [-1, 1]) {
      const [x, z] = FerrySystem.world(S, r - back, g * side), n = Math.hypot(S.ends[0].at[0] - x, S.ends[0].at[1] - z), got = this.site(defId, x, z, [(S.ends[0].at[0] - x) / n, (S.ends[0].at[1] - z) / n]);
      if (got) return got;
    }
    return null;
  }

  /** 나루 가까이인가 (다리를 겹쳐 놓지 못하게) */
  near(x: number, z: number): boolean {
    for (const b of this.list()) { const S = this.shape(b)!, [s, v] = FerrySystem.local(S, x, z); if (s > -3 && s < S.len + 3 && Math.abs(v) < S.boat.width + FERRY.gap) return true; }
    return false;
  }

  // ── 길찾기와 걷기 ──────────────────

  crewOf(b: BuildingState): UnitStateData[] { return this.state.units.filter((u) => u.role === 'gather' && u.home === b.uid && !u.fallen); }
  /** 배가 뜨는 나루인가 */
  running(b: BuildingState) { return b.status === 'complete' && !b.repair && b.ferry!.hide === undefined && (this.taken(b) || this.state.units.some((u) => u.role === 'gather' && u.home === b.uid && !u.fallen)); }
  /** 다른 세력이 빼앗아 쓰는가 (사공 없이 병사가 저어 건넌다) · 지금 배를 쓰는 세력 (이 고을이면 빈 글) */
  taken(b: BuildingState) { return !!b.ferry && b.ferry.by !== undefined && b.ferry.by !== (b.faction ?? 'player'); }
  holder(b: BuildingState): string { const f = b.ferry?.by ?? b.faction ?? ''; return f === 'player' ? '' : f; }
  /** 배를 이쪽 물가에 묶어 감춘다 (전쟁: 아무도 못 탄다). undefined = 다시 띄운다 */
  hide(b: BuildingState, side: 0 | 1 | undefined) { if (!b.ferry) return; if (side === undefined) delete b.ferry.hide; else b.ferry.hide = side; }
  /** 지금 배가 닿아 있는 쪽 (건너는 중이면 null) */
  sideOf(b: BuildingState): 0 | 1 | null { return this.run(b).side; }
  /** 배를 빼앗거나 되찾는다 (faction 없으면 이 고을의 것으로) */
  capture(b: BuildingState, faction: string | undefined) {
    if (!b.ferry) return;
    if (faction === undefined || faction === (b.faction ?? 'player')) delete b.ferry.by; else b.ferry.by = faction;
    delete b.ferry.hide;
    const R = this.run(b);
    for (const q of R.queue) for (const w of q.splice(0)) { this.who.delete(w.id); this.forget(w.id); }
    this.onOpen();
  }
  links(): BoatLink[] {
    const out: BoatLink[] = [];
    for (const b of this.usable) { const S = this.shape(b); if (S) out.push({ uid: b.uid, a: S.ends[0].at, b: S.ends[1].at, time: ferryTime(S.boat.id, S.len, this.slow()), cart: S.boat.cart, owner: this.holder(b) }); }
    return out;
  }
  private usable: BuildingState[] = [];

  /** 걷는 사람이 뱃길 앞에 왔다: 줄을 선다. 뱃길이 아니면 거짓 */
  board(u: UnitStateData, p: Pt, q: Pt, tx: number, tz: number): boolean {
    const eq = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
    for (const b of this.list()) {
      const S = this.shape(b)!, side = eq(p, S.ends[0].at) && eq(q, S.ends[1].at) ? 0 : eq(p, S.ends[1].at) && eq(q, S.ends[0].at) ? 1 : -1;
      if (side < 0) continue;
      // 그새 배가 끊겼으면 제자리에서 길을 다시 찾는다
      if (!this.usable.includes(b)) { this.forget(u.id); return true; }
      this.who.set(u.id, b.uid);
      this.run(b).queue[side as 0 | 1].push({ id: u.id, tx, tz, seen: this.now, cart: !!u.vehicle });
      return true;
    }
    return false;
  }
  hold(u: UnitStateData, tx: number, tz: number): boolean {
    const uid = this.who.get(u.id);
    if (uid === undefined) return false;
    const R = this.runs.get(uid);
    if (R?.riders.some((r) => r.id === u.id)) return true;
    for (const q of R?.queue ?? []) {
      const w = q.find((x) => x.id === u.id);
      if (!w) continue;
      w.seen = this.now;
      if (Math.hypot(w.tx - tx, w.tz - tz) <= FERRY.retarget) return true;
      q.splice(q.indexOf(w), 1);
    }
    this.who.delete(u.id); this.forget(u.id);
    return false;
  }
  /** 배에 탔거나 오르내리는 중 */
  aboard(id: number): boolean { const uid = this.who.get(id); return uid !== undefined && !!this.runs.get(uid)?.riders.some((r) => r.id === id); }

  private run(b: BuildingState): Run {
    let R = this.runs.get(b.uid);
    if (!R) { const side = (b.ferry!.s ?? 0) > 0.5 ? 1 : 0; this.runs.set(b.uid, (R = { s: side, side, to: side, t: 0, quiet: 0, riders: [], queue: [[], []], trips: 0, carried: 0, call: null })); }
    return R;
  }
  /** 배 가운데 (나루 좌표 s) */
  boatS(b: BuildingState): number { const S = this.shape(b)!, R = this.run(b); return S.ends[0].berth + (S.ends[1].berth - S.ends[0].berth) * R.s; }
  moving(b: BuildingState): number { const R = this.runs.get(b.uid); return !R || R.side !== null ? 0 : R.to ? 1 : -1; }

  // ── 매 틱 ──────────────────────────

  update(dt: number): void {
    this.now += dt;
    const all = this.list();
    this.usable = all.filter((b) => this.running(b));
    const key = this.usable.map((b) => b.uid).join();
    if (key !== this.open) { this.open = key; this.onOpen(); }
    for (const id of this.runs.keys()) if (!all.some((b) => b.uid === id)) this.drop(id);
    for (const b of all) if (b.status === 'complete' || this.runs.has(b.uid)) this.step(b, dt);
  }

  private step(b: BuildingState, dt: number) {
    const S = this.shape(b)!, R = this.run(b), taken = this.taken(b), hide = b.ferry!.hide, crew = taken ? [] : this.crewOf(b), unit = (id: number) => this.state.unit(id), open = this.usable.includes(b);
    // 사라졌거나 쓰러진 사람은 뺀다. 오래 걷지 않은 사람(다른 일이 생김)은 줄에서 뺀다
    R.riders = R.riders.filter((r) => { const u = unit(r.id); if (u && !u.fallen) return true; this.who.delete(r.id); return false; });
    R.queue.forEach((q, i) => { R.queue[i as 0 | 1] = q.filter((w) => { const u = unit(w.id); if (open && u && !u.fallen && this.now - w.seen < FERRY.forget) return true; this.who.delete(w.id); this.forget(w.id); return false; }); });
    // 사공: 움막 쪽에 배가 있으면 올라탄다. 일을 놓은 사공은 움막 쪽에서만 내린다
    const working = (id: number) => crew.some((u) => u.id === id);
    const seat = (u: UnitStateData) => { this.who.set(u.id, b.uid); R.riders.push({ id: u.id, phase: 'board', seat: this.crewSeat(S, R.riders.filter((r) => r.crew).length), d: 0, crew: true }); };
    R.call = null;
    for (const u of crew) {
      if (this.who.has(u.id)) {
        // 건너편에 사는 사공: 배를 줄로 당겨 와 그쪽에서 탄다
        const side = R.queue[1].some((w) => w.id === u.id) ? 1 : R.queue[0].some((w) => w.id === u.id) ? 0 : null;
        if (side === null) continue;
        if (R.side === side) { R.queue[side] = R.queue[side].filter((w) => w.id !== u.id); seat(u); }
        else { R.call = side; for (const w of R.queue[side]) if (w.id === u.id) w.seen = this.now; }
        continue;
      }
      u.state = 'toHome'; u.target = undefined;
      const [x, z] = S.ends[0].at;
      if (walk(u, x, z, dt) || Math.hypot(u.x - x, u.z - z) < 0.6) {
        if (R.side === 0) seat(u);
        else { u.state = 'idle'; R.call = 0; }
      }
    }
    // 빼앗은 배는 병사들이 스스로 젓는다. 빼앗긴 사공은 뭍에 내린다
    const men = taken ? 1 : R.riders.filter((r) => r.crew && r.phase === 'seat').length;
    if (taken && R.side !== null) for (const r of R.riders) if (r.crew && r.phase === 'seat') { r.phase = 'land'; r.d = 0; }
    // 감추는 배: 다 내리면 정한 쪽 물가로 가서 묶는다
    if (hide !== undefined && R.side !== null && R.riders.every((r) => r.crew && r.phase === 'seat')) { if (R.side !== hide) { R.side = null; R.to = hide; } b.ferry!.s = R.side ?? R.to; this.place(S, R); return; }
    if (R.side === null) {
      const v = S.boat.speed * this.slow() * (men > 1 ? FERRY.second : 1) * Math.min(1, 0.25 + 3 * Math.min(R.s, 1 - R.s) * 2), L = Math.abs(S.ends[1].berth - S.ends[0].berth);
      R.s = Math.max(0, Math.min(1, R.s + ((R.to ? 1 : -1) * v * dt) / L));
      if (R.s === R.to) { R.side = R.to; R.t = R.quiet = 0; R.trips++; for (const r of R.riders) if (!r.crew) { r.phase = 'land'; r.d = 0; } }
    } else this.docked(S, R, R.side, men, working, dt, taken);
    b.ferry!.s = R.side ?? R.to;
    this.place(S, R);
  }

  private docked(S: FerryShape, R: Run, side: 0 | 1, men: number, working: (id: number) => boolean, dt: number, taken: boolean) {
    R.t += dt; R.quiet += dt;
    const e = S.ends[side], crew = R.riders.filter((r) => r.crew);
    if (side === 0) for (const r of crew) if (!working(r.id) && r.phase === 'seat') { r.phase = 'land'; r.d = 0; }
    // 오르내리는 길: 뿌리 → 선착장 끝 → 자리. 앞사람과 띄워서
    const step = FERRY.board * dt, off = R.riders.filter((r) => r.phase === 'land'), on = R.riders.filter((r) => r.phase === 'board');
    off.sort((p, q) => this.path(e, p).L - this.path(e, q).L);
    off.forEach((r, i) => {
      const L = this.path(e, r).L, front = i ? off[i - 1] : null, room = !front || L - r.d > this.path(e, front).L - front.d + this.gapOf(front.id) - 1e-6;
      if (r.d === 0 && !room) return;
      r.d += step;
      if (r.d >= L) { const u = this.state.unit(r.id); if (u) { [u.x, u.z] = e.at; if (r.crew) u.fortAct = undefined; else R.carried++; } this.who.delete(r.id); R.riders.splice(R.riders.indexOf(r), 1); }
    });
    for (const r of on) { r.d += step; if (r.d >= this.path(e, r).L) r.phase = 'seat'; }
    if (off.length) { R.quiet = 0; return; }
    // 태우기
    const q = R.queue[side], cap = S.boat.seats, load = R.riders.reduce((n, r) => n + (r.crew ? 0 : this.weight(S, r.id)), 0), next = q[0];
    if (men && next) {
      const w = this.weight(S, next.id), last = on[on.length - 1];
      if (load + w <= cap && (!last || last.crew || last.d > this.gapOf(last.id))) {
        q.shift(); R.quiet = 0;
        R.riders.push({ id: next.id, phase: 'board', seat: this.seatFor(S, R, next.cart), d: 0, crew: false });
        return;
      }
    }
    if (on.length || R.t < FERRY.dwell) return;
    const full = !!next && load + this.weight(S, next.id) > cap, there = R.queue[side ? 0 : 1].length > 0;
    // 사공 없이 건너편에 남은 배는 줄로 당겨 온다 (빼앗은 배는 내린 자리에 둔다)
    const alone = !taken && !crew.length && (R.call !== null ? R.call !== side : side === 1);
    const leave = side === 1 && crew.length > 0 && crew.every((r) => !working(r.id));
    if (alone || (men && (full || (load > 0 && R.quiet > FERRY.hold) || (!load && !next && there) || (leave && !next) || (!taken && side === 1 && !load && !next && R.quiet > FERRY.home)))) { R.side = null; R.to = side ? 0 : 1; }
  }
  /** 자리 하나 1, 달구지는 배 한 척 */
  private weight(S: FerryShape, id: number) { return this.state.unit(id)?.vehicle ? S.boat.seats : 1; }
  private gapOf(id: number) { const u = this.state.unit(id); return u?.vehicle ? FERRY.queueCart : FERRY.spacing * (u?.unitType ? FERRY.soldier : 1); }
  private crewSeat(S: FerryShape, k: number): [number, number] { return [-S.boat.len * 0.4, (k ? 0.3 : -0.3) * S.boat.width]; }
  /** 빈 자리 (배 좌표: 앞뒤 · 옆) — 두 줄이나 세 줄로 이물부터 */
  private seatFor(S: FerryShape, R: Run, cart: boolean): [number, number] {
    if (cart) return [R.side ? 1.3 : -1.3, 0]; // 소가 앞에 선 만큼 뒤로
    const B = S.boat, cols = B.width > 2.4 ? 3 : 2, rows = Math.ceil(B.seats / cols), used = new Set(R.riders.filter((r) => !r.crew).map((r) => r.seat.join()));
    for (let i = 0; i < rows; i++) for (let c = 0; c < cols; c++) {
      const at: [number, number] = [B.len * 0.36 - (i * B.len * 0.6) / Math.max(1, rows - 1), (c - (cols - 1) / 2) * (cols > 2 ? 0.72 : 0.8)];
      if (!used.has(at.join())) return at;
    }
    return [0, 0];
  }
  private path(e: Landing, r: Rider): { L: number; at(d: number): Pt } {
    const p: Pt[] = [[e.root, 0], [e.berth + r.seat[0], 0], [e.berth + r.seat[0], r.seat[1]]];
    const acc = [0]; for (let i = 1; i < p.length; i++) acc.push(acc[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    return { L: acc[2], at: (d) => { let i = 1; while (i < 2 && d > acc[i]) i++; const f = Math.max(0, Math.min(1, (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1))); return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]; } };
  }

  /** 탄 사람·줄 선 사람의 자리 */
  private place(S: FerryShape, R: Run) {
    const c = S.ends[0].berth + (S.ends[1].berth - S.ends[0].berth) * R.s, e = S.ends[R.side ?? R.to];
    for (const r of R.riders) {
      const u = this.state.unit(r.id);
      if (!u) continue;
      let at: Pt = [c + r.seat[0], r.seat[1]];
      if (r.phase !== 'seat' && R.side !== null) { const p = this.path(e, r); at = p.at(r.phase === 'board' ? r.d : p.L - r.d); }
      [u.x, u.z] = FerrySystem.world(S, at[0], at[1]);
      if (r.crew) u.fortAct = r.phase === 'seat' && R.side === null ? 'row' : undefined;
    }
    R.queue.forEach((q, i) => {
      const end = S.ends[i], g = i ? 1 : -1; let d = 0;
      q.forEach((w, k) => {
        const u = this.state.unit(w.id);
        if (!u) return;
        // 뿌리에서 뭍 쪽으로 한 줄 (배에 오르는 사람과 겹치지 않게 조금 옆으로)
        const [x, z] = FerrySystem.world(S, end.root + g * (0.4 + d), 0.5 * (i ? 1 : -1) + (k % 2) * 0.1);
        d += w.cart ? FERRY.queueCart : FERRY.queue;
        if (this.terrain.isWater(x, z) || this.blocked(x, z)) return;
        const dx = x - u.x, dz = z - u.z, L = Math.hypot(dx, dz), st = 0.12;
        if (L > 0.05) { u.x += (dx / L) * Math.min(L, st); u.z += (dz / L) * Math.min(L, st); }
      });
    });
  }

  /** 나루가 없어짐: 탄 사람은 가까운 물가로 */
  private drop(uid: number) {
    const R = this.runs.get(uid), S = this.shapes.get(uid)?.S;
    if (R && S) for (const r of R.riders) { const u = this.state.unit(r.id); if (u) { [u.x, u.z] = S.ends[R.s > 0.5 ? 1 : 0].at; u.fortAct = undefined; } }
    for (const [id, f] of this.who) if (f === uid) { this.who.delete(id); this.forget(id); }
    this.runs.delete(uid); this.shapes.delete(uid);
  }

  // ── 그림과 패널 ────────────────────

  /** 이 사람의 발 높이 (선착장 널 · 배 바닥). 배와 상관없으면 null. 달구지의 소처럼 앞에 있는 것은 x, z만 다르다 */
  footY(id: number, x: number, z: number): number | null {
    const uid = this.who.get(id), b = uid === undefined ? undefined : this.state.building(uid), S = b && this.shape(b);
    if (!b || !S || !this.aboard(id)) return null;
    const [s, v] = FerrySystem.local(S, x, z), d = this.deckY(S, s, v);
    return d ?? (Math.abs(v) < S.boat.width / 2 + 0.2 && Math.abs(s - this.boatS(b)) < S.boat.len / 2 + 0.8 ? S.water + this.rise(S) + 0.12 : null);
  }
  private deckY(S: FerryShape, s: number, v: number): number | null {
    if (Math.abs(v) > S.boat.dock / 2 + 0.05) return null;
    for (const e of S.ends) { const f = (s - e.s0) / (e.s1 - e.s0); if (f >= 0 && f <= 1.02) return e.y0 + (e.y1 - e.y0) * f; }
    return null;
  }
  /** 배에 앉아 가는 사람이 보는 쪽 (걷는 시늉을 하지 않는다). 아니면 null */
  riding(id: number): number | null {
    const uid = this.who.get(id), R = uid === undefined ? undefined : this.runs.get(uid), r = R?.riders.find((q) => q.id === id);
    if (!R || !r || r.phase !== 'seat') return null;
    const S = this.shapes.get(uid!)!.S, g = (R.side === null ? R.to === 1 : R.side === 0) ? 1 : -1; // 닿아 있을 때는 떠날 쪽
    return Math.atan2(S.dir[0] * g, S.dir[1] * g);
  }
  status(b: BuildingState): FerryStatus {
    const S = this.shape(b)!, R = this.run(b), crew = this.crewOf(b).length, men = R.riders.filter((r) => r.crew).length, on = R.riders.length - men;
    if (b.ferry!.hide !== undefined || this.taken(b)) return { crew, aboard: on, seats: S.boat.seats, queue: [R.queue[0].length, R.queue[1].length], state: this.taken(b) ? '적이 배를 차지함' : R.side === null ? '배를 감추러 가는 중' : `배를 ${b.ferry!.hide ? '건너편' : '움막 쪽'}에 묶어 감춤`, trips: R.trips, carried: R.carried };
    const state = !crew ? '사공이 없어 배가 뜨지 않음' : !men ? '사공이 오는 중' : R.side === null ? (R.to ? '건너가는 중' : '돌아오는 중') : on ? '손님을 태우는 중' : R.side ? '건너편에서 기다림' : '움막 쪽에서 기다림';
    return { crew, aboard: on, seats: S.boat.seats, queue: [R.queue[0].length, R.queue[1].length], state: men && this.flooded() ? `${state} · 큰물이라 느림` : state, trips: R.trips, carried: R.carried };
  }

  /** 저장할 형편 */
  snapshot(b: BuildingState): FerryRun | undefined {
    const R = this.runs.get(b.uid); if (!R) return undefined;
    const line = (q: Waiter[]) => q.map(({ id, tx, tz, cart }) => ({ id, tx, tz, cart }));
    return { s: R.s, side: R.side, to: R.to, trips: R.trips, carried: R.carried, riders: R.riders.map((r) => ({ ...r, seat: [...r.seat] })), queue: [line(R.queue[0]), line(R.queue[1])] };
  }
  private restore(b: BuildingState, r: FerryRun) {
    const R = this.run(b), has = (q: { id: number }) => !!this.state.unit(q.id) && !this.who.has(q.id);
    Object.assign(R, { s: Math.max(0, Math.min(1, r.s)), side: r.side, to: r.to, trips: r.trips ?? 0, carried: r.carried ?? 0 });
    for (const q of r.riders ?? []) if (has(q)) { this.who.set(q.id, b.uid); R.riders.push({ ...q, seat: [...q.seat] }); }
    r.queue?.forEach((l, i) => { for (const q of l) if (has(q)) { this.who.set(q.id, b.uid); R.queue[i as 0 | 1].push({ ...q, seen: this.now }); } });
  }

  /** 불러온 뒤: 저장된 배·탄 사람·줄을 되살린다. 적힌 것이 없는데 물 위에 있던 사람은 가까운 물가로 */
  load() {
    this.reset();
    for (const b of this.list()) if (b.ferry!.run) { const r = b.ferry!.run; delete b.ferry!.run; if (b.status === 'complete') this.restore(b, r); }
    for (const b of this.list()) {
      const S = this.shape(b)!;
      for (const u of this.state.units) {
        if (this.who.has(u.id)) continue;
        const [s, v] = FerrySystem.local(S, u.x, u.z);
        if (s < S.ends[0].s0 || s > S.ends[1].s0 || Math.abs(v) > S.boat.width) continue;
        [u.x, u.z] = S.ends[s < S.len / 2 ? 0 : 1].at; if (u.fortAct === 'row') u.fortAct = undefined;
      }
    }
  }
  reset() { this.runs.clear(); this.shapes.clear(); this.who.clear(); this.usable = []; this.open = ''; }
}
