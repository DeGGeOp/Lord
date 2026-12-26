import type { ResourceId } from './resources';

/**
 * 전투 규칙 (systems/CombatSystem). 이전 프로젝트(DeGGeOp)의 근접·사기·패주 규칙을 우리 능력치 크기(공격 6·방어 4·체력 100·사기 60)에 맞춰 다시 정한 값.
 * 이전 프로젝트와 다른 점은 docs/GAME_DESIGN.md 결정 로그에 적었다.
 *
 * 수정자: unit.<능력치> · unit.<병종>.<능력치> (병종 능력치) · building.hp (건물 내구도) · building.hp.defense (방어 건물 내구도 — 관북 ×1.3)
 *         combat.injured (쓰러진 사람이 부상으로 살 확률 배율) · squad.leaderMorale (분대장)
 */
export const COMBAT = {
  /** 판정 간격 (초) */
  tick: 0.1,
  /** 세력 사이: 다르면 적 (같은 세력 id끼리만 편) */
  /** 부대 중심끼리 이 거리 안이면 교전 (명령이 없어도) */
  engageRadius: 14,
  /** '진형 유지'면: 자기 자리에서 이 거리 안의 적만 친다, 자리에서 이만큼까지만 나간다 */
  holdRadius: 3.2,
  holdLeash: 3.5,
  /** 병사가 목표를 찾는 반경 · 적 한 명에게 붙는 최대 인원 · 이미 붙은 사람 1명당 거리 벌점 (m) */
  searchRadius: 12,
  maxAttackers: 3,
  crowdPenalty: 1.1,
  /** 닿는 거리 여유 (무기 길이 + 이것) · 맞붙어 서는 거리 (무기 길이 × 이것) */
  reachSlack: 0.35,
  standAt: 0.85,
  /** 찌르기: 주기 (초) ± 흔들림 · 찌르기 시작에서 판정까지 · 판정 뒤 거두기 (초) */
  strike: { interval: 1.5, jitter: 0.5, windup: 0.38, recover: 0.35, speedJitter: 0.08 },
  /** 적이 이 거리(m) 안이면 무기를 겨누고 다가간다 (render 'engage') */
  engageDist: 9,
  /** 명중: 기본 + (공격 − 방어) × perPoint, [min, max] (이전: 기본 0.45, 1점 = 1% → 우리 능력치는 작아 1점 = 4%) */
  hit: { base: 0.45, perPoint: 0.04, min: 0.08, max: 0.92 },
  /** 피해 = 공격 × mul − 방어 × defMul (최소 min) × 측면 × 첫 충돌 × 고지 × (1 ± spread) */
  damage: { mul: 3, defMul: 1, min: 2, spread: 0.15 },
  /** 정면·측면·후방: 맞는 사람이 보는 방향과 공격자 방향의 각 (도) · 명중 더하기 · 피해 배율 · 맞을 때마다 부대 사기 하락 (상한 대비) */
  flank: {
    frontAngle: 60, rearAngle: 120,
    hitBonus: { flank: 0.1, rear: 0.18 },
    damageMul: { flank: 1.15, rear: 1.3 },
    morale: { flank: 0.02, rear: 0.04 },
  },
  /** 무기 길이: 긴 쪽이 처음 이 초 동안 먼저 찌르고 피해 × mul (당파 2.6m) */
  firstClash: { time: 4, mul: 1.3, minDiff: 0.4 },
  /** 고지: 상대보다 이만큼(m) 높으면 공격·방어 × (1 + bonus) */
  high: { diff: 0.8, bonus: 0.1 },
  /** 막기·밀리기 동작 길이 (초) · 맞으면 밀려나는 거리 (m) */
  react: { block: 0.5, recoil: 0.45, push: 0.35 },
  /**
   * 사기 (병종 사기 상한이 기준 — 포졸 60). 값은 '상한 대비 비율' × 상한으로 쓴다.
   * hurt: 부대원이 맞은 피해 (체력 상한 1만큼마다) · fall: 동료가 쓰러질 때 (부대 기준 인원 ref ÷ 지금 인원 배) · leader: 분대장이 쓰러질 때
   * outnumbered: 근처 적/아군 비가 at 이상이면 초당 (비 − at) × drain · recover: 싸움이 없고 적이 calmRadius 밖이면 초당
   * waverAt 아래로 내려가면 공격·방어 × waverEff · routAt 아래면 패주
   */
  morale: {
    fall: 0.06, ref: 10, leader: 0.15,
    /** 맞은 피해: 체력 상한만큼 맞을 때마다 부대 사기 − hurt */
    hurt: 0.08,
    localRadius: 16, outnumberedAt: 1.4, outnumberedDrain: 0.015,
    calmRadius: 22, recover: 0.03,
    waverAt: 0.3, waverEff: 0.88,
    routAt: 0.12,
    /** 근처(nearRadius) 아군 부대 패주 시 · 적 부대 패주 시 */
    nearRadius: 45, allyRout: 0.15, enemyRout: 0.08,
  },
  /** 패주: 도망 → 최소 minTime 뒤, 적이 safeRadius 안에 safeTime 동안 없으면 다시 모임 (사기 rally) · 다시 모이기는 maxRallies번 */
  rout: { speed: 1.35, minTime: 7, safeRadius: 26, safeTime: 4, rally: 0.5, maxRallies: 1, defenseMul: 0.35 },
  /**
   * 쓰러짐: 부상(살아서 집으로 — recoverDays 날 쉬면 회복) 확률 injured (× 수정자 combat.injured), 나머지는 전사.
   * fallTime 동안 넘어지고, 부상자는 lieTime 뒤 일어나 집으로, 전사자는 corpseTime 뒤 sinkTime 동안 땅으로 가라앉아 사라진다.
   */
  fall: { injured: 0.45, recoverDays: 3, fallTime: 0.7, lieTime: 8, corpseTime: 20, sinkTime: 4 },
  /**
   * 건물: 내구도 = base + 바닥 넓이(㎡) × perM2 (× 수정자 building.hp, 방어 건물은 building.hp.defense).
   * 병사 한 번 찌르기 = 공격 × hitMul. 내구도가 떨어지면 기능 = minEff + (1 − minEff) × 비율.
   * 겉모습: 비율이 crack 아래면 벽 구멍·떨어진 기와, ruin 아래면 더 많이. 0이면 무너짐.
   */
  building: {
    base: 150, perM2: 5, hitMul: 0.6, minEff: 0.4, crack: 0.7, ruin: 0.35,
    /** 방어 건물 (수정자 building.hp.defense를 받는다) */
    defensive: ['gwana', 'yeonmujang', 'jihwicheong', 'mugigo', 'daegiso'] as string[],
  },
  /**
   * 수리: 적이 dangerRadius 안에 없는 채로 waitSec 지나면 수리 현장이 열린다 (건설 일꾼이 자재를 나름).
   * 자재 = 처음 지을 때 자재 × 잃은 비율 × materialFrac, 일 = 처음 일 × 잃은 비율 × workFrac.
   */
  repair: { dangerRadius: 30, waitSec: 6, materialFrac: 0.35, workFrac: 0.4, minLoss: 0.05 },
  /** 세력 표식 색 (부대 깃발 테·포졸 문양·허리띠) — 4단계에서 세력 데이터로 옮긴다 */
  colors: { player: 0xb8322a, enemy: 0x2f4f7a, bandit: 0x4a3a2a } as Record<string, number>,
  /**
   * 경보 (systems/AlarmSystem): 적 병사가 마을 건물(다 지은 것) radius m 안에 들어오면 울린다.
   * 울리면 백성은 일을 놓고 집(살림집)으로, 집이 없거나 가득 차면 피신처(shelters — 관아)로 뛰어 들어간다. 집 안 사람은 안전하다.
   * 적이 clearSec 초 동안 안 보이면 풀리고 일터로 돌아간다. hallCapacity = 피신처 한 채에 들어가는 사람 (방 수와 따로).
   */
  alarm: { radius: 45, check: 0.5, clearSec: 15, shelters: ['gwana'] as string[], hallCapacity: 40 },
  /** 백성(병사가 아닌 사람): 피신 못 하고 밖에 있으면 적이 친다 — 체력 · 방어 · 병사에게서 이 거리(m) 안이면 노린다 */
  civilian: { hp: 40, defense: 1, radius: 7 },
  /**
   * 약탈하러 오는 무리(나라가 아닌 도적·왜구): 빼앗는 것이 목적이라 백성은 겁만 준다 (피해 × civilian, 쓰러져도 어른만 kill 확률로 죽고 나머지는 다쳐 쉰다).
   * spare 건물은 부수지 않고, 창고에서 더 털 것이 없으면 물러난다 — 관아가 무너지면 쌓아 둔 것이 모두 사라져 판이 끝나므로.
   * 목표를 치기 시작해 maxSec(게임 초)이 지나면 무엇을 하고 있든 물러난다.
   */
  raiders: { factions: ['bandit', 'waegu'] as string[], civilian: 0.3, kill: 0.15, maxSec: 240, spare: ['gwana', 'storehouse', 'granary'] as string[] },
  /**
   * 약탈: 적 병사가 창고(쌓인 자원이 있는 건물)를 치면 찌르기 한 번에 perHit만큼 지고, 한 사람 carry까지.
   * 먼저 가져가는 차례 order. 모두 가득 지거나 창고가 비면 돌아갈 곳(base)으로 물러난다. 지고 가던 사람이 쓰러지면 짐은 그 자리 창고로 되돌린다.
   * 장부에 '약탈'로 적고, noticeSec 초마다 모아서 알린다.
   */
  plunder: { perHit: 3, carry: 12, order: ['coin', 'rice', 'meat', 'fish', 'egg', 'veg', 'ore_gold', 'ore_iron', 'ore_copper', 'tile', 'hide', 'wood', 'stone', 'straw', 'clay'] as ResourceId[], noticeSec: 6,
    // 숨겨 둔 몫: 마을에 이만큼은 남긴다 (털린 뒤에도 벌목장·집 한 채를 짓고 며칠을 먹을 수 있게)
    leave: { rice: 30, meat: 10, fish: 10, veg: 10, wood: 30, stone: 15, clay: 12, straw: 20, tile: 8 } as Partial<Record<ResourceId, number>> },
};

/** 두 세력이 적인가 (지금은 다르면 적) */
/** 사람마다 찌르기 빠르기 (windup·recover에 곱한다 — render/people/dutyPoses도 같은 값) */
export const strikeSpeed = (seed: number) => 1 + ((((Math.sin(seed * 12.9898 + 71 * 78.233) * 43758.5453) % 1) + 1) % 1 - 0.5) * 2 * COMBAT.strike.speedJitter;

export const hostile = (a: string | undefined, b: string | undefined) => (a ?? 'player') !== (b ?? 'player');
