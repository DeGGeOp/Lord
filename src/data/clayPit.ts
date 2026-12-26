/**
 * 흙채취장 (clay_pit) — 채취 구역 안 땅을 삽으로 파서 흙을 져 온다.
 * 구역은 지형 격자(2m, 꼭짓점 하나 = 칸 하나)로 나뉘고 칸마다 남은 흙이 있다.
 * 판 칸은 얕게 꺼지고 풀빛이 흙빛으로 바뀐다. 다 판 칸은 더 파지 않는다.
 * 모든 수량은 수정자를 거친다: yield.clay(파는 속도), carry.clay(한 번에 지는 양).
 */
export const CLAY = {
  /** 칸 하나의 흙 (다 파면 그 칸은 끝) */
  perCell: 12,
  /** 칸이 다 파였을 때 깊이 (m) */
  maxDepth: 0.5,
  /** 삽질 한 묶음(한 짐) 할 때마다 깊어지는 비율 = 판 흙 / perCell × maxDepth */
  /** 한 짐 파는 일 (초) — 수정자 yield.clay·노동 효율로 나눈다 */
  digWork: 6,
  /** 삽질: 한 묶음 [최소, 최대]번, 묶음 사이 쉬는 [초], 한 번 길이, 흙이 날리는 때(비율) */
  scoop: { swings: [3, 6] as [number, number], pause: [0.4, 1.1] as [number, number], swingTime: 1.25, hitAt: 0.62 },
  /** 한 번에 지는 흙: 남자 바지게 · 여자 삼태기 (수정자 carry.clay) */
  carry: { m: 4, f: 3 },
  /** 칸 가운데에서 일꾼이 서는 거리 (m) */
  standOff: 0.75,
  /** 제외: 길·건물·부지·물·구덩이에서 이 거리 안 칸은 파지 않는다 (m) */
  keepOff: 1.2,
  /** 흙채취장 제 건물(몸채·처마·출입로) 둘레 이 거리 안은 앞마당이라 파지 않는다 (m) */
  yard: 4,
  /**
   * 기와 굽기: 흙채취장이 모인 흙의 일부를 가마에 구워 기와로 낸다 (간추린 셈의 기와 값과 같은 비율).
   * everyDays마다 한 가마: 흙 clay + 나무 wood → 기와 tile. 기와가 keep장 넘게 있거나 흙·나무가 spare 아래면 굽지 않는다.
   */
  kiln: { everyDays: 0.5, clay: 12, wood: 4, tile: 4, keep: 60, spare: { clay: 20, wood: 30 } },
  /** 풀이 다시 자라는 데 걸리는 날 (보기만 — 흙은 돌아오지 않는다) */
  regrowDays: 6,
  /** 다 판 칸의 흙이 다시 차는가 (기본 끔) · 찬다면 며칠 뒤 */
  regrowClay: false,
  regrowClayDays: 20,
  /** 지형 메쉬 갱신 간격 (초) — 바뀐 칸을 모아서 한 번에 */
  flushEvery: 0.4,
  /** 흙빛 (판 자리) */
  soilColor: 0x7a5232,
  /** 구역 편집: 제외 칸 빗금 색 */
  hatchColor: 0xb0473a,
};
