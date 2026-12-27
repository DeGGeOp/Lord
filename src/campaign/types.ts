import type { ResourceId } from '../data/resources';
import type { CampaignSettings } from '../data/ai/difficulty';
import type { DipState } from '../data/diplomacy';
import type { FortId } from '../data/walls';
import type { EngineId } from '../data/siege';
import type { BridgeId } from '../data/bridges';
import type { BridgeDown } from '../data/bridgeWear';

export type Res = Partial<Record<ResourceId, number>>;

/** 간추린 건물 (비활성 지역 목록) — 자리는 그 지역 지도의 좌표 (m) */
export interface AbsBuilding {
  defId: string;
  x: number;
  z: number;
  rot: number;
  /** 다 지었나 · 남은 날 (짓는 중) */
  done: boolean;
  left?: number;
  /** 논·밭 넓이 (m², defId가 field:*) */
  area?: number;
}

/** 성벽 공사 하나: 벽 쌓기(개축) · 해자 · 옹성 · 치 (진척 0~1) */
export interface WallWork { kind: 'wall' | 'moat' | 'ong' | 'chi'; type?: FortId; p: number; wait?: boolean }
/** 고을을 두른 성벽 (간추림). len 0이면 아직 터만 잡음 */
export interface WallSim {
  type: FortId;
  /** 다 쌓은 둘레 (m) · 터 둘레 */
  len: number;
  span: number;
  /** 평균 내구도 0~1 · 성문 수 · 치 수 · 옹성 · 해자 */
  hp: number;
  gates: number;
  chi: number;
  ong: boolean;
  moat: boolean;
  work?: WallWork;
}
/** 포위 (비활성 지역): 공격 부대가 진을 치고 무기를 만들며 굶기기를 기다린다 */
export interface SiegeSim {
  army: number;
  by: string;
  since: number;
  men0: number;
  /** 만든 무기 · 만들 차례 · 지금 만드는 것의 노동 진척 (0~1) · 가진 목재 */
  engines: Partial<Record<EngineId, number>>;
  queue: EngineId[];
  p: number;
  wood: number;
  /** 해자 메운 정도 0~1 */
  fill: number;
  /** 성 밖에 남은 먹을 것 */
  out: Res;
  /** 먹을 것이 떨어진 날 수 */
  hunger: number;
  /** AI가 굶기기로 정했나 (아니면 무기가 되는 대로 총공격) · 지금 이길 셈 · 계획 글 */
  starve?: boolean;
  odds?: number;
  note?: string;
}

/** 지역 하나 (비활성일 때 이것이 그 지역의 전부, 활성일 때는 떠날 때 다시 쓴다) */
export interface RegionSim {
  id: string;
  /** 주인 세력 id (없으면 주인 없는 고을) */
  owner: string | null;
  /** 이 지역 지형 시드 (활성으로 다시 세울 때) */
  seed: number;
  /** 관아 자리 (그 지역 지도 좌표) */
  hall: [number, number];
  pop: number;
  buildings: AbsBuilding[];
  res: Res;
  /** 지키는 병사 (관아) · 훈련 중 */
  garrison: number;
  /** 관아 내구도 비율 0~1 */
  hallHp: number;
  /** 민심 불안 0~1 (점령 직후 높고 서서히 내린다) */
  unrest: number;
  /** 이 지역을 통째로 저장해 둔 것이 있나 (전에 활성이었던 지역 — IndexedDB 'snap:live:<id>') */
  snap?: boolean;
  /** 통째 저장 때의 자원·사람 (다시 활성일 때 그 뒤 바뀐 몫만 더한다) */
  snapRes?: Res;
  snapPop?: number;
  /** 지난 셈 이후 생산·소비 (보정·관찰) — 하루 단위로 굴린다 */
  made: Res;
  ate: number;
  /** 최근 소식 (비활성 지역 알림) */
  note?: string;
  /** 점령당한 날 (확장 요인) */
  takenAt?: number;
  /** 간추린 목록으로 처음 활성이 될 때 쓴 관아 자리 (자연물을 같게 다시 만든다 — 그 뒤 통째 저장을 불러올 때도) */
  boot?: [number, number];
  /** AI 짓기: 종류마다 [그때 건물 수, 자리를 찾은 고리(m)] — 안쪽은 이미 찼으므로 거기서부터 찾는다 (못 찾았으면 -1) */
  spots?: Record<string, [number, number]>;
  /** 고을 성벽 · 지금 포위당함 */
  wall?: WallSim;
  siege?: SiegeSim;
  /** AI: 강 건너편마다 아쉬운 정도와 까닭 (data/ai/bridges want) */
  far?: Record<number, { n: number; why: string }>;
}

/** 팔도의 다리나 나루 하나 (비활성 지역 · 군대가 놓은 임시 다리). 자리는 지도 좌표 */
export interface CrossSim {
  id: number;
  kind: BridgeId | 'ferry' | 'ferry_large';
  /** 있는 지역 · 놓은 세력 */
  region: string;
  owner: string;
  /** 강 가운데 자리 · 건너가는 쪽(단위) · 물 폭 · 깊이 (m) · 강 이름 */
  x: number; z: number; dx: number; dz: number;
  w: number; depth: number;
  river: string;
  /** 놓기 시작한 날 · 공사 진척 0~1 (다 놓았으면 없음) · 내구도 비율 */
  made: number;
  p?: number;
  hp: number;
  /** 건널 수 없게 된 까닭과 날 · 곁에 쌓아 둔 자재 (다시 놓을 때 먼저 쓴다) */
  down?: { why: BridgeDown; at: number };
  kept?: Res;
  /** 군대가 놓은 임시 다리 · 실제 지도의 번호 (다리 또는 나루 건물) · 왜 놓나 (관찰 도구) */
  temp?: boolean;
  sid?: number;
  why?: string;
  /** 고을 둘레에서 잇는 양쪽 땅 (campaign/geo Shore의 번호, 0 = 관아 쪽) */
  sides?: [number, number];
  /** 이미 겪은 큰물 (그 큰물이 끝나는 날) · 고치는 중 · 자재가 모자라 멈춤 */
  flood?: number;
  fix?: boolean;
  wait?: boolean;
}
/** 부대가 강을 건너는 법: 다리 · 여울 · 나룻배 · 임시 다리를 놓아 · 떼를 엮어 · 큰물이 빠지기를 기다림 */
export type Way = 'bridge' | 'ford' | 'ferry' | 'temp' | 'raft' | 'wait';
/** 지금 건너는 건널목 (i = 길의 점 번호) · 드는 날 · 쓰는 다리 */
export interface Over { i: number; how: Way; days: number; id?: number }

export interface FactionSim {
  id: string;
  name: string;
  color: string;
  /** 플레이어 세력 */
  player: boolean;
  alive: boolean;
  /** 전략 (data/ai/strategies의 지역 id) · 흔든 무게 */
  strategy: string;
  build: Record<string, number>;
  labor: Record<string, number>;
  /** 배운 것 · 배우는 중 진척 (학식 점수) */
  tech: string[];
  techPts: number;
  /** 지금 목표 (목표 관리자) */
  goal: string;
  /** 전쟁 피로 · 지난 화친 제안 날 */
  weary: number;
  lastOffer?: number;
  /** 최근 넓힌 날들 (확장 요인) */
  expanded: number[];
  /** 무너진 날 */
  fellAt?: number;
}

export interface Relation {
  a: string;
  b: string;
  score: number;
  state: DipState;
  /** 그 상태가 된 날 · 휴전 끝나는 날 */
  since: number;
  until?: number;
  /** 원한 · 도발 (요인) */
  grudge: number;
  provoked: number;
  /** 선전포고 이유 (전쟁 중) · 선전포고한 쪽 */
  reason?: string;
  by?: string;
}

/** 부대 (지도 위 말) */
export interface Army {
  id: number;
  owner: string;
  /** 병종별 수 · 평균 체력 비율 · 사기 0~1 */
  units: Record<string, number>;
  hp: number;
  morale: number;
  /** 군량 (쌀) · 지고 가는 통나무 (임시 다리 — data/bridgeWar) · 지휘관 이름 (없으면 없음) */
  food: number;
  wood?: number;
  commander?: string;
  /** 있는 곳: 지역 id (머묾) 또는 길 위 (route, from, 진척 0~1) */
  at: string;
  route?: string;
  from?: string;
  to?: string;
  t?: number;
  /** 땅 위 행군 (한반도 한 장): 서 있는 자리 또는 지금 길을 떠난 자리 (지도 좌표) · 국경 경보를 울린 목표 */
  pos?: [number, number];
  warned?: string;
  /** 강을 건너는 중 (강가에 닿으면 정한다) */
  over?: Over;
  /** 건널목을 지키러 나온 AI 부대: 진 칠 자리(지도) · 떠난 자리 · 걸어온 몫 0~1과 드는 날 · 막는 적 부대 · 건널목 이름 */
  post?: { x: number; z: number; from: [number, number]; t: number; days: number; vs: number; name: string };
  /** 목적: 공격할 지역 · 돌아가기 · 지키기 */
  goal: 'attack' | 'return' | 'hold' | 'supply' | 'siege';
  target?: string;
  /** 보급 수레 짐 */
  cargo?: Res;
  /** 탈영 셈 누적 */
  desert?: number;
  /** 마지막에 지나온 길 (길목으로 들어올 때) */
  came?: string;
  /** 포위하다가 실제 지도로 들어갈 때 가져가는 무기 · 메운 해자 */
  engines?: EngineId[];
  fill?: number;
}

/** 활성 지역 지도에 들어와 실제로 싸우는 부대 (적의 침입 · 플레이어의 공성) */
export interface LiveForce {
  owner: string;
  squads: number[];
  /** 병종별 수 (공성 부대를 지도에 다시 세울 때) */
  units?: Record<string, number>;
  /** 들어온 수 · 군량 · 임시 다리에 쓸 통나무 · 지휘관 · 들어온 길 */
  men: number;
  food: number;
  wood?: number;
  commander?: string;
  came?: string;
  /** 시작한 날 · 그때 지키던 병사 · 돌아간 수 */
  since: number;
  defStart?: number;
  back?: number;
  /** 포위하던 부대가 들어올 때: 이미 만든 무기 · 메운 해자 */
  engines?: EngineId[];
  fill?: number;
}

export interface Letter {
  id: number;
  from: string;
  kind: 'peace' | 'war' | 'info';
  day: number;
  text: string;
  /** 답이 필요한가 */
  ask?: boolean;
}

export interface BattleReport {
  id: number;
  day: number;
  where: string;
  a: string;
  b: string;
  aLoss: number;
  bLoss: number;
  aStart: number;
  bStart: number;
  winner: string;
  text: string;
}

export interface CampaignState {
  v: number;
  seed: number;
  settings: CampaignSettings;
  player: string;
  /** 지금 활성 지역 */
  active: string;
  factions: Record<string, FactionSim>;
  regions: Record<string, RegionSim>;
  relations: Relation[];
  armies: Army[];
  nextArmyId: number;
  letters: Letter[];
  nextLetterId: number;
  reports: BattleReport[];
  log: { day: number; text: string; region?: string }[];
  /** 지난 셈한 때 (게임 날) */
  last: number;
  over?: 'win' | 'lose';
  startDay: number;
  /** 활성 지역에서 싸우는 적 부대 (플레이어 땅에 침입) */
  live?: LiveForce[];
  /** 공성 중 (활성 지역이 적 땅 · 플레이어 부대가 들어와 있다) — 지면 돌아갈 지역 */
  siege?: { force: LiveForce; home: string; defenders?: number[]; dStart?: number };
  /** 팔도의 다리와 나루 · 다음 번호 */
  cross?: CrossSim[];
  nextCrossId?: number;
}
