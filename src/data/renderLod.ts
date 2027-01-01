/** 건물 그리기 단계와 공유 (render/BuildingRenderer) */
export const BUILDING_LOD = {
  /** 이 거리(m)보다 멀면 간단한 모양(작은 부재를 뺀 것)으로 묶어 그린다. band만큼 겹쳐 깜빡임을 막는다 */
  far: 95, band: 5,
  /** 이보다 멀면 아주 먼 모양(지붕·벽·기단만, 건물 종류·변형마다 하나) */
  veryFar: 200, veryBand: 8,
  /** 재고 더미·문짝이 이만큼(초) 잠잠하면 한 장으로 합친다 · 한 장에 합치는 건물 수 */
  propsQuiet: 0.8, propsPerFrame: 2,
  /** 먼 모양 만들기에 한 장에 쓰는 시간 (ms) */
  farMs: 2,
  /** 간단한 모양의 세모 수 상한 (밖에서 많이 보이는 것부터) */
  farTris: { straw: 2000, tile: 3000, other: 1500 },
  /** 화면 밖이어도 그림자가 들어올 수 있어 남겨 두는 여유 (m) */
  shadowPad: 28,
  /** 간단한 모양에서 빼는 부재: 가장 긴 변·두 번째 변이 이보다 작은 것 (m) */
  dropLong: 0.5, dropMid: 0.12,
  /** 밖에서 보이지 않는 재료 */
  hiddenMats: ['ondol', 'floorFrame', 'jangpan', 'fill', 'rope'],
  /** 새 건물의 생김새 가짓수 (변형마다). 같은 생김새는 형상을 함께 쓴다 */
  looks: 10,
  /** 터 흙더미 깊이를 이 칸(m)으로 올려 맞춘다 (형상을 함께 쓰려고) */
  padStep: 0.5,
  /** 다 지은 건물의 더미·글자표를 몇 장마다 맞추는가 */
  settledEvery: 12, stockTicks: 5,
};

/** 사람 그리기 단계: 이 거리(m)보다 멀면 부위마다 면 20개짜리 통 모양으로 · hide보다 멀면 (한 점도 안 되므로) 그리지 않는다
 * rate: 화면에 보이는 키(픽셀)가 이 값 이상이면 몇 장마다 자세를 새로 셈하는가 (위에서부터 · 셈하지 않는 장에는 지난 모습을 자리만 옮겨 쓴다)
 * out: 화면 밖 사람 · follow: 발 높이를 다시 보는 움직임 (화면 픽셀, 최소 2cm) */
export const PEOPLE_LOD = {
  simple: 75, hide: 520, tall: 1.6,
  rate: [[35, 1], [28, 2], [16, 3], [9, 6], [0, 10]] as [number, number][],
  out: 30, follow: 0.7,
  /** 빠른 배속에서 다리를 움직이는 한도 (초당 걸음 주기) — 넘으면 다리가 떨려 보인다 */
  cadence: 3.2,
};

/** 먼 모양 만들기 (render/hanok/farShape) */
export const FAR_SHAPE = {
  /** 살펴볼 때 그리는 그림 크기 (점) */
  res: 112,
  /** 보는 쪽: [높이각, 방위 수, 어긋남] */
  views: [[0.12, 6, 0], [0.62, 8, 0.5], [1.5, 1, 0]] as [number, number, number][],
  /** 이보다 적게 보이는 세모는 뺀다 (점, 모든 쪽 합) */
  minWin: 2,
  /** 아주 먼 모양: 뼈대가 없는 것의 세모 상한 · 벽 세모 몫 · 벽 칸 너비(m) · 벽 켜 · 벽면 앞뒤 깊이 · 이만큼도 안 찬 칸은 비운다 · 트인 칸 어둡기 */
  max: 280, wallTris: 90, bay: 1.6, wallRows: 1, depth: 0.7, fill: 0.12, open: 0.45,
  /** 지붕을 나누는 켜 · 덮개 두께 · 기와 용마루 높이 · 기와 무늬 한 칸 (HanokGenerator tileRoof와 같게) */
  strawRows: 6, tileRows: 3, strawTint: [0.79, 0.93], tileTint: 0.72,
  /** 돌 틈이 어두운 만큼 · 둘레 흙바닥을 까는 넓이(제곱미터)와 가장 넓은 폭(m) */
  stoneTint: 0.82, yard: 6, yardMax: 1.6, strawTop: 0.42, tileTop: 0.2, ridgeH: 0.45, tileUv: [0.3, 0.42] as [number, number],
};

/** 그림자 그리기: 몇 장마다 · 이만큼 움직이면 바로 (그림자 범위에 대한 비율) · 이보다 먼 사람은 그림자 없음(m) */
export const SHADOW = {
  every: 2, move: 0.04, zoom: 0.02, people: 130,
  /** 이보다 먼 건물은 그림자를 간단한 모양으로 드리운다 (m) · 이보다 작은 사람 조각은 그림자 없음 (반지름 m, 그림자 한 점보다 작다) */
  simple: 45, part: 0.045,
};
