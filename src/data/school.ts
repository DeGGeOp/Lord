/**
 * 서당·학식 (systems/SchoolSystem). 수치는 모두 여기.
 * 학식 = 공부 중인 학생 수 × perStudent × (훈장이 있으면 teacherBonus) × 수정자 school.knowledge (하루 단위)
 */
export const SCHOOL = {
  /** 공부하는 시각 (하루 비율 0~1): 아침에 집을 나서 서당으로, 해 질 무렵 집으로 */
  from: 0.3,
  to: 0.7,
  /** 학생마다 집을 나서는 시각을 흩는 폭 (하루 비율) */
  spread: 0.025,
  /** 서당에 들어갈 수 있는 가장 어린 나이 (그보다 어린 아이는 집에서 논다) */
  minAge: 7,
  /** 학생 하나가 하루 종일 공부했을 때 학식 */
  perStudent: 6,
  /** 훈장이 가르칠 때 배율 (훈장이 없으면 학식 0) */
  teacherBonus: 1.25,
  /** 공부 중으로 보는 상태: 자리에 앉아 있을 때만 학식이 쌓인다 */
  seatedOnly: true,
  /** 학생 동작 (초): 글 읽기(몸 흔들기)·붓 쓰기·훈장 바라보기 비율과 길이 */
  acts: {
    read: { weight: 6, time: [8, 16] as [number, number] },
    write: { weight: 2, time: [5, 9] as [number, number] },
    look: { weight: 1, time: [2, 4] as [number, number] },
  },
  /** 훈장: 앞자리에서 읽어 주기 · 가끔 일어나 학생 사이를 걷기 */
  teacherActs: {
    recite: { weight: 5, time: [10, 20] as [number, number] },
    walk: { weight: 1, time: [8, 14] as [number, number] },
  },
  /** 자동 등록 확인 간격 (초) */
  enrollInterval: 2,
};
