import type { System } from '../core/Game';
import type { GameState, WaeguState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import type { FactionController } from './FactionController';
import type { BuildingState } from '../entities/Building';
import type { ResourceId } from '../data/resources';
import { WAEGU } from '../data/ai/waegu';
import { Registry } from '../core/Registry';
import { mulberry32 } from '../core/rng';

type Loot = Partial<Record<ResourceId, number>>;
type Raid = NonNullable<WaeguState['raid']>;

/**
 * 왜구 (data/ai/waegu). 바다가 닿는 지역에만 온다 (main이 coastal을 정한다).
 * 생각은 think초마다, 바꾸는 일은 모두 FactionController 명령으로:
 *  - 습격 날이 되면 (오는 철에만, 마을이 크고 쌓인 것이 많을수록 잦다) 목표 창고를 고르고, 그 가까운 바닷가에 배를 댄다
 *  - 배가 닿으면 칼·창 무리와 활잡이 무리를 내린다 (raiseBand) → 창고를 턴다 (attackBuilding · CombatSystem 약탈)
 *  - 다 털었거나 사기가 꺾이면 배로 물러나 (내린 자리가 돌아갈 곳) 실은 것을 갖고 떠난다 (gatherBand). 되찾을 산채가 없다
 * 외교에 들지 않고 땅을 차지하지 않는다 — 지역 위협일 뿐이다.
 */
export class WaeguSystem implements System {
  readonly name = 'waegu';
  private acc = 0;
  private moved = new Map<number, { x: number; z: number; t: number }>();
  /** 꺼짐 (로비) · 바다가 닿는 지역인가 */
  enabled = true;
  coastal = false;
  /** main이 잇는 것 */
  seaDepth: (x: number, z: number) => number = () => -Infinity;
  isWater: (x: number, z: number) => boolean = () => false;
  mapHalf = 480;
  soldierCount: (x?: number, z?: number, r?: number) => number = () => 0;
  engaged: (squad: number) => boolean = () => false;
  centroid: (squad: number) => [number, number] = () => [0, 0];
  notify: (msg: string, sec?: number) => void = () => {};

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  get W(): WaeguState { return (this.state.waegu ??= { next: this.state.time + WAEGU.firstDay, seed: 1, count: 0, taken: {} }); }
  get raid() { return this.state.waegu?.raid; }
  get active() { return this.enabled && this.coastal && this.state.threats.waegu; }

  update(dt: number): void {
    if (!this.active) {
      // 도중에 끄면 와 있는 무리를 거두고 배를 치운다
      if (this.enabled && this.state.waegu?.raid) { this.dismiss(); this.state.waegu.raid = undefined; }
      return;
    }
    this.acc += dt;
    const r = this.W.raid;
    // 배가 움직이는 단계는 프레임마다 (그림이 매끄럽게)
    if (r && r.phase !== 'landed') { r.t += dt; this.shipTick(r); }
    if (this.acc < WAEGU.think) return;
    const step = this.acc; this.acc = 0;
    const W = this.W;
    if (!W.raid) { if (this.state.time >= W.next) this.tryRaid(); return; }
    if (W.raid.phase === 'landed') { W.raid.t += step; this.landedTick(W.raid, step); }
  }

  // ── 철 · 간격 ──
  seasonOf(day: number) { return Math.floor(day / WAEGU.season) % 4; }
  /** day 이후 처음으로 오는 철인 날 */
  nextOpen(day: number) {
    for (let k = 0; k < 8; k++) {
      if (WAEGU.seasons.includes(this.seasonOf(day))) return day;
      day = (Math.floor(day / WAEGU.season) + 1) * WAEGU.season + 0.25;
    }
    return day;
  }
  value(l: Loot | undefined) { let v = 0; for (const [k, n] of Object.entries(l ?? {})) v += (n ?? 0) * (WAEGU.value[k as ResourceId] ?? 0.3); return v; }
  private stockValue() { let v = 0; for (const b of this.state.buildings) if (!b.faction && b.store) v += this.value(b.store); return v; }
  interval() {
    const I = WAEGU.interval;
    const k = 1 + this.state.households.length * I.perHousehold + this.stockValue() / I.stockRef;
    return Math.max(I.min, Math.min(I.base, I.base / k));
  }
  raidSize() {
    const S = WAEGU.size;
    return Math.min(S.max, Math.round(S.base + this.state.households.length * S.perHousehold));
  }
  private later(why: string, days: number) {
    const W = this.W;
    W.next = this.nextOpen(this.state.time + days);
    W.note = why;
    return why;
  }

  // ── 습격 고르기 ──
  private hq(): BuildingState | undefined {
    return this.state.buildings.find((b) => !b.faction && b.status === 'complete' && Registry.building(b.defId).role.type === 'hq');
  }
  /** 넘을 수 없는 성벽 안 (main) */
  guarded: (b: BuildingState) => boolean = () => false;
  /** 노릴 창고: 재고 값 − 지키는 병사 (높은 성벽 안은 뺀다) */
  pickTarget(): BuildingState | null {
    const T = WAEGU.target;
    let best: BuildingState | null = null, bs = -Infinity;
    for (const b of this.state.buildings) {
      if (b.faction || b.status !== 'complete' || !b.store || this.guarded(b)) continue;
      const loot = this.value(b.store);
      if (loot < 1) continue;
      const s = loot * T.lootWeight - this.soldierCount(b.x, b.z, T.guardRadius) * T.guardPenalty;
      if (s > bs) { bs = s; best = b; }
    }
    return best;
  }
  /** 바다 깊이가 커지는 쪽 (단위 벡터) */
  private seaDir(x: number, z: number): [number, number] {
    const e = 4;
    const gx = this.seaDepth(x + e, z) - this.seaDepth(x - e, z), gz = this.seaDepth(x, z + e) - this.seaDepth(x, z - e);
    const g = Math.hypot(gx, gz) || 1;
    return [gx / g, gz / g];
  }
  /** 바닷가 한 점: 아무 점에서 바다 깊이 기울기를 따라 landBand 가운데로 */
  private shorePoint(x: number, z: number): [number, number] | null {
    const L = WAEGU.landing, want = (L.landBand[0] + L.landBand[1]) / 2, H = this.mapHalf - 8;
    for (let i = 0; i < 6; i++) {
      const d = this.seaDepth(x, z);
      if (!Number.isFinite(d)) return null;
      const [gx, gz] = this.seaDir(x, z);
      x += gx * (want - d); z += gz * (want - d);
      x = Math.max(-H, Math.min(H, x)); z = Math.max(-H, Math.min(H, z));
    }
    const d = this.seaDepth(x, z);
    if (d < L.landBand[0] || d > L.landBand[1] || this.isWater(x, z)) return null;
    return [x, z];
  }
  /** 뭍 길에 물이 끼었나 (강·섬) — 걸리는 칸 수 */
  private waterOnLine(ax: number, az: number, bx: number, bz: number) {
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
    let w = 0;
    for (let i = 2; i <= n; i++) if (this.isWater(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) w++;
    return w;
  }
  /** 내릴 곳: 목표에서 가깝고 관아에서 minDist 넘게, 뭍길에 물이 적은 곳 */
  pickLanding(tg: BuildingState): { lx: number; lz: number; sx: number; sz: number; dx: number; dz: number } | null {
    const L = WAEGU.landing, hq = this.hq();
    const cx = hq?.x ?? tg.x, cz = hq?.z ?? tg.z;
    const rnd = mulberry32(this.W.seed++ * 7717 + 31);
    let best: { lx: number; lz: number; score: number } | null = null;
    for (let k = 0; k < L.tries; k++) {
      const a = rnd() * Math.PI * 2, rr = L.minDist + rnd() * (L.maxDist - L.minDist);
      const p = this.shorePoint(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
      if (!p) continue;
      const dh = Math.hypot(p[0] - cx, p[1] - cz);
      if (dh < L.minDist * 0.8 || dh > L.maxDist * 1.2) continue;
      const score = Math.hypot(p[0] - tg.x, p[1] - tg.z) + this.waterOnLine(p[0], p[1], tg.x, tg.z) * 60;
      if (!best || score < best.score) best = { lx: p[0], lz: p[1], score };
    }
    if (!best) return null;
    const [dx, dz] = this.seaDir(best.lx, best.lz);
    let sx = best.lx + dx * L.shipOut, sz = best.lz + dz * L.shipOut;
    for (let i = 0; i < 6 && !this.isWater(sx, sz); i++) { sx += dx * 8; sz += dz * 8; }
    return { lx: best.lx, lz: best.lz, sx, sz, dx, dz };
  }

  tryRaid(force = false): string {
    const W = this.W;
    if (W.raid) return '이미 와 있음';
    if (!force && !WAEGU.seasons.includes(this.seasonOf(this.state.time))) return this.later('겨울 바다 — 다음 철로 미룸', 0);
    const n = this.raidSize();
    const soldiers = this.soldierCount();
    if (!force && soldiers >= n * WAEGU.postponeRatio) return this.later(`병사가 많아 미룸 (병사 ${soldiers} · 왜구 ${n})`, WAEGU.postponeDays);
    const tg = this.pickTarget();
    if (!tg) return this.later(this.state.buildings.some((b) => !b.faction && b.store && this.guarded(b)) ? '창고가 모두 높은 성벽 안 — 포기' : '노릴 창고 없음', WAEGU.postponeDays);
    const at = this.pickLanding(tg);
    if (!at) return this.later('배 댈 바닷가를 못 찾음', WAEGU.postponeDays);
    W.raid = { ...at, phase: 'arrive', t: 0, squads: [], target: tg.uid, loot: {}, men: n };
    W.note = `${Registry.building(tg.defId).name} 노림 — 재고 값 ${Math.round(this.value(tg.store))} · ${n}명`;
    this.bus.emit('waegu:arrive', { men: n, x: at.lx, z: at.lz });
    this.notify(`<b>왜선</b>이 바닷가로 다가옵니다 — 왜구 약 ${n}명`, 5);
    return W.note;
  }

  // ── 배 ──
  private shipTick(r: Raid) {
    const S = WAEGU.ship;
    if (r.phase === 'arrive' && r.t >= S.arriveSec) this.land(r);
    else if (r.phase === 'leave' && r.t >= S.leaveSec) this.W.raid = undefined;
  }
  /** 배 자리 [x, z, 보이는 정도 0~1] (그림) */
  shipPose(): [number, number, number] | null {
    const r = this.raid;
    if (!r || !this.active) return null;
    const S = WAEGU.ship;
    const ease = (u: number) => u * u * (3 - 2 * u);
    let off = 0, vis = 1;
    if (r.phase === 'arrive') { const u = Math.min(1, r.t / S.arriveSec); off = (1 - ease(u)) * S.travel; vis = Math.min(1, u * 4); }
    else if (r.phase === 'leave') { const u = Math.min(1, r.t / S.leaveSec); off = ease(u) * S.travel; vis = Math.min(1, (1 - u) * 4); }
    return [r.sx + r.dx * off, r.sz + r.dz * off, vis];
  }

  private land(r: Raid) {
    const bows = Math.round(r.men * WAEGU.bowFrac), blades = r.men - bows;
    const tg = r.target != null ? this.state.building(r.target) : undefined;
    // 가로로 조금 벌려 내린다 (바다 방향에 수직)
    const px = -r.dz, pz = r.dx;
    const a = blades > 0 ? this.faction.raiseBand(WAEGU.faction, WAEGU.unit, blades, r.lx + px * 4, r.lz + pz * 4) : -1;
    const b = bows > 0 ? this.faction.raiseBand(WAEGU.faction, WAEGU.bowUnit, bows, r.lx - px * 4 - r.dx * 3, r.lz - pz * 4 - r.dz * 3) : -1;
    r.squads = [a, b].filter((s) => s >= 0);
    for (const s of r.squads) {
      // 돌아갈 곳 = 내린 자리 (배)
      const q = this.state.squads.find((x) => x.id === s);
      if (q) q.base = [r.lx, r.lz];
      if (tg) this.faction.attackBuilding(s, tg.uid);
    }
    r.phase = 'landed'; r.t = 0;
    this.bus.emit('waegu:landed', { squads: [...r.squads], target: r.target });
  }

  private landedTick(r: Raid, step: number) {
    r.squads = r.squads.filter((id) => {
      const s = this.state.squads.find((q) => q.id === id);
      if (!s || !s.members.length) { if (s) this.faction.gatherBand(id); this.moved.delete(id); return false; }
      if (this.stuck(id, step) && !s.rout) {
        if (s.withdraw) { this.board(id); return false; }
        s.target = undefined;
      }
      // 목표가 무너졌거나 다 털었으면 다른 창고 하나 더, 아니면 물러난다 — 한 번 무너진 무리는 물러난다
      if (!s.rout && s.rallies && s.target) s.target = undefined;
      if (!s.rout && !s.target && !s.withdraw) s.withdraw = true;
      return true;
    });
    if (!r.squads.length) this.depart(r);
  }

  private stuck(id: number, step: number): boolean {
    const [x, z] = this.centroid(id);
    const m = this.moved.get(id);
    if (!m || Math.hypot(x - m.x, z - m.z) > WAEGU.stuckDist || this.engaged(id)) { this.moved.set(id, { x, z, t: 0 }); return false; }
    m.t += step;
    if (m.t < WAEGU.stuckSec) return false;
    this.moved.delete(id);
    return true;
  }

  /** 배에 오름 (CombatSystem 'combat:looted' · 막힘): 짐을 싣고 무리를 거둔다 */
  board(squad: number): boolean {
    const r = this.raid;
    if (!r || !r.squads.includes(squad)) return false;
    const s = this.state.squads.find((q) => q.id === squad);
    if (s) {
      for (const id of s.members) {
        const u = this.state.units.find((q) => q.id === id);
        if (!u?.carry) continue;
        (s.loot ??= {})[u.carry.res] = (s.loot[u.carry.res] ?? 0) + u.carry.amt;
        u.carry = undefined;
      }
      for (const [k, v] of Object.entries(s.loot ?? {})) r.loot[k as ResourceId] = (r.loot[k as ResourceId] ?? 0) + (v ?? 0);
      r.back = (r.back ?? 0) + this.faction.gatherBand(squad);
    }
    this.moved.delete(squad);
    r.squads = r.squads.filter((id) => id !== squad);
    if (!r.squads.length) this.depart(r);
    return true;
  }

  private depart(r: Raid) {
    if (r.phase !== 'landed') return;
    const W = this.W;
    const back = r.back ?? 0;
    for (const [k, v] of Object.entries(r.loot)) W.taken[k as ResourceId] = (W.taken[k as ResourceId] ?? 0) + (v ?? 0);
    W.count++;
    r.phase = 'leave'; r.t = 0;
    W.next = this.nextOpen(this.state.time + this.interval());
    this.bus.emit('waegu:left', { loot: { ...r.loot }, men: r.men, back });
  }

  /** 개발자 도구: 와 있는 무리를 모두 거두고 배를 보낸다 */
  dismiss() {
    const r = this.raid;
    if (!r) return;
    for (const id of [...r.squads]) this.faction.gatherBand(id);
    r.squads = [];
    if (r.phase === 'arrive') { this.W.raid = undefined; return; }
    this.depart(r);
  }
}
