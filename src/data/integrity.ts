/** 모양 무결성 검사 허용값 (debug/Integrity). 모든 항목은 0이어야 한다 */
export const INTEGRITY = {
  /** 건물 생성 시드 */
  seeds: [1, 7],
  /** 떠 있는 부재: 둘레를 이만큼(m) 부풀려도 땅과 이어진 부재에 닿지 않으면 센다 */
  float: 0.06,
  /** 땅으로 치는 높이 (건물 바닥 기준, m) */
  ground: 0.12,
  /** 짐이 몸통·머리 속으로 들어가도 되는 깊이 (m) */
  carryBody: 0.035,
  /** 옷자락 검사 때 돌려 보는 동작 */
  motions: ['idle', 'walk', 'run', 'carryJige', 'carryHead', 'carryArms', 'loadCycle', 'unloadCycle'],
  /** 건물 아래 땅: 흙더미 밑보다 땅이 낮으면 들뜸, 바닥보다 이만큼(m) 높으면 파묻힘 */
  buried: 0.12, lifted: 0.05,
  /** 길 메시가 덮어야 하는 표본 간격(m)과 가운데선에서 벗어난 정도(폭의 몇 배) */
  roadStep: 0.5, roadSide: 0.36, roadUp: 0.3,
  /** 성벽 밑이 땅에서 뜬 정도 (m) */
  wallGap: 0.05,
  /** 다리 (m): 길 끝까지 · 길과 바닥 높이 · 강둑과 바닥 밑 · 배가 잠긴 깊이 · 난간 안쪽 걷는 자리 · 바닥 위로 솟음 · 바닥 부재 겹침 · 홍예석 사이 */
  bridge: { road: 0.3, step: 0.3, bank: 0.08, draft: 0.2, edge: 0.45, above: 0.07, overlap: 0.02, joint: 0.08 },
};
