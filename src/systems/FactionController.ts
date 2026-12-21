import { FOREST } from '../data/forestry';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import type { FactionDef } from '../data/factions/types';
import haeseo from '../data/factions/haeseo';
import honam from '../data/factions/honam';
import laborTest from '../data/factions/labor_test';
import { PLACEHOLDER_FACTIONS } from '../data/factions/placeholders';

export const FACTIONS: FactionDef[] = [haeseo, honam, ...PLACEHOLDER_FACTIONS, laborTest];

/**
 * 세력 수정자와 플레이어 지시를 한곳에서 다룬다.
 * - 생산·채집·운반 수치는 모두 apply(key, base)를 거친다 (예: 해서 'yield.stone' ×1.25)
 * - 건물 채집 구역 변경 같은 지시도 여기서 상태를 바꾸고 이벤트를 낸다
 */
export class FactionController {
  constructor(private state: GameState, private bus: EventBus) {}

  get faction(): FactionDef | undefined {
    return FACTIONS.find((f) => f.id === this.state.faction);
  }

  setFaction(id: string | undefined) {
    this.state.faction = FACTIONS.some((f) => f.id === id) ? id : undefined;
    this.bus.emit('faction:changed', { id: this.state.faction });
  }

  /**
   * 수정자 적용: 같은 key의 add를 먼저 더하고 mul을 곱한다.
   * 수정자 key의 마디가 '*'이면 아무 값과 맞는다 (예: 'labor.*.child.*' = 모든 일 · 아이 · 남녀).
   */
  apply(key: string, base: number): number {
    const mods = this.faction?.modifiers.filter((m) => keyMatch(m.key, key)) ?? [];
    let v = base;
    for (const m of mods) if (m.op === 'add') v += m.value;
    for (const m of mods) if (m.op === 'mul') v *= m.value;
    return v;
  }

  /** 채집 구역 바꾸기 — 일꾼은 다음에 노드를 고를 때부터 새 구역을 따른다 */
  setWorkArea(buildingId: number, center: [number, number], radius: number) {
    const b = this.state.building(buildingId);
    if (!b) return;
    b.workArea = { center: [center[0], center[1]], radius: Math.max(FOREST.area.minRadius, radius) };
    this.bus.emit('workArea:changed', { uid: b.uid, center: b.workArea.center, radius: b.workArea.radius });
  }
}

/** 수정자 key 맞추기 ('*' 마디는 아무 값) */
export function keyMatch(pattern: string, key: string): boolean {
  if (pattern === key) return true;
  if (!pattern.includes('*')) return false;
  const a = pattern.split('.'), b = key.split('.');
  return a.length === b.length && a.every((x, i) => x === '*' || x === b[i]);
}
