/**
 * 하루 (GameState.clock = 0~1, 0 = 자정). 실제 시간으로 흐른다 (건설 배속과 무관).
 * 밤: 가구원은 집에 들어가 쉬고, 아침에 문으로 나와 일하러 간다.
 */
export const DAY = {
  /** 하루 길이 (초) */
  length: 720,
  /** 새 게임 시작 시각 (아침 6시) */
  start: 0.25,
  /** 밤 시작·끝 (하루 비율) */
  nightFrom: 0.8,
  nightTo: 0.22,
  /** 밤에는 일꾼도 일을 놓고 집에 간다 */
  workersRest: true,
  /** 아침에 집을 나서는 시각을 사람마다 흩는 폭 (하루 비율) */
  morningSpread: 0.02,
  /** 밤 빛 세기 (렌더만): 해·하늘빛 배율 */
  nightLight: 0.35,
};

export const isNight = (clock: number) => clock >= DAY.nightFrom || clock < DAY.nightTo;
export const clockText = (clock: number) => {
  const m = Math.floor(clock * 24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
