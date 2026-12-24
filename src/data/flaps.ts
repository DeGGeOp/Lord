/**
 * 옷자락 (긴 옷의 아랫자락): 몇 장의 판으로 나눠 골반에 매달고, 판마다 위·아래 두 마디가 다리에 밀려 벌어지고
 * 스프링으로 늦게 따라온다 (render/people/flaps). 쾌자·치마가 같은 부품을 쓴다 — 도포·철릭도 여기 한 덩이로.
 * 각도: 0 = 앞(+Z), π/2 = 왼쪽(+X). 높이는 골반 기준 (m).
 * 근거: docs/reference/spear.md §3 (쾌자 = 앞 트임 + 옆트임 + 뒤트임)
 */
export interface FlapPanelDef { from: number; to: number }
export interface FlapSpec {
  id: string;
  /** 판 위 끝 · 두 마디가 꺾이는 높이 · 아래 끝 */
  top: number;
  mid: number;
  bottom: number;
  /** 단면 반지름 [반지름, 높이] (위 → 아래) */
  prof: [number, number][];
  panels: FlapPanelDef[];
  /** 다리 굵기 (허벅지 · 정강이, 옷감 여유 포함) */
  legR: [number, number];
  /** 스프링: 굳기 · 감쇠 · 움직임에 끌림 · 가속에 끌림 · 아래 마디가 위 마디보다 늦는 정도 */
  stiff: number;
  damp: number;
  drag: number;
  accel: number;
  lowLag: number;
  /** 벌어질 수 있는 각 (라디안) */
  maxOut: number;
  maxIn: number;
  /** 판 가로·세로 나눔 */
  cols: number;
  rows: number;
}

const TAU = Math.PI * 2;

export const FLAPS: Record<string, FlapSpec> = {
  /** 쾌자 자락: 앞 트임(가운데 ±0.2) · 양옆 트임 · 뒤 트임 → 앞 둘 · 뒤 둘 */
  kwaeja: {
    id: 'kwaeja', top: 0.02, mid: -0.3, bottom: -0.66,
    // 쾌자는 품이 넉넉하다 — 쉴 때는 바지 통(허벅지 반지름 0.16)이 자락 안에 든다
    prof: [[0.255, 0.02], [0.285, -0.1], [0.31, -0.3], [0.33, -0.5], [0.345, -0.66]],
    panels: [{ from: 0.2, to: 1.47 }, { from: 1.67, to: 3.08 }, { from: 3.2, to: 4.61 }, { from: 4.81, to: TAU - 0.2 }],
    legR: [0.15, 0.14],
    stiff: 55, damp: 7, drag: 0.09, accel: 0.03, lowLag: 0.6,
    maxOut: 1.25, maxIn: 0.25, cols: 6, rows: 3,
  },
  /** 치마폭: 통은 그대로, 네 폭이 서로 겹쳐 트임 없이 — 걸음·벌린 다리에 아랫단이 넓어진다 */
  chima: {
    id: 'chima', top: -0.08, mid: -0.32, bottom: -0.625,
    prof: [[0.284, -0.08], [0.3, -0.17], [0.322, -0.323], [0.344, -0.474], [0.364, -0.625]],
    panels: [{ from: -0.92, to: 0.92 }, { from: 0.65, to: 2.49 }, { from: 2.22, to: 4.06 }, { from: 3.79, to: 5.63 }],
    legR: [0.12, 0.1],
    stiff: 45, damp: 6, drag: 0.07, accel: 0.025, lowLag: 0.5,
    maxOut: 1.1, maxIn: 0.15, cols: 7, rows: 3,
  },
  chimaShort: {
    id: 'chimaShort', top: -0.08, mid: -0.2, bottom: -0.425,
    prof: [[0.301, -0.08], [0.322, -0.19], [0.344, -0.3075], [0.364, -0.425]],
    panels: [{ from: -0.92, to: 0.92 }, { from: 0.65, to: 2.49 }, { from: 2.22, to: 4.06 }, { from: 3.79, to: 5.63 }],
    legR: [0.12, 0.1],
    stiff: 45, damp: 6, drag: 0.07, accel: 0.025, lowLag: 0.5,
    maxOut: 1.35, maxIn: 0.15, cols: 7, rows: 3,
  },
};
