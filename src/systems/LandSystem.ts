import { simRandom } from '../core/simRng';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { area, centroid, polyInside, polysOverlap, samplesIn, selfIntersects } from '../core/geom';
import { ACTIONS } from '../data/fidget';
import { CROP, LAND } from '../data/land';
import { LABOR } from '../data/labor';
import { plotType } from '../data/plots';
import type { ResourceId } from '../data/resources';
import type { Household } from '../entities/Household';
import type { LandParcel } from '../entities/Land';
import type { P2, PlotState } from '../entities/Plot';
import type { UnitStateData } from '../entities/Unit';
import type { FactionController } from './FactionController';
import type { LaborSystem } from './Labor';
import { walk } from './Movement';
import type { Stockpile } from './Stockpile';

/** 반평면으로 자르기 (Sutherland–Hodgman): a→b 선의 왼쪽(side=1) 또는 오른쪽(side=-1)만 남긴다 */
export function clipHalf(poly: readonly P2[], a: P2, b: P2, side: 1 | -1): P2[] {
  const f = (p: P2) => side * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = f(p), fq = f(q);
    if (fp >= 0) out.push([p[0], p[1]]);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

export const isField = (p: PlotState) => !!plotType(p.type).field;

/**
 * 땅 소유 · 자작지 · 농사 (data/land LAND·CROP).
 * - 모든 논·밭은 나라 땅. 그 안의 다각형을 떼어 가구에 주면 자작지 (state.parcels). 나라 땅 넓이 = 경작지 − 자작지.
 * - 나라 땅 농사: FarmSystem 일꾼의 김매기가 쌓여(state.fieldGrow) 다 자라면 거둔다 → 가까운 식량 창고 (장부 '수확').
 * - 자작지 농사: 그 가구의 노는 식구(다른 일에 배정되지 않은 농사 자격자)가 낮에 자기 땅을 일군다 (u.ownFarm).
 *   거두면 가구 곳간(h.store)에 쌓이고, 세율만큼은 곳간 건물의 세금 자리에 놓여 운반 일꾼이 식량 창고로 가져간다.
 */
export class LandSystem implements System {
  readonly name = 'land';
  private spots = new Map<number, { key: string; pts: P2[] }>();
  private assignT = 0;
  /** 철 (0 봄 ~ 3 겨울 — main: EcologySystem.season) → 자라는 빠르기 */
  season: () => number = () => 0;
  private growMul() { return CROP.season[this.season()] ?? 1; }
  /** 땅마다: 농사를 지을 수 있나(돌단 공사·태우기가 끝났나) · 수확 배율(화전 땅심) · 일 배율 · 거둔 뒤 (main) */
  ready: (f: PlotState) => boolean = () => true;
  soilOf: (f: PlotState) => number = () => 1;
  workOf: (f: PlotState) => number = () => 1;
  onReap: (f: PlotState) => void = () => {};
  /** 가구 수정자 (main: 부속 건물 — 외양간 일 속도·거름더미 수확) */
  farmSpeedOf: (h: Household) => number = () => 1;
  farmYieldOf: (h: Household) => number = () => 1;
  /** 가구 곳간 용량 · 세금 자리 건물 (main: 부속 건물) */
  granaryCap: (h: Household) => number = () => 0;
  granaryBuilding: (h: Household) => import('../entities/Building').BuildingState | undefined = () => undefined;
  /** 세율 (main: ClassSystem.taxRate) */
  taxRate: (h: Household) => number = () => 0.1;
  /** 밤 (일꾼이 집에 간다) */
  night: () => boolean = () => false;
  /** 자작지 일을 멈춤 (경보 — main이 잇는다) */
  halt: () => boolean = () => false;
  /** 알림 */
  notify: (msg: string) => void = () => {};
  /** 거둠 (main: 화면 연출) */
  onHarvest: (x: number, z: number, amt: number, own: boolean) => void = () => {};

  constructor(private state: GameState, private stock: Stockpile, private faction: FactionController, private labor: LaborSystem) {}

  fields(): PlotState[] { return this.state.plots.filter(isField); }
  field(id: number) { const f = this.state.plots.find((p) => p.id === id); return f && isField(f) ? f : undefined; }
  parcel(id: number | undefined) { return id == null ? undefined : this.state.parcels.find((p) => p.id === id); }
  parcelsIn(fieldId: number) { return this.state.parcels.filter((p) => p.field === fieldId); }
  parcelsOf(hid: number) { return this.state.parcels.filter((p) => p.owner === hid); }
  landOf(h: Household) { return this.parcelsOf(h.id).reduce((a, p) => a + p.area, 0); }
  stateArea(f: PlotState) { return Math.max(0, f.area - this.parcelsIn(f.id).reduce((a, p) => a + p.area, 0)); }
  kindOf(f: PlotState): 'paddy' | 'dryfield' { return f.type === 'paddy' ? 'paddy' : 'dryfield'; }

  /** 가구 집 자리 (부지 가운데) */
  homeOf(h: Household): P2 | null { const p = this.state.plots.find((q) => q.id === h.plot); return p ? centroid(p.poly) : null; }
  distance(h: Household, poly: readonly P2[]): number { const a = this.homeOf(h), c = centroid(poly); return a ? Math.hypot(a[0] - c[0], a[1] - c[1]) : Infinity; }

  /** 이 구역을 떼어 줄 수 있는가 (안 되면 까닭) */
  check(f: PlotState, poly: readonly P2[], ignore?: number): string | null {
    if (poly.length < 3) return '구역이 너무 작음';
    if (selfIntersects(poly)) return '변이 꼬임';
    const a = area(poly);
    if (a < LAND.minParcel) return `너무 작음 (${Math.round(a)}㎡ < ${LAND.minParcel}㎡)`;
    if (!polyInside(poly, f.poly, -0.05)) return '경작지 밖으로 나감';
    for (const q of this.parcelsIn(f.id)) if (q.id !== ignore && polysOverlap(poly, q.poly)) return '다른 자작지와 겹침';
    if (LAND.shareCap != null) {
      const total = this.fields().reduce((s, p) => s + p.area, 0);
      const given = this.state.parcels.reduce((s, p) => s + p.area, 0);
      if (total > 0 && (given + a) / total > LAND.shareCap + 1e-6) return `나눠 줄 수 있는 땅의 상한 (${Math.round(LAND.shareCap * 100)}%)`;
    }
    return null;
  }

  /** 집에서 먼 땅: 'block'이면 막음, 'warn'이면 경고 문구 */
  distanceNote(h: Household, poly: readonly P2[]): { block: boolean; text: string } | null {
    const d = this.distance(h, poly);
    if (d <= LAND.maxDistance) return null;
    return { block: LAND.distanceMode === 'block', text: `집에서 ${Math.round(d)}m (기준 ${LAND.maxDistance}m)` };
  }

  /** 한 줄 자르기: 경작지를 a→b 선으로 나눠 pick 점 쪽 조각 (나머지가 너무 작으면 통째로) */
  cutPiece(f: PlotState, a: P2, b: P2, pick: P2): P2[] {
    const s = (b[0] - a[0]) * (pick[1] - a[1]) - (b[1] - a[1]) * (pick[0] - a[0]) >= 0 ? 1 : -1;
    const piece = clipHalf(f.poly, a, b, s);
    const rest = clipHalf(f.poly, a, b, s === 1 ? -1 : 1);
    if (area(rest) < LAND.minRemain) return f.poly.map((q) => [q[0], q[1]] as P2);
    // 경계 위 점을 살짝 안으로 (경작지 안 판정이 흔들리지 않게)
    const c = centroid(piece);
    return piece.map(([x, z]) => [x + (c[0] - x) * 0.002, z + (c[1] - z) * 0.002] as P2);
  }

  give(f: PlotState, poly: readonly P2[], h: Household): LandParcel | string {
    const err = this.check(f, poly);
    if (err) return err;
    const dn = this.distanceNote(h, poly);
    if (dn?.block) return dn.text;
    const p: LandParcel = { id: this.state.nextParcelId++, field: f.id, poly: poly.map((q) => [q[0], q[1]] as P2), kind: this.kindOf(f), owner: h.id, area: area(poly), grow: 0, given: this.state.time };
    // 그 자리 나라 땅 농사 진행은 넓이 비율만큼 떼어 간다
    const g = this.state.fieldGrow[f.id] ?? 0;
    if (g > 0 && f.area > 0) { p.grow = g * (p.area / f.area); this.state.fieldGrow[f.id] = g - p.grow; }
    this.state.parcels.push(p);
    this.spots.delete(f.id);
    return p;
  }

  /** 회수: 나라 땅으로 (그 가구 서운함 — main이 만족도·유예를 건다) */
  revoke(id: number): LandParcel | undefined {
    const p = this.parcel(id);
    if (!p) return undefined;
    this.state.parcels = this.state.parcels.filter((q) => q !== p);
    this.state.fieldGrow[p.field] = (this.state.fieldGrow[p.field] ?? 0) + p.grow;
    for (const u of this.state.units) if (u.ownFarm === id) this.releaseUnit(u);
    this.spots.delete(p.field);
    return p;
  }

  /** 경작지가 없어지면 그 안 자작지도 (main: 부지 철거) */
  dropField(fieldId: number) {
    for (const p of this.parcelsIn(fieldId)) this.revoke(p.id);
    delete this.state.fieldGrow[fieldId];
  }

  // ── 농사 ──

  /** 나라 땅 김매기 자리 (자작지 안은 뺀다) */
  statePoints(f: PlotState): P2[] {
    const ps = this.parcelsIn(f.id);
    const key = f.poly.map((q) => q.join(',')).join(';') + '|' + ps.map((p) => p.id).join(',');
    const hit = this.spots.get(f.id);
    if (hit && hit.key === key) return hit.pts;
    const all = samplesIn(f.poly, 1.6) as P2[];
    const pts = all.filter(([x, z]) => !ps.some((p) => inside(x, z, p.poly)));
    this.spots.set(f.id, { key, pts: pts.length ? pts : all });
    return this.spots.get(f.id)!.pts;
  }

  /** 성장 진행 0~1 */
  progress(need: number, have: number) { return need > 0 ? Math.min(1, have / need) : 0; }
  fieldGrown(f: PlotState) { return this.state.fieldGrow[f.id] ?? 0; }
  /** 가구 색 (경계 말뚝·땅 소유 보기) */
  colorOf(hid: number) { const c = LAND.householdColors; return c[((hid % c.length) + c.length) % c.length]; }
  fieldNeed(f: PlotState) { return this.stateArea(f) * CROP.workPerM2[this.kindOf(f)] * this.workOf(f); }
  parcelNeed(p: LandParcel) { const f = this.field(p.field); return p.area * CROP.workPerM2[p.kind] * (f ? this.workOf(f) : 1); }
  stageName(frac: number) { return CROP.stages[Math.min(CROP.stages.length - 1, Math.floor(frac * CROP.stages.length))]; }
  /** 다음 수확 예상 (패널): 거둘 양 */
  expected(p: LandParcel, h?: Household) { const f = this.field(p.field); return p.area * CROP.perM2[p.kind] * (f ? this.soilOf(f) : 1) * this.faction.apply('farm.yield', 1) * (h ? this.farmYieldOf(h) : 1); }

  /** 나라 땅 김매기 한 번 (FarmSystem) */
  fieldWork(f: PlotState, w: number) {
    const need = this.fieldNeed(f);
    if (need <= 0 || !this.ready(f)) return;
    const g = (this.state.fieldGrow[f.id] ?? 0) + w * this.growMul();
    if (g < need) { this.state.fieldGrow[f.id] = g; return; }
    this.state.fieldGrow[f.id] = 0;
    const amt = this.stateArea(f) * CROP.perM2[this.kindOf(f)] * this.soilOf(f) * this.faction.apply('farm.yield', 1);
    this.onReap(f);
    const [x, z] = centroid(f.poly);
    const put = this.toState(amt, [x, z], f.id, '수확');
    this.toState(amt * CROP.straw[this.kindOf(f)], [x, z], f.id, '볏짚', 'straw');
    this.onHarvest(x, z, put, false);
  }

  /** 식량 창고(없으면 관아 임시 창고)로 바로 넣는다 — 넣은 양 (장부 +) */
  private toState(amt: number, near: P2, uid: number, why: string, res: ResourceId = 'rice'): number {
    let left = amt;
    for (let i = 0; i < 4 && left > 1e-3; i++) {
      const s = this.stock.nearestSpace(near[0], near[1], res);
      if (!s) break;
      left -= this.stock.deposit(s, res, left);
    }
    const put = amt - left;
    if (put > 0) this.stock.ledger.produce(res, put, uid, why);
    return put;
  }

  /** 자작지 김매기 한 번 */
  parcelWork(p: LandParcel, w: number) {
    const pf = this.field(p.field);
    if (pf && !this.ready(pf)) return;
    p.grow += w * this.growMul();
    const need = this.parcelNeed(p);
    if (p.grow < need) return;
    p.grow = 0;
    const h = this.state.households.find((q) => q.id === p.owner);
    if (!h) return;
    const amt = this.expected(p, h);
    p.harvested = (p.harvested ?? 0) + amt;
    if (pf) this.onReap(pf);
    this.toState(amt * CROP.straw[p.kind], centroid(p.poly), p.field, '볏짚', 'straw');
    const tax = amt * this.taxRate(h);
    let keep = amt - tax;
    const cap = this.granaryCap(h);
    const have = h.store?.rice ?? 0;
    const room = Math.max(0, cap - have);
    let over = Math.max(0, keep - room);
    keep -= over;
    if (CROP.overflow === 'stop') over = 0;
    h.store = { ...h.store, rice: have + keep };
    this.payTax(h, tax, over);
    const [x, z] = centroid(p.poly);
    this.onHarvest(x, z, amt, true);
  }

  /** 세금: 곳간 건물 세금 자리로 (운반 일꾼이 가져간다) — 곳간이 없으면 바로 식량 창고로 */
  /** 세금이 새는 몫 (main: OfficeSystem.taxLeak) · 곧장 창고로 가는 몫 (OfficeSystem.taxFast) */
  taxLeak: () => number = () => 0;
  taxFast: () => number = () => 0;
  /** 지금까지 샌 세금 (패널) */
  leaked = 0;

  payTax(h: Household, tax: number, over = 0) {
    if (tax + over <= 1e-6) return;
    // 넘친 몫(곳간이 가득)은 세금이 아니다 — 같은 길로 나라 창고에 갈 뿐
    h.taxPaid = (h.taxPaid ?? 0) + tax;
    // 세금은 가는 길에 조금 샌다 (향리가 줄인다 — data/offices TAX_LEAK)
    const leak = tax * Math.max(0, Math.min(1, this.taxLeak()));
    this.leaked += leak;
    const amt = tax - leak + over;
    const b = this.granaryBuilding(h);
    if (b) {
      // 향리가 있으면 일부는 곧장 나라 창고로 (도착이 빨라진다)
      const fast = amt * Math.max(0, Math.min(1, this.taxFast()));
      if (fast > 1e-6) { const home = this.homeOf(h); this.toState(fast, home ?? [0, 0], -1, '세금'); }
      const rest = amt - fast;
      if (rest > 1e-6) {
        b.buffer = { ...b.buffer, rice: (b.buffer?.rice ?? 0) + rest };
        this.stock.ledger.produce('rice', rest, b.uid, '세금');
      }
      return;
    }
    const home = this.homeOf(h);
    this.toState(amt, home ?? [0, 0], -1, '세금');
  }

  /** 내야 할 세금 (곳간 세금 자리에 남은 양) */
  taxWaiting(h: Household) { return this.granaryBuilding(h)?.buffer?.rice ?? 0; }

  // ── 자작지 일꾼 ──

  /** 자기 땅을 일굴 수 있는 식구 (마을 생활 중인 농사 자격자) */
  canOwnFarm(u: UnitStateData) {
    return u.household != null && !u.debug && !u.unitType && u.duty == null && u.office == null && (u.role === 'villager' || u.role === 'child') && this.labor.can(u, 'farming');
  }

  /** 자작지 일손: 일구는 사람 / 일굴 수 있는 사람 (가구 패널) */
  hands(h: Household): { working: number; able: number; away: number } {
    const ms = h.members.map((id) => this.state.units.find((u) => u.id === id)).filter((u): u is UnitStateData => !!u);
    const able = ms.filter((u) => this.labor.can(u, 'farming') && !u.unitType);
    return { working: able.filter((u) => u.ownFarm != null).length, able: able.length, away: able.filter((u) => !(u.role === 'villager' || u.role === 'child') || u.duty != null).length };
  }

  releaseUnit(u: UnitStateData) {
    u.ownFarm = undefined;
    if (u.state === 'toSpot' || u.state === 'work') { u.state = 'idle'; u.action = undefined; u.timer = 0; }
  }

  update(dt: number): void {
    const night = this.night() || this.halt();
    // 배정: 1초마다 (밤에는 모두 집으로)
    this.assignT -= dt;
    if (this.assignT <= 0) {
      this.assignT = 1;
      // 떠난 가구·없어진 밭의 조각은 나라 땅으로
      if (this.state.parcels.some((p) => !this.field(p.field) || !this.state.households.some((h) => h.id === p.owner))) {
        this.state.parcels = this.state.parcels.filter((p) => this.field(p.field) && this.state.households.some((h) => h.id === p.owner));
      }
      const byH = new Map<number, LandParcel[]>();
      for (const p of this.state.parcels) { const l = byH.get(p.owner) ?? []; l.push(p); byH.set(p.owner, l); }
      for (const u of this.state.units) {
        if (u.ownFarm == null) continue;
        if (!this.canOwnFarm(u)) { u.ownFarm = undefined; continue; }
        if (night || !this.parcel(u.ownFarm) || this.parcel(u.ownFarm)!.owner !== u.household) this.releaseUnit(u);
      }
      if (!night) {
        for (const [hid, ps] of byH) {
          const h = this.state.households.find((q) => q.id === hid);
          if (!h) continue;
          let i = 0;
          for (const id of h.members) {
            const u = this.state.units.find((q) => q.id === id);
            if (!u || u.ownFarm != null || !this.canOwnFarm(u)) continue;
            // 실내·물 긷기 중이면 다음에
            if (u.water || u.inside != null) continue;
            u.ownFarm = ps[i++ % ps.length].id;
            u.state = 'idle'; u.timer = 0; u.action = undefined;
          }
        }
      }
    }
    // 움직임 (FarmSystem과 같은 흐름)
    const F = LABOR.farm;
    for (const u of this.state.units) {
      if (u.ownFarm == null) continue;
      // 다른 일(노동 배정·서당·연무장)이 데려갔으면 손만 뗀다 (그쪽이 상태를 정했다)
      if (!this.canOwnFarm(u)) { u.ownFarm = undefined; continue; }
      const p = this.parcel(u.ownFarm);
      if (!p) { this.releaseUnit(u); continue; }
      switch (u.state) {
        case 'toSpot':
          if (u.tx !== undefined && u.tz !== undefined && walk(u, u.tx, u.tz, dt)) { u.state = 'work'; u.timer = 0; }
          break;
        case 'work': {
          const h = this.state.households.find((q) => q.id === p.owner);
          const eff = ACTIONS[u.action ?? '']?.work ? Math.max(0.2, this.labor.efficiency(u, 'farming')) * this.faction.apply('farm.speed', 1) * (h ? this.farmSpeedOf(h) : 1) : 0;
          u.timer += dt * (eff || 1);
          if (eff) this.parcelWork(p, dt * eff);
          if (u.timer < (u.dur ?? 5)) break;
          if (u.action === 'hoe_field' && simRandom() < F.restChance) {
            u.action = 'rest';
            u.dur = F.restTime[0] + simRandom() * (F.restTime[1] - F.restTime[0]);
            u.timer = 0;
            break;
          }
          u.state = 'idle';
          break;
        }
        default: {
          const pts = this.parcelPoints(p);
          const [x, z] = pts[Math.floor(simRandom() * pts.length)];
          u.tx = x; u.tz = z;
          u.fx = x + Math.cos(u.id) * 2; u.fz = z + Math.sin(u.id) * 2;
          u.action = 'hoe_field';
          u.dur = F.workTime[0] + simRandom() * (F.workTime[1] - F.workTime[0]);
          u.state = 'toSpot';
        }
      }
    }
  }

  private parcelPoints(p: LandParcel): P2[] {
    const k = -p.id - 1;
    const key = p.poly.map((q) => q.join(',')).join(';');
    const hit = this.spots.get(k);
    if (hit && hit.key === key) return hit.pts;
    const pts = samplesIn(p.poly, 1.4) as P2[];
    this.spots.set(k, { key, pts: pts.length ? pts : [centroid(p.poly)] });
    return this.spots.get(k)!.pts;
  }
}

/** 곳간이 없어도 집 안 독에 이만큼은 둔다 (가구 곳간 기본 용량) */

function inside(x: number, z: number, poly: readonly P2[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
