import { COMBAT } from '../data/combat';

/** 맞을 확률: 공격과 방어의 차이 + 더하기 (옆·뒤 · 무기 · 성벽 가림) */
export function hitChance(attack: number, defense: number, bonus = 0): number {
  const H = COMBAT.hit;
  return Math.max(H.min, Math.min(H.max, H.base + (attack - defense) * H.perPoint + bonus));
}
/** 바탕 피해: 무기 힘 − 방어 몫 (적어도 damage.min) */
export function baseDamage(power: number, defense: number): number {
  return Math.max(COMBAT.damage.min, power - defense * COMBAT.damage.defMul);
}
