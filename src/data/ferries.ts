/**
 * 나루 (docs/reference/bridges.md 8절): 양쪽 선착장, 사공 움막, 나룻배.
 * 배는 건물 정의(data/buildings/ferry)의 role.boat로 정한다. 배 크기와 정원은 기록에서 줄인 값이고, 달구지를 싣는 것은 추정이다.
 */
export type BoatId = 'small' | 'large';
export interface BoatDef {
  id: BoatId; name: string;
  /** 정원 (사공 빼고) · 달구지를 싣는가 (한 대면 배가 다 찬다) */
  seats: number; cart: boolean;
  /** 길이 · 폭 (m) · 물 위 속도 (m/초) */
  len: number; width: number; speed: number;
  /** 선착장 폭 (m) · 이보다 좁은 물에는 놓지 않는다 (m) */
  dock: number; minWet: number;
}

export const BOATS: Record<BoatId, BoatDef> = {
  small: { id: 'small', name: '작은 배', seats: 8, cart: false, len: 6.4, width: 1.9, speed: 1.1, dock: 1.5, minWet: 13 },
  large: { id: 'large', name: '큰 배', seats: 15, cart: true, len: 9, width: 2.8, speed: 0.8, dock: 2.4, minWet: 17 },
};

export const FERRY = {
  /** 놓을 수 있는 물: 가장 깊은 곳이 이만큼 · 가장 넓은 물 (m) */
  minDepth: 0.6, maxWet: 260,
  dock: {
    /** 물가에서 뭍 쪽으로 · 배가 뜨는 깊이 · 물 안으로 가장 길게 · 물 위 높이 · 말뚝 간격 · 널 폭 (m) */
    land: 1.0, float: 0.5, out: 7, over: 0.5, pile: 1.6, plank: 0.28,
  },
  /** 손님이 배를 부르는 자리: 선착장 뿌리에서 뭍 쪽으로 (m) */
  root: 0.9,
  /** 다른 나루·다리와 띄우는 거리 (m) */
  gap: 5,
  /** 사공 움막 자리: 선착장 뿌리에서 뒤로 · 옆으로 (m, 가까운 것부터 본다) */
  hut: { back: [3, 4.5, 6.5, 9, 12], side: [5, 6.5, 8.5, 11] },
  /** 배에 오르고 내리는 걸음 (m/초) · 앞사람과 띄우는 거리 (m) */
  board: 1.1, spacing: 0.8,
  /** 병사는 이만큼 더 띄워 탄다 (배수) — 군대가 건너는 데 오래 걸린다 */
  soldier: 3,
  /** 배가 닿고 나서 가장 짧게 · 마지막 손님이 탄 뒤 더 올 손님을 (초) */
  dwell: 3, hold: 4,
  /** 건너편에서 손님이 없으면 이만큼 뒤에 집 쪽으로 돌아온다 (초) */
  home: 20,
  /** 사공이 둘이면 빠르기 배수 */
  second: 1.25,
  /** 줄: 사람 사이 · 달구지 사이 (m) · 부르던 사람이 이만큼 걷지 않으면 줄에서 뺀다 (초) */
  queue: 0.85, queueCart: 5, forget: 3,
  /** 목적지가 이만큼 바뀌면 줄에서 나와 다시 길을 찾는다 (m) */
  retarget: 3,
  /**
   * 길찾기에서 보는 나루의 품: 기다림(초) + 물 폭 / 배 속도. 다리나 여울로 가는 길보다 이만큼 빨라야 배를 탄다 (배수)
   */
  wait: 25, prefer: 1.2,
  /** 배를 갈아타는 길은 나루가 이만큼까지일 때만 셈한다 (짝 수가 늘어난다) */
  chain: 6,
  look: { hull: 0x70523a, plank: 0x9a7a55, rib: 0x5d4532, pile: 0x5d4a37, beam: 0x7b6045, oar: 0x8d6c4a, rope: 0xa8926a },
};
export const boatOf = (id: BoatId) => BOATS[id];
/** 길찾기가 보는 건너는 시간 (초) */
export const ferryTime = (id: BoatId, wet: number) => FERRY.wait + wet / BOATS[id].speed;
