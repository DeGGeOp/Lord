import { carryItems, carryStyleOf, type CarryStyle } from '../data/carry';
import type { ResourceId } from '../data/resources';
import { ECONOMY } from '../data/economy';
import type { CarryAct, UnitStateData } from '../entities/Unit';

export type ActPhase = 'set' | 'items' | 'tie' | 'lift';

/** 싣기·내리기 단계별 길이 */
export function actSteps(a: CarryAct): [ActPhase, number][] {
  const C = ECONOMY.carryAnim;
  const steps: [ActPhase, number][] = [];
  if (a.set) steps.push(['set', C.set]);
  steps.push(['items', a.items * C.perItem]);
  if (a.kind === 'load' && a.style === 'jige') steps.push(['tie', C.tie]);
  steps.push(['lift', C.lift]);
  return steps;
}

export function actDuration(a: CarryAct) {
  return actSteps(a).reduce((s, [, d]) => s + d, 0);
}

/** 시각 t의 단계와 그 단계 안 진행도(0~1). items 단계면 몇 번째 조각을 옮기는 중인지 */
export function actPhase(a: CarryAct, t: number): { phase: ActPhase; f: number; item: number; itemF: number } {
  let acc = 0;
  const steps = actSteps(a);
  for (const [phase, d] of steps) {
    if (t < acc + d || phase === steps[steps.length - 1][0]) {
      const local = Math.min(d, Math.max(0, t - acc));
      const f = d > 0 ? local / d : 1;
      if (phase === 'items') {
        const per = ECONOMY.carryAnim.perItem;
        const item = Math.min(a.items - 1, Math.floor(local / per));
        return { phase, f, item, itemF: Math.min(1, (local - item * per) / per) };
      }
      return { phase, f, item: 0, itemF: 0 };
    }
    acc += d;
  }
  return { phase: 'lift', f: 1, item: 0, itemF: 0 };
}

/** 싣기·내리기 시작 */
export function startAct(u: UnitStateData, kind: 'load' | 'unload', res: ResourceId, amt: number, set = true, style: CarryStyle = carryStyleOf(u.sex, res)) {
  u.act = { kind, style, res, amt, items: carryItems(style, res, amt), set };
  u.state = kind;
  u.timer = 0;
}

/** 진행. 끝나면 true (act는 지운다) */
export function stepAct(u: UnitStateData, dt: number): boolean {
  if (!u.act) return true;
  u.timer += dt;
  if (u.timer < actDuration(u.act)) return false;
  u.act = undefined;
  u.timer = 0;
  return true;
}
