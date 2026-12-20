/**
 * 채석 구덩이 — 채석장과 한 쌍으로 짓는다. 지형을 사각형으로 파낸 구덩이 + 한쪽 벽에 나무 발판 계단.
 * 채석장 일꾼(성인 남자)이 먼저 구덩이를 지은 뒤, 계단으로 내려가 벽면을 곡괭이로 깨서 돌을 져 나른다.
 */
export const PIT = {
  /** 채석장에서 이 거리(구덩이 가운데) 안에만 */
  maxDist: 40,
  /** 놓을 자리: 네 모서리 땅 높이 차 한계 (m) · 크기 핸들 집는 거리 (m) */
  placeMaxRise: 1.8,
  handlePick: 0.9,
  /** 크기 [가로, 세로] (m) */
  size: { def: [8, 6] as [number, number], min: [6, 5] as [number, number], max: [14, 10] as [number, number] },
  /** 다 판 깊이 (m) */
  depth: 2.5,
  /** 캐낸 만큼 더 깊어진다: 단계 수·단계마다 (m) */
  deepen: { steps: 4, per: 0.35, cut: 0.1 }, // 단 수 · 단마다 더 깊어짐(m) · 벽이 깎여 나가는 폭(m)
  /** 매장량 (석재) */
  reserve: 600,
  /** 계단: 폭·한 단 높이·디딤 길이, 모서리에서 띄우는 거리 */
  stairs: { width: 1.2, rise: 0.38, tread: 0.3, inset: 0.5 },
  /** 공정 (구덩이 전용) — work: 노동량(초), materials: 창고에서 꺼내 쓴다 */
  stages: [
    { id: 'mark', name: '경계 표시', work: 14, materials: {} as Record<string, number> },
    { id: 'dig', name: '파 내려가기', work: 90, materials: {} as Record<string, number>, steps: 5 },
    { id: 'stairs', name: '발판 계단 놓기', work: 24, materials: { wood: 3 } as Record<string, number> },
  ],
  /** 경계 말뚝 간격·가장자리에서 띄우는 거리 */
  fence: { gap: 2, off: 0.55, h: 0.75 },
  /** 채굴 지점: 벽에서 떨어진 거리·지점 간격 */
  spot: { off: 0.62, gap: 1.35 },
  /** 곡괭이질: 한 묶음 [최소, 최대]번, 묶음 사이 [초] */
  pick: { swings: [2, 5] as [number, number], pause: [0.6, 1.4] as [number, number], swingTime: 1.35, hitAt: 0.5 },
  /** 캐는 일 (초) → 돌 챙기기 (초) — 수정자 yield.stone·노동 효율로 나눈다 */
  mineWork: 7,
  gatherWork: 3.2,
  /** 한 번에 바지게로 지는 돌 (수정자 carry.stone) */
  carry: 4,
  /** 깊이가 바뀔 때 높이를 맞춰 가는 속도 (m/초) */
  sink: 0.08,
  /** 렌더에 구덩이 구멍을 낼 수 있는 최대 개수 */
  maxHoles: 16,
};

export type PitStageId = 'mark' | 'dig' | 'stairs';
