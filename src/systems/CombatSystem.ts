import { isChild } from './People';
import { baseDamage, hitChance } from './combatMath';
import { simRandom } from '../core/simRng';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { System } from '../core/Game';
import { Registry } from '../core/Registry';
import { COMBAT, hostile, strikeSpeed } from '../data/combat';
import { FORT_DEFENSE, FORT_RULES } from '../data/walls';
import { DAY } from '../data/daynight';
import type { SquadState } from '../entities/Squad';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { getLayout } from '../entities/BuildingLayout';
import { buildingStages } from '../data/buildings/types';
import type { ResourceId } from '../data/resources';
import type { FactionController } from './FactionController';
import type { MilitarySystem } from './MilitarySystem';
import { walk } from './Movement';

/** 싸우는 사람 하나의 순간 상태 (저장하지 않는다 — 불러오면 교전은 풀리고 다시 찾는다) */
interface Fighter {
  /** 목표: 적 사람 id 또는 건물 uid */
  foe?: number;
  bld?: number;
  /** 다음 찌르기까지 (초) · 찌르기 시작 뒤 흐른 초 (−1 = 찌르지 않음) · 이번 찌르기 판정을 했나 */
  cd: number;
  act: number;
  hit?: boolean;
  /** 막기·밀리기 동작 남은 시간 */
  react: number;
  reactKind?: 'block' | 'recoil';
  /** 이 상대와 붙은 지 (초) — 첫 충돌 */
  since: number;
  /** 서 있을 자리 (이동 목표) */
  tx?: number;
  tz?: number;
}

type Side = 'front' | 'flank' | 'rear';

/**
 * 전투 (data/combat). 이전 프로젝트(DeGGeOp combat/Melee · Unit 사기 · 패주)를 우리 틱·상태에 맞춰 다시 씀.
 * - 부대(state.squads)마다 적 부대를 찾는다: 공격 목표가 있거나, 적 부대 중심이 engageRadius 안이면 교전.
 *   '진형 유지'면 자리 곁(holdRadius)의 적만 치고 holdLeash 밖으로 나가지 않는다. '추격 금지'면 도망치는 적은 쫓지 않는다.
 * - 사람마다 목표를 고른다 (가깝고, 이미 붙은 사람이 적은 적 — maxAttackers), 닿는 거리까지 다가가 찌른다.
 *   명중 = 기본 + (공격 − 방어) × perPoint + 측면·후방, 피해 = 공격 × mul − 방어 (최소) × 측면·후방 × 첫 충돌(긴 무기) × 고지 × 흔들림.
 *   빗나가면 상대가 막고, 맞으면 밀려난다. 체력 0이면 쓰러진다 (부상 / 전사).
 * - 사기: 동료가 쓰러짐 · 분대장이 쓰러짐 · 측면·후방으로 맞음 · 수에 밀림 → 내려가고, 싸움이 없으면 오른다. 바닥이면 패주.
 *   패주한 부대는 적에게서 멀어지고, 안전해지면 다시 모인다 (maxRallies번).
 * - 건물: 목표가 건물이면 둘레에 붙어 찌른다 → 내구도. 0이면 무너진다 (onCollapse). 적이 없으면 수리 현장을 연다.
 * 결과는 EventBus combat:* 로도 알린다.
 */
export class CombatSystem implements System {
  readonly name = 'combat';
  enabled = true;
  private acc = 0;
  /** 흐른 게임 초 (패주 시간 등) */
  private clock = 0;
  private fighters = new Map<number, Fighter>();
  /** 지금 교전 중인 부대 */
  private engaged = new Set<number>();
  /** 건물마다 마지막으로 맞은 때 (수리 대기) */
  private lastHit = new Map<number, number>();
  military!: MilitarySystem;
  /** 지형 높이 (고지 판정) */
  heightAt: (x: number, z: number) => number = () => 0;
  /** 사람이 선 높이 (땅·성벽 위·사다리 — systems/WallTopSystem) */
  yOf: (u: UnitStateData) => number = (u) => this.heightAt(u.x, u.z);
  /** 두 사람 사이에 성벽이 있나: ground 땅에서 · top 성벽 위에서 · over 목책 너머 · climb 사다리 끝 · no 칠 수 없음 */
  layer: (a: UnitStateData, b: UnitStateData, reach: number) => 'ground' | 'top' | 'over' | 'climb' | 'no' = () => 'ground';
  /** 성벽 위에서 상대 쪽으로 한 걸음 */
  topStep: (u: UnitStateData, e: UnitStateData, keep: number, dist: number) => void = () => {};
  /** 성벽 위에서 밀리기 */
  topPush: (e: UnitStateData, from: UnitStateData, dist: number) => void = () => {};
  /** 곧장 걷기를 막는 성벽 */
  barrier: (x0: number, z0: number, x1: number, z1: number) => boolean = () => false;
  /** 성벽에서 오는 피해 배율 (치·옹성) · 읍성 안 방어 배율 */
  hurtMul: (e: UnitStateData) => number = () => 1;
  shelter: (u: UnitStateData) => number = () => 1;
  /** 공성 무기 안에 숨은 정도 (화살·돌이 막힐 확률) */
  cover: (e: UnitStateData) => number = () => 0;
  /** 다른 시스템이 맡은 사람 (공성 무기 미는 사람·사다리 오르는 사람) — 싸울 상대를 찾지 않는다 */
  busy: (u: UnitStateData) => boolean = () => false;
  /** 물 (도망칠 곳 고르기 — 물로는 달아나지 않는다) */
  isWater: (x: number, z: number) => boolean = () => false;
  /** 건물이 무너짐 (main: construction.remove + 알림) */
  onCollapse: (b: BuildingState) => void = () => {};
  /** 사람이 전사함 (main: 가구 기록 · 알림) — 사람은 corpseTime 뒤 지운다 */
  onDeath: (u: UnitStateData, cause: string) => void = () => {};
  /** 부상자 회복 → 부대로 (main: military.rejoin) */
  onRecover: (u: UnitStateData) => void = () => {};

  constructor(private state: GameState, readonly bus: EventBus, readonly faction: FactionController) {}

  private unit(id: number | undefined) { return this.state.unit(id); }
  private sq(id: number | undefined) { return id == null ? undefined : this.state.squads.find((s) => s.id === id); }
  private squadOf(u: UnitStateData) { return this.state.squads.find((s) => s.members.includes(u.id)); }
  private alive(u: UnitStateData | undefined): u is UnitStateData { return !!u && !u.fallen && !!u.soldier; }
  /** 칠 수 있는 백성: 가구 사람 · 병사 아님 · 건물 밖 (집 안은 안전) */
  private civilian(u: UnitStateData | undefined): u is UnitStateData { return !!u && !u.fallen && u.wounded == null && !u.soldier && u.household != null && u.inside === undefined && !u.debug; }
  /** 칠 수 있는 상대 (병사 또는 밖에 있는 백성) */
  private hittable(u: UnitStateData | undefined): u is UnitStateData { return this.alive(u) || this.civilian(u); }
  /** 약탈: 창고에서 꺼내 장부에 '약탈'로 (main: Stockpile.takeFrom + ledger) — 꺼낸 양 */
  loot: (b: BuildingState, res: ResourceId, amt: number) => number = () => 0;
  /** 지고 가던 약탈 짐을 떨어뜨림 (main: 가까운 창고로 되돌림) */
  onDropLoot: (u: UnitStateData, res: ResourceId, amt: number) => void = () => {};
  /** 약탈 알림 (noticeSec마다 모아서): 부대 · 건물 · 자원별 양 */
  onPlunder: (s: SquadState, b: BuildingState | undefined, got: Partial<Record<ResourceId, number>>) => void = () => {};
  /** 맞은 백성 (main: 일에서 풀고 피신) */
  onCivilianHit: (u: UnitStateData) => void = () => {};
  private plunderLog = new Map<number, { b?: number; got: Partial<Record<ResourceId, number>>; t: number }>();
  /** 창고에 약탈할 자원이 남았나 */
  private raider(s: SquadState) { return !!s.faction && COMBAT.raiders.factions.includes(s.faction); }
  private lootable(b: BuildingState) { return COMBAT.plunder.order.some((r) => this.lootOf(b, r) >= 0.5); }
  /** 이 창고에서 털 수 있는 양: 우리 마을이면 숨겨 둔 몫(plunder.leave)은 빼고 */
  private lootOf(b: BuildingState, r: ResourceId) {
    const have = b.store?.[r] ?? 0, keep = b.faction ? 0 : COMBAT.plunder.leave[r] ?? 0;
    if (!keep || !have) return have;
    return Math.min(have, this.state.buildings.reduce((a, q) => a + (q.faction ? 0 : q.store?.[r] ?? 0), 0) - keep);
  }
  private carried(u: UnitStateData) { return u.carry?.amt ?? 0; }
  private max(s: SquadState, key: 'morale' | 'hp') { return Math.max(1, this.military.stat(s.unit, key) * (key === 'morale' ? this.military.leaderBonus(s) * (s.wall ? this.faction.apply('fort.morale', 1) : 1) : 1)); }
  private reach(s: SquadState) { return this.military.stat(s.unit, 'reach'); }

  /** MilitarySystem이 이 사람을 움직이지 않는다 (싸우는 중 · 쓰러짐 · 패주) */
  controls(u: UnitStateData) {
    if (u.fallen) return true;
    const s = this.squadOf(u);
    if (s?.rout) return true;
    const f = this.fighters.get(u.id);
    return !!f && (f.foe != null || f.bld != null);
  }
  /** 지금 맞붙은 상대가 있는가 */
  fighting(id: number) { return this.fighters.get(id)?.foe != null; }
  isEngaged(s: SquadState) { return this.engaged.has(s.id); }

  /** 부대 사기 평균 비율 (0~1) */
  moraleOf(s: SquadState) {
    let m = 0, n = 0;
    for (const id of s.members) { const u = this.unit(id); if (u?.soldier) { m += u.soldier.morale; n++; } }
    return n ? m / n / this.max(s, 'morale') : 0;
  }
  private addMorale(s: SquadState, delta: number) {
    const mx = this.max(s, 'morale');
    for (const id of s.members) { const u = this.unit(id); if (u?.soldier) u.soldier.morale = Math.max(0, Math.min(mx, u.soldier.morale + delta * mx)); }
  }

  // ── 건물 내구도 ──

  /** 건물 내구도 상한 */
  maxHp(b: BuildingState) {
    const def = Registry.building(b.defId);
    const L = getLayout(def, b.variantId, b.seed ?? b.uid);
    const area = Math.max(4, (L.site.x1 - L.site.x0) * (L.site.z1 - L.site.z0));
    let hp = this.faction.apply('building.hp', COMBAT.building.base + area * COMBAT.building.perM2);
    if (COMBAT.building.defensive.includes(b.defId)) hp = this.faction.apply('building.hp.defense', hp);
    return hp;
  }
  hpOf(b: BuildingState) { return b.hp ?? this.maxHp(b); }
  /** 내구도 비율 0~1 */
  hpRatio(b: BuildingState) { return b.hp == null ? 1 : Math.max(0, Math.min(1, b.hp / this.maxHp(b))); }
  /** 기능 배율 (손상되면 떨어진다) */
  condition(b: BuildingState) { const r = this.hpRatio(b); return r >= 1 ? 1 : COMBAT.building.minEff + (1 - COMBAT.building.minEff) * r; }
  /** 디버그: 내구도를 비율로 */
  setHp(b: BuildingState, ratio: number) { b.hp = ratio >= 1 ? undefined : this.maxHp(b) * Math.max(0, ratio); b.repair = undefined; this.lastHit.set(b.uid, this.clock); if (ratio <= 0) this.collapse(b); }

  damageBuilding(b: BuildingState, amt: number) {
    b.hp = Math.max(0, this.hpOf(b) - amt);
    b.repair = undefined;
    this.lastHit.set(b.uid, this.clock);
    if (b.hp <= 1e-6) this.collapse(b);
  }
  private collapse(b: BuildingState) {
    for (const s of this.state.squads) if (s.target?.kind === 'building' && s.target.id === b.uid) s.target = undefined;
    this.bus.emit('combat:collapsed', { uid: b.uid, defId: b.defId });
    this.onCollapse(b);
  }

  /** 건물 둘레의 가장 가까운 점 (월드) — 바닥 사각형(site) 테두리 */
  edgePoint(b: BuildingState, x: number, z: number): [number, number] {
    const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    const dx = x - b.x, dz = z - b.z;
    // localToWorld의 역: x' = dx c − dz s, z' = dx s + dz c
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const r = L.site;
    let px = Math.max(r.x0, Math.min(r.x1, lx)), pz = Math.max(r.z0, Math.min(r.z1, lz));
    if (px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1) {
      const d = [px - r.x0, r.x1 - px, pz - r.z0, r.z1 - pz], k = d.indexOf(Math.min(...d));
      if (k === 0) px = r.x0; else if (k === 1) px = r.x1; else if (k === 2) pz = r.z0; else pz = r.z1;
    }
    return [b.x + px * c + pz * s, b.z - px * s + pz * c];
  }

  // ── 매 틱 ──

  update(dt: number): void {
    if (!this.enabled) return;
    this.clock += dt;
    this.acc += dt;
    this.fallen(dt);
    if (this.acc >= COMBAT.tick) {
      const step = this.acc;
      this.acc = 0;
      this.think(step);
      this.flushPlunder();
      this.repairs();
      this.recover();
    }
    this.move(dt);
  }

  /** 부대 교전 판정 · 사람 목표 · 사기 · 패주 */
  private think(dt: number) {
    const squads = this.state.squads;
    const cent = new Map<number, [number, number]>();
    for (const s of squads) cent.set(s.id, this.military.centroid(s));
    this.engaged.clear();
    this.folk = null;
    for (const s of squads) {
      const c = cent.get(s.id)!;
      if (s.rout) { this.routTick(s, c, dt, cent); continue; }
      // 공격 목표: 부대가 그쪽으로 간다
      const tg = s.target;
      if (tg?.kind === 'squad') {
        const e = this.sq(tg.id);
        if (!e || !e.members.length || (e.rout && s.noPursuit)) s.target = undefined;
        else { const ec = cent.get(e.id) ?? this.military.centroid(e); this.aim(s, c, ec); }
      } else if (tg?.kind === 'building') {
        const b = this.state.building(tg.id);
        if (!b) s.target = undefined;
        else {
          const p = this.edgePoint(b, c[0], c[1]); this.aim(s, c, p, 1.5);
          if (this.raider(s) && COMBAT.raiders.spare.includes(b.defId) && !this.lootable(b)) { s.target = undefined; s.withdraw = true; }
          // 약탈하러 온 무리(가구 없는 세력)는 다 지거나 창고가 비면 물러난다
          if (s.faction && s.faction !== 'player' && b.store && s.members.some((id) => this.carried(this.unit(id)!) > 0)) {
            // 다 짐: 가득 졌거나, 지던 자원이 창고에 더 없음 (한 사람은 한 가지만 진다)
            const done = s.members.every((id) => {
              const u = this.unit(id);
              if (!u) return true;
              const have = this.carried(u);
              if (have >= COMBAT.plunder.carry - 1e-6) return true;
              return have > 0 ? this.lootOf(b, u.carry!.res) < 0.5 : !this.lootable(b);
            });
            if (done) { s.target = undefined; s.withdraw = true; }
          }
        }
      }
      // 약탈 무리는 오래 머물지 않는다 (털 것도 없이 버티면 경보가 끝나지 않아 마을이 멈춘다)
      if (this.raider(s) && tg && !s.withdraw && (s.raidT = (s.raidT ?? 0) + COMBAT.tick) > COMBAT.raiders.maxSec) { s.target = undefined; s.withdraw = true; }
      if (s.withdraw) this.withdrawTick(s, c);
      // 적 부대 찾기
      const near: SquadState[] = [], R = COMBAT.engageRadius + s.width * 0.5, Rt = tg?.kind === 'squad' ? COMBAT.engageRadius * 1.6 : 0, far = Math.max(R, Rt);
      for (const e of squads) {
        if (e === s || !e.members.length || !hostile(e.faction, s.faction) || (s.noPursuit && e.rout)) continue;
        const ec = cent.get(e.id)!, dx = ec[0] - c[0], dz = ec[1] - c[1];
        if (Math.abs(dx) > far || Math.abs(dz) > far) continue;
        const d = Math.hypot(dx, dz);
        if (d <= R || (Rt > 0 && tg!.id === e.id && d <= Rt)) near.push(e);
      }
      const bld = tg?.kind === 'building' ? this.state.building(tg.id) : undefined;
      if (near.length || bld) this.engaged.add(s.id);
      this.assign(s, near, bld);
      this.moraleTick(s, c, near, dt, cent);
    }
  }

  /** 부대를 목표 쪽으로 (진형 중심·방향) */
  private aim(s: SquadState, c: [number, number], p: [number, number], stop = 0) {
    const dx = p[0] - c[0], dz = p[1] - c[1], d = Math.hypot(dx, dz);
    if (d < 1e-3) return;
    s.dirX = dx / d; s.dirZ = dz / d;
    const k = Math.max(0, d - stop) / d;
    s.x = c[0] + dx * k; s.z = c[1] + dz * k; s.ordered = true;
  }

  /** 부대원마다 적 한 명(또는 건물) 고르기 */
  /** 이번 판정에서 칠 수 있는 백성 (부대마다 온 마을을 다시 훑지 않게) */
  private folk: UnitStateData[] | null = null;
  private assign(s: SquadState, near: SquadState[], bld?: BuildingState) {
    const foes: UnitStateData[] = [];
    for (const e of near) for (const id of e.members) { const u = this.unit(id); if (this.alive(u)) foes.push(u); }
    // 밖에 있는 적 백성 (가까우면 — 집 안은 안전)
    const civ: UnitStateData[] = [];
    if (s.members.length) {
      const c = this.military.centroid(s), R = COMBAT.searchRadius + COMBAT.civilian.radius + s.width;
      for (const u of this.folk ??= this.state.units.filter((q) => this.civilian(q))) if (hostile(u.faction, s.faction) && Math.abs(u.x - c[0]) < R && Math.abs(u.z - c[1]) < R) civ.push(u);
    }
    const load = new Map<number, number>();
    for (const f of this.fighters.values()) if (f.foe != null) load.set(f.foe, (load.get(f.foe) ?? 0) + 1);
    const post = !!s.wall, slots = s.hold && !post ? this.military.slots(s) : null, reach = this.reach(s);
    s.members.forEach((id, i) => {
      const u = this.unit(id);
      if (!this.alive(u)) return;
      if (this.busy(u)) { if (this.fighters.has(id)) this.release(u); return; }
      let f = this.fighters.get(id);
      const cur = f?.foe != null ? this.unit(f.foe) : undefined;
      const from = slots?.[i] ?? [u.x, u.z];
      const radius = s.hold || post ? COMBAT.holdRadius + reach : COMBAT.searchRadius;
      // 지금 상대가 아직 살아 있고 가까우면 그대로
      if (cur && this.hittable(cur) && Math.hypot(cur.x - from[0], cur.z - from[1]) <= radius + 2 && this.layer(u, cur, reach) !== 'no') return;
      let best: UnitStateData | undefined, bs = Infinity;
      const list: { e: UnitStateData; sc: number }[] = [];
      for (const e of foes) {
        const d = Math.hypot(e.x - from[0], e.z - from[1]);
        if (d > radius) continue;
        const n = load.get(e.id) ?? 0;
        if (n >= (e.wall || e.climb ? FORT_RULES.topAttackers : COMBAT.maxAttackers)) continue;
        // 같은 층(성벽 위끼리)의 적을 먼저
        list.push({ e, sc: d + n * COMBAT.crowdPenalty + (!!e.wall !== !!u.wall && !e.climb ? 30 : 0) });
      }
      // 가까운 차례로, 성벽에 막히지 않은 첫 상대
      list.sort((a, b) => a.sc - b.sc);
      for (const q of list.slice(0, 5)) if (this.layer(u, q.e, reach) !== 'no') { best = q.e; bs = q.sc; break; }
      // 병사가 없으면 가까운 백성 (진형 유지 · 물러나는 중이면 쫓지 않는다)
      if (!best && !s.hold && !post && !u.wall && !s.withdraw) for (const e of civ) {
        const d = Math.hypot(e.x - from[0], e.z - from[1]);
        if (d > COMBAT.civilian.radius) continue;
        const n = load.get(e.id) ?? 0;
        if (n >= 2) continue;
        const sc = d + n * COMBAT.crowdPenalty;
        if (sc < bs && !this.barrier(u.x, u.z, e.x, e.z)) { bs = sc; best = e; }
      }
      if (best) {
        f ??= { cd: 0, act: -1, react: 0, since: 0 };
        if (f.foe !== best.id) { f.since = 0; f.cd = this.firstDelay(s, best); }
        f.foe = best.id; f.bld = undefined;
        load.set(best.id, (load.get(best.id) ?? 0) + 1);
        this.fighters.set(id, f);
        return;
      }
      if (bld && !s.withdraw && !u.wall && !this.barrier(u.x, u.z, bld.x, bld.z) && Math.hypot(bld.x - u.x, bld.z - u.z) < COMBAT.searchRadius * 2.5) {
        f ??= { cd: simRandom() * COMBAT.strike.interval, act: -1, react: 0, since: 0 };
        f.foe = undefined; f.bld = bld.uid;
        // 둘레에 사람마다 조금씩 다른 자리
        const ang = (i / Math.max(1, s.members.length)) * Math.PI * 2;
        const [px, pz] = this.edgePoint(bld, u.x + Math.cos(ang) * 3, u.z + Math.sin(ang) * 3);
        const d = Math.hypot(px - bld.x, pz - bld.z) || 1;
        f.tx = px + ((px - bld.x) / d) * 0.6; f.tz = pz + ((pz - bld.z) / d) * 0.6;
        this.fighters.set(id, f);
        return;
      }
      if (f) this.release(u);
    });
  }

  /** 긴 무기가 먼저 찌른다 */
  private firstDelay(s: SquadState, foe: UnitStateData) {
    const es = this.squadOf(foe);
    const mine = this.reach(s), theirs = es ? this.reach(es) : mine;
    const base = COMBAT.strike.interval * (0.5 + simRandom() * 0.6);
    return mine > theirs + COMBAT.firstClash.minDiff ? base * 0.3 : base;
  }

  private release(u: UnitStateData) {
    this.fighters.delete(u.id);
    if (COMBAT_ACTS.has(u.action ?? '')) u.action = 'attention';
  }

  /** 매 프레임: 싸우는 사람 움직이기 · 찌르기 */
  private move(dt: number) {
    for (const [id, f] of this.fighters) {
      const u = this.unit(id);
      if (!u || !this.alive(u)) { this.fighters.delete(id); continue; }
      const s = this.squadOf(u);
      if (!s || s.rout) { this.fighters.delete(id); continue; }
      if (this.busy(u)) { this.fighters.delete(id); continue; }
      if (u.duty !== 'military') u.duty = 'military';
      const speed = this.military.stat(s.unit, 'speed');
      if (f.react > 0) { f.react = Math.max(0, f.react - dt); u.actT = (u.actT ?? 0) + dt; }
      if (f.foe != null) {
        const e = this.unit(f.foe);
        if (!this.hittable(e)) { f.foe = undefined; this.release(u); continue; }
        const reach = this.reach(s);
        const dx = e.x - u.x, dz = e.z - u.z, d = Math.hypot(dx, dz) || 1e-3;
        u.fx = e.x; u.fz = e.z; u.align = true;
        f.since += dt;
        const way = this.layer(u, e, reach);
        if (way === 'no') { f.foe = undefined; this.release(u); continue; }
        if (u.weapon) u.weapon = undefined;
        u.fortAct = undefined;
        if (way !== 'over' && way !== 'climb' && d > reach + COMBAT.reachSlack) {
          // 다가가기 (멀면 길찾기, 가까우면 곧장)
          u.state = 'wander'; u.action = d < COMBAT.engageDist ? 'engage' : undefined;
          if (way === 'top') { this.topStep(u, e, reach * COMBAT.standAt, dt * speed * 1.6); f.act = -1; continue; }
          const tx = e.x - (dx / d) * reach * COMBAT.standAt, tz = e.z - (dz / d) * reach * COMBAT.standAt;
          if (d > 6 || this.barrier(u.x, u.z, tx, tz)) walk(u, tx, tz, dt * speed); else step(u, tx, tz, dt * speed * 1.6);
          f.act = -1;
          continue;
        }
        u.state = 'work';
        if (f.react > 0) { u.action = f.reactKind; f.act = -1; continue; }
        this.swing(u, f, s, dt, () => this.strike(u, e, s, f));
        continue;
      }
      if (f.bld != null) {
        const b = this.state.building(f.bld);
        if (!b) { this.release(u); continue; }
        const tx = f.tx ?? b.x, tz = f.tz ?? b.z;
        const d = Math.hypot(tx - u.x, tz - u.z);
        if (d > 0.6) { u.state = 'wander'; u.action = undefined; u.align = undefined; walk(u, tx, tz, dt * speed); continue; }
        const [px, pz] = this.edgePoint(b, u.x, u.z);
        u.fx = px; u.fz = pz; u.align = true; u.state = 'work';
        this.swing(u, f, s, dt, () => {
          if (this.plunder(u, s, b) ) return;
          if (this.raider(s) && COMBAT.raiders.spare.includes(b.defId)) { s.target = undefined; s.withdraw = true; return; }
          const att = this.military.stat(s.unit, 'attack');
          this.damageBuilding(b, att * COMBAT.building.hitMul * (0.85 + simRandom() * 0.3));
          this.bus.emit('combat:damage', { unit: u.id, target: -b.uid, amount: att * COMBAT.building.hitMul });
        });
      }
    }
  }

  /** 찌르기 주기: 겨눔(guard) → 찌름(strike, windup 뒤 판정) → 거둠 */
  private swing(u: UnitStateData, f: Fighter, _s: SquadState, dt: number, hit: () => void) {
    const S = COMBAT.strike, sp = strikeSpeed(u.seed ?? u.id);
    if (f.act >= 0) {
      f.act += dt;
      u.action = 'strike'; u.actT = f.act;
      // 판정 = 가장 멀리 뻗은 순간 (render 찌르기 자세도 이 시각에 끝까지 뻗는다)
      if (!f.hit && f.act >= S.windup * sp) { f.hit = true; hit(); }
      if (f.act >= (S.windup + S.recover) * sp) { f.act = -1; f.cd = S.interval + (simRandom() - 0.5) * 2 * S.jitter; }
      return;
    }
    f.cd -= dt;
    u.action = 'guard';
    if (f.cd <= 0) {
      f.act = 0; f.hit = false; u.action = 'strike'; u.actT = 0; u.actN = (u.actN ?? 0) + 1;
      this.bus.emit('combat:swing', { unit: u.id });
    }
  }

  /** 맞는 사람 기준 공격 방향 */
  private side(def: UnitStateData, ax: number, az: number): Side {
    const hx = (def.fx ?? def.x + 1) - def.x, hz = (def.fz ?? def.z) - def.z;
    const hl = Math.hypot(hx, hz) || 1;
    const dx = ax - def.x, dz = az - def.z, d = Math.hypot(dx, dz) || 1;
    const cos = (dx * hx + dz * hz) / (d * hl);
    const F = COMBAT.flank;
    if (cos >= Math.cos((F.frontAngle * Math.PI) / 180)) return 'front';
    if (cos <= Math.cos((F.rearAngle * Math.PI) / 180)) return 'rear';
    return 'flank';
  }

  /** 한 번 찌름: 명중 → 피해 / 빗나감 → 상대가 막음 */
  strike(u: UnitStateData, e: UnitStateData, s: SquadState, f: Fighter): number {
    const es = this.squadOf(e);
    if (!e.soldier) return this.strikeCivilian(u, e, s);
    if (!es) return 0;
    const C = COMBAT;
    const mor = (q: SquadState, p: UnitStateData) => (p.soldier!.morale / this.max(q, 'morale') < C.morale.waverAt ? C.morale.waverEff : 1);
    const dh = this.yOf(u) - this.yOf(e);
    const hiA = dh >= C.high.diff ? 1 + C.high.bonus : 1, hiD = -dh >= C.high.diff ? 1 + C.high.bonus : 1;
    const atk = this.military.stat(s.unit, 'attack') * mor(s, u) * hiA;
    const def = this.military.stat(es.unit, 'defense') * mor(es, e) * hiD * (es.rout ? C.rout.defenseMul : 1) * this.shelter(e);
    const side = this.side(e, u.x, u.z);
    const sideHit = side === 'front' ? 0 : C.flank.hitBonus[side];
    const chance = hitChance(atk, def, sideHit);
    const ef = this.fighters.get(e.id);
    if (simRandom() > chance) {
      // 막기 (도망치는 중이면 막지 못하고 그냥 지나감)
      if (ef && !es.rout && ef.act < 0) { ef.react = C.react.block; ef.reactKind = 'block'; e.actT = 0; }
      this.bus.emit('combat:damage', { unit: u.id, target: e.id, amount: 0 });
      return 0;
    }
    const first = f.since <= C.firstClash.time && this.reach(s) > this.reach(es) + C.firstClash.minDiff ? C.firstClash.mul : 1;
    const sideDmg = side === 'front' ? 1 : C.flank.damageMul[side];
    const dmg = baseDamage(atk * C.damage.mul, def) * sideDmg * first * (u.wall ? this.hurtMul(e) : 1) * (1 + (simRandom() * 2 - 1) * C.damage.spread);
    e.soldier.hp -= dmg;
    this.addMorale(es, -(dmg / this.max(es, 'hp')) * C.morale.hurt - (side !== 'front' ? C.flank.morale[side] : 0));
    // 밀리기
    const dx = e.x - u.x, dz = e.z - u.z, d = Math.hypot(dx, dz) || 1;
    if (e.soldier.hp > 0) {
      this.shove(e, u, dx / d, dz / d);
      if (ef) { ef.react = C.react.recoil; ef.reactKind = 'recoil'; ef.act = -1; e.actT = 0; }
    } else this.fall(e, es, dx / d, dz / d, '전투');
    this.bus.emit('combat:damage', { unit: u.id, target: e.id, amount: dmg });
    return dmg;
  }

  /** 맞은 사람을 조금 밀기 (성벽 위는 통로를 따라, 사다리에서는 그대로, 성벽은 뚫지 않는다) */
  private shove(e: UnitStateData, by: UnitStateData, dx: number, dz: number) {
    const p = COMBAT.react.push;
    if (e.climb) return;
    if (e.wall) { this.topPush(e, by, p); return; }
    if (this.barrier(e.x, e.z, e.x + dx * (p + 0.3), e.z + dz * (p + 0.3))) return;
    e.x += dx * p; e.z += dz * p;
  }

  /** 던지고 쏘는 무기 (수비 활·돌·불화살): 맞으면 피해, 쓰러뜨리기까지 → 피해 (0 = 빗나감) */
  missile(u: UnitStateData, e: UnitStateData, s: SquadState, w: { attack: number; mul: number; hit: number }): number {
    const C = COMBAT, es = this.squadOf(e);
    if (!e.soldier || !es || e.fallen) return 0;
    const mor = s.members.length && u.soldier ? (u.soldier.morale / this.max(s, 'morale') < C.morale.waverAt ? C.morale.waverEff : 1) : 1;
    const def = this.military.stat(es.unit, 'defense') * this.shelter(e);
    const chance = hitChance(w.attack * mor, def, w.hit - (e.wall ? FORT_RULES.cover : 0));
    if (simRandom() > chance || simRandom() < this.cover(e)) return 0;
    const dmg = baseDamage(w.attack * mor * w.mul, def) * this.hurtMul(e) * (1 + (simRandom() * 2 - 1) * C.damage.spread);
    this.hurt(e, dmg, u.x, u.z);
    return dmg;
  }
  /** 바로 주는 피해 (떨어짐·투석·불): 쓰러뜨리기까지 */
  hurt(e: UnitStateData, dmg: number, fromX: number, fromZ: number, cause = '전투') {
    if (!e.soldier || e.fallen) return;
    const es = this.squadOf(e);
    e.soldier.hp -= dmg;
    if (es) this.addMorale(es, -(dmg / this.max(es, 'hp')) * COMBAT.morale.hurt);
    if (e.soldier.hp > 0) return;
    const dx = e.x - fromX, dz = e.z - fromZ, d = Math.hypot(dx, dz) || 1;
    this.fall(e, es, dx / d, dz / d, cause);
  }

  /** 쓰러짐: 부대에서 빠지고, 부상 / 전사 */
  fall(e: UnitStateData, es: SquadState | undefined, dirX: number, dirZ: number, cause: string, injuredAt = COMBAT.fall.injured) {
    const injured = simRandom() < Math.min(1, injuredAt * this.faction.apply('combat.injured', 1));
    e.fallen = { t: 0, injured, dirX, dirZ };
    e.climb = undefined; e.weapon = undefined; e.fortAct = undefined; e.engine = undefined;
    e.state = 'work'; e.action = 'fall'; e.align = true; e.run = undefined;
    e.fx = e.x - dirX; e.fz = e.z - dirZ;
    this.fighters.delete(e.id);
    // 지고 가던 약탈 짐은 떨어뜨린다 (가까운 창고로 되돌림)
    if (es?.siege != null && e.carry?.res === 'clay') e.carry = undefined; // 해자 메우던 흙
    if (e.carry && e.faction && e.faction !== 'player') { this.onDropLoot(e, e.carry.res, e.carry.amt); e.carry = undefined; }
    if (!injured) this.onDeath(e, cause);
    this.bus.emit('combat:fell', { unit: e.id, injured });
    if (!es) return;
    const wasLeader = es.leader === e.id;
    es.members = es.members.filter((m) => m !== e.id);
    if (wasLeader) es.leader = undefined;
    // 사기: 동료가 쓰러짐 (작은 부대일수록 크게) · 분대장
    const k = COMBAT.morale.ref / Math.max(1, es.members.length + 1);
    this.addMorale(es, -COMBAT.morale.fall * k - (wasLeader ? COMBAT.morale.leader : 0));
    if (!es.members.length) this.bus.emit('combat:ended', { a: es.id, b: -1 });
  }

  /** 백성을 침: 방어 civilian.defense, 체력 civHp — 막지 못하고, 맞으면 뛰어 달아난다 */
  private strikeCivilian(u: UnitStateData, e: UnitStateData, s: SquadState): number {
    const C = COMBAT;
    const atk = this.military.stat(s.unit, 'attack');
    const side = this.side(e, u.x, u.z);
    const chance = Math.max(C.hit.min, Math.min(C.hit.max, C.hit.base + (atk - C.civilian.defense) * C.hit.perPoint + (side === 'front' ? 0 : C.flank.hitBonus[side])));
    this.onCivilianHit(e);
    if (simRandom() > chance) { this.bus.emit('combat:damage', { unit: u.id, target: e.id, amount: 0 }); return 0; }
    const dmg = Math.max(C.damage.min, atk * C.damage.mul - C.civilian.defense * C.damage.defMul) * (1 + (simRandom() * 2 - 1) * C.damage.spread) * (this.raider(s) ? C.raiders.civilian : 1);
    e.civHp = (e.civHp ?? C.civilian.hp) - dmg;
    const dx = e.x - u.x, dz = e.z - u.z, d = Math.hypot(dx, dz) || 1;
    if (e.civHp > 0) { e.x += (dx / d) * C.react.push; e.z += (dz / d) * C.react.push; e.run = true; }
    else { e.civHp = undefined; this.fall(e, undefined, dx / d, dz / d, '습격', this.raider(s) ? (isChild(e) ? 1 : 1 - C.raiders.kill) : undefined); }
    this.bus.emit('combat:damage', { unit: u.id, target: e.id, amount: dmg });
    return dmg;
  }

  /** 약탈: 창고를 친 한 번 — 질 수 있으면 자원을 지고 참 (아니면 거짓 → 건물을 부순다) */
  private plunder(u: UnitStateData, s: SquadState, b: BuildingState): boolean {
    const P = COMBAT.plunder;
    if (!s.faction || s.faction === 'player' || !b.store) return false;
    const have = this.carried(u);
    if (have >= P.carry - 1e-6) return false;
    const res = u.carry && have > 0 ? (this.lootOf(b, u.carry.res) >= 0.5 ? u.carry.res : undefined) : P.order.find((r) => this.lootOf(b, r) >= 0.5);
    if (!res) return false;
    const got = this.loot(b, res, Math.min(P.perHit, P.carry - have, this.lootOf(b, res)));
    if (got <= 0) return false;
    u.carry = { res, amt: have + got };
    const log = this.plunderLog.get(s.id) ?? { b: b.uid, got: {}, t: this.clock };
    log.got[res] = (log.got[res] ?? 0) + got; log.b = b.uid;
    this.plunderLog.set(s.id, log);
    this.bus.emit('combat:plunder', { squad: s.id, building: b.uid, res, amount: got });
    return true;
  }

  /** 약탈 알림 모아 보내기 */
  private flushPlunder(force = false) {
    for (const [id, log] of this.plunderLog) {
      if (!force && this.clock - log.t < COMBAT.plunder.noticeSec) continue;
      const s = this.sq(id);
      if (s) this.onPlunder(s, log.b != null ? this.state.building(log.b) : undefined, log.got);
      this.plunderLog.delete(id);
    }
  }

  /** 물러나기: 돌아갈 곳(base)으로, 닿으면 짐을 부대 약탈품(loot)으로 */
  private withdrawTick(s: SquadState, c: [number, number]) {
    const home = this.homeOf(s);
    if (!home) { s.withdraw = undefined; return; }
    const d = Math.hypot(home[0] - c[0], home[1] - c[1]);
    if (d > 6) { this.aim(s, c, home); return; }
    s.withdraw = undefined;
    s.loot ??= {};
    for (const id of s.members) {
      const u = this.unit(id);
      if (!u?.carry) continue;
      s.loot[u.carry.res] = (s.loot[u.carry.res] ?? 0) + u.carry.amt;
      u.carry = undefined;
    }
    this.bus.emit('combat:looted', { squad: s.id });
  }

  /** 쓰러진 사람: 부상자는 일어나 집으로, 전사자는 가라앉아 사라진다 */
  private fallen(dt: number) {
    const F = COMBAT.fall;
    let gone: Set<number> | null = null;
    for (const u of this.state.units) {
      const f = u.fallen;
      if (!f) continue;
      f.t += dt;
      if (f.injured) {
        if (f.t >= F.lieTime + 1) {
          u.fallen = undefined; u.action = undefined; u.align = undefined; u.state = 'idle'; u.duty = undefined; u.timer = 0.5;
          if (u.household == null) { (gone ??= new Set()).add(u.id); continue; }
          u.wounded = this.state.time + F.recoverDays;
          u.civHp = undefined;
          if (u.soldier) u.soldier.hp = Math.max(1, this.military.stat(u.unitType ?? 'podol', 'hp') * 0.2);
          this.bus.emit('combat:wounded', { unit: u.id });
        }
      } else if (f.t >= F.corpseTime + F.sinkTime) (gone ??= new Set()).add(u.id);
    }
    if (gone) {
      this.state.units = this.state.units.filter((u) => !gone!.has(u.id));
      for (const u of this.state.units) if (u.spouse != null && gone.has(u.spouse)) u.spouse = undefined;
    }
  }

  /** 부상자 회복 → 부대로 · 체력은 쉬는 동안 서서히 (맞은 백성 체력도) */
  private recover() {
    for (const u of this.state.units) {
      if (u.civHp != null && !u.fallen) { u.civHp += COMBAT.tick * 0.5; if (u.civHp >= COMBAT.civilian.hp) u.civHp = undefined; }
      if (u.wounded == null) continue;
      if (u.soldier) u.soldier.hp = Math.min(this.military.stat(u.unitType ?? 'podol', 'hp'), u.soldier.hp + COMBAT.tick / DAY.length * 100);
      if (this.state.time >= u.wounded) {
        u.wounded = undefined;
        if (u.soldier) u.soldier.hp = this.military.stat(u.unitType ?? 'podol', 'hp');
        if (u.unitType) this.onRecover(u);
      }
    }
  }

  /** 사기: 수에 밀림 · 싸움이 없으면 회복 · 바닥이면 패주 */
  private moraleTick(s: SquadState, c: [number, number], near: SquadState[], dt: number, cent: Map<number, [number, number]>) {
    const M = COMBAT.morale;
    if (!s.members.length) return;
    let foeN = 0, allyN = 0, nearest = Infinity;
    for (const o of this.state.squads) {
      const oc = cent.get(o.id)!;
      const d = Math.hypot(oc[0] - c[0], oc[1] - c[1]);
      if (hostile(o.faction, s.faction)) { nearest = Math.min(nearest, d); if (d <= M.localRadius) foeN += o.members.length; }
      else if (d <= M.localRadius) allyN += o.members.length;
    }
    const ratio = allyN ? foeN / allyN : 0;
    if (ratio >= M.outnumberedAt) this.addMorale(s, -(ratio - M.outnumberedAt) * M.outnumberedDrain * dt * 10 * (s.wall ? FORT_DEFENSE.steady : 1));
    if (!near.length && nearest > M.calmRadius) this.addMorale(s, M.recover * dt);
    if (near.length && this.moraleOf(s) <= M.routAt) this.startRout(s, cent);
  }

  private startRout(s: SquadState, cent: Map<number, [number, number]>) {
    s.rout = { since: this.clock, safe: 0 };
    s.target = undefined;
    for (const id of s.members) { this.fighters.delete(id); const u = this.unit(id); if (u) { u.action = undefined; u.align = undefined; } }
    const c = cent.get(s.id)!;
    for (const o of this.state.squads) {
      if (o === s) continue;
      const oc = cent.get(o.id)!;
      if (Math.hypot(oc[0] - c[0], oc[1] - c[1]) > COMBAT.morale.nearRadius) continue;
      this.addMorale(o, hostile(o.faction, s.faction) ? COMBAT.morale.enemyRout : -COMBAT.morale.allyRout);
    }
    this.bus.emit('combat:routed', { squad: s.id });
  }

  /** 패주: 가장 가까운 적에게서 멀어지며 돌아갈 곳 쪽으로 — 안전해지면 다시 모인다 */
  private routTick(s: SquadState, c: [number, number], dt: number, cent: Map<number, [number, number]>) {
    const R = COMBAT.rout;
    let nx = 0, nz = 0, nd = Infinity;
    for (const o of this.state.squads) {
      if (!hostile(o.faction, s.faction) || !o.members.length) continue;
      const oc = cent.get(o.id)!;
      const d = Math.hypot(oc[0] - c[0], oc[1] - c[1]);
      if (d < nd) { nd = d; nx = oc[0]; nz = oc[1]; }
    }
    const home = this.homeOf(s);
    let fx = c[0] - nx, fz = c[1] - nz;
    if (!isFinite(nd)) { fx = 0; fz = 0; }
    if (home) { const hx = home[0] - c[0], hz = home[1] - c[1], hl = Math.hypot(hx, hz) || 1; fx = fx / (Math.hypot(fx, fz) || 1) + (hx / hl) * 1.2; fz = fz / (Math.hypot(fx, fz) || 1) + (hz / hl) * 1.2; }
    const fl = Math.hypot(fx, fz) || 1;
    // 달아날 쪽: 바라는 방향에서 조금씩 틀어 물이 아닌 곳 (12m 앞과 6m 앞 둘 다 마른 땅)
    let ang = Math.atan2(fz / fl, fx / fl);
    for (const d of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2, Math.PI]) {
      const a = ang + d, ok = [6, 12].every((r) => !this.isWater(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r));
      if (ok) { ang = a; break; }
    }
    s.x = c[0] + Math.cos(ang) * 12; s.z = c[1] + Math.sin(ang) * 12;
    s.dirX = Math.cos(ang); s.dirZ = Math.sin(ang);
    // 사람마다 그쪽으로 뛴다
    const speed = this.military.stat(s.unit, 'speed') * R.speed;
    for (const id of s.members) {
      const u = this.unit(id);
      if (!this.alive(u) || u.wall) continue;
      u.climb = undefined; u.engine = undefined; u.fortAct = undefined; u.weapon = undefined;
      u.state = 'wander'; u.action = 'flee'; u.align = undefined; u.duty = 'military'; u.run = true;
      walk(u, s.x + ((id % 5) - 2) * 1.1, s.z + ((id % 3) - 1) * 1.1, dt * speed);
    }
    const safe = nd > R.safeRadius;
    s.rout!.safe = safe ? s.rout!.safe + dt : 0;
    if (this.clock - s.rout!.since >= R.minTime && s.rout!.safe >= R.safeTime) {
      const rallies = s.rallies ?? 0;
      if (rallies >= R.maxRallies && home && Math.hypot(home[0] - c[0], home[1] - c[1]) > 8) return; // 한 번 더 무너진 부대는 돌아갈 곳까지 간 뒤에
      s.rout = undefined;
      s.rallies = rallies + 1;
      for (const id of s.members) { const u = this.unit(id); if (u) u.run = undefined; }
      const mx = this.max(s, 'morale');
      for (const id of s.members) { const u = this.unit(id); if (u?.soldier) u.soldier.morale = Math.max(u.soldier.morale, R.rally * mx); }
      s.x = c[0]; s.z = c[1]; s.ordered = true;
      this.bus.emit('combat:rallied', { squad: s.id });
    }
  }

  private homeOf(s: SquadState): [number, number] | null {
    const b = this.state.building(s.camp);
    if (b) return [b.x, b.z];
    return s.base ?? null;
  }

  // ── 수리 ──

  /** 손상된 건물: 적이 가까이 없는 채로 기다리면 수리 현장 (건설 일꾼) */
  private repairs() {
    const R = COMBAT.repair;
    for (const b of this.state.buildings) {
      if (b.hp == null || b.repair || b.status !== 'complete' || b.faction) continue;
      if (this.clock - (this.lastHit.get(b.uid) ?? -1e9) < R.waitSec) continue;
      const danger = this.state.squads.some((s) => hostile(s.faction, b.faction) && s.members.some((id) => { const u = this.unit(id); return u && Math.hypot(u.x - b.x, u.z - b.z) < R.dangerRadius; }));
      if (danger) { this.lastHit.set(b.uid, this.clock); continue; }
      const loss = 1 - this.hpRatio(b);
      if (loss < R.minLoss) { b.hp = undefined; continue; }
      const stages = buildingStages(Registry.building(b.defId), b.variantId);
      const mats: Partial<Record<ResourceId, number>> = {};
      let work = 0;
      for (const st of stages) {
        work += st.work;
        for (const [k, v] of Object.entries(st.materials ?? {}) as [ResourceId, number][]) mats[k] = (mats[k] ?? 0) + v;
      }
      for (const k of Object.keys(mats) as ResourceId[]) mats[k] = Math.max(1, Math.round(mats[k]! * loss * R.materialFrac));
      b.repair = { materials: mats, work: Math.max(2, work * loss * R.workFrac), from: this.hpOf(b) };
      b.stageWork = 0; b.delivered = {};
      this.bus.emit('combat:repair', { uid: b.uid });
    }
  }

  /** 불러온 뒤: 교전 상태는 저장하지 않는다 */
  cleanLoaded() {
    this.fighters.clear();
    this.engaged.clear();
    for (const s of this.state.squads) { s.rout = undefined; }
    for (const u of this.state.units) { if (COMBAT_ACTS.has(u.action ?? '')) u.action = undefined; u.run = u.fallen ? u.run : undefined; }
  }

  /** 패널·디버그: 이 사람의 지금 상대 */
  foeOf(id: number) { return this.fighters.get(id)?.foe; }
}

/** 전투 동작 이름 (render/people/dutyPoses) */
export const COMBAT_ACTS = new Set(['guard', 'strike', 'block', 'recoil', 'engage', 'flee']);

function step(u: UnitStateData, tx: number, tz: number, d: number) {
  const dx = tx - u.x, dz = tz - u.z, l = Math.hypot(dx, dz);
  if (l <= d) { u.x = tx; u.z = tz; return; }
  u.x += (dx / l) * d; u.z += (dz / l) * d;
}
