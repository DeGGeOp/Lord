/**
 * 무기 데이터. 새 병종 = 외형 데이터(data/appearance) + 여기 무기 한 덩이 (+ data/units에 이름).
 *
 * 좌표: 무기는 '밑동'(창 물미 · 칼 손잡이 끝 · 활 아래 고자)에서 끝 쪽으로 +Y.
 * 손잡이 자리(grip)는 밑동에서 잰 거리(m). 자세마다 주 손(main)과 보조 손(off) 자리가 다르다.
 *  - 창: 차렷·메기는 오른손 하나, 겨눔은 왼손이 앞(off)·오른손이 뒤(main).
 *    찌르면 오른손이 밀고 자루가 왼손 안으로 미끄러진다 → off가 thrust 값까지 줄어든다.
 *  - 칼(두 손): 오른손이 날밑 가까이(main), 왼손이 손잡이 끝(off).
 *  - 활: 왼손이 줌통(main), 오른손이 시위(off — 줌통에서 뒤로 draw만큼).
 * 동작(자세 묶음)은 poseSet 이름으로 고른다 (data/weaponPoses).
 * 조사 근거: docs/reference/spear.md
 */
export type WeaponKind = 'polearm' | 'oneHand' | 'twoHand' | 'bow' | 'gun';
export type PoseSetId = 'spear' | 'oneHand' | 'twoHand' | 'bow';
export type WeaponModel = 'dangpa' | 'chang' | 'club' | 'nat' | 'waegeom' | 'yumi' | 'gakgung' | 'dalgu';
/** 손잡이를 따로 정하는 자세 */
export type GripPose = 'attention' | 'carry' | 'ready' | 'thrust' | 'flee';
export interface Grip { main: number; off?: number }

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  poseSet: PoseSetId;
  model: WeaponModel;
  /** 전체 길이 (m) */
  length: number;
  /** 주 손 (활은 왼손) */
  main: 'R' | 'L';
  grip: Record<GripPose, Grip>;
  /** 소리 재질 (src/audio) — 휘두름 · 맞힘 · 막힘 */
  sound: { swing: 'thrust' | 'swing' | 'bow'; hit: 'metal' | 'wood'; clash: 'metal' | 'wood' };
  /** 날 밑 술 (2차 흔들림): 매단 자리(밑동에서 m) · 길이 · 스프링 */
  tassel?: { at: number; len: number; stiff: number; damp: number; drag: number };
  /** 화살 (활): 날아가는 빠르기 m/s */
  arrowSpeed?: number;
}

export const WEAPONS: Record<string, WeaponDef> = {
  /**
   * 당파: 세 갈래 창 — 가운데 날이 길고 곁날이 휘어 오른다. 기록은 7자 6치(약 2.3m), 게임은 뒷손 뒤로 자루가 넉넉히 남도록 2.7m
   * (날 쪽과 앞손 자리는 2.3m 때와 같고 물미 쪽만 0.4m 늘림 — 영어 자료의 2~2.7m 안. docs/reference/spear.md)
   */
  dangpa: {
    id: 'dangpa', name: '당파', kind: 'polearm', poseSet: 'spear', model: 'dangpa', length: 2.7, main: 'R',
    grip: {
      attention: { main: 0.88 }, carry: { main: 0.45 },
      ready: { main: 0.8, off: 1.35 }, thrust: { main: 0.8, off: 1.0 }, flee: { main: 1.45 },
    },
    sound: { swing: 'thrust', hit: 'metal', clash: 'metal' },
    tassel: { at: 2.25, len: 0.16, stiff: 60, damp: 6, drag: 0.07 },
  },
  /** 창 (왜구): 곧은 잎 모양 날 하나 */
  chang: {
    id: 'chang', name: '창', kind: 'polearm', poseSet: 'spear', model: 'chang', length: 2.2, main: 'R',
    grip: {
      attention: { main: 0.88 }, carry: { main: 0.4 },
      ready: { main: 0.42, off: 0.92 }, thrust: { main: 0.42, off: 0.55 }, flee: { main: 1.0 },
    },
    sound: { swing: 'thrust', hit: 'metal', clash: 'metal' },
  },
  /** 몽둥이 (도적): 한 손, 끝이 굵다 */
  club: {
    id: 'club', name: '몽둥이', kind: 'oneHand', poseSet: 'oneHand', model: 'club', length: 0.85, main: 'R',
    grip: { attention: { main: 0.09 }, carry: { main: 0.09 }, ready: { main: 0.09 }, thrust: { main: 0.09 }, flee: { main: 0.12 } },
    sound: { swing: 'swing', hit: 'wood', clash: 'wood' },
  },
  /** 낫 (도적): 한 손, 자루 끝에 굽은 날 */
  nat: {
    id: 'nat', name: '낫', kind: 'oneHand', poseSet: 'oneHand', model: 'nat', length: 0.44, main: 'R',
    grip: { attention: { main: 0.12 }, carry: { main: 0.12 }, ready: { main: 0.1 }, thrust: { main: 0.1 }, flee: { main: 0.12 } },
    sound: { swing: 'swing', hit: 'metal', clash: 'metal' },
  },
  /** 왜검 (왜구): 두 손 긴 칼 — 손잡이 0.27m, 날 0.72m, 조금 휜다 */
  waegeom: {
    id: 'waegeom', name: '왜검', kind: 'twoHand', poseSet: 'twoHand', model: 'waegeom', length: 1.0, main: 'R',
    grip: {
      attention: { main: 0.2 }, carry: { main: 0.2 },
      ready: { main: 0.22, off: 0.05 }, thrust: { main: 0.22, off: 0.05 }, flee: { main: 0.2 },
    },
    sound: { swing: 'swing', hit: 'metal', clash: 'metal' },
  },
  /** 활 (왜구): 긴 활, 줌통이 가운데보다 아래 */
  yumi: {
    id: 'yumi', name: '활', kind: 'bow', poseSet: 'bow', model: 'yumi', length: 1.9, main: 'L',
    grip: { attention: { main: 0.65 }, carry: { main: 0.65 }, ready: { main: 0.65, off: 0.65 }, thrust: { main: 0.65, off: 0.65 }, flee: { main: 0.65 } },
    sound: { swing: 'bow', hit: 'wood', clash: 'wood' },
    arrowSpeed: 38,
  },
  /** 각궁 (성벽 수비 공통 활 — 궁수 병종은 아직 없다): 짧고 많이 휜 활 */
  gakgung: {
    id: 'gakgung', name: '각궁', kind: 'bow', poseSet: 'bow', model: 'gakgung', length: 1.3, main: 'L',
    grip: { attention: { main: 0.65 }, carry: { main: 0.65 }, ready: { main: 0.65, off: 0.65 }, thrust: { main: 0.65, off: 0.65 }, flee: { main: 0.65 } },
    sound: { swing: 'bow', hit: 'wood', clash: 'wood' },
    arrowSpeed: 42,
  },
  /** 달굿대 (성벽 공사 연장 — render/people/fortPoses): 밑동이 위, 굵은 끝이 땅으로 */
  dalgu: {
    id: 'dalgu', name: '달굿대', kind: 'twoHand', poseSet: 'twoHand', model: 'dalgu', length: 1.5, main: 'R',
    grip: { attention: { main: 0.4 }, carry: { main: 0.4 }, ready: { main: 0.42, off: 0.66 }, thrust: { main: 0.42, off: 0.66 }, flee: { main: 0.4 } },
    sound: { swing: 'swing', hit: 'wood', clash: 'wood' },
  },
};

export const weaponDef = (id: string | undefined) => (id ? WEAPONS[id] : undefined);
