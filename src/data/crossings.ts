import type { BridgeId } from './bridges';

/**
 * 물을 건너는 값을 모두 여기서 정한다 (여울·나루·다리·헤엄, 한 줄 다리에서 비켜 주기).
 * 길찾기·이동·나루·다리가 같은 값을 읽는다. 근거는 docs/reference/bridges.md, 나머지는 놀이에 맞춘 값.
 */
export const CROSSINGS = {
  /** 걸어서 건너는 물: 걷는 빠르기 배율 · 길찾기 비용 (맨땅의 몇 배) */
  wade: { stream: { speed: 0.7, cost: 3 }, ford: { speed: 0.45, cost: 3 } },
  /**
   * 나루: 기다림(초, 여기에 물 폭 / 배 속도를 더한다) · 다리나 여울로 가는 길보다 이만큼 빨라야 배를 탄다 (배수) ·
   * 배를 갈아타는 길은 나루가 이만큼까지일 때만 셈한다
   */
  ferry: { wait: 25, prefer: 1.2, chain: 6 },
  /** 다리 위 걷는 빠르기 배율 (길찾기 비용 = 1 / 이 값) */
  bridge: { jing: 0.7, seop: 1, namu: 1, dolssak: 0.9, dolneol: 1, hongye: 1, bae: 0.9 } as Record<BridgeId, number>,
  /**
   * 한 줄 다리에서 수레가 비켜 주기 (systems/BridgeTraffic).
   * see = 이만큼 앞에서 다리를 본다 · ask = 이만큼 앞에서 건널 차례를 정한다 · stop = 맨 앞 수레가 서는 거리 · gap = 기다리는 수레 사이 ·
   * side = 길 오른쪽으로 비켜 서는 거리 · turn = 이만큼 앞에서부터 비켜 든다 · follow = 같은 쪽 앞 수레와 띄우는 거리 ·
   * clear = 다리 끝을 이만큼 지나야 비운 것으로 본다 (m)
   * batch = 건너편이 기다릴 때 한쪽에서 이어 건너는 가장 많은 수 · forget = 다리로 가지 않는 수레를 줄에서 뺀다 (초) · hurry = 차례를 받고 이만큼 안 오면 거둔다 (초)
   */
  lane: { see: 34, ask: 15, stop: 4.5, gap: 5.5, side: 2.1, turn: 10, follow: 6, clear: 2.5, batch: 3, forget: 1.5, hurry: 25 },
  /**
   * 건널 길이 없는 깊은 물: 물가 bank(m) 앞에서 선다. giveUp초 서 있으면 하던 일을 내려놓고 다른 일을 찾는다.
   * 집과 끊긴 사람만 patience초 기다린 뒤 헤엄쳐 돌아온다 (큰물에는 못 한다). float = 헤엄칠 때 물에 잠기는 깊이 (m)
   */
  deep: { bank: 1.2, giveUp: 4, patience: 40, swim: 0.4, float: 1.15 },
};
