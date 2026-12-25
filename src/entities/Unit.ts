import type { ResourceId } from '../data/resources';
import type { Sex } from '../data/appearance/types';
import type { CarryStyle } from '../data/carry/types';

/**
 * 사람. 순수 데이터 — 저장 대상.
 * villager·child: 가구에 속한 주민 (일이 없을 때)
 * 일하는 동안 (가구 소속은 그대로, 일이 끝나면 villager·child로 돌아간다 — systems/Labor):
 *  gather: 채집 거점(home)에서 노드를 캐 온다
 *  haul: 창고(home)에 딸려 임시 저장 건물에서 창고로 나른다
 *  build: 건설 현장(home)에서 일하거나 자재를 나른다
 *  farm: 논·밭(home = 부지 id)에서 김을 맨다
 *  water: 우물(home = 우물 uid)에서 물을 길어 집 물독에 붓는다 (systems/WaterSystem, 진행은 water)
 */
export type UnitRole = 'gather' | 'haul' | 'build' | 'farm' | 'child' | 'villager' | 'cart' | 'test' | 'water' | 'warrior';

export type UnitState =
  | 'idle'      // 다음 일을 고른다
  | 'toNode'    // 노드로 걷는 중
  | 'work'      // 캐는 중 (망치질)
  | 'toHome'    // 지고 돌아오는 중
  | 'toPickup'  // (운반) 가지러 가는 중
  | 'toStore'   // (운반) 창고로 나르는 중
  | 'wait'      // 대기 (waitReason)
  | 'wander'    // (아이·쉬는 주민) 돌아다니는 중
  | 'load'      // 싣는 중 (act)
  | 'unload'    // 내리는 중 (act)
  | 'sit'       // (쉬는 주민) 마루에 걸터앉아 쉬는 중 (seatH)
  | 'toSpot'    // (건설) 작업 자리로 걷는 중
  | 'toPile'    // (건설) 자재 가지러 가는 중
  | 'toSite';   // (건설) 자재를 지고 현장으로

export type WaitReason = 'full' | 'noNode' | 'noWork' | 'storeFull';

export interface CarryAct {
  kind: 'load' | 'unload';
  style: CarryStyle;
  res: ResourceId;
  /** 싣고 내리는 양 */
  amt: number;
  /** 올리고 내리는 조각 수 */
  items: number;
  /** 지게(그릇)를 내려 받치는 단계가 있는가 (이미 받쳐 두었으면 false) */
  set: boolean;
}

/** 물 긷기 단계 (systems/WaterSystem) */
export type WaterPhase =
  | 'toJar' | 'take' | 'toWell' | 'queue' | 'toSpot'
  | 'set' | 'throw' | 'lower' | 'pull' | 'pour' | 'hang' | 'lift'
  | 'toHome' | 'jar' | 'put';

/** 물 긷는 중인 사람의 상태 — 저장 대상 */
export interface WaterTrip {
  /** 가는 우물 uid / 물을 붓는 가구 id */
  well: number;
  hh: number;
  vessel: import('../data/water').Vessel;
  phase: WaterPhase;
  /** 이 단계 진행 시각·길이 */
  t: number;
  dur: number;
  /** 예약한 물 긷는 자리 번호 (우물 WELL.spots) */
  spot?: number;
  /** 그릇에 담긴 물 (L) */
  amt: number;
  /** 남은 두레박 횟수 / 처음 횟수 */
  draws: number;
  total: number;
  /** 지금 두레박에 든 물 (0~1, 렌더) */
  bucket: number;
  /** 줄 선 차례표 (먼저 온 사람이 작다) */
  q?: number;
}

export interface UnitStateData {
  id: number;
  role: UnitRole;
  /** 소속 건물 uid */
  home: number;
  x: number;
  z: number;
  state: UnitState;
  /** 노드 id 또는 건물 uid */
  target?: number;
  timer: number;
  carry?: { res: ResourceId; amt: number };
  /** 짐을 내릴 건물 uid (운반 예약 — 불러온 뒤 예약을 되살린다) */
  dest?: number;
  /** (운반 일꾼) 지금 하는 운반 종류: construction 창고→현장 / buffer 임시 저장→창고 */
  haulKind?: 'construction' | 'buffer' | 'tidy';
  /** (일꾼) 배정된 뒤 일터에 한 번이라도 닿았는가 — 머리 아이콘 '걸어오는 중' */
  atWork?: boolean;
  waitReason?: WaitReason;
  /** 싣기·내리기 진행 (state load/unload) — 진행 시각은 timer */
  act?: CarryAct;
  /** 성별·나이 (없으면 예전 데이터 → personDefaults) */
  sex?: Sex;
  age?: number;
  /** 외형 색 시드 */
  seed?: number;
  /** 돌아다니는 중심 (아이·쉬는 주민) */
  cx?: number;
  cz?: number;
  /** 돌아다니는 목적지 */
  tx?: number;
  tz?: number;
  /** 뛰어다니는 중 (아이) */
  run?: boolean;
  /** 탈것 (data/vehicles id) — 있으면 수레 이동 */
  vehicle?: string;
  /** 길찾기 없이 곧장 걷는다 (디버그 속도 비교) */
  direct?: boolean;
  /** (광부) 갱도 안 어둠 0~1 — 1이면 안에 들어가 보이지 않는다 (충돌·그리기에서 뺀다). 저장 대상 */
  tunnel?: number;
  /** 발밑 지면을 이것으로 친다 (디버그 속도 비교) */
  surface?: import('../data/roads').Surface;
  /** 가구 id (주민) */
  household?: number;
  /** 배우자 unit id */
  spouse?: number;
  /** 부모 unit id (형제·부모와는 맺어지지 않는다) */
  mother?: number;
  father?: number;
  /** 성씨 (가구를 새로 꾸릴 때) */
  surname?: string;
  /** 이름 (시작 가구 — data/names에서 겹치지 않게 뽑음). 없으면 사람 번호로 정한다 */
  given?: string;
  /** 손으로 골라 배정한 사람 (자동 배정이 빼지 않는다) */
  pinned?: boolean;
  /** 가구 없이 디버그로 만든 일꾼 (일이 끝나면 없어진다) */
  debug?: boolean;
  /** (건설) 지금 하는 일: 단계 작업 / 자재 나르기 */
  task?: 'work' | 'haul';
  /** (건설) 지금 동작 조각 — data/fidget PieceId / (농사) data/fidget ACTIONS id */
  action?: string;
  /** 동작 길이 (초) */
  dur?: number;
  /** (건설) 예약한 작업 지점 번호 */
  spot?: number;
  /** (건설) 지금 자세 (작업 높이로 고른다) */
  posture?: 'squat' | 'kneel' | 'stand' | 'reach';
  /** (건설) 손망치를 손에 들었다 (false = 허리춤에 꽂힘, undefined = 망치 없음) */
  hold?: boolean;
  /** (건설) 이 지점에 머문 시간·머물 시간 */
  stayT?: number;
  stayMax?: number;
  /** (건설 망치질) 칠 곳: 망치 머리가 닿는 점(월드)·부재 면 바깥 방향·왼손 손바닥 자리 (없으면 맨손) */
  hit?: { x: number; y: number; z: number; nx: number; nz: number; px: number; py: number; pz: number; high: boolean; aux?: boolean };
  /** (쉬는 주민) 걸터앉은 자리 높이 (땅 기준, m) */
  seatH?: number;
  /** 바라보는 점 */
  fx?: number;
  fz?: number;
  /** 쉬는 자리에 몸을 맞추는 마지막 걸음 (충돌 판정 건너뜀) */
  align?: boolean;
  /** 쉬는 자세: edge 마루 끝 걸터앉기 / cross 책상다리 / wall 벽 기대 앉기 / lean 벽 기대 서기 */
  rest?: 'edge' | 'cross' | 'wall' | 'lean';
  /** 지금 들어가 있는 건물 (실내) */
  inside?: number;
  /** 지금 이 사람을 맡아 움직이는 시설 시스템 (서당 school · 연무장 military) — 마을 생활·노동에서 빠진다 */
  duty?: 'school' | 'military' | 'exam' | 'office';
  /** 자기 자작지를 일구는 중 (땅 조각 id — systems/LandSystem). 마을 생활에서 빠지지만 노동 배정은 그대로 받을 수 있다 */
  ownFarm?: number;
  /** 학업: 서당에서 공부한 날수 누적 (나중에 과거·관직) */
  study?: number;
  /** 서당 수료한 날 (없으면 아직) — 분가해도 따라간다 */
  graduated?: number;
  /** 서당 결석 (농번기 집 농사): 이 날(정수) */
  absentDay?: number;
  /** 잡과 기록: 응시 횟수 · 합격한 날 · 마지막 응시 날 · 마지막 결과 */
  exam?: { tries: number; passed?: number; last?: number; lastOk?: boolean };
  /** 관직 (data/offices id) — 관아 명단과 같다 */
  office?: string;
  /** 병종 (포졸 등 — data/units). 있으면 그 병종 외형으로 그리고 일반 노동에서 빠진다 */
  unitType?: string;
  /** 성벽 위 (systems/WallTopSystem): 성벽 줄 · 선 위 거리 · 바깥쪽으로 비킨 거리 · 계단/사다리 오르는 중 */
  wall?: { f: number; s: number; u: number; /** 등성 계단 오르내림: 계단 자리 · 0 바닥 ~ 1 꼭대기 */ st?: number; c?: number };
  /** 공성 사다리·탑을 오르는 중 (systems/SiegeSystem): 무기 id · 오른 거리 (m) · 지금 발 높이 (월드) */
  climb?: { e: number; d: number; y: number };
  /** 공성 무기에 붙은 사람 (무기 id) */
  engine?: number;
  /** 손에 든 무기를 이것으로 (수비 활 — data/weapons id) */
  weapon?: string;
  /** 성벽 공사·공성 동작 (render/people/fortPoses) */
  fortAct?: string;
  /** 병사 상태: 부대·사기·체력 */
  soldier?: { squad: number; morale: number; hp: number };
  /** 세력 (가구 없는 무리 — 디버그 적 부대·도적). 없으면 플레이어 */
  faction?: string;
  /** 쓰러짐 (systems/CombatSystem): 쓰러진 뒤 흐른 초 · 부상(살아 일어남)인가 · 누가 쓰러뜨렸나 쪽 (넘어지는 방향) */
  fallen?: { t: number; injured: boolean; dirX: number; dirZ: number };
  /** 백성 체력 (병사가 아닌 사람이 맞았을 때 — 없으면 가득, data/combat civilian) */
  civHp?: number;
  /** 전투 동작 시작 뒤 흐른 초 (찌르기·막기·밀리기 — render/people/dutyPoses) */
  actT?: number;
  /** 찌르기 차례 번호 (자세 고르기: 가운데·위·아래) */
  actN?: number;
  /** 디버그 갤러리: 찌르기 자세를 이것으로 (없으면 actN으로 고른다) */
  actV?: number;
  /** 부상: 이 날까지 집에서 쉰다 (그 뒤 부대로) */
  wounded?: number;
  /** 훈련 진행 (날) — 훈련생일 때만 */
  trained?: number;
  /** (물 긷기) 진행 */
  water?: WaterTrip;
  /** (낚시) 다래끼: 잡은 마리 수·생선 양 · 지금 걸린 종 (없으면 빈 바늘) · 부두 위에 있다 */
  creel?: { n: number; amt: number; sp?: string; deck?: boolean };
  /** (사냥) 손질하고 같이 지고 오는 가죽 (사냥막에 부릴 때 부산물로 쌓는다) */
  hide?: number;
}
