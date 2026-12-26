/**
 * 한반도 지도의 크기 (새 게임에서 고른다 · 시작한 뒤에는 못 바꾼다)와 크기에 따라 함께 바뀌는 값.
 * 크기를 늘리려면 WORLD_SIZES에 한 줄 더하면 된다. 길이·넓이·걷는 시간은 모두 den에서 셈한다.
 */
export interface WorldSize {
  /** 저장에 남는 이름 (바꾸지 않는다) */
  id: string;
  name: string;
  /** 축소 비율의 분모 (50 = 1/50) */
  den: number;
  desc: string;
  /** 성능 부담: 0 낮음 · 1 보통 · 2 높음 */
  burden: 0 | 1 | 2;
  /** 첫 불러오기 (초): 기준 컴퓨터(PERF.refCpu)에서의 어림. 자료 격자가 같아 땅을 만드는 시간은 크기와 거의 상관없다 */
  loadSec: number;
  /** 추천 조건: 성능 측정에서 한 장 그리는 시간·셈 시간(ms)이 이보다 짧고 메모리(GB)가 이만큼은 될 때 — 추정 */
  need: { gpuMs: number; cpuMs: number; memGB: number };
  /** 고르면 띄우는 경고 */
  warn?: string;
  /** 정착 지대·강 골짜기 바닥을 더 넓히는 배율 (작은 지도에서 마을 터가 사라지지 않게) */
  settle?: number;
}
export const WORLD_SIZES: WorldSize[] = [
  { id: 'small', name: '작게', den: 100, desc: '빠른 한 판. 지역 사이가 가깝다', burden: 0, loadSec: 4, need: { gpuMs: Infinity, cpuMs: Infinity, memGB: 0 }, settle: 1.35 },
  { id: 'normal', name: '보통', den: 70, desc: '한 판 길이와 넓이가 고르다', burden: 1, loadSec: 4, need: { gpuMs: 16, cpuMs: 120, memGB: 2 } },
  { id: 'large', name: '크게', den: 50, desc: '지을 땅과 이동 거리가 넉넉하다', burden: 1, loadSec: 4, need: { gpuMs: 9, cpuMs: 80, memGB: 4 } },
  { id: 'huge', name: '아주 크게', den: 40, desc: '사양이 높은 컴퓨터용', burden: 2, loadSec: 4, need: { gpuMs: 4, cpuMs: 45, memGB: 8 }, warn: '사양이 높은 컴퓨터에 맞는 크기입니다. 마을과 세력이 넓게 퍼지면 화면이 끊길 수 있습니다.' },
];
/** 기본 크기 — 크기 정보가 없는 저장도 이것으로 본다 */
export const WORLD_DEFAULT = 'large';
export const worldSize = (id?: string): WorldSize => WORLD_SIZES.find((s) => s.id === id) ?? WORLD_SIZES.find((s) => s.id === WORLD_DEFAULT)!;
export const sizeLabel = (s: WorldSize) => `${s.name} (1/${s.den})`;
export const BURDEN = ['낮음', '보통', '높음'];

/** 개발자 도구에서만 보는 크기까지 (지도 초안 화면) */
export interface KoreaSize { id: string; name: string; scale: number }
export const KOREA_SIZES: KoreaSize[] = [
  { id: '150', name: '아주 작게', scale: 1 / 150 },
  ...WORLD_SIZES.map((s) => ({ id: String(s.den), name: s.name, scale: 1 / s.den })),
];
export const settleGrow = (scale: number) => WORLD_SIZES.find((s) => Math.abs(s.den * scale - 1) < 1e-6)?.settle ?? 1;

/** 실제 한반도 (지리 자료 src/korea/data에서 잰 값 — e2e가 같은지 확인한다): 동서 길이 km(섬까지), 지역 넓이 km² */
export const REAL = {
  width: 580,
  km2: { gwanbuk: 51022, gwanseo: 43295, haeseo: 17507, gyeonggi: 11018, gwandong: 30620, hoseo: 15843, honam: 19880, yeongnam: 30992, jeju: 1862 } as Record<string, number>,
};

/** 첫 실행 성능 측정 (core/perfProbe) */
export const PERF = {
  /** 그려 보는 것: 지형 조각 수(한 변)·조각 한 변 칸 수·나무 수·그림 크기 */
  chunks: 5, quads: 64, trees: 20000, view: [1280, 720] as [number, number],
  /** 재는 시간 한도 (ms) · 셈 시험의 노이즈 횟수 */
  budgetMs: 500, noise: 150000,
  /** loadSec을 잰 컴퓨터의 셈 시간 (ms) */
  refCpu: 16,
};

// ─────────────────────────────────────────────────────────────
// 크기에 맞춰 함께 바뀌는 값. 기준은 1/50 (×1).
// ─────────────────────────────────────────────────────────────
export const TUNE_REF_DEN = 50;
export type TuneBy = 'area' | 'length' | 'none';
export type TuneKey = 'nodes' | 'habitats' | 'habitatCap' | 'fishSpans' | 'veins' | 'marchDays' | 'marchFood' | 'raidRange' | 'borderAlert' | 'useRadius' | 'buildingAlarm' | 'simRadius' | 'streamRadius';
export const WORLD_TUNE: Record<TuneKey, { name: string; by: TuneBy }> = {
  nodes: { name: '나무·바위 수', by: 'area' },
  habitats: { name: '서식 구역 수', by: 'area' },
  habitatCap: { name: '동물 수용력', by: 'area' },
  fishSpans: { name: '물고기 구간 수', by: 'area' },
  veins: { name: '광맥 수', by: 'area' },
  marchDays: { name: '행군 일수', by: 'length' },
  marchFood: { name: '행군 군량', by: 'length' },
  raidRange: { name: '도적·왜구 습격 범위', by: 'length' },
  borderAlert: { name: '국경 경보 거리', by: 'length' },
  useRadius: { name: '우물·서당 사용 반경', by: 'none' },
  buildingAlarm: { name: '건물 둘레 경보', by: 'none' },
  simRadius: { name: '시뮬레이션 반경', by: 'none' },
  streamRadius: { name: '불러오기 반경', by: 'none' },
};
/** 크기와 상관없이 지키는 최소: 동물 합계(지도 전체) · 지역마다 광맥 */
export const TUNE_MIN = { animals: 50, veinsPerRegion: 1 };

/** 이 크기에서 그 값에 곱하는 수 */
export function tune(size: WorldSize, key: TuneKey): number {
  const k = TUNE_REF_DEN / size.den, by = WORLD_TUNE[key].by;
  return by === 'area' ? k * k : by === 'length' ? k : 1;
}
/**
 * 전쟁의 때를 크기와 상관없이 비슷하게: 행군이 짧아진 만큼 유예를 늘리고 길어진 만큼 줄인다.
 * on = false(새 게임 설정의 숨은 값 tune)면 보정하지 않는다. refDays = 1/50에서 이웃까지 행군 일수.
 */
export function graceFor(size: WorldSize, graceDays: number, refDays: number, on = true): number {
  return !on || graceDays <= 0 ? graceDays : Math.max(0, graceDays + refDays * (1 - tune(size, 'marchDays')));
}
/** AI가 전쟁을 정할 때 쓰는 이동 시간: 실제 일수를 1/50의 일수로 바꾼다 */
export const warDays = (size: WorldSize, days: number, on = true) => (on ? days / tune(size, 'marchDays') : days);
