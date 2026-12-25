/**
 * 디버그 시점: 벽 맞물림 전후를 같은 자리에서 견주기 위한 카메라 자리 (F4 → 시점).
 * 자리는 건물의 벽면·칸 경계를 기준으로 적는다 — 건물 크기가 바뀌어도 같은 곳을 본다.
 *  facade 벽면 이름 (part* = 칸막이), nth 같은 이름 가운데 몇 번째, cut 칸 경계 번호
 *  eye [벽에서 바깥 방향 거리, 벽을 따라, 높이], look [벽을 따라, 높이] (m)
 */
export interface DebugView {
  name: string;
  def: string;
  variant: string;
  facade: string;
  nth?: number;
  cut: number;
  eye: [number, number, number];
  look: [number, number];
}

export const DEBUG_VIEWS: DebugView[] = [
  { name: '1 안채 부엌벽 샛문 옆', def: 'anchae', variant: 'ilja', facade: 'part', cut: 1, eye: [1.7, 1.2, 2.6], look: [0, 1.5] },
  { name: '2 ㄱ자 안채 부엌벽', def: 'anchae', variant: 'giyeok', facade: 'part', cut: 1, eye: [2.1, -0.6, 2.8], look: [0, 1.6] },
  { name: '3 ㄱ자 사랑채 바깥벽', def: 'sarangchae', variant: 'giyeok', facade: 'outer', cut: 2, eye: [5.5, 0.8, 4], look: [0.6, 1.8] },
  { name: '4 사랑채 대청 옆 분합문 (방 쪽)', def: 'sarangchae', variant: 'ilja3', facade: 'daecheongSide', cut: 1, eye: [-2.4, 0.4, 3], look: [0, 1.7] },
  { name: '5 안채 대청 옆 분합문 (방 쪽)', def: 'anchae', variant: 'digeut', facade: 'daecheongSide', cut: 1, eye: [-2.6, -0.4, 2.9], look: [0, 1.5] },
  { name: '6 초가 부엌벽 샛문 옆', def: 'choga_house', variant: 'giyeok', facade: 'part', cut: 1, eye: [1.6, 0.2, 2.2], look: [0, 1.3] },
  { name: '7 초가 부엌 부뚜막 옆', def: 'choga_house', variant: 'ilja', facade: 'part', cut: 1, eye: [2, 0.8, 2.5], look: [0, 1.4] },
  { name: '8 초가 방 안쪽', def: 'choga_house', variant: 'nieun', facade: 'part', cut: 1, eye: [-2.4, 0.3, 2.5], look: [0, 1.2] },
  { name: '9 관아 칸막이와 상인방', def: 'gwana', variant: 'base', facade: 'daecheongSide', cut: 1, eye: [-2.2, 1.2, 4], look: [0, 3.2] },
  { name: '10 서당 대청 옆 분합문', def: 'seodang', variant: 'base', facade: 'daecheongSide', cut: 1, eye: [-2.5, 0.6, 3], look: [0, 1.7] },
  { name: '11 식량 창고 판벽·살창', def: 'granary', variant: 'base', facade: 'back', cut: 1, eye: [4.5, 1.2, 3.2], look: [0, 2.4] },
];
