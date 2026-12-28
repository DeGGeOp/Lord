/** 화면 설정: 그래픽 품질·글자 크기·카메라 빠르기·알림 */
export type QualityId = 'auto' | 'low' | 'mid' | 'high';
export const DISPLAY = {
  /** 품질: 화면 점 배율 한도 · 그림자 지도 크기 (0 = 그림자 없음) */
  quality: {
    /** 처음 값. 게임 안에서는 core/AutoQuality가 단계를 고른다 (AUTO_QUALITY) */
    auto: { name: '자동', pixelRatio: 2, shadow: 2048 },
    low: { name: '낮음', pixelRatio: 1, shadow: 0 },
    mid: { name: '보통', pixelRatio: 1.25, shadow: 1024 },
    high: { name: '높음', pixelRatio: 2, shadow: 2048 },
  } as Record<QualityId, { name: string; pixelRatio: number; shadow: number }>,
  /** 창·글자 크기 배율 */
  uiScale: [0.85, 1, 1.15, 1.3],
  /** 카메라 이동 빠르기 [최소, 최대, 단위] */
  camSpeed: [0.4, 2.5, 0.1] as [number, number, number],
  /** 알림: 한꺼번에 보이는 줄 · 같은 갈래를 하나로 묶는 시간 (초) · 지난 소식에 남기는 수 */
  notices: { max: 4, group: 25, keep: 120 },
};

/** 자동 화질 (core/AutoQuality) */
export const AUTO_QUALITY = {
  /** 낮추는 차례: 픽셀 비율 → 그림자 지도 크기 → 아주 먼 모양으로 바꾸는 거리(m, 첫 값은 BUILDING_LOD.veryFar와 같다) */
  pixelRatio: [2, 1.5, 1.25, 1], shadow: [2048, 1024], veryFar: [200, 130],
  /** 평균을 내는 시간 · 이보다 느리면 낮춘다 · 이보다 빠르면 여유 (모두 ms) */
  window: 3000, slow: 20, ease: 18,
  /** 한 장에서 셈과 화면 준비가 차지하는 몫이 이보다 크면 그리기 탓이 아니다 */
  busy: 0.5,
  /** 여유가 이만큼 이어지면 올려 본다 · 바꾼 뒤 쉬는 시간 · 혼자 이보다 긴 장은 세지 않는다 (ms) */
  raiseAfter: 20000, settle: 1000, skip: 250,
  /** 1분에 바꾸는 횟수 · 이만큼 낮춘 단계는 다시 올리지 않는다 · 끝까지 낮춰도 처음의 이 비율보다 빨라지지 않으면 되돌린다 */
  perMinute: 2, close: 2, gain: 0.92,
};
