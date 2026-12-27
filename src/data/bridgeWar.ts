import type { BridgeId } from './bridges';

/**
 * 전쟁 때의 다리·여울·나루. 실제 지도의 싸움은 systems/BridgeWar, 팔도의 행군과 자동 전투는 campaign/cross가 쓴다.
 * 근거는 docs/reference/bridges.md "게임에 넣은 전쟁" — 배율과 시간은 놀이에 맞춘 추정이다.
 */
export const BRIDGE_WAR = {
  /** 좁은 다리: 바닥 위에서는 이 폭(m)에 한 사람씩만 맞붙고 나머지는 뒤에서 차례를 기다린다 · 뒷줄 사이 (m) */
  slot: 0.9, row: 1.05,
  /** 지키는 쪽(공격하러 나서지 않은 부대): 다리와 다리머리에서의 방어 배율 · 다리머리로 치는 둘레 (m) · 다리머리를 에워싸고 서는 거리 (m) */
  guard: { defense: 1.35, reach: 5, arc: 2.3 },
  /** 물에 든 사람의 방어 배율: 개울 · 여울 · 깊은 물 */
  wade: { stream: 0.9, ford: 0.65, deep: 0.5 },
  /** 병사가 헐기: 곁에서 일하는 사람의 한도 · 한 사람의 품 (일꾼의 배수) */
  cut: { men: 8, power: 1.6 },
  /** 횃불: 불이 붙기까지 (초 — 타는 정도로 나눈다) · 불을 대는 사람 */
  torch: { sec: 6, men: 4 },
  /** 불화살: 사거리 (m) · 쏘는 사이 (초) · 한 발에 붙을 확률 (타는 정도를 곱한다) · 쏘는 사람의 한도 */
  arrow: { range: 24, interval: 4.5, chance: 0.05, men: 10 },
  /** 불: 다 타 내려앉기까지 (초, 여기에 길이 1m마다 perM — 타는 정도로 나눈다) · 이만큼 번지면 못 건넌다 (0~1) */
  burn: { sec: 40, perM: 1.4, shut: 0.1 },
  /**
   * 군대가 놓는 임시 다리: 필요한 연구 · 섶다리로 되는 물(폭·깊이 m, 넘으면 배다리) · 품은 제대로 지을 때의 이 몫 · 한 사람의 품 · 일하는 사람의 한도.
   * wood = 길이 1m에 드는 통나무 · carry = 출정한 병사 한 명이 지고 가는 통나무 · rot = 썩는 빠르기 배수 (끈으로 묶은 것이라 오래가지 못한다)
   * near = 부대와 건너갈 곳을 이은 줄에서 물가를 따라 자리를 찾는 거리와 간격 (m)
   */
  temp: { tech: 'ferry', seop: { wet: 14, depth: 0.95 }, labor: 0.12, power: 1.6, men: 16, wood: { seop: 0.5, bae: 1 } as Partial<Record<BridgeId, number>>, carry: 1.5, rot: 6, near: [120, 8] as [number, number] },
  /** 나루: 배를 빼앗거나 되찾는 데 (초) · 배가 닿은 선착장 둘레 (m) · 드는 사람 */
  ferry: { seize: 10, reach: 10, men: 3 },
  /** 물에 막힌 적 부대: 건널 길을 다시 보는 사이 (초) · 길이 전혀 없으면 이만큼 찾다가 헤엄친다 (초) */
  plan: { every: 2, swim: 14 },
  /** 쳐들어온 적이 우리 나무 다리를 끊으러 부대 하나를 나눈다: 부대가 이만큼 있을 때 · 확률 · 관아에서 이 거리 (m) 안 */
  raid: { squads: 2, chance: 0.6, reach: 320 },
  /** 팔도의 행군과 자동 전투 */
  march: {
    /** 건널목에서 막아선 쪽의 힘 배율: 여울 · 다리 · 나루나 큰 강 */
    guard: { ford: 1.25, bridge: 1.35, river: 1.5 },
    /** 싸움터가 건널목에서 이만큼 안이면 건널목 싸움 (m) */
    near: 160,
    /** 강을 건너는 날: 군대가 줄지어 지나는 다리 · 한 사람씩 건너는 좁은 다리 · 임시 다리를 놓아 · 큰물 때 배와 떼의 배수 (여울은 아예 막힌다) */
    days: { bridge: 0.02, narrow: 0.06, temp: 0.35, flood: 1.6 },
    /** 임시 다리에 드는 통나무 (강 폭 1m마다) · 임시 다리가 버티는 날 */
    wood: 1, last: 30,
  },
};
/** 이 바닥 폭에서 한쪽이 한 번에 맞붙는 사람 수 */
export const frontOf = (width: number) => Math.max(1, Math.floor(width / BRIDGE_WAR.slot + 1e-6));
