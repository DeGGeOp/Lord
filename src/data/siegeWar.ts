import type { FortId } from './walls';
import type { EngineId } from './siege';

/**
 * 팔도 공성 (campaign/walls · campaign/siege). 비활성 지역의 성벽·포위·자동 전투 숫자.
 * 성벽의 길이당 자재·노동은 data/walls, 공성 무기의 자재·노동은 data/siege를 그대로 쓴다 (활성 지역과 같은 값).
 * 자동 전투 배율은 실제 지도 공성을 여러 번 돌린 결과에 맞췄다 — docs/reference/siege_autobattle.md.
 */
export const SIEGE_WAR = {
  /** 성벽 종류별 수비 배율: 사다리도 공성 무기도 없이 덤빌 때 지키는 쪽 힘이 이만큼 는다 (내구도 가득) */
  wall: { mokchaek: 1.94, mokchaekEarth: 2.3, toseong: 4.6, seokseong: 7 } as Record<FortId, number>,
  /** 내구도가 바닥일 때 남는 몫 (0이면 성벽이 없는 셈) */
  hpFloor: 0.2,
  /** 덧붙이는 것: 배율에 더한다. 옹성은 성문 하나를 감쌀 때, 치는 하나마다 (상한), 해자는 메운 만큼 줄어든다 */
  ong: 0.8, ongRam: 0.75,
  chi: 0.22, chiMax: 1.1,
  moat: 1.2,
  /** 해자가 안 메워지면 넘기·치기 무기는 이만큼만 듣는다 */
  moatBlock: 0.35,
  /**
   * 무기 하나가 성벽 이점을 없애는 몫 (여러 대면 남은 몫에 거듭 곱한다). 움직일 사람이 모자라면 그만큼 덜 듣는다.
   * 석축에는 운제·공성탑이 가장 잘 듣고, 비제는 여럿이라야 듣는다. 석축 성문은 옹성이 감싸 당차가 거의 안 듣는다.
   * 낮은 목책에 수레 사다리는 느리기만 하고, 토성은 비탈이 넓어 바짝 붙지 못한다 (실제 지도 결과와 맞춤)
   */
  engine: {
    bije: { mokchaek: 0.4, mokchaekEarth: 0.38, toseong: 0.28, seokseong: 0.42 },
    unje: { mokchaek: 0.3, mokchaekEarth: 0.35, toseong: 0.62, seokseong: 0.8 },
    nucha: { mokchaek: 0.4, mokchaekEarth: 0.45, toseong: 0.65, seokseong: 0.81 },
    dangcha: { mokchaek: 0.55, mokchaekEarth: 0.52, toseong: 0.76, seokseong: 0.15 },
    bunoncha: { mokchaek: 0, mokchaekEarth: 0, toseong: 0, seokseong: 0 },
    tuseokgi: { mokchaek: 0.25, mokchaekEarth: 0.25, toseong: 0.41, seokseong: 0.2 },
    hwapo: { mokchaek: 0.6, mokchaekEarth: 0.55, toseong: 0.4, seokseong: 0.35 },
  } as Record<EngineId, Record<FortId, number>>,
  /** 비제는 밀려 넘어진다: 지키는 사람이 men보다 많으면 (men / 수비)^pow 만큼만 듣는다 (min 아래로는 안 내려감) */
  push: { men: 8, pow: 0.3, min: 0.4 },
  /** 불화살: 목책에만 (무기로 치면 이만큼) */
  fire: { mokchaek: 0.2, mokchaekEarth: 0.08, toseong: 0, seokseong: 0 } as Record<FortId, number>,
  /** 성벽 싸움의 손실: 한 번 주고받을 때 잃는 몫 = rate × (상대 힘 / 내 힘)^steep — 밀리는 쪽이 훨씬 많이 잃는다 */
  battle: { rate: 0.075, steep: 1.8, rounds: 10 },
  /** 총공격 뒤 성벽 내구도 깎임 (이겼을 때 · 졌을 때) */
  wear: { win: 0.45, lose: 0.18 },

  // ── 포위 ──
  /** 포위가 시작될 때 성 안에 들어 있는 먹을 것 몫과 상한 (며칠치). 나머지는 성 밖 — 공격 쪽이 먹는다 */
  insideShare: 0.5,
  insideDays: 24,
  /** 공격 쪽이 하루 군량 가운데 성 밖에서 구해 먹는 몫 (밖에 남은 것이 있을 때) */
  forage: 0.4,
  /** 성 밖에 남은 것이 하루에 타거나 썩어 없어지는 몫 */
  outRot: 0.02,
  /** 먹을 것이 떨어진 뒤: 하루에 민심 불안 · 병사 줄어듦 · 이 날 뒤부터 항복할 수 있다 · 그 뒤 하루마다 느는 확률 */
  hungerUnrest: 0.06,
  hungerDesert: 0.05,
  surrenderAfter: 5,
  surrenderPerDay: 0.12,
  /** 항복한 고을: 약탈 대신 넘겨받아 민심 불안이 이만큼만 */
  surrenderUnrest: 0.45,
  /** 진에서 하루에 일하는 초 (한 사람) · 일하는 사람 몫 · 나무 한 단을 베는 노동 · 해자 1m³꼴 메우는 노동 */
  workSec: 400,
  workShare: 0.5,
  chopPerWood: 6.25,
  /** 해자를 다 메우는 노동 (치는 구간 폭만) · 분온차가 있으면 배율 */
  fillLabor: 9000,
  fillCover: 1.8,
  /** 무기는 많아야 이만큼 · 사람 perMan명에 하나 */
  maxEngines: 6,
  perMan: 6,

  // ── 수비의 나섬 ──
  /** 하루에 몰래 나와 무기를 태울 확률 · 성공 확률 · 그때 잃는 몫 (수비 · 공격) */
  sally: { chance: 0.16, success: 0.55, lossD: 0.05, lossA: 0.025 },
  /** 들판 싸움으로도 이길 만하면 나가 싸운다 (수비 힘 / 공격 힘) */
  sortieRatio: 1.25,

  // ── AI 공격의 셈 ──
  /** 바로 총공격 (이길 셈) · 무기를 다 만든 뒤 총공격 · 군량이 떨어져 갈 때 마지막 승부 */
  assault: 1.55,
  assaultReady: 1.15,
  assaultLast: 0.95,
  /** 군량이 며칠치 남으면 결정하나 · 처음 인원의 이 몫 아래로 줄면 물러남 */
  foodLow: 2,
  giveUp: 0.4,

  // ── AI 성벽 짓기 ──
  build: {
    /** 성벽 둘레 = 2π × (바탕 + 사람^0.5 × perPop), 상한 (m) */
    r0: 34, perPop: 2.2, rMax: 66,
    /** 이 사람 수 × (1 / 우선순위) 가 되면 짓기 시작 */
    pop: 26,
    /** 어른 가운데 공사에 나오는 몫 (전쟁이면 warMul배) */
    crew: 0.2, warMul: 1.5,
    /** 이만큼은 늘 남겨 둔다 (집·건물 몫) */
    keep: { wood: 60, stone: 60, clay: 20 } as Record<string, number>,
    /** 문루 기와 한 장을 구워 쓰는 자재 */
    tile: { clay: 3, wood: 1 } as Record<string, number>,
    /** 하루 수리 (내구도 몫) */
    repair: 0.02,
    /** 해안 고을(바다 닿은 땅)은 우선순위 배율 */
    coast: 1.35,
  },
};
