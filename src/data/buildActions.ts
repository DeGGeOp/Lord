import type { StageId } from './stages';

/**
 * 건설 현장 일꾼의 동작 (데이터). 그리는 쪽(render/people/anim)이 clip 이름으로 자세를 고른다.
 * - at: 'spot' = 부재 옆 작업 자리 (비계 위 자리 포함) / 'bench' = 자재더미 옆 손질 자리 / 'here' = 선 자리 그대로
 * - posture: 자세 (쪼그려 앉기는 흙·바닥 일에서만 잠깐)
 * - time: 한 번 하는 길이 범위 (초) — 일꾼마다 무작위로 뽑는다
 * - scaffold: 비계 위에서도 할 수 있는가 / only: 비계 위에서만
 */
export type BuildPosture = 'stand' | 'bend' | 'kneel' | 'squat';
export type BuildTool = 'mallet' | 'saw' | 'adze' | 'hoe' | 'broom' | 'none';

export interface BuildActionDef {
  name: string;
  clip: string;
  tool: BuildTool;
  posture: BuildPosture;
  at: 'spot' | 'bench' | 'here';
  time: [number, number];
  scaffold?: 'also' | 'only';
  /** 단계 노동량에 들어가는가 (쉬기·사다리는 안 들어간다) */
  work: boolean;
}

export const BUILD_ACTIONS: Record<string, BuildActionDef> = {
  hammer_stand:  { name: '서서 망치질',      clip: 'hammer',      tool: 'mallet', posture: 'stand', at: 'spot',  time: [3, 6],   scaffold: 'also', work: true },
  hammer_bend:   { name: '숙여 망치질',      clip: 'hammerBend',  tool: 'mallet', posture: 'bend',  at: 'spot',  time: [3, 6],   scaffold: 'also', work: true },
  hammer_kneel:  { name: '무릎 꿇고 망치질', clip: 'hammerKneel', tool: 'mallet', posture: 'kneel', at: 'spot',  time: [3, 6],   work: true },
  saw:           { name: '톱질 (모탕 위)',    clip: 'saw',         tool: 'saw',    posture: 'bend',  at: 'bench', time: [4, 7],   work: true },
  adze:          { name: '자귀질',          clip: 'adze',        tool: 'adze',   posture: 'bend',  at: 'bench', time: [4, 7],   work: true },
  push_pillar:   { name: '기둥 밀어 세우기', clip: 'pushUp',      tool: 'none',   posture: 'stand', at: 'spot',  time: [2.5, 4], work: true },
  mix_mud:       { name: '흙 이기기',        clip: 'mixMud',      tool: 'hoe',    posture: 'bend',  at: 'bench', time: [4, 8],   work: true },
  plaster:       { name: '손으로 흙 바르기', clip: 'plaster',     tool: 'none',   posture: 'stand', at: 'spot',  time: [3, 6],   work: true },
  twist_rope:    { name: '새끼 꼬기',        clip: 'twistRope',   tool: 'none',   posture: 'kneel', at: 'bench', time: [5, 9],   work: true },
  weave_thatch:  { name: '이엉 엮기',        clip: 'weave',       tool: 'none',   posture: 'kneel', at: 'bench', time: [5, 9],   work: true },
  floor_work:    { name: '쪼그려 바닥 일',   clip: 'squatWork',   tool: 'none',   posture: 'squat', at: 'spot',  time: [1.5, 3], work: true },
  scaffold_work: { name: '비계 위 작업',     clip: 'reachUp',     tool: 'mallet', posture: 'stand', at: 'spot',  time: [3, 6],   scaffold: 'only', work: true },
  // 쉬기 (선 자리에서)
  stretch:       { name: '허리 펴기',        clip: 'stretch',     tool: 'none',   posture: 'stand', at: 'here',  time: [1.8, 2.6], scaffold: 'also', work: false },
  wipe_brow:     { name: '이마 닦기',        clip: 'wipeBrow',    tool: 'none',   posture: 'stand', at: 'here',  time: [1.4, 2.2], scaffold: 'also', work: false },
  look_around:   { name: '둘러보기',        clip: 'lookAround',  tool: 'none',   posture: 'stand', at: 'here',  time: [2, 3.5],   scaffold: 'also', work: false },
  // 부재가 나타날 때 옆 사람이 마무리
  finish_tap:    { name: '두 번 두드려 맞추기', clip: 'tapTwice', tool: 'mallet', posture: 'stand', at: 'here',  time: [1.1, 1.4], scaffold: 'also', work: true },
  finish_push:   { name: '밀어 넣기',        clip: 'pushIn',      tool: 'none',   posture: 'stand', at: 'here',  time: [1.0, 1.3], scaffold: 'also', work: true },
  // 논·밭 (systems/FarmSystem)
  hoe_field:     { name: '김매기',          clip: 'hoe',         tool: 'hoe',    posture: 'bend',  at: 'here',  time: [4, 9],   work: true },
  // 일 없는 사람의 집안일 (data/labor LABOR.chore)
  sweep:         { name: '마당 쓸기',        clip: 'sweep',       tool: 'broom',  posture: 'bend',  at: 'here',  time: [5, 10],  work: false },
  pound_cloth:   { name: '다듬이질',        clip: 'hammerKneel', tool: 'mallet', posture: 'kneel', at: 'here',  time: [5, 10],  work: false },
};

/** 단계별로 고르는 동작과 비중 (작업 자리에 맞지 않는 동작은 건너뛴다 — 비계 위면 scaffold 동작만) */
export const STAGE_ACTIONS: Record<StageId, [string, number][]> = {
  site:       [['hammer_bend', 3], ['hammer_stand', 2], ['twist_rope', 1], ['floor_work', 1]],
  foundation: [['hammer_bend', 3], ['mix_mud', 2], ['hammer_stand', 1], ['floor_work', 1]],
  plinth:     [['hammer_kneel', 3], ['hammer_bend', 2], ['adze', 1]],
  pillars:    [['push_pillar', 3], ['adze', 2], ['saw', 2], ['hammer_stand', 2]],
  frame:      [['scaffold_work', 4], ['hammer_stand', 2], ['saw', 1], ['adze', 1]],
  rafters:    [['scaffold_work', 4], ['hammer_bend', 1], ['saw', 1]],
  walls:      [['plaster', 3], ['mix_mud', 2], ['twist_rope', 1], ['hammer_stand', 1], ['floor_work', 1]],
  roof:       [['scaffold_work', 3], ['hammer_bend', 1], ['weave_thatch', 2], ['twist_rope', 1]],
  complete:   [['hammer_stand', 1]],
};

/** 쉬기·마무리·집안일 동작 */
export const REST_ACTIONS: [string, number][] = [['stretch', 2], ['wipe_brow', 2], ['look_around', 1]];
export const FINISH_ACTIONS: [string, number][] = [['finish_tap', 2], ['finish_push', 1]];
export const CHORE_ACTIONS: [string, number][] = [['sweep', 2], ['pound_cloth', 1]];

/** 작업 순서·자리 수치 */
export const BUILD_MOTION = {
  /** 동작 하나가 끝난 뒤: 쉬기 / 다른 자리로 옮기기 확률 */
  restChance: 0.14,
  moveChance: 0.4,
  /** 비계 위 자리에서 사다리를 쓰는 단계 (이 단계의 spot 규칙이 scaffold·roof) */
  ladderClimb: 1.6,
  /** 사다리 오르는 속도 (m/s) */
  climbSpeed: 0.9,
  /** 부재가 나타나면 이 거리 안의 일꾼이 마무리 동작 (m) */
  finishRadius: 3.2,
  /** 작업 자리 간격 (m) */
  spotGap: 1.15,
  /** 몸체(기단·벽 선)에서 떨어지는 거리 (m) */
  bodyGap: 0.5,
  /** 기둥·주춧돌 옆 거리 (m) */
  pillarGap: 0.55,
  /** 자리 예약: 다른 사람 자리와 이만큼은 떨어진다 (m) */
  minApart: 0.8,
  /** 손질 자리 (자재더미 옆) 수 */
  benchSpots: 4,
  /** 멀리 있는 일꾼: 이 거리(m) 밖은 걷기 + 망치질 하나로 단순화하고 자리를 덜 자주 바꾼다 */
  farDist: 70,
  /** 멀리 있는 일꾼의 동작 길이 배율 (자리 바꾸기·판단을 덜 자주) */
  farSlow: 2.5,
  /** 멀리서 쓰는 동작 */
  farAction: 'hammer_stand',
};

/** 비중 목록에서 하나 뽑기 */
export function pickWeighted(list: readonly [string, number][], r: number, ok: (id: string) => boolean = () => true): string | undefined {
  const xs = list.filter(([id]) => ok(id));
  const total = xs.reduce((a, [, w]) => a + w, 0);
  let t = r * total;
  for (const [id, w] of xs) { if ((t -= w) <= 0) return id; }
  return xs[xs.length - 1]?.[0];
}

export const pickChore = (r: number) => pickWeighted(CHORE_ACTIONS, r)!;
