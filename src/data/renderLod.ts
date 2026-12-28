/** 건물 그리기 단계와 공유 (render/BuildingRenderer) */
export const BUILDING_LOD = {
  /** 이 거리(m)보다 멀면 간단한 모양(작은 부재를 뺀 것)으로 묶어 그린다. band만큼 겹쳐 깜빡임을 막는다 */
  far: 95, band: 5,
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
  settledEvery: 12,
};

/** 사람 그리기 단계: 이 거리(m)보다 멀면 부위마다 면 20개짜리 통 모양으로 · hide보다 멀면 (한 점도 안 되므로) 그리지 않는다
 * rate: 화면에 보이는 키(픽셀)가 이 값 이상이면 몇 장마다 자세를 새로 셈하는가 (위에서부터 · 셈하지 않는 장에는 지난 모습을 자리만 옮겨 쓴다)
 * out: 화면 밖 사람 · follow: 발 높이를 다시 보는 움직임 (화면 픽셀, 최소 2cm) */
export const PEOPLE_LOD = {
  simple: 75, hide: 520, tall: 1.6,
  rate: [[35, 1], [28, 2], [16, 3], [9, 6], [0, 10]] as [number, number][],
  out: 30, follow: 0.7,
};
