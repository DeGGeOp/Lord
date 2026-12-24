import type { ClassRule } from './buildings/types';

/**
 * 군사 (1단계: 연무장 · 포졸). 수치·자격은 모두 여기.
 *
 * 징집 자격: conscription.<병종>.who 중 하나와 맞으면 기본 1, 아니면 0 → 수정자 `conscript.<병종>.<신분>.<나이대>.<성별>`.
 *  결과가 minEfficiency보다 크면 훈련생으로 배정할 수 있다 (노동 자격 data/labor와 같은 방식).
 *  - 최종 규칙: 양인 중 양반을 뺀 상민·중인의 성인 남자 (who)
 *  - 임시 규칙(allowUnassignedTemporarily)은 신분 시스템이 들어와 껐다: 천민은 새로 훈련할 수 없다 (이미 포졸인 사람은 그대로)
 *  - 양반은 어떤 경우에도 안 된다 (never — 수정자로도 열리지 않는다)
 * 수정자 이름 (군사 전반): military.trainTime(훈련 날수 배율) · unit.attack·unit.defense·unit.morale·unit.hp·unit.speed (병종 공통),
 *  unit.<병종>.attack 처럼 병종만 따로도 된다.
 */
export const MILITARY = {
  conscription: {
    podol: {
      who: [{ class: 'sangmin', age: 'adult', sex: 'm' }, { class: 'jungin', age: 'adult', sex: 'm' }] as ClassRule[],
      allowUnassignedTemporarily: false,
      never: ['gentry'],
      short: '훈련받을 수 있는 성인 남자(양반 제외)가 없습니다',
    },
  } as Record<string, { who: ClassRule[]; allowUnassignedTemporarily: boolean; never: string[]; short: string }>,
  minEfficiency: 1e-3,
  /** 교관 자격: 성인 남자 (신분 무관, 양반 포함) */
  instructor: { who: [{ age: 'adult', sex: 'm' }] as ClassRule[], short: '교관을 맡을 성인 남자가 없습니다' },
  /** 훈련: 이 날수 동안 매일 연무장에서 훈련하면 포졸이 된다 (× 수정자 military.trainTime) — 교관이 없으면 반 속도 */
  train: {
    days: 2,
    noInstructor: 0.5,
    /** 훈련하는 시각 (하루 비율) */
    from: 0.3,
    to: 0.72,
    /** 훈련 동작: 줄 맞춰 찌르기 · 허수아비 찌르기 · 행진 (가중치·길이 초) */
    drills: {
      line: { weight: 4, time: [20, 34] as [number, number] },
      dummy: { weight: 3, time: [14, 24] as [number, number] },
      march: { weight: 2, time: [18, 30] as [number, number] },
    },
    /** 찌르기 한 번 (초) · 사람마다 어긋나는 시각 (초) */
    thrust: 1.4,
    jitter: 0.12,
    /** 교관: 북 치기 확률 (지시 동작마다) · 북 치는 길이 (초) */
    drumChance: 0.3,
    drumTime: 4,
    /** 훈련 마치고 무기고에서 당파를 받는 연출 (초) */
    issueTime: 3,
  },
  /** 비용: 훈련 시작 때 1명당 (당파 자루 — 나중에 철로 바꿀 수 있게) · 유지비 하루 1명당 식량 */
  cost: {
    train: { wood: 1 } as Partial<Record<string, number>>,
    upkeep: 0.3,
    /** 유지비를 못 내면 사기가 하루에 이만큼 떨어진다 · 먹으면 이만큼 회복 */
    hungryMorale: 0.15,
    fedMorale: 0.05,
  },
  /** 포졸 대기: 낮에는 연무장 대기소 앞(또는 지정 자리)에 서 있는다 — 밤에는 집에서 잔다 */
  duty: { from: 0.27, to: 0.78 },
  /** 부대 */
  squad: {
    /** 분대장 자리: 이 신분 부대원이 들어오면 분대장이 된다 — 부대 사기 상한 × (1 + morale) (수정자 squad.leaderMorale) */
    leader: { classes: ['jungin'] as string[], morale: 0.1 },
    /** 진형: 가로 대열 기본 열 수 없음(폭으로 정함) · 사람 간격 (m) · 사각 대열 */
    spacing: 1.3,
    defaultWidth: 10,
    minWidth: 2,
    maxWidth: 40,
    /** 부대원이 자리에 닿았다고 보는 거리 */
    arrive: 0.35,
    /** 걷는 속도 배율 (진형 유지) */
    speed: 1,
  },
  /** 관아 산하: 연무장이 관아에서 이 거리 안에 (data/buildings/yeonmujang nearBuilding) */
  flagIcon: '포',
  /** 마당 다지기 (yard 구조 — systems/MineSystem): 터 닦기 진행에 맞춰 몇 번에 나눠 터 높이로 깎고 메운다 */
  yardGrade: { steps: 4, maxCut: 2.5, maxFill: 1.5, soil: 0.42 },
};

/**
 * 예전 세이브 이름 바꾸기: 예전 '훈련장' 건물 → 연무장, '농민병' → 포졸.
 * (이 저장소에는 그런 세이브가 없지만, 같은 이름 id가 있으면 여기 표대로 바꾼다)
 */
export const LEGACY_MILITARY = {
  buildings: { training_ground: 'yeonmujang', hullyeonjang: 'yeonmujang', trainingGround: 'yeonmujang' } as Record<string, string>,
  units: { militia: 'podol', peasant_soldier: 'podol', nongminbyeong: 'podol' } as Record<string, string>,
};
