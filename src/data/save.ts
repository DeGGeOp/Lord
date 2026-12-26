/** 저장 규칙 */
export const SAVES = {
  /** 손으로 쓰는 칸 */
  slots: ['1', '2', '3'],
  /** 자동 저장 칸: 가장 오래된 칸부터 돌아가며 덮어쓴다 */
  auto: {
    slots: ['a1', 'a2', 'a3'],
    /** 게임 날 (30일 = 한 철) */
    everyDays: 30,
    /** 실제 시간 (분). 한 철이 보통 속도로 여섯 시간이라, 그 사이 진행을 잃지 않게 이 시간마다도 저장한다 (0 = 끔) */
    everyMinutes: 10,
  },
  /** 내보낸 파일 */
  file: { format: 'sangryang-save', ext: '.sangryang' },
};
