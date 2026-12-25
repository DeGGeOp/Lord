import type { ResourceId } from './resources';
import type { FortId } from './walls';

/**
 * 공성 무기 (systems/SiegeSystem · render/SiegeRenderer). 고증: docs/reference/fortress.md §3.
 * 조선 기록에 크기·사람 수·재료가 없어 아래 수치는 모두 추정 — 성벽 높이와 사람 키에서 거꾸로 셈했다.
 * 새 무기 = 여기 한 덩이 + render/SiegeRenderer의 모양.
 */
export type EngineId = 'bije' | 'unje' | 'nucha' | 'dangcha' | 'bunoncha' | 'tuseokgi' | 'hwapo';

export interface EngineStage { id: string; name: string; share: number }
export interface EngineDef {
  id: EngineId;
  name: string;
  desc: string;
  /** 연구 (data/research) — 없으면 처음부터 */
  tech?: string;
  /** 아직 게임에 없음 */
  soon?: boolean;
  /** 움직이는 사람 수 */
  crew: number;
  /** 바퀴 수 (0 = 들고 간다) · 걷는 속도 배율 · 넘을 수 있는 경사 */
  wheels: number;
  speed: number;
  maxSlope: number;
  hp: number;
  /** 불 저항 0~1 (젖은 가죽·흙) */
  wet: number;
  /** 크기 (m): 너비 · 길이 */
  w: number;
  len: number;
  wood: number;
  /** 노동 (사람 초) */
  labor: number;
  stages: EngineStage[];
  /** 쓰임: 넘기(ladder) · 성문 치기(ram) · 해자 메우기(fill) · 던지기(throw) */
  use: 'ladder' | 'ram' | 'fill' | 'throw';
  /** 넘기: 한 사람 오르는 간격 (초) · 오르는 빠르기 (m/s) · 밀려 넘어질 확률 (밀기 한 번) · 다시 거는 데 드는 초 · 펴는 초 */
  climb?: { every: number; speed: number; push: number; reset: number; raise: number };
  /** 치기: 주기 (초) · 한 번 피해 */
  hit?: { every: number; dmg: number };
  /** 던지기: 주기 · 피해 · 최소·최대 거리 · 흩어짐 · 사람 피해 (반경) */
  shot?: { every: number; dmg: number; min: number; max: number; spread: number; men: number; menR: number };
  /** 안에 탄 사람을 지키는 정도 (화살·돌이 막힐 확률) */
  cover: number;
}

export const ENGINES: Record<EngineId, EngineDef> = {
  /** 비제: 병사 몇이 들고 가서 거는 사다리 — 성벽 높이의 1.25배 이상 */
  bije: {
    id: 'bije', name: '비제', desc: '손으로 들고 가 거는 사다리. 싸고 빠르지만 밀려 넘어지기 쉽다', crew: 4, wheels: 0, speed: 0.95, maxSlope: 0.8, hp: 90, wet: 0, w: 0.55, len: 6,
    wood: 4, labor: 110, use: 'ladder', climb: { every: 2.4, speed: 0.95, push: 0.2, reset: 9, raise: 2.2 }, cover: 0,
    stages: [{ id: 'pole', name: '긴 장대 다듬기', share: 0.5 }, { id: 'rung', name: '가로대 끼우기', share: 0.5 }],
  },
  /** 운제: 바퀴 여섯 · 앞 기둥 둘 · 접고 펴는 2단 사다리 · 아래 칸막이 안에서 민다 */
  unje: {
    id: 'unje', name: '운제', desc: '바퀴 여섯 달린 2단 사다리 수레. 잘 넘어지지 않는다', tech: 'siege_tools', crew: 8, wheels: 6, speed: 0.5, maxSlope: 0.32, hp: 620, wet: 0.3, w: 2.4, len: 5.2,
    wood: 30, labor: 900, use: 'ladder', climb: { every: 1.7, speed: 1.05, push: 0.025, reset: 20, raise: 5 }, cover: 0.7,
    stages: [{ id: 'base', name: '바퀴와 바닥 틀', share: 0.25 }, { id: 'post', name: '앞 기둥', share: 0.15 }, { id: 'lad1', name: '1단 사다리', share: 0.2 }, { id: 'lad2', name: '2단 사다리', share: 0.2 }, { id: 'board', name: '칸막이와 방패판', share: 0.2 }],
  },
  /** 누차 계열 공성탑: 성벽보다 높은 탑 수레 — 꼭대기 다리판을 여장 위로 내린다 */
  nucha: {
    id: 'nucha', name: '공성탑', desc: '성벽보다 높은 탑 수레. 앞판 뒤에 숨어 다가가 다리판으로 건넌다 (누차 계열)', tech: 'siege_tools', crew: 12, wheels: 4, speed: 0.35, maxSlope: 0.22, hp: 1100, wet: 0.4, w: 3, len: 4,
    wood: 60, labor: 1900, use: 'ladder', climb: { every: 1.15, speed: 1.3, push: 0, reset: 0, raise: 4 }, cover: 0.85,
    stages: [{ id: 'base', name: '바퀴와 바닥 틀', share: 0.2 }, { id: 'post', name: '네 기둥 세우기', share: 0.25 }, { id: 'floor', name: '층 마루와 안 사다리', share: 0.2 }, { id: 'board', name: '앞판과 옆판', share: 0.2 }, { id: 'bridge', name: '다리판', share: 0.15 }],
  },
  /** 당차: 지붕 덮은 수레 안에 매단 통나무로 성문을 친다 */
  dangcha: {
    id: 'dangcha', name: '당차', desc: '지붕 아래 매단 통나무로 성문을 치는 공성차', tech: 'siege_tools', crew: 8, wheels: 4, speed: 0.45, maxSlope: 0.28, hp: 760, wet: 0.45, w: 2.2, len: 5,
    wood: 26, labor: 800, use: 'ram', hit: { every: 3.4, dmg: 150 }, cover: 0.8,
    stages: [{ id: 'base', name: '바퀴와 바닥 틀', share: 0.25 }, { id: 'frame', name: '틀과 도리', share: 0.25 }, { id: 'ram', name: '통나무 매달기', share: 0.25 }, { id: 'roof', name: '지붕 덮기 (젖은 가죽)', share: 0.25 }],
  },
  /** 분온차: 지붕 덮은 이동식 엄폐 수레 — 해자 메우기 */
  bunoncha: {
    id: 'bunoncha', name: '분온차', desc: '지붕 덮은 엄폐 수레. 안에 숨어 해자를 메운다', tech: 'siege_tools', crew: 6, wheels: 4, speed: 0.5, maxSlope: 0.3, hp: 640, wet: 0.5, w: 2.4, len: 3.6,
    wood: 20, labor: 600, use: 'fill', cover: 0.85,
    stages: [{ id: 'base', name: '바퀴와 바닥 틀', share: 0.35 }, { id: 'frame', name: '틀 세우기', share: 0.3 }, { id: 'roof', name: '지붕 덮기', share: 0.35 }],
  },
  /** 투석기: 여러 사람이 줄을 당겨 돌을 던진다 (견인식 — 추정) */
  tuseokgi: {
    id: 'tuseokgi', name: '투석기', desc: '사람들이 줄을 당겨 돌을 던진다. 목책은 금세, 석축은 아주 오래 걸려 무너진다', tech: 'catapult', crew: 9, wheels: 4, speed: 0.4, maxSlope: 0.25, hp: 380, wet: 0.1, w: 2.6, len: 4.2,
    wood: 26, labor: 850, use: 'throw', shot: { every: 13, dmg: 220, min: 26, max: 72, spread: 1.6, men: 34, menR: 1.6 }, cover: 0,
    stages: [{ id: 'base', name: '바퀴와 바닥 틀', share: 0.3 }, { id: 'post', name: '받침 기둥', share: 0.25 }, { id: 'arm', name: '던지는 장대', share: 0.25 }, { id: 'rope', name: '당김줄과 돌 주머니', share: 0.2 }],
  },
  /** 화포: 이번에는 자리만 (발전표 '화포') */
  hwapo: {
    id: 'hwapo', name: '화포', desc: '화약으로 쏘는 큰 총통', tech: 'cannon', soon: true, crew: 4, wheels: 2, speed: 0.4, maxSlope: 0.2, hp: 300, wet: 0.5, w: 1.2, len: 2.4,
    wood: 20, labor: 1200, use: 'throw', shot: { every: 20, dmg: 500, min: 20, max: 160, spread: 1, men: 60, menR: 2 }, cover: 0,
    stages: [{ id: 'base', name: '수레', share: 0.5 }, { id: 'gun', name: '포신 얹기', share: 0.5 }],
  },
};
export const ENGINE_ORDER: EngineId[] = ['bije', 'unje', 'nucha', 'dangcha', 'bunoncha', 'tuseokgi', 'hwapo'];
export const engineDef = (id: EngineId) => ENGINES[id];

export const SIEGE = {
  /** 진 자리: 성벽에서 이만큼 떨어진 곳 (활 사거리 밖) */
  campDist: 48,
  /** 제작: 한 사람 초당 노동 · 한 무기에 붙는 최대 인원 · 한 번에 만드는 수 */
  workRate: 1,
  buildMen: 8,
  buildAtOnce: 2,
  /** 나무 베기: 이 반경 안 서 있는 나무 · 한 그루 노동 · 얻는 목재 */
  chop: { r: 70, labor: 50, wood: 8 },
  /** 출정 때 싣는 목재 (한 사람) */
  woodPerMan: 1.5,
  /** 해자 메우기: 한 짐(사람 왕복) 초 · 한 짐이 채우는 몫 (한 구간) · 분온차가 있으면 배율 · 막힘이 풀리는 정도 */
  fill: { load: 7, perLoad: 0.045, cover: 1.8, done: 0.95 },
  /** 병사가 맨 무기로 성문·목책 치기: 피해 = 공격 × mul · 불화살: 사거리 · 주기 · 불붙을 확률 (× 성벽 fire.catch) */
  hand: { mul: 0.75, interval: 1.7, reach: 2.2, gateMul: 0.45 },
  fire: { range: 20, interval: 5, chance: 0.16, gateChance: 0.07, burnSec: 45, spread: 0.02, engine: 0.2, roofPerSec: 0.012 },
  /** 투석 돌이 나는 시간 = base + 거리 / speed */
  boulder: { base: 0.5, speed: 20 },
  /** 당차·성문: 옹성 안에 든 적 피해는 data/walls FORT_PARTS.ongseong.insideMul */
  /** 수비병이 나와 태우기: 한 사람 한 번 피해 · 주기 */
  burn: { dmg: 16, interval: 1.6, fire: 0.08 },
  /** 성벽 위로 올라간 병사: 이만큼 모이면 성문을 열러 내려간다 · 안에서 문 여는 초 */
  topGather: 5,
  openGate: 6,
  /** AI: 싸울 사람당 공성 무기 수 · 최대 수 · 준비 한도 (초) · 처음 인원의 이 몫 아래로 줄면 물러남 */
  ai: { perMan: 1 / 9, maxEngines: 5, prepMax: 900, think: 1.5, giveUp: 0.35 },
  /** 도적·왜구: 낮은 성벽(이 높이까지)만 비제로 넘는다 */
  raiderMaxH: 2.8,
  /** 성벽 종류마다 AI가 고르는 무기 (앞에서부터) */
  plan: {
    mokchaek: { engines: ['bije', 'bije', 'dangcha'], fire: true },
    mokchaekEarth: { engines: ['bije', 'bije', 'dangcha', 'tuseokgi'], fire: true },
    toseong: { engines: ['bije', 'unje', 'dangcha', 'tuseokgi'], fire: false },
    seokseong: { engines: ['unje', 'dangcha', 'nucha', 'tuseokgi', 'unje'], fire: false },
  } as Record<FortId, { engines: EngineId[]; fire: boolean }>,
};

/** 비제 길이 = 성벽 높이 × 이 값 이상 (기대는 각도 약 75도) */
export const LADDER_K = 1.25;
export const ENGINE_COST = (id: EngineId): Partial<Record<ResourceId, number>> => ({ wood: ENGINES[id].wood });
