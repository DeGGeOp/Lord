import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { bufferOf } from '../data/buildings/types';
import { ECONOMY } from '../data/economy';
import type { ResourceId } from '../data/resources';
import type { BuildingState } from '../entities/Building';
import { getLayout, localToWorld } from '../entities/BuildingLayout';

/**
 * 창고 재고 계산. 자원 총량(HUD)은 완공된 창고의 store만 센다.
 * 채석장 같은 임시 저장(buffer)은 총량에 넣지 않는다.
 */
export class Stockpile {
  constructor(private state: GameState) {}

  /** 완공된 창고 */
  stores(): BuildingState[] {
    return this.state.buildings.filter((b) => b.status === 'complete' && Registry.building(b.defId).role.type === 'storage');
  }

  total(res: ResourceId): number {
    let t = 0;
    for (const b of this.stores()) t += b.store?.[res] ?? 0;
    return t;
  }

  /** 창고가 더 받을 수 있는 양 (창고마다 용량은 모든 자원 합계) */
  space(b: BuildingState): number {
    const role = Registry.building(b.defId).role;
    if (role.type !== 'storage') return 0;
    const used = Object.values(b.store ?? {}).reduce((a, v) => a + (v ?? 0), 0);
    return Math.max(0, role.capacity - used);
  }

  deposit(b: BuildingState, res: ResourceId, qty: number): number {
    const take = Math.min(qty, this.space(b));
    if (take > 0) b.store = { ...b.store, [res]: (b.store?.[res] ?? 0) + take };
    return take;
  }

  /**
   * 건설 자재로 꺼내 쓴다: 창고에서, allowDirectPickup이면 임시 저장 건물에서도.
   * 실제로 꺼낸 양을 돌려준다.
   */
  withdraw(res: ResourceId, qty: number): number {
    let left = qty;
    for (const b of this.stores()) {
      if (left <= 0) break;
      const have = b.store?.[res] ?? 0;
      const t = Math.min(have, left);
      if (t > 0) { b.store![res] = have - t; left -= t; }
    }
    if (ECONOMY.allowDirectPickup) {
      for (const b of this.state.buildings) {
        if (left <= 0) break;
        const buf = bufferOf(Registry.building(b.defId));
        if (!buf || buf.resource !== res || b.status !== 'complete') continue;
        const have = b.buffer?.[res] ?? 0;
        const t = Math.min(have, left);
        if (t > 0) { b.buffer![res] = have - t; left -= t; }
      }
    }
    return qty - left;
  }
}

/** 건물 출입구 바로 앞 (일꾼이 드나들고 기다리는 자리) */
export function doorPoint(b: BuildingState, out = 1.6): [number, number] {
  const l = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  const e = l.entrance;
  return localToWorld(e.p[0] + e.n[0] * out, e.p[1] + e.n[1] * out, b.x, b.z, b.rot);
}
