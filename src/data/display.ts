/** 화면 설정: 그래픽 품질·글자 크기·카메라 빠르기·알림 */
export type QualityId = 'low' | 'mid' | 'high';
export const DISPLAY = {
  /** 품질: 화면 점 배율 한도 · 그림자 지도 크기 (0 = 그림자 없음) */
  quality: {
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
