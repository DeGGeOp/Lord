/**
 * 게임 규칙이 쓰는 난수. 시드가 같고 입력이 같으면 결과도 같다 (systems/ 안에서는 Math.random을 쓰지 않는다).
 * 상태는 숫자 하나라 저장에 그대로 들어간다. 그림·소리만 바꾸는 난수는 Math.random을 써도 된다.
 */
let a = 1;

export function simRandom(): number {
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const simRngState = (): number => a;
export function setSimRng(s: number): void { a = s >>> 0; }
