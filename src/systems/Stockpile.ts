import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { accepts, bufferOf, storageOf } from '../data/buildings/types';
import { ECONOMY } from '../data/economy';
import { categoryOf, packagingOf, RESOURCES, type ResourceCategory, type ResourceId } from '../data/resources';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import { getLayout, localToWorld } from '../entities/BuildingLayout';
import { Ledger } from './Ledger';

/** 예약 한 건: 이 사람이 어느 건물에서 꺼낼 / 어느 건물에 넣을 양 */
export interface Resv { b: number; res: ResourceId; amt: number }
interface UnitResv { role: string; take?: Resv; put?: Resv }

/**
 * 자원 예약: 운반이 생기면 출발지의 자원(take)과 도착지의 빈자리(put)를 먼저 잡는다.
 * 끝나거나(꺼냄·내림) 취소되면(역할이 바뀜·사람이 없어짐) 푼다 — 같은 자원을 두 사람이 가지러 가지 않는다.
 * 저장하지 않는다: 불러오면 짐을 진 사람의 도착지(u.dest)로 다시 만든다(rebuild).
 */
export class Reservations {
  private by = new Map<number, UnitResv>();

  take(u: UnitStateData, b: number, res: ResourceId, amt: number) {
    const r = this.by.get(u.id) ?? { role: u.role };
    r.role = u.role; r.take = { b, res, amt };
    this.by.set(u.id, r);
  }
  put(u: UnitStateData, b: number, res: ResourceId, amt: number) {
    const r = this.by.get(u.id) ?? { role: u.role };
    r.role = u.role; r.put = { b, res, amt };
    this.by.set(u.id, r);
  }
  /** 꺼냈다 → take 풀기 */
  doneTake(u: UnitStateData) { const r = this.by.get(u.id); if (r) { r.take = undefined; if (!r.put) this.by.delete(u.id); } }
  /** 내렸다 → put 풀기 */
  donePut(u: UnitStateData) { const r = this.by.get(u.id); if (r) { r.put = undefined; if (!r.take) this.by.delete(u.id); } }
  release(u: UnitStateData) { this.by.delete(u.id); }
  of(u: UnitStateData) { return this.by.get(u.id); }

  /** 이 건물에서 꺼내기로 잡힌 양 */
  taken(b: number, res: ResourceId, except?: number): number {
    let t = 0;
    for (const [id, r] of this.by) if (id !== except && r.take && r.take.b === b && r.take.res === res) t += r.take.amt;
    return t;
  }
  /** 이 건물에 넣기로 잡힌 양 (res 없으면 모든 자원) */
  incoming(b: number, res?: ResourceId, except?: number): number {
    let t = 0;
    for (const [id, r] of this.by) if (id !== except && r.put && r.put.b === b && (!res || r.put.res === res)) t += r.put.amt;
    return t;
  }
  count() { return this.by.size; }
  /** 예약한 사람 수와 양 (툴팁) */
  summary(res: ResourceId): { take: number; put: number } {
    let take = 0, put = 0;
    for (const r of this.by.values()) { if (r.take?.res === res) take += r.take.amt; if (r.put?.res === res) put += r.put.amt; }
    return { take, put };
  }

  /** 없어진 사람·역할이 바뀐 사람의 예약을 푼다 (매 틱) */
  prune(units: UnitStateData[]) {
    if (!this.by.size) return;
    const alive = new Map(units.map((u) => [u.id, u]));
    for (const [id, r] of this.by) {
      const u = alive.get(id);
      if (!u || u.role !== r.role) this.by.delete(id);
    }
  }

  /** 불러온 뒤: 짐을 지고 어딘가로 가던 사람의 도착 예약을 되살린다 */
  rebuild(units: UnitStateData[]) {
    this.by.clear();
    for (const u of units) if (u.carry && u.dest !== undefined) this.put(u, u.dest, u.carry.res, u.carry.amt);
  }

  clear() { this.by.clear(); }
}

/**
 * 창고 재고 계산. 자원 총량(HUD)은 완공된 창고의 store만 센다.
 * 채석장 같은 임시 저장(buffer)은 총량에 넣지 않는다 (HUD에 '(+n)'으로 따로).
 * 모든 자원 이동은 여기 메서드를 거친다 — 예약을 보고, 생산·소비는 장부에 적는다.
 */
export class Stockpile {
  readonly resv = new Reservations();
  readonly ledger: Ledger;

  constructor(private state: GameState) {
    this.ledger = new Ledger(state);
  }

  /** 완공된 창고 (관아 같은 임시 창고 포함 — 꺼내 쓰기는 늘, 넣기는 진짜 창고가 없을 때만) */
  stores(): BuildingState[] {
    return this.state.buildings.filter((b) => b.status === 'complete' && !!storageOf(Registry.building(b.defId)));
  }

  /**
   * 이 분류를 받는 진짜 창고가 완공되었는가 (그러면 임시 창고는 그 분류를 더 받지 않는다).
   * 분류를 안 주면: 모든 분류가 진짜 창고로 덮였는가
   */
  hasRealStore(cat?: ResourceCategory): boolean {
    if (!cat) return CATEGORIES.every((c) => this.hasRealStore(c));
    return this.state.buildings.some((b) => {
      if (b.status !== 'complete') return false;
      const r = Registry.building(b.defId).role;
      return r.type === 'storage' && (!r.accepts || r.accepts.includes(cat));
    });
  }

  /** 이 창고가 이 자원을 받는가 (분류 — 임시 창고는 그 분류의 진짜 창고가 없을 때만) */
  takes(b: BuildingState, res: ResourceId): boolean {
    const role = this.role(b);
    if (!role || !accepts(role, res)) return false;
    return !(this.isTemp(b) && this.hasRealStore(categoryOf(res)));
  }

  /**
   * 불러오기 보정 (예전 세이브): 받지 않는 분류를 든 창고(자재 창고의 식량)에서 받는 곳(식량 창고, 없으면 관아)으로
   * 바로 옮긴다. 받는 곳이 다 차면 남은 것은 그대로 두고, 식량 창고가 생기면 운반 일꾼이 정리 운반으로 옮긴다.
   * 같은 세이브를 여러 번 불러도 결과가 같다 (이미 옮긴 것은 다시 옮기지 않는다)
   */
  moveMisfiled(): void {
    for (const s of this.stores()) {
      for (const [res, v] of Object.entries(s.store ?? {}) as [ResourceId, number][]) {
        if (!(v > 0) || this.takes(s, res)) continue;
        let left = v;
        for (const d of this.stores()) {
          if (d === s || !this.takes(d, res) || left <= 0) continue;
          const m = Math.min(left, this.space(d, res));
          if (m <= 0) continue;
          d.store = { ...d.store, [res]: (d.store?.[res] ?? 0) + m };
          left -= m;
        }
        const st = { ...s.store };
        if (left < 1e-6) delete st[res]; else st[res] = left;
        s.store = st;
      }
    }
  }

  /** 임시 창고인가 (관아) */
  isTemp(b: BuildingState) { return Registry.building(b.defId).role.type !== 'storage' && !!storageOf(Registry.building(b.defId)); }

  total(res: ResourceId): number {
    let t = 0;
    for (const b of this.stores()) t += b.store?.[res] ?? 0;
    return t;
  }

  /** 모든 생산 건물 임시 저장량 */
  buffered(res: ResourceId): number {
    let t = 0;
    for (const b of this.state.buildings) t += b.buffer?.[res] ?? 0;
    return t;
  }

  /** 장부 검사용 경제 총량: 창고 + 임시 저장 + 지고 가는 짐 + 현장 남은 자재 (+ 철거 전 미완공 창고의 재고) */
  economy(res: ResourceId): number {
    let t = 0;
    for (const b of this.state.buildings) t += (b.store?.[res] ?? 0) + (b.buffer?.[res] ?? 0) + (b.surplus?.[res] ?? 0);
    // 채집 일꾼이 지고 오는 짐은 아직 생산 전 (헛간에 부릴 때 장부에 +). 적이 진 약탈품은 빼앗길 때 이미 장부에서 −
    for (const u of this.state.units) if (u.carry?.res === res && u.role !== 'gather' && u.role !== 'warrior') t += u.carry.amt;
    return t;
  }

  /** 창고 용량 배율 (수정자 storage.capacity.<분류> — main이 잇는다, 예: 사창 식량 창고 +25%) */
  capScale: (b: BuildingState) => number = () => 1;

  private role(b: BuildingState) {
    return storageOf(Registry.building(b.defId)) ?? null;
  }

  /** 창고에서 꺼낼 수 있는 양 (이미 다른 사람이 잡은 몫 제외) */
  available(b: BuildingState, res: ResourceId, except?: number): number {
    return Math.max(0, (b.store?.[res] ?? 0) - this.resv.taken(b.uid, res, except));
  }

  /** 모든 창고에서 꺼낼 수 있는 양 */
  availableTotal(res: ResourceId): number {
    let t = 0;
    for (const b of this.stores()) t += this.available(b, res);
    return t;
  }

  /** 임시 저장에서 가져갈 수 있는 양 (예약 제외) */
  bufferAvailable(b: BuildingState, res: ResourceId, except?: number): number {
    return Math.max(0, (b.buffer?.[res] ?? 0) - this.resv.taken(b.uid, res, except));
  }

  /** 창고에 더 들어갈 자리 (예약 제외) — 전체 용량과 자원별 상한 중 작은 쪽. res 없으면 전체 */
  space(b: BuildingState, res?: ResourceId, except?: number): number {
    const role = this.role(b);
    if (!role) return 0;
    if (res ? !this.takes(b, res) : this.isTemp(b) && this.hasRealStore()) return 0;
    const used = Object.values(b.store ?? {}).reduce((a, v) => a + (v ?? 0), 0);
    let s = role.capacity * this.capScale(b) - used - this.resv.incoming(b.uid, undefined, except);
    if (res) {
      const cap = role.caps?.[res];
      if (cap !== undefined) s = Math.min(s, cap * this.capScale(b) - (b.store?.[res] ?? 0) - this.resv.incoming(b.uid, res, except));
    }
    return Math.max(0, s);
  }

  /** 자원별 상한 (없으면 전체 용량) */
  capOf(b: BuildingState, res: ResourceId): number {
    const role = this.role(b);
    return role ? (role.caps?.[res] ?? role.capacity) * this.capScale(b) : 0;
  }

  /** 어느 창고에든 이 자원을 더 넣을 자리가 있는가 */
  anySpace(res: ResourceId): boolean {
    return this.stores().some((b) => this.space(b, res) >= 1);
  }

  /** 창고에 넣기 (이동 — 장부에 적지 않음). 넣은 양 */
  deposit(b: BuildingState, res: ResourceId, qty: number, u?: UnitStateData): number {
    const take = Math.min(qty, this.space(b, res, u?.id));
    if (take > 0) b.store = { ...b.store, [res]: (b.store?.[res] ?? 0) + take };
    if (u) this.resv.donePut(u);
    return take;
  }

  /** 창고 하나에서 꺼내기 (이동). 꺼낸 양 */
  takeFrom(b: BuildingState, res: ResourceId, qty: number, u?: UnitStateData): number {
    const have = b.store?.[res] ?? 0;
    const t = Math.max(0, Math.min(have, qty));
    if (t > 0) b.store = { ...b.store, [res]: have - t };
    if (u) this.resv.doneTake(u);
    return t;
  }

  /** 임시 저장에서 꺼내기 (이동) */
  takeBuffer(b: BuildingState, res: ResourceId, qty: number, u?: UnitStateData): number {
    const have = b.buffer?.[res] ?? 0;
    const t = Math.max(0, Math.min(have, qty));
    if (t > 0) b.buffer = { ...b.buffer, [res]: have - t };
    if (u) this.resv.doneTake(u);
    return t;
  }

  /** 생산: 임시 저장에 새로 쌓인다 (장부 +) */
  produceTo(b: BuildingState, res: ResourceId, qty: number, why: string): number {
    if (qty <= 0) return 0;
    b.buffer = { ...b.buffer, [res]: (b.buffer?.[res] ?? 0) + qty };
    this.ledger.produce(res, qty, b.uid, why);
    return qty;
  }

  /**
   * 창고에서 바로 쓰기 (길·구덩이·담장 공사 — 자재가 순간 사라지는 공사). 예약된 몫은 건드리지 않는다.
   * allowDirectPickup이면 임시 저장 건물에서도. 실제로 쓴 양 (장부 −)
   */
  withdraw(res: ResourceId, qty: number, uid = -1, why = '공사', near?: [number, number]): number {
    let left = qty;
    const list = near ? [...this.stores()].sort((a, b) => Math.hypot(a.x - near[0], a.z - near[1]) - Math.hypot(b.x - near[0], b.z - near[1])) : this.stores();
    for (const b of list) {
      if (left <= 0) break;
      const t = Math.min(this.available(b, res), left);
      if (t > 0) { b.store![res] = (b.store![res] ?? 0) - t; left -= t; }
    }
    if (ECONOMY.allowDirectPickup) {
      for (const b of this.state.buildings) {
        if (left <= 0) break;
        const buf = bufferOf(Registry.building(b.defId), b.variantId);
        if (!buf || buf.resource !== res || b.status !== 'complete') continue;
        const t = Math.min(this.bufferAvailable(b, res), left);
        if (t > 0) { b.buffer![res] = (b.buffer![res] ?? 0) - t; left -= t; }
      }
    }
    const used = qty - left;
    this.ledger.consume(res, used, uid, why);
    return used;
  }

  /** 가장 가까운, 이 자원을 받을 자리가 있는 창고 */
  nearestSpace(x: number, z: number, res: ResourceId): BuildingState | null {
    let best: BuildingState | null = null, bd = Infinity;
    for (const b of this.stores()) {
      if (this.space(b, res) < 1e-3) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** 가장 가까운, 이 자원을 꺼낼 수 있는 창고 */
  nearestWith(x: number, z: number, res: ResourceId, min = 0.5): BuildingState | null {
    let best: BuildingState | null = null, bd = Infinity;
    for (const b of this.stores()) {
      if (this.available(b, res) < min) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /**
   * 일에서 풀린 사람이 지고 있던 짐: 버리지 않고 돌려놓는다 (밤에 일을 놓을 때 등).
   * 도착 예약한 건물 → 가장 가까운 창고 → 그 사람이 일하던 생산 건물 임시 저장 → 그래도 없으면 장부에 '잃음'.
   */
  returnCarry(u: UnitStateData, deliverSite?: (b: BuildingState, res: ResourceId, amt: number) => number) {
    const c = u.carry;
    if (!c || c.amt <= 1e-9) { this.resv.release(u); return; }
    // 채집 일꾼의 짐은 여기서 생산이 된다 (헛간 대신 창고·헛간 어딘가로)
    if (u.role === 'gather') this.ledger.produce(c.res, c.amt, u.home, '생산');
    let left = c.amt;
    const dest = u.dest !== undefined ? this.state.building(u.dest) : undefined;
    if (dest && (dest.status !== 'complete' || dest.repair) && deliverSite) left -= deliverSite(dest, c.res, left);
    if (dest && left > 1e-9 && this.role(dest)) left -= this.deposit(dest, c.res, left);
    this.resv.release(u);
    for (const s of [...this.stores()].sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z))) {
      if (left <= 1e-9) break;
      left -= this.deposit(s, c.res, left);
    }
    if (left > 1e-9) {
      const home = this.state.building(u.home);
      if (home && bufferOf(Registry.building(home.defId), home.variantId)) { home.buffer = { ...home.buffer, [c.res]: (home.buffer?.[c.res] ?? 0) + left }; left = 0; }
    }
    if (left > 1e-9) this.ledger.consume(c.res, left, u.home, '잃음');
    u.carry = undefined;
    u.dest = undefined;
  }

  /** 시작 자원 (처음 완공된 창고에 한 번 / 새 게임: 관아에) */
  giveStart(b: BuildingState, stock: Partial<Record<ResourceId, number>> = ECONOMY.startStock) {
    for (const [r, n] of Object.entries(stock) as [ResourceId, number][]) {
      const got = this.deposit(b, r, n);
      this.ledger.produce(r, got, b.uid, '시작 자원');
    }
  }

  /** 장부 검사 */
  checkLedger(): ResourceId[] {
    return this.ledger.check((r) => this.economy(r));
  }
  rebase() { this.ledger.rebase((r) => this.economy(r)); }
}

/** 모든 자원 id */
export const ALL_RES = RESOURCES.map((r) => r.id) as ResourceId[];

const CATEGORIES = [...new Set(RESOURCES.map((r) => r.category))] as ResourceCategory[];

/**
 * 창고에서 이 자원을 내려놓고 꺼내는 자리: 칸 창고(role.bays)면 그 자원 칸 앞 기단 가장자리 바깥, 아니면 출입구 앞.
 */
export function storePoint(b: BuildingState, res: ResourceId | undefined, out = 1.6): [number, number] {
  const def = Registry.building(b.defId);
  const bays = res ? storageOf(def)?.bays : undefined;
  let k = bays && res ? bays.indexOf(res) : -1;
  // 포장 구역 창고: 그 자원의 포장 구역 칸 (구역이 여러 칸이면 가운데 쪽 칸)
  const pk = res ? packagingOf(res) : undefined;
  if (k < 0 && bays && pk) {
    const ks = bays.map((b, i) => (b === pk ? i : -1)).filter((i) => i >= 0);
    if (ks.length) k = ks[Math.floor((ks.length - 1) / 2 + (ks.length > 1 ? 0.5 : 0))];
  }
  // 문 앞 계단이 있는 창고(식량 창고)는 계단 아래 디딤돌 앞에서
  if (k < 0) return doorPoint(b, def.doorStep ? out + 1.3 : out);
  const l = getLayout(def, b.variantId, b.seed ?? b.uid);
  const f = l.facades.find((x) => x.name === 'front' && !x.interior);
  if (!f || k >= f.kinds.length) return doorPoint(b, out);
  const len = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
  const u = (f.cuts[k] + f.cuts[k + 1]) / 2;
  const d = l.spec.foundation.margin + Math.max(0.45, out - 1.15);
  const x = f.a[0] + ((f.b[0] - f.a[0]) / len) * u + f.n[0] * d;
  const z = f.a[1] + ((f.b[1] - f.a[1]) / len) * u + f.n[1] * d;
  return localToWorld(x, z, b.x, b.z, b.rot);
}

/** 건물 출입구 바로 앞 (일꾼이 드나들고 기다리는 자리) */
export function doorPoint(b: BuildingState, out = 1.6): [number, number] {
  const l = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  const e = l.entrance;
  return localToWorld(e.p[0] + e.n[0] * out, e.p[1] + e.n[1] * out, b.x, b.z, b.rot);
}
