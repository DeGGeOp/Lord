/** 부대 (systems/MilitarySystem) — 순수 데이터, 저장 대상 */
export interface SquadState {
  id: number;
  /** 병종 (data/units) */
  unit: string;
  members: number[];
  /** 진형 가운데 · 앞쪽 방향 · 가로 폭 (m) */
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  formation: 'line' | 'square';
  /** 딸린 연무장 uid */
  camp: number;
  /** 명령 받은 자리 (이동 중·대기) — 없으면 연무장 대기 */
  ordered?: boolean;
  /** 세력 (없으면 플레이어) — 다르면 적 (data/combat hostile) */
  faction?: string;
  /** 공격 목표 (적 부대 id / 건물 uid) — 없으면 가까이 온 적만 친다 */
  target?: { kind: 'squad' | 'building'; id: number };
  /** 진형 유지: 자리 곁의 적만 치고 자리를 크게 벗어나지 않는다 */
  hold?: boolean;
  /** 추격 금지: 도망치는 적을 쫓지 않는다 */
  noPursuit?: boolean;
  /** 패주 중: 시작한 때(게임 초) · 안전했던 시간 · 다시 모인 횟수 */
  rout?: { since: number; safe: number };
  rallies?: number;
  /** 약탈한 자원 (지고 돌아간 것 — 3단계 소굴에 쌓인다) · 물러나는 중 */
  loot?: Partial<Record<import('../data/resources').ResourceId, number>>;
  withdraw?: boolean;
  /** 약탈 무리: 목표를 치며 보낸 때 (초) */
  raidT?: number;
  /** 돌아갈 곳 (연무장이 없는 무리 — 디버그 적 부대·도적) */
  base?: [number, number];
  /** 성벽 위 자리 (systems/WallTopSystem): 성벽 줄 · 선 위 가운데 */
  wall?: { f: number; s: number };
  /** 공성 진 (systems/SiegeSystem) — 진이 이 부대를 맡는다 */
  siege?: number;
  /**
   * 다리·나루 일 (systems/BridgeWar): 헐기 · 태우기 · 임시 다리 놓기 · 나룻배 빼앗기.
   * id = 다리 번호 (나루는 건물 uid) · side = 맡은 쪽 (0 a, 1 b) · t = 들인 시간 (초) · far = 멀리서 불화살로 · back = 마치고 이어서 갈 곳과 목표
   */
  bridge?: { act: 'cut' | 'burn' | 'lay' | 'seize'; id: number; side?: 0 | 1; t?: number; far?: boolean; back?: { x: number; z: number; target?: SquadState['target'] } };
  /** 건널 길이 전혀 없어 깊은 물을 헤엄친다 */
  swim?: boolean;
  /** 분대장 (data/military squad.leader 신분 부대원) */
  leader?: number;
}
