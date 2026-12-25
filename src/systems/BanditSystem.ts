import type { System } from '../core/Game';
import type { GameState, BanditState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import type { FactionController } from './FactionController';
import type { BuildingState } from '../entities/Building';
import type { ResourceId } from '../data/resources';
import { BANDITS } from '../data/ai/bandits';
import { Registry } from '../core/Registry';
import { mulberry32 } from '../core/rng';

type Loot = Partial<Record<ResourceId, number>>;

/**
 * 도적 무리 (data/ai/bandits). 생각은 think초마다, 바꾸는 일은 모두 FactionController 명령으로:
 *  - 산채가 없으면 지도 가장자리 숲(마을에서 minDist~maxDist)에 세운다 (placeCamp) · 지키는 무리를 둔다 (raiseBand)
 *  - 습격 때가 되면 (마을 크기·재고에 따라 잦아진다) 목표를 고른다: 약한 창고 / 고립된 건물. 우리 병사가 많으면 미룬다
 *  - 습격 무리는 창고를 털고(CombatSystem 약탈) 산채로 돌아와 약탈품을 쌓는다 (gatherBand). 사기가 꺾이면 달아난다 (패주)
 *  - 산채가 부서지면 습격이 멈추고 약탈품 일부가 돌아온다 (denDestroyed) — pauseDays 뒤 다른 곳에 새 산채
 */
export class BanditSystem implements System {
  readonly name = 'bandits';
  private acc = 0;
  /** 무리마다 지난 자리 · 그 뒤 흐른 초 (막힘 살피기) */
  private moved = new Map<number, { x: number; z: number; t: number }>();
  /** 싸우는 중인가 (CombatSystem.isEngaged) · 무리 가운데 */
  engaged: (squad: number) => boolean = () => false;
  centroid: (squad: number) => [number, number] = () => [0, 0];
  /** 끄기 (새 게임 설정 — 5단계) */
  enabled = true;
  /** 이 시스템이 읽는 것 (main이 잇는다) */
  terrainOk: (x: number, z: number) => boolean = () => true;
  mapHalf = 480;
  soldierCount: (x?: number, z?: number, r?: number) => number = () => 0;
  hpRatio: (b: BuildingState) => number = () => 1;
  /** 산채 문 앞 자리 */
  doorOf: (b: BuildingState) => [number, number] = (b) => [b.x, b.z + 4];
  /** 되찾은 것을 우리 창고로 — 넣은 양 */
  giveBack: (res: ResourceId, amt: number) => number = () => 0;
  notify: (msg: string, sec?: number) => void = () => {};

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {}

  private get B(): BanditState { return (this.state.bandits ??= { next: this.state.time + BANDITS.den.firstDay, seed: 1 }); }
  get den() { return this.B.den; }
  denBuilding() { const d = this.B.den; return d ? this.state.building(d.uid) : undefined; }

  update(dt: number): void {
    if (!this.enabled || !this.state.threats.bandits) return;
    this.acc += dt;
    if (this.acc < BANDITS.think) return;
    const step = this.acc; this.acc = 0;
    const B = this.B, t = this.state.time;
    if (!B.den) { if (t >= B.next) this.found(); this.strays(step); return; }
    const b = this.denBuilding();
    if (!b) { this.denDestroyed(); return; }
    this.grow(step);
    this.raids(step);
    if (t >= B.den.nextRaid && !B.den.raids.length) this.tryRaid();
  }

  /** 지난 하루치 늘어남 (약탈품이 쌓이면 한도가 커진다) */
  private grow(step: number) {
    const d = this.B.den!, D = BANDITS.den;
    const days = step / 720;
    const cap = this.cap();
    if (d.men < cap) d.men = Math.min(cap, d.men + D.growPerDay * days);
  }
  cap() { const d = this.B.den; const D = BANDITS.den; return Math.min(D.maxMenCap, D.maxMen + (d ? this.value(d.loot) / D.perLoot : 0)); }

  /** 약탈품 값 */
  value(l: Loot | undefined) { let v = 0; for (const [k, n] of Object.entries(l ?? {})) v += (n ?? 0) * (BANDITS.value[k as ResourceId] ?? 0.3); return v; }

  // ── 산채 세우기 ──
  /** 우리 마을 가운데 (관아, 없으면 건물들 가운데) */
  private villageCenter(): [number, number] | null {
    const mine = this.state.buildings.filter((b) => !b.faction && b.status === 'complete');
    const hq = mine.find((b) => Registry.building(b.defId).role.type === 'hq');
    if (hq) return [hq.x, hq.z];
    if (!mine.length) return null;
    return [mine.reduce((a, b) => a + b.x, 0) / mine.length, mine.reduce((a, b) => a + b.z, 0) / mine.length];
  }

  found(): boolean {
    const c = this.villageCenter();
    if (!c) return false;
    const D = BANDITS.den, H = this.mapHalf;
    const rnd = mulberry32(this.B.seed++ * 7919 + 13);
    for (let k = 0; k < 120; k++) {
      // 가장자리 띠의 한 점 (네 변 중 하나)
      const side = Math.floor(rnd() * 4), along = (rnd() * 2 - 1) * (H - D.edgeBand[1]);
      const inset = H - (D.edgeBand[0] + rnd() * (D.edgeBand[1] - D.edgeBand[0]));
      const x = side === 0 ? inset : side === 1 ? -inset : along;
      const z = side === 2 ? inset : side === 3 ? -inset : along;
      const d = Math.hypot(x - c[0], z - c[1]);
      if (d < D.minDist || (d > D.maxDist && k < 90)) continue;
      if (!this.terrainOk(x, z)) continue;
      const uid = this.faction.placeCamp(BANDITS.faction, D.building, x, z);
      if (uid == null) continue;
      const b = this.state.building(uid)!;
      this.B.den = { uid, men: D.men, loot: {}, raids: [], nextRaid: this.state.time + BANDITS.raid.firstDelay };
      this.raiseGuards(b);
      this.bus.emit('bandit:den', { uid });
      this.notify(`<b>도적</b>이 마을 밖 숲에 산채를 틀었다는 소문이 돕니다`, 5);
      return true;
    }
    this.B.next = this.state.time + 0.5;
    return false;
  }

  private raiseGuards(b: BuildingState) {
    const d = this.B.den!;
    const [x, z] = this.doorOf(b);
    const n = Math.min(BANDITS.den.guards, Math.floor(d.men));
    if (n <= 0) return;
    const s = this.faction.raiseBand(BANDITS.faction, BANDITS.unit, n, x, z);
    if (s < 0) return;
    this.faction.setHold(s, true);
    this.faction.setNoPursuit(s, true);
    d.guard = s;
    d.guardN = n;
  }

  // ── 습격 ──
  /** 다음 습격까지 (게임 날): 마을이 크고 쌓인 것이 많을수록 짧다 */
  interval() {
    const R = BANDITS.raid;
    const k = 1 + this.state.households.length * R.perHousehold + this.stockValue() / R.stockRef;
    return Math.max(R.min, Math.min(R.base, R.base / k));
  }
  private stockValue() { let v = 0; for (const b of this.state.buildings) if (!b.faction && b.store) v += this.value(b.store); return v; }
  raidSize() {
    const R = BANDITS.raid.size, d = this.B.den;
    const want = Math.min(R.max, Math.round(R.base + this.state.households.length * R.perHousehold));
    const guards = d?.guard != null ? (this.state.squads.find((s) => s.id === d.guard)?.members.length ?? 0) : 0;
    return Math.max(0, Math.min(want, Math.floor((d?.men ?? 0) - guards)));
  }

  /** 목표 고르기: 약한 창고 / 고립된 건물 — 점수와 이유 */
  /** 넘을 수 없는 성벽 안 (main) */
  guarded: (b: BuildingState) => boolean = () => false;
  pickTarget(): { b: BuildingState; why: string; score: number } | null {
    const R = BANDITS.raid, den = this.denBuilding();
    if (!den) return null;
    const mine = this.state.buildings.filter((b) => !b.faction && b.status === 'complete' && Registry.building(b.defId).role.type !== 'den' && !this.guarded(b));
    let best: { b: BuildingState; why: string; score: number } | null = null;
    for (const b of mine) {
      const loot = b.store ? this.value(b.store) : 0;
      const isolated = !mine.some((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < R.isolatedRadius);
      if (loot < 1 && !isolated) continue;
      const guards = this.soldierCount(b.x, b.z, R.guardRadius);
      const score = loot * R.lootWeight + (isolated ? R.isolatedBonus : 0) - guards * R.guardPenalty
        - Math.hypot(b.x - den.x, b.z - den.z) * R.distPenalty - this.hpRatio(b) * R.hpPenalty;
      if (!best || score > best.score) best = { b, score, why: loot >= 1 ? `창고 (재고 값 ${Math.round(loot)}${guards ? ` · 병사 ${guards}` : ''})` : '고립된 건물' };
    }
    return best;
  }

  tryRaid(force = false): string {
    const d = this.B.den, den = this.denBuilding();
    if (!d || !den) return '산채 없음';
    const R = BANDITS.raid;
    const n = this.raidSize();
    const later = (why: string) => { d.nextRaid = this.state.time + R.postponeDays; d.note = why; return why; };
    if (n < 2) return later('도적이 모자람');
    const soldiers = this.soldierCount();
    if (!force && soldiers >= n * R.postponeRatio) return later(`병사가 많아 미룸 (병사 ${soldiers} · 도적 ${n})`);
    const tg = this.pickTarget();
    if (!tg) return later(this.state.buildings.some((b) => !b.faction && this.guarded(b)) ? '모두 높은 성벽 안 — 포기' : '노릴 곳 없음');
    const [x, z] = this.doorOf(den);
    const s = this.faction.raiseBand(BANDITS.faction, BANDITS.unit, n, x, z);
    if (s < 0) return later('무리를 못 모음');
    this.faction.attackBuilding(s, tg.b.uid);
    d.men -= n;
    d.raids.push(s);
    d.nextRaid = this.state.time + this.interval();
    d.note = `${Registry.building(tg.b.defId).name} 습격 — ${tg.why}`;
    this.bus.emit('bandit:raid', { squad: s, target: tg.b.uid, count: n });
    return d.note;
  }

  /** 습격 무리 살피기: 목표를 잃었거나 패주에서 벗어나면 물러난다 · 다 쓰러지면 지운다 */
  private raids(step: number) {
    const d = this.B.den!;
    d.raids = d.raids.filter((id) => {
      const s = this.state.squads.find((q) => q.id === id);
      if (!s || !s.members.length) { if (s) this.faction.gatherBand(id); this.moved.delete(id); return false; }
      if (this.stuck(s.id, step) && !s.rout) {
        if (s.withdraw) { this.returned(s.id); return false; }
        s.target = undefined;
      }
      // 한 번 무너졌다 추스른 무리는 다시 덤비지 않고 물러난다
      if (!s.rout && s.rallies && s.target) s.target = undefined;
      if (!s.rout && !s.target && !s.withdraw) s.withdraw = true;
      return true;
    });
    // 지키는 무리에서 쓰러진 사람만큼 산채 도적이 준다
    const g = d.guard != null ? this.state.squads.find((s) => s.id === d.guard) : undefined;
    const gn = g?.members.length ?? 0;
    if (d.guardN != null && gn < d.guardN) d.men = Math.max(0, d.men - (d.guardN - gn));
    d.guardN = gn;
    if (d.guard != null && !gn) { if (g) this.faction.gatherBand(g.id); d.guard = undefined; d.guardN = undefined; }
    const den = this.denBuilding();
    if (d.guard == null && den && d.men >= BANDITS.den.guards) this.raiseGuards(den);
  }

  /** 막혔나: stuckSec 동안 stuckDist도 못 움직임 (싸우는 중은 빼고) */
  private stuck(id: number, step: number): boolean {
    const R = BANDITS.raid;
    const [x, z] = this.centroid(id);
    const m = this.moved.get(id);
    if (!m || Math.hypot(x - m.x, z - m.z) > R.stuckDist || this.engaged(id)) { this.moved.set(id, { x, z, t: 0 }); return false; }
    m.t += step;
    if (m.t < R.stuckSec) return false;
    this.moved.delete(id);
    return true;
  }

  /** 산채로 돌아온 무리 (CombatSystem 'combat:looted' · 막혀 숲으로 빠져나감) */
  returned(squad: number) {
    const d = this.B.den;
    const s = this.state.squads.find((q) => q.id === squad);
    if (!s || s.faction !== BANDITS.faction) return;
    this.moved.delete(squad);
    // 아직 지고 있는 짐도 약탈품으로
    for (const id of s.members) {
      const u = this.state.units.find((q) => q.id === id);
      if (!u?.carry) continue;
      (s.loot ??= {})[u.carry.res] = (s.loot[u.carry.res] ?? 0) + u.carry.amt;
      u.carry = undefined;
    }
    if (d && d.raids.includes(squad)) {
      for (const [k, v] of Object.entries(s.loot ?? {})) d.loot[k as ResourceId] = (d.loot[k as ResourceId] ?? 0) + (v ?? 0);
      d.men += this.faction.gatherBand(squad);
      d.raids = d.raids.filter((id) => id !== squad);
      this.bus.emit('bandit:returned', { squad, loot: s.loot ?? {} });
    } else if (!d || d.guard !== squad) this.faction.gatherBand(squad);
  }

  /** 산채가 없을 때 남은 무리: 가장자리로 물러나 사라진다 */
  private strays(step: number) {
    for (const s of [...this.state.squads]) {
      if (s.faction !== BANDITS.faction || s.rout) continue;
      if (!s.members.length || this.stuck(s.id, step)) { this.faction.gatherBand(s.id); continue; }
      if (!s.withdraw) { s.target = undefined; s.hold = false; s.withdraw = true; }
    }
  }

  /** 산채가 부서짐: 약탈품 일부를 돌려받고, 무리는 흩어진다, 습격은 멈춘다 */
  denDestroyed() {
    const d = this.B.den;
    if (!d) return;
    const back: Loot = {};
    for (const [k, v] of Object.entries(d.loot)) {
      const amt = Math.floor((v ?? 0) * BANDITS.den.returnFrac);
      if (amt <= 0) continue;
      const got = this.giveBack(k as ResourceId, amt);
      if (got > 0) back[k as ResourceId] = got;
    }
    // 남은 무리: 가장자리 쪽으로 물러나 사라진다
    const H = this.mapHalf;
    const den = this.state.building(d.uid);
    const cx = den?.x ?? 0, cz = den?.z ?? 0;
    for (const s of this.state.squads) {
      if (s.faction !== BANDITS.faction) continue;
      const ex = Math.abs(cx) > Math.abs(cz) ? Math.sign(cx || 1) * (H - 10) : cx;
      const ez = Math.abs(cx) > Math.abs(cz) ? cz : Math.sign(cz || 1) * (H - 10);
      s.base = [ex, ez];
    }
    this.B.den = undefined;
    this.B.next = this.state.time + BANDITS.den.pauseDays;
    this.bus.emit('bandit:destroyed', { back });
  }
}
