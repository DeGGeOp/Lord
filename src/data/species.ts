/**
 * 생태: 물고기·동물 종과 개체 수 규칙 (systems/EcologySystem, world/HabitatGen).
 * 개체 수는 서식 구역 단위로만 계산한다 (동물 하나하나를 시뮬레이션하지 않는다).
 * 보이는 동물은 개체 수 비율만큼 몇 마리 — 저장하지 않는다.
 *
 * 수정자 (FactionController.apply):
 *  - eco.growth.<종>  번식 속도 배율
 *  - eco.cap.<종>     수용력 배율 (구역을 만들 때)
 */
export type Habitat = 'land' | 'water';
export type AnimalModel = 'roe' | 'deer' | 'boar' | 'pheasant' | 'hare';

export interface SpeciesDef {
  id: string;
  name: string;
  /** 오버레이 표에 쓰는 글자 */
  icon: string;
  habitat: Habitat;
  /** 한 마리에서 얻는 양 (땅: 고기, 물: 생선) */
  yield: number;
  /** 가죽 (땅 짐승만, 사냥막 단계에서 쓴다) */
  hide?: number;
  /** 잡기 어려움 0~1 (사냥 성공·낚시 걸림에 쓴다) */
  difficulty: number;
  /** 하루 번식률 r (로지스틱) */
  growth: number;
  /** 수용력: 구역 넓이 1000㎡당 마리 */
  capPerArea: number;
  /** 한 구역 수용력 [최소, 최대] */
  capRange: [number, number];
  /** 보이는 동물: 모델·크기·걷기/도망 속도(m/초)·경계 거리(m) */
  model?: AnimalModel;
  scale?: number;
  walkSpeed?: number;
  fleeSpeed?: number;
  alertDist?: number;
  /** 물고기: 입질했을 때 걸려 올라올 확률 (개체 수 비율을 곱한다) */
  catchChance?: number;
}

export const SPECIES: SpeciesDef[] = [
  // ── 땅 ──
  { id: 'roe', name: '노루', icon: '노', habitat: 'land', yield: 6, hide: 1, difficulty: 0.45, growth: 0.06, capPerArea: 1.1, capRange: [4, 30],
    model: 'roe', scale: 1, walkSpeed: 0.8, fleeSpeed: 6.5, alertDist: 15 },
  { id: 'deer', name: '사슴', icon: '사', habitat: 'land', yield: 10, hide: 1, difficulty: 0.55, growth: 0.045, capPerArea: 0.7, capRange: [3, 20],
    model: 'deer', scale: 1.25, walkSpeed: 0.8, fleeSpeed: 6, alertDist: 17 },
  { id: 'boar', name: '멧돼지', icon: '멧', habitat: 'land', yield: 12, hide: 1, difficulty: 0.6, growth: 0.07, capPerArea: 0.6, capRange: [3, 18],
    model: 'boar', scale: 1, walkSpeed: 0.7, fleeSpeed: 5, alertDist: 11 },
  { id: 'pheasant', name: '꿩', icon: '꿩', habitat: 'land', yield: 1.5, difficulty: 0.35, growth: 0.12, capPerArea: 2, capRange: [6, 50],
    model: 'pheasant', scale: 1, walkSpeed: 0.6, fleeSpeed: 5, alertDist: 9 },
  { id: 'hare', name: '산토끼', icon: '토', habitat: 'land', yield: 1.2, hide: 0.5, difficulty: 0.4, growth: 0.15, capPerArea: 2.4, capRange: [6, 60],
    model: 'hare', scale: 1, walkSpeed: 0.7, fleeSpeed: 7, alertDist: 8 },
  // ── 물 ──
  { id: 'crucian', name: '붕어', icon: '붕', habitat: 'water', yield: 0.6, difficulty: 0.25, growth: 0.14, capPerArea: 14, capRange: [30, 200], catchChance: 0.7 },
  { id: 'carp', name: '잉어', icon: '잉', habitat: 'water', yield: 1.5, difficulty: 0.45, growth: 0.08, capPerArea: 6, capRange: [12, 90], catchChance: 0.55 },
  { id: 'catfish', name: '메기', icon: '메', habitat: 'water', yield: 1.2, difficulty: 0.4, growth: 0.1, capPerArea: 7, capRange: [15, 100], catchChance: 0.6 },
  // 바다 (바닷가 낚시터)
  { id: 'mackerel', name: '고등어', icon: '고', habitat: 'water', yield: 0.9, difficulty: 0.35, growth: 0.13, capPerArea: 10, capRange: [20, 160], catchChance: 0.6 },
  { id: 'croaker', name: '조기', icon: '조', habitat: 'water', yield: 0.8, difficulty: 0.3, growth: 0.14, capPerArea: 12, capRange: [20, 180], catchChance: 0.65 },
  { id: 'flatfish', name: '넙치', icon: '넙', habitat: 'water', yield: 1.6, difficulty: 0.5, growth: 0.07, capPerArea: 4, capRange: [8, 60], catchChance: 0.5 },
];

export const SPECIES_BY_ID: Record<string, SpeciesDef> = Object.fromEntries(SPECIES.map((s) => [s.id, s]));

export const ECOLOGY = {
  // ── 서식 구역 만들기 ──
  /** 땅 구역 수: 맵 넓이 1만㎡당 (480m 맵 → 약 13곳, 960m 맵 → 약 51곳), 최소·최대 */
  landPer10k: 0.55,
  landMin: 6,
  landMax: 64,
  /** 점수 격자 (m) · 나무를 세는 반경 (m) */
  grid: 12,
  treeRadius: 20,
  /** 점수: 나무 한 그루 + 산(높이 h > hill) 보너스 + 경사 보너스. minScore 밑 칸은 서식지 아님 */
  hill: 8,
  hillBonus: 3,
  slopeBonus: 6,
  minScore: 5,
  /** 구역 씨앗 사이 최소 거리 (m) · 한 구역 칸 수 [최소, 최대] · 맵 가장자리 여백 (m) */
  seedGap: 55,
  cells: [6, 40] as [number, number],
  edge: 14,
  /** 구역 다각형: 둘레 꼭짓점 수 · 바깥쪽 들쭉날쭉 */
  polyVerts: 18,
  polyJitter: 0.18,
  /** 땅 구역 종: 산(경사·높이) / 깊은 숲 / 숲 가장자리 — 큰 짐승(노루·사슴·멧돼지)과 작은 짐승(꿩·산토끼)을 늘 섞는다.
   *  big 중 1~2종 + small 중 1~2종 (합 3종) */
  landMix: {
    mountain: { big: ['boar', 'roe'], small: ['pheasant', 'hare'] },
    deep: { big: ['deer', 'roe'], small: ['hare', 'pheasant'] },
    edge: { big: ['roe', 'deer'], small: ['pheasant', 'hare'] },
  } as Record<'mountain' | 'deep' | 'edge', { big: string[]; small: string[] }>,
  /** 맵 전체 땅 짐승 하한: 수용력 합(= 시작 개체 수 합)이 이보다 적으면 넓은 구역부터 수용력을 늘린다 */
  minLandTotal: 50,
  /** 물 구역: 강을 이 길이로 자른다 (m) · 둑까지 띠 폭 여유 (m) */
  riverSeg: 60,
  riverPad: 2,
  /** 물 구역 종: 강폭이 넓은 곳(깊은 물) / 좁은 곳 */
  waterMix: { wide: ['carp', 'catfish', 'crucian'], narrow: ['crucian', 'catfish'], sea: ['mackerel', 'croaker', 'flatfish'] } as Record<'wide' | 'narrow' | 'sea', string[]>,
  /** 바다 구역: 해안을 이 크기 칸으로 묶는다 (m) · 물가에서 바다 쪽 띠 [안, 밖] (m, 바다 깊이 좌표) */
  seaCell: 90,
  seaBand: [4, 46] as [number, number],
  wideRiver: 9.8,

  // ── 개체 수 규칙 ──
  /** 계산 간격 (초, 게임 시간) */
  tick: 1,
  /** 휴식 회복: 이 날 수 동안 아무도 잡지 않으면 번식 배율 */
  restDays: 3,
  restBonus: 2,
  /** 멸종: 이 수 밑이면 멸종 (더 늘지도, 잡히지도 않는다) */
  extinctBelow: 1,
  /** 재등장: 멸종 뒤 이 날 수가 지나면 respawnN 마리로 다시 생긴다. 이웃 구역(같은 종)이 많을수록 빨라진다 */
  respawnDays: 10,
  respawnN: 2,
  /** 이웃 구역: 가운데 거리 이 안 · 이웃의 (n/cap)만큼 재등장 시계가 빨리 간다 (× 이 값) */
  neighborDist: 140,
  neighborBoost: 1.5,
  /** 최근 잡힌 수를 세는 창 (날) */
  takenWindow: 1,
  /** 철 (state.time 날 → 30일마다 봄·여름·가을·겨울): 번식·잡힘·고기 양 배율 */
  seasonDays: 30,
  season: {
    land: { growth: [1.3, 1, 0.8, 0.4], yield: [0.9, 1, 1.25, 0.9] },
    water: { growth: [1.3, 1.1, 0.8, 0.3], catch: [1, 1, 0.9, 0.6] },
  },

  // ── 보이는 동물 (사냥감) ──
  // 평소에는 수치로만 있고 안 보인다. 사냥꾼이 추적을 시작하면 그 앞에 한 마리만 나타난다.
  /** 동물 그림 크기 배율 (나무에 묻히지 않게 조금 크게) */
  modelScale: 1.35,
  /** 사냥감이 나타나는 거리: 사냥꾼 앞 [최소, 최대] m · 나무 뒤에서 걸어 나오는 거리 (m) */
  targetDist: [14, 22] as [number, number],
  walkOut: 4,
  /** 나타나기·사라지기 (초) */
  fade: 1.2,
  /** 놀라 달아날 때: 이 거리만큼 숲 쪽으로 뛰다가 사라진다 (m) */
  fleeDist: 30,
  /** 쓰러진 뒤 손질이 끝나 사라질 때 가라앉는 시간 (초) */
  sink: 1.5,
  /** 이 거리(카메라 기준)보다 먼 물 구역은 물결을 띄우지 않는다 (m) */
  activeDist: 220,
  /** 물고기 물결·튀어 오름: 구간마다 (n/cap) × 이 값 번 / 분 */
  ripplesPerMin: 10,
  jumpChance: 0.25,

  // ── 오버레이 ──
  /** 비율 경계 (위부터): 풍부 · 보통 · 적음 · 위험 */
  bands: [
    { min: 0.66, color: 0x58a05a, name: '풍부' },
    { min: 0.4, color: 0xd9c24a, name: '보통' },
    { min: 0.18, color: 0xe08a3a, name: '적음' },
    { min: 0, color: 0xc9473a, name: '위험' },
  ],
  extinctColor: 0x8b8b86,
  opacity: 0.32,
};

export function speciesOf(id: string): SpeciesDef {
  return SPECIES_BY_ID[id];
}
