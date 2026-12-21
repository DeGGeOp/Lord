/**
 * 낚시터 (fishing_hut) — 부두와 낚시꾼 한 사람의 흐름:
 *  낚시 자리를 예약한다 (부두 끝·부두 옆·기슭 왼쪽·기슭 오른쪽) → 낚싯대를 들고 가서 앉거나(부두) 선다(기슭)
 *  → 낚싯대를 뒤로 젖혔다 앞으로 던진다 (줄이 포물선, 찌가 떨어진 자리에 물결) → 기다린다 (찌가 살랑, 사람은 가끔 갸웃)
 *  → 입질: 찌가 쏙 들어가면 낚싯대를 확 들어 올린다 → 걸리면 물고기가 줄 끝에서 파닥이고 (강 구간 개체 수 −1),
 *    놓치면 빈 바늘이 올라오고 고개를 숙였다가 다시 던진다 → 다래끼가 차면 낚시터 광주리에 붓는다.
 * 모든 수량은 수정자를 거친다: fish.catch(걸릴 확률 배율), yield.fish(생선 양), fish.wait(기다림 배율).
 */
export const FISH = {
  /** 부두: 폭 · 물 위 높이 · 말뚝 간격 · 물가 앞 땅에서 시작하는 길이 · 물 안으로 뻗는 길이 (m) */
  dock: { width: 1.3, deckH: 0.55, pileStep: 1.6, landIn: 1.6, out: 5.5, plank: 0.28 },
  /** 출입구에서 물까지 거리 [최소, 최대] (m) — 최소는 출입구 앞 통로(마당) 길이 */
  shore: [5, 18] as [number, number],
  /** 기슭 낚시 자리: 부두 축에서 옆으로 (m) */
  bankSide: 3.6,
  /** 자리에 앉거나 서서 자세 잡기 (초) */
  settle: 1.2,
  /** 던지기: 전체 시간 · 줄을 놓는 순간 (비율) · 찌가 날아가는 시간 (초) · 던지는 거리 [최소, 최대] (m) */
  cast: { dur: 1.5, release: 0.55, fly: 0.8, dist: [4.5, 7.5] as [number, number] },
  /** 기다림 [최소, 최대] (초) — 구간 개체 수 비율이 높을수록 짧다: × (1 + waitSlow × (1 − 비율)) */
  wait: [10, 22] as [number, number],
  waitSlow: 1.5,
  /** 입질 (찌가 들어가 있는 시간) · 챔질 (초) */
  bite: 0.7,
  hook: 0.5,
  /** 걸린 물고기 끌어올려 다래끼에 넣기 · 놓쳐서 고개 숙이기 (초) */
  land: 2.2,
  droop: 1.6,
  /** 걸릴 확률 = 종 catchChance × 철 배율 × 노동 효율 × 수정자 fish.catch, [min, max] */
  hit: { min: 0.15, max: 0.9 },
  /** 다래끼: 이만큼 잡으면 낚시터로 (마리) · 한 번에 지는 생선 양 상한 (수정자 carry.fish) */
  creel: 4,
  carryMax: 8,
  /** 낚싯대 길이 · 줄 처짐 (m) */
  rodLen: 2.4,
  sag: 0.35,
  /** 이 거리(m) 밖 낚시꾼은 낚싯대·줄·찌를 그리지 않는다 */
  drawDist: 140,
};

/** 낚싯대 숙임 각 (라디안, 0 = 수평 앞, +는 위로): 동작·시간 → 각. 사람 자세와 낚싯대 그림이 같이 쓴다 */
export function rodPitch(action: string | undefined, t: number): number {
  const C = FISH.cast;
  if (action === 'cast') {
    const k = t / C.dur;
    if (k < 0.35) return 0.55 + (k / 0.35) * 1.1;            // 뒤로 젖힌다
    if (k < C.release) return 1.65 - ((k - 0.35) / (C.release - 0.35)) * 1.45; // 앞으로 휙
    return 0.2 + Math.min(1, (k - C.release) / 0.3) * 0.25;
  }
  if (action === 'hook') return 0.45 + Math.min(1, t / 0.18) * 0.85;
  if (action === 'land') return 1.25 - Math.min(1, t / FISH.land) * 0.5;
  if (action === 'droop') return 0.9 - Math.min(1, t / 0.5) * 0.5;
  if (action === 'bite') return 0.45;
  return 0.45;
}
