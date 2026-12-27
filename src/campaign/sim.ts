import { traitsOf } from '../data/regionTraits';
import { AI_SLOPE, EARTH_RULES } from '../data/earthworks';
import type { AbsBuilding, CampaignState, FactionSim, RegionSim, Res } from './types';
import type { ResourceId } from '../data/resources';
import type { FactionDef } from '../data/factions/types';
import type { BuildingDef } from '../data/buildings/types';
import { ABSTRACT } from '../data/ai/abstract';
import { STRATEGIES, STRATEGY_JITTER } from '../data/ai/strategies';
import { AI_LEVELS, type CampaignSettings } from '../data/ai/difficulty';
import { CAMPAIGN, FACTION_COLORS, ARMY, BATTLE, OCCUPY } from '../data/campaign';
import { START_CONDITIONS } from '../data/startConditions';
import { REGIONS, region as regionDef } from '../data/regions';
import { LANDS } from '../data/land';
import { MILITARY } from '../data/military';
import TECH from '../data/research/tech';
import CIVIC from '../data/research/civic';
import haeseo from '../data/factions/haeseo';
import honam from '../data/factions/honam';
import { PLACEHOLDER_FACTIONS } from '../data/factions/placeholders';
import { Registry } from '../core/Registry';
import { SIEGE_WAR } from '../data/siegeWar';
import { wallDay, wallMats } from './walls';
import { mulberry32 } from '../core/rng';
import { coarseTerrain, hallSite, openLand } from './geo';

/** 세력 정의 (수정자) — 플레이어와 AI 모두 같은 표 */
const FACTION_DEFS: FactionDef[] = [haeseo, honam, ...PLACEHOLDER_FACTIONS];
const RESEARCH = [...TECH, ...CIVIC];

/** 세력 수정자 적용 (data/factions + 캠페인 덤 수정자) */
export function applyMod(c: CampaignState | null, faction: string | null, key: string, base: number): number {
  let v = base;
  const def = faction ? FACTION_DEFS.find((f) => f.id === faction) : undefined;
  for (const m of def?.modifiers ?? []) if (m.key === key) v = m.op === 'mul' ? v * m.value : v + m.value;
  if (key === 'ai.growth' && c && faction && !c.factions[faction]?.player) v *= AI_LEVELS.difficulty[c.settings.difficulty].growth;
  return v;
}

// ── 건물 값 ──
const defCache = new Map<string, BuildingDef | undefined>();
/** 건물 정의 (없는 id — 'field:*' 등 — 는 undefined). 자주 부르므로 기억해 둔다 */
const defOf = (id: string): BuildingDef | undefined => {
  if (defCache.has(id)) return defCache.get(id);
  const d = Registry.buildings().find((b) => b.id === id);
  if (Registry.buildings().length) defCache.set(id, d);
  return d;
};
/** 짓는 데 드는 자재 (단계 자재 합) */
export function costOf(defId: string): Res {
  const d = defOf(defId);
  const out: Res = {};
  if (!d) return out;
  for (const s of d.stages) for (const [k, v] of Object.entries(s.materials)) out[k as ResourceId] = (out[k as ResourceId] ?? 0) + (v ?? 0);
  return out;
}
/** 짓는 날 (단계 노동 합 ÷ 하루 노동) */
export function buildDays(defId: string): number {
  if (defId.startsWith('field:')) return 1;
  const d = defOf(defId);
  return d ? Math.max(0.5, d.stages.reduce((a, s) => a + s.work, 0) / ABSTRACT.buildWork) : 2;
}
export function housingOf(defId: string): number {
  const r = defOf(defId)?.role;
  return r?.type === 'housing' ? r.capacity : r?.type === 'hq' ? ABSTRACT.hqHousing : 0;
}
/** 건물 반지름 (배치 간격 m) — 평면 칸 × 2.6 m */
export function radiusOf(b: { defId: string; area?: number }): number {
  if (b.defId.startsWith('field:')) return Math.sqrt(b.area ?? 150) / 2 + 1;
  const d = defOf(b.defId);
  return d ? Math.hypot(d.footprint[0], d.footprint[1]) * 1.3 + ABSTRACT.spacing / 2 : 6;
}
export const housing = (rs: RegionSim) => rs.buildings.reduce((a, b) => a + (b.done ? housingOf(b.defId) : 0), 0);
const canPay = (res: Res, cost: Res) => Object.entries(cost).every(([k, v]) => (res[k as ResourceId] ?? 0) >= (v ?? 0));
const pay = (res: Res, cost: Res) => { for (const [k, v] of Object.entries(cost)) res[k as ResourceId] = (res[k as ResourceId] ?? 0) - (v ?? 0); };
export const add = (res: Res, k: ResourceId, v: number) => { res[k] = (res[k] ?? 0) + v; };
export const foodOf = (res: Res) => ABSTRACT.foods.reduce((a, f) => a + (res[f] ?? 0), 0);
/** 하루 먹는 양 (백성 + 병사 유지) */
export const foodNeed = (rs: RegionSim) => rs.pop * ABSTRACT.eat + rs.garrison * ABSTRACT.soldierRice;
/** 먹을거리 일자리가 다 찼을 때 한 해 평균 하루 소출 (논밭은 철 배율 평균) */
export function foodCapacity(rs: RegionSim): number {
  const sy = ABSTRACT.seasonYield.reduce((a, b) => a + b, 0) / ABSTRACT.seasonYield.length;
  let v = 0;
  for (const b of rs.buildings) {
    if (!b.done) continue;
    if (b.defId.startsWith('field:')) {
      const F = ABSTRACT.fields[b.defId.slice(6) as AbsField];
      v += ((b.area ?? 0) / F.perWorker) * (ABSTRACT.workSec / F.workPerM2) * F.perM2 * sy;
    } else {
      const J = ABSTRACT.jobs[b.defId];
      if (J) for (const f of ABSTRACT.foods) v += J.workers * (J.out[f] ?? 0) * (traitsOf(rs.id).jobs[b.defId] ?? 1);
    }
  }
  return v;
}
export const sumRes = (res: Res) => Object.values(res).reduce((a: number, v) => a + (v ?? 0), 0);

// ── 캠페인 만들기 ──
export const hash = (a: number, b: number) => (Math.imul(a ^ 0x9e3779b9, 2654435761) + b * 40503) >>> 0;

function jitter(w: Record<string, number>, rnd: () => number): Record<string, number> {
  const o: Record<string, number> = {};
  for (const [k, v] of Object.entries(w)) o[k] = v * (1 + (rnd() * 2 - 1) * STRATEGY_JITTER);
  return o;
}

export function newFaction(id: string, player: boolean, seed: number): FactionSim {
  const st = STRATEGIES[id] ?? STRATEGIES.gyeonggi;
  const rnd = mulberry32(hash(seed, id.length * 977 + id.charCodeAt(0)));
  return {
    id, name: regionDef(id).name, color: FACTION_COLORS[id] ?? '#777', player, alive: true,
    strategy: id, build: jitter(st.build, rnd), labor: jitter(st.labor, rnd),
    tech: [], techPts: 0, goal: '자라기', weary: 0, expanded: [],
  };
}

/** 시작 마을 (플레이어와 같은 시작 조건): 관아 + 움막 다섯 + 가구 다섯 + 시작 자원 + 지역 덤 */
export function startRegion(id: string, owner: string | null, seed: number): RegionSim {
  const C = START_CONDITIONS;
  const hall = hallSite(id);
  const bonus = regionDef(id).startBonus;
  const res: Res = { ...C.stock };
  for (const [k, v] of Object.entries(bonus)) add(res, k as ResourceId, v ?? 0);
  const buildings: AbsBuilding[] = [{ defId: 'gwana', x: hall[0], z: hall[1], rot: 0, done: true }];
  C.hut.slots.slice(0, C.households).forEach(([a, s], i) => buildings.push({ defId: C.hut.building, x: hall[0] - a, z: hall[1] + 12 + s + i * 0.01, rot: 0, done: true }));
  const pop = C.households * (2 + C.kids);
  return {
    id, owner, seed, hall, pop, buildings, res, garrison: owner ? 0 : BATTLE.neutralGarrison, hallHp: 1, unrest: 0, made: {}, ate: 0,
  };
}

export function createCampaign(seed: number, playerRegion: string, playerSeed: number, settings: CampaignSettings, day: number): CampaignState {
  const others = REGIONS.map((r) => r.id).filter((r) => r !== playerRegion);
  // AI 세력 고르기: 시드로 섞어 앞에서 aiCount개 (나머지는 주인 없는 고을)
  const rnd = mulberry32(hash(seed, 7));
  const shuffled = [...others].sort(() => rnd() - 0.5);
  const ai = new Set(shuffled.slice(0, Math.max(AI_LEVELS.aiCount.min, Math.min(AI_LEVELS.aiCount.max, settings.aiCount))));
  const c: CampaignState = {
    v: 1, seed, settings: { ...settings }, player: playerRegion, active: playerRegion,
    factions: {}, regions: {}, relations: [], armies: [], nextArmyId: 1, letters: [], nextLetterId: 1, reports: [], log: [], last: day, startDay: day,
  };
  c.factions[playerRegion] = newFaction(playerRegion, true, seed);
  for (const id of ai) c.factions[id] = newFaction(id, false, seed);
  REGIONS.forEach((r, i) => {
    const owner = r.id === playerRegion ? playerRegion : ai.has(r.id) ? r.id : null;
    c.regions[r.id] = startRegion(r.id, owner, r.id === playerRegion ? playerSeed : hash(seed, i + 101) % 999999937 + 1);
  });
  return c;
}

// ── 간추린 셈 (한 지역 · days 동안) ──
function jobKey(b: AbsBuilding) { return b.defId; }

/** 모자라서 주워야 하는 자재 */
const foragable = (rs: RegionSim) => (Object.keys(ABSTRACT.forage) as ResourceId[]).filter((r) => (rs.res[r] ?? 0) < (ABSTRACT.forageBelow[r] ?? 0));

/** 일꾼 나누기 → 일마다 일꾼 수 */
export function allocate(rs: RegionSim, labor: Record<string, number> | null): Map<string, { slots: number; got: number }> {
  const jobs = new Map<string, { slots: number; got: number }>();
  for (const b of rs.buildings) {
    if (!b.done) continue;
    const k = jobKey(b);
    let slots = 0;
    if (b.defId.startsWith('field:')) slots = (b.area ?? 0) / ABSTRACT.fields[b.defId.slice(6) as AbsField].perWorker;
    else if (ABSTRACT.jobs[k]) slots = ABSTRACT.jobs[k].workers;
    if (slots <= 0) continue;
    const j = jobs.get(k) ?? { slots: 0, got: 0 };
    j.slots += slots;
    jobs.set(k, j);
  }
  let free = Math.max(0, rs.pop * ABSTRACT.adultFrac - rs.garrison);
  const picking = foragable(rs).length ? free * ABSTRACT.forageShare : 0;
  free -= picking;
  const hungry = foodOf(rs.res) < foodNeed(rs) * ABSTRACT.priorityDays;
  if (hungry) for (const k of ABSTRACT.foodJobs) {
    const j = jobs.get(k);
    if (!j) continue;
    const g = Math.min(free, j.slots - j.got);
    j.got += g; free -= g;
  }
  // 남은 일꾼: 무게 × 빈자리 비율로 (여러 번 나눠 넘치는 몫을 돌린다). 넘치게 쌓인 것을 내는 일은 무게를 줄인다
  const outOf = (k: string): ResourceId[] => k.startsWith('field:') ? [ABSTRACT.fields[k.slice(6) as AbsField].out] : Object.keys(ABSTRACT.jobs[k]?.out ?? {}) as ResourceId[];
  // 넘침: 자재는 saturate, 먹을거리는 먹을 것 전체가 foodEnoughDays일치 넘을 때 (쌀 400에서 멈추면 비축이 안 된다)
  const foodFull = foodOf(rs.res) > foodNeed(rs) * ABSTRACT.foodEnoughDays;
  // 성벽 공사에 드는 자재는 그만큼 더 쌓는다 (토성 270m면 흙 1900)
  const wallNeed = wallMats(rs);
  const sat = (k: string) => outOf(k).every((r) => (ABSTRACT.foods.includes(r) ? foodFull : (rs.res[r] ?? 0) > ABSTRACT.saturate + (wallNeed[r] ?? 0)));
  const capOf = (k: string, j: { slots: number }) => (sat(k) ? j.slots * ABSTRACT.saturateW : j.slots);
  for (let pass = 0; pass < 3 && free > 1e-6; pass++) {
    let wsum = 0;
    for (const [k, j] of jobs) if (j.got < capOf(k, j)) wsum += (labor?.[k] ?? 1) * (capOf(k, j) - j.got);
    if (wsum <= 0) break;
    let used = 0;
    for (const [k, j] of jobs) {
      const cap = capOf(k, j);
      if (j.got >= cap) continue;
      const g = Math.min(cap - j.got, free * ((labor?.[k] ?? 1) * (cap - j.got)) / wsum);
      j.got += g; used += g;
    }
    free -= used;
  }
  // 일자리 없는 어른: 손 채집
  free += picking;
  if (free > 1e-6) jobs.set('forage', { slots: free, got: free });
  return jobs;
}

export function seasonOf(day: number) { return Math.floor(day / CAMPAIGN.season) % 4; }

/** 생산 배율: 성장 수정자 · 배운 것 · 민심 */
export function prodMul(c: CampaignState | null, rs: RegionSim): number {
  const f = rs.owner && c ? c.factions[rs.owner] : undefined;
  const tech = 1 + (f?.tech.length ?? 0) * ABSTRACT.techProd;
  return applyMod(c, rs.owner, 'ai.growth', 1) * tech * (1 - rs.unrest * OCCUPY.unrestProd);
}

export function stepRegion(c: CampaignState | null, rs: RegionSim, days: number, day: number, opts: { grow: boolean } = { grow: true }) {
  const labor = rs.owner && c ? c.factions[rs.owner]?.labor ?? null : null;
  // 포위당하면 성 밖의 일(논밭·벌목·채석·고기잡이)이 모두 멈춘다
  const S = rs.siege;
  const jobs = S ? new Map<string, { slots: number; got: number }>() : allocate(rs, labor);
  const mul = prodMul(c, rs);
  const season = seasonOf(day);
  for (const [k, j] of jobs) {
    if (j.got <= 0) continue;
    if (k.startsWith('field:')) {
      const F = ABSTRACT.fields[k.slice(6) as AbsField];
      const v = j.got * (ABSTRACT.workSec / F.workPerM2) * F.perM2 * ABSTRACT.seasonYield[season] * mul * days;
      add(rs.res, F.out, v); add(rs.made, F.out, v);
      add(rs.res, 'straw', v * F.straw); add(rs.made, 'straw', v * F.straw);
    } else if (k === 'forage') {
      // 모자란 것부터, 없으면 덜 쌓인 것을 고루
      const low = foragable(rs), pick = low.length ? low : (Object.keys(ABSTRACT.forage) as ResourceId[]).filter((r) => (rs.res[r] ?? 0) <= ABSTRACT.saturate);
      for (const r of pick) {
        const v = j.got * (ABSTRACT.forage[r] ?? 0) * mul * days / pick.length;
        add(rs.res, r as ResourceId, v); add(rs.made, r as ResourceId, v);
      }
    } else {
      for (const [r, per] of Object.entries(ABSTRACT.jobs[k].out)) {
        const v = j.got * (per ?? 0) * (traitsOf(rs.id).jobs[k] ?? 1) * mul * days;
        add(rs.res, r as ResourceId, v); add(rs.made, r as ResourceId, v);
      }
    }
  }
  // 먹기 (차례대로) · 병사 유지
  let need = rs.pop * ABSTRACT.eat * days + rs.garrison * ABSTRACT.soldierRice * days;
  for (const f of ABSTRACT.foods) {
    const have = rs.res[f] ?? 0;
    const e = Math.min(have, need);
    rs.res[f] = have - e; need -= e; rs.ate += e;
    if (need <= 1e-9) break;
  }
  // 넘치는 자재는 삭거나 버린다
  const cap = ABSTRACT.keepMax.base + rs.pop * ABSTRACT.keepMax.perPop;
  for (const r of Object.keys(rs.res) as ResourceId[]) if (!ABSTRACT.foods.includes(r) && rs.res[r]! > cap) rs.res[r] = cap;
  // 늘고 줄기
  // 굶주림: 모자란 몫만큼 (전부 모자라면 하루 starve) — 병사는 먼저 먹는다고 보고 백성만 준다
  const want = rs.pop * ABSTRACT.eat * days + rs.garrison * ABSTRACT.soldierRice * days;
  if (need > 1e-6) rs.pop = Math.max(1, rs.pop - rs.pop * ABSTRACT.starve * days * Math.min(1, need / Math.max(1e-6, want)));
  else if (opts.grow && !S) {
    // 비축이 foodDays일치면 0, reserveDays일치면 다 — 쌓아 둔 만큼만 는다
    const stockDays = foodOf(rs.res) / Math.max(1e-6, foodNeed(rs));
    const k = Math.min(1, Math.max(0, (stockDays - ABSTRACT.foodDays) / (ABSTRACT.reserveDays - ABSTRACT.foodDays)));
    const room = housing(rs) - rs.pop;
    if (room > 0 && k > 0) rs.pop += Math.min(room, Math.max(ABSTRACT.minGrow, rs.pop * ABSTRACT.growth) * k * days);
  }
  if (S) {
    // 성 안 먹을 것이 떨어지면 민심이 나빠지고 병사가 달아난다 (항복은 campaign/siege)
    if (need > 1e-6) { S.hunger += days; rs.unrest = Math.min(1, rs.unrest + SIEGE_WAR.hungerUnrest * days); rs.garrison *= 1 - SIEGE_WAR.hungerDesert * days; }
    return;
  }
  // 짓는 중인 건물
  const crew = 1 + Math.max(0, rs.pop * ABSTRACT.adultFrac - rs.garrison) / 20;
  for (const b of rs.buildings) if (!b.done) { b.left = (b.left ?? 1) - days * crew; if (b.left <= 0) { b.done = true; b.left = undefined; } }
  // 민심·관아 수리
  if (rs.unrest > 0) rs.unrest = Math.max(0, rs.unrest - OCCUPY.unrestDecay * days);
  if (rs.hallHp < 1) rs.hallHp = Math.min(1, rs.hallHp + OCCUPY.hallRepair * days);
}

// ── AI 관리자 (하루 한 번) ──
/** 목표 관리자: 지금 가장 급한 것 */
export function pickGoal(f: FactionSim, rs: RegionSim, atWar: boolean): string {
  const foodDays = foodOf(rs.res) / Math.max(1, foodNeed(rs));
  if (foodDays < 5 || (foodDays < ABSTRACT.reserveDays && foodCapacity(rs) < foodNeed(rs))) return '먹을거리';
  if (atWar) return '전쟁';
  if (rs.pop >= housing(rs) - 1) return '집';
  if (rs.garrison < garrisonWant(f, rs, false) * 0.6) return '방비';
  return '자라기';
}
export function garrisonWant(f: FactionSim, rs: RegionSim, atWar: boolean) {
  const st = STRATEGIES[f.strategy] ?? STRATEGIES.gyeonggi;
  return Math.min(rs.pop * ABSTRACT.garrisonPerPop, rs.pop * st.military.soldierFrac * (atWar ? 1.6 : 1));
}

const LIMITS: Record<string, number> = { seodang: 1, yeonmujang: 1, storehouse: 2, granary: 2, mine: 1, quarry: 2, clay_pit: 1, hunting_lodge: 2, fishing_hut: 3, lumber_camp: 3 };

/** 경제 관리자: 무엇을 지을지 (무게 × 목표 덤), 살 수 있는 것 가운데 */
export function pickBuild(f: FactionSim, rs: RegionSim, goal: string, rnd: () => number): { defId: string; area?: number } | null {
  if (rs.buildings.filter((b) => !b.done).length >= 2) return null;
  const count = (id: string) => rs.buildings.filter((b) => b.defId === id).length;
  const boost: Record<string, Record<string, number>> = {
    먹을거리: { 'field:paddy': 3, 'field:dryfield': 3, 'field:hwajeon': 2.5, fishing_hut: 2.5, hunting_lodge: 2 },
    집: { house: 5 },
    방비: { yeonmujang: 4 },
    전쟁: { yeonmujang: 3 },
  };
  const land = LANDS[rs.id];
  // 논·밭: 일할 어른 몫까지만, 먹을 것이 넉넉하면 짓지 않는다
  const fieldSlots = rs.buildings.reduce((a, b) => a + (b.defId.startsWith('field:') ? (b.area ?? 0) / ABSTRACT.fields[b.defId.slice(6) as AbsField].perWorker : 0), 0);
  const need = foodNeed(rs);
  const fieldOk = fieldSlots < rs.pop * ABSTRACT.adultFrac * ABSTRACT.farmShare
    && foodCapacity(rs) < need * (1 + ABSTRACT.foodSurplus) && foodOf(rs.res) < need * ABSTRACT.foodEnoughDays;
  const roomy = housing(rs) - rs.pop > ABSTRACT.houseSpare;
  const ok = (defId: string) => {
    if (LIMITS[defId] != null && count(defId) >= LIMITS[defId]) return false;
    if (defId === 'choga_house' && roomy) return false;
    if (defId.startsWith('field:')) return fieldOk;
    if (defId === 'fishing_hut' && land && !land.sea && !land.island && land.rivers === 0 && land.streams < 1) return false;
    return !!defOf(defId);
  };
  const weights: Record<string, number> = { ...f.build };
  // 방비·전쟁 목표면 연무장은 무게가 없어도 고려
  if ((goal === '방비' || goal === '전쟁') && weights.yeonmujang == null) weights.yeonmujang = 1;
  const opts: { defId: string; w: number; area?: number }[] = [];
  for (const [k, w0] of Object.entries(weights)) {
    const defId = k === 'house' ? 'choga_house' : k;
    if (!ok(defId)) continue;
    const w = w0 * (boost[goal]?.[k] ?? 1) * (0.5 + rnd());
    opts.push({ defId, w, area: defId.startsWith('field:') ? 160 + Math.floor(rnd() * 120) : undefined });
  }
  opts.sort((a, b) => b.w - a.w);
  // 성벽 공사가 자재를 기다리면 그것을 내는 곳부터 (흙 → 흙채취장, 돌 → 채석장)
  if (rs.wall?.work?.wait) for (const [r, v] of Object.entries(wallMats(rs))) {
    const pid = ABSTRACT.producer[r as ResourceId];
    if (pid && (rs.res[r as ResourceId] ?? 0) < (v ?? 0) && !pid.startsWith('field:') && count(pid) < 1 && ok(pid) && canPay(rs.res, costOf(pid))) return { defId: pid };
  }
  for (const o of opts.slice(0, 3)) {
    const cost = costOf(o.defId);
    if (canPay(rs.res, cost)) return o;
    // 모자란 자재: 그것을 내는 건물이 없으면 그것부터 (나무 → 벌목장 …)
    for (const [k, v] of Object.entries(cost)) {
      if ((rs.res[k as ResourceId] ?? 0) >= (v ?? 0)) continue;
      const pid = ABSTRACT.producer[k as ResourceId];
      if (!pid || count(pid) > 0 && !pid.startsWith('field:') || !ok(pid)) continue;
      if (canPay(rs.res, costOf(pid))) return { defId: pid, area: pid.startsWith('field:') ? 200 : undefined };
    }
  }
  return null;
}

type AbsField = keyof typeof ABSTRACT.fields;
/** 고른 자리 · 비탈이라 더 드는 자재 (축대·높은 기단 / 계단식 논밭) */
export interface AbsSpot { x: number; z: number; extra?: Res }
/** 강 양쪽을 보는 눈 (campaign/bridges): 어느 쪽인가 · 갈 수 있는가 · 갈 수 없는 건너편이 더 나았다 (none = 이쪽에는 자리가 아예 없다) · 이 건물은 이쪽 땅에만 */
export interface Sides { at(x: number, z: number): number; open(side: number): boolean; miss(side: number, defId: string, none: boolean): void; only(defId: string): number | undefined }

/** 배치 관리자: 거친 지형(시드로 다시 만든 높이맵)에서 관아 둘레를 돌며 빈 평지 */
export function placeBuilding(rs: RegionSim, b: { defId: string; area?: number }, rnd: () => number, tech: readonly string[] = [], sides?: Sides): AbsSpot | null {
  const t = coarseTerrain(rs.id), land = openLand(), only = sides?.only(b.defId); let over = 0;
  const slope = (x: number, z: number) => land.slope(rs.id, x, z);
  const r = radiusOf(b);
  const nearWater = b.defId === 'fishing_hut';
  const a0 = rnd() * Math.PI * 2;
  // 겹침 검사: 칸(24m) 격자에 넣어 둘레만 본다
  const G = 24, grid = new Map<number, AbsBuilding[]>();
  const key = (i: number, j: number) => i * 4096 + j;
  let rmax = r;
  for (const o of rs.buildings) {
    const k = key(Math.floor(o.x / G), Math.floor(o.z / G));
    let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(o);
    rmax = Math.max(rmax, radiusOf(o));
  }
  const reach = Math.ceil((rmax + r) / G);
  const hit = (x: number, z: number) => {
    const ci = Math.floor(x / G), cj = Math.floor(z / G);
    for (let i = ci - reach; i <= ci + reach; i++) for (let j = cj - reach; j <= cj + reach; j++) {
      const l = grid.get(key(i, j));
      if (l) for (const o of l) if (Math.hypot(o.x - x, o.z - z) < radiusOf(o) + r) return true;
    }
    return false;
  };
  // 비탈 쓰기 (data/earthworks AI_SLOPE): 화전 · 계단식 논밭(배운 뒤) · 축대나 높은 기단 — 가까운 평지가 없을 때만
  const field = b.defId.startsWith('field:'), flat = b.defId === 'field:hwajeon' ? AI_SLOPE.swidden : field ? AI_SLOPE.field : AI_SLOPE.building;
  const steep = b.defId === 'field:hwajeon' || nearWater ? 0 : field ? (tech.includes(EARTH_RULES.paddy.tech) ? AI_SLOPE.terraced : 0) : defOf(b.defId)?.stages.some((s) => s.id === 'foundation') ? AI_SLOPE.podium : 0;
  const cost = costOf(b.defId), extra = (field ? AI_SLOPE.terraceCost : AI_SLOPE.podiumCost) as Res;
  const canSteep = steep > 0 && Object.entries(extra).every(([k, v]) => (rs.res[k as ResourceId] ?? 0) >= (cost[k as ResourceId] ?? 0) + (v ?? 0));
  const sk = `${field || nearWater ? b.defId : 'house'}:${Math.round(r)}`, N = rs.buildings.length;
  let seen = only === undefined ? rs.spots?.[sk] : undefined;
  if (seen && seen[0] > N) seen = undefined;   // 헐린 것이 있으면 처음부터
  if (seen && seen[1] < 0 && N < seen[0] + 1 && !canSteep) return null;
  const start = seen && seen[1] > 0 ? seen[1] - 14 : 0;
  const note = (ring: number) => { if (only === undefined) (rs.spots ??= {})[sk] = [N, ring]; };
  for (const [from, to, max] of [[16, 160, flat], [16, 160, canSteep ? steep : 0], [160, 300, flat], [160, 300, canSteep ? steep : 0]] as const) if (max) for (let ring = from; ring < to; ring += 7) {
    if (ring < start) continue;
    const n = Math.max(8, Math.floor((ring * 2 * Math.PI) / 10));
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      let x = rs.hall[0] + Math.cos(a) * ring, z = rs.hall[1] + Math.sin(a) * ring;
      x = Math.round(x / 2) * 2; z = Math.round(z / 2) * 2;
      if (Math.abs(x) > t.homeHalf - 40 || Math.abs(z) > t.homeHalf - 40) continue;
      if (hit(x, z)) continue;   // 가장 싼 검사부터
      if (slope(x, z) > max) continue;
      if (land && !land.owns(rs.id, x, z)) continue;
      if (nearWater && ![[8, 0], [-8, 0], [0, 8], [0, -8], [14, 0], [-14, 0], [0, 14], [0, -14]].some(([dx, dz]) => slope(x + dx, z + dz) === Infinity)) continue;
      // 강 건너는 다리나 나루가 있어야 짓는다
      const s = sides?.at(x, z) ?? 0;
      if (s > 0 && !sides!.open(s)) { over ||= s; continue; }
      if (only !== undefined && s !== only) continue;
      if (over) sides!.miss(over, b.defId, false);
      note(max === flat ? ring : seen?.[1] ?? 0);
      return { x, z, extra: slope(x, z) > flat ? extra : undefined };
    }
  }
  note(-1);
  if (over) sides!.miss(over, b.defId, true);
  return null;
}

/** 연구 관리자: 학식 점수를 모아 전략 차례대로 배운다 */
export function research(f: FactionSim, regions: RegionSim[], days: number) {
  const pop = regions.reduce((a, r) => a + r.pop, 0);
  const schools = regions.reduce((a, r) => a + r.buildings.filter((b) => b.done && b.defId === 'seodang').length, 0);
  f.techPts += days * (pop / 40) * (1 + schools * 1.5);
  const st = STRATEGIES[f.strategy] ?? STRATEGIES.gyeonggi;
  const next = st.research.map((id) => RESEARCH.find((r) => r.id === id)).find((r) => r && !f.tech.includes(r.id) && (r.requires ?? []).every((q) => f.tech.includes(q)));
  if (next && f.techPts >= next.cost) { f.techPts -= next.cost; f.tech.push(next.id); return next.name; }
  return null;
}

/** 군사 관리자 (기르기): 연무장이 있으면 원하는 지킴이 수까지 하루에 trainPerDay명 (훈련 비용) */
export function trainGarrison(f: FactionSim, rs: RegionSim, atWar: boolean, days: number) {
  const want = garrisonWant(f, rs, atWar);
  const camp = rs.buildings.some((b) => b.done && b.defId === 'yeonmujang');
  if (rs.garrison >= want) return;
  // 연무장이 없으면 관아 포졸만 조금 (원하는 수의 levyShare까지)
  if (!camp) { if (rs.garrison < want * ABSTRACT.levyShare && (rs.res.rice ?? 0) > 20) rs.garrison += ABSTRACT.levyPerDay * days; return; }
  const cost = MILITARY.cost.train as Res;
  const n = Math.min(want - rs.garrison, ABSTRACT.trainPerDay * days);
  const c: Res = {};
  for (const [k, v] of Object.entries(cost)) c[k as ResourceId] = (v ?? 0) * n;
  if (!canPay(rs.res, c)) return;
  pay(rs.res, c);
  rs.garrison += n;
}

/** AI 지역 하루: 목표 → 짓기 → 배치 → 기르기 */
export function aiDay(c: CampaignState, f: FactionSim, rs: RegionSim, atWar: boolean, day: number, sides?: Sides) {
  const rnd = mulberry32(hash(c.seed, Math.floor(day * 24) + rs.id.length * 131));
  f.goal = pickGoal(f, rs, atWar);
  if (rs.siege) return null;
  const built = wallDay(f, rs, atWar);
  const pick = pickBuild(f, rs, f.goal, rnd);
  // 논·밭: 뙈기가 넉넉하면 가장 작은 것을 넓힌다
  if (pick?.defId.startsWith('field:')) {
    const same = rs.buildings.filter((b) => b.defId === pick.defId && b.done && (b.area ?? 0) < ABSTRACT.fieldMax);
    if (rs.buildings.filter((b) => b.defId === pick.defId).length >= ABSTRACT.fieldPieces && same.length) {
      same.sort((a, b) => (a.area ?? 0) - (b.area ?? 0))[0].area! += pick.area ?? 200;
      trainGarrison(f, rs, atWar, 1);
      return built;
    }
  }
  if (pick) {
    const at = placeBuilding(rs, pick, rnd, f.tech, sides);
    if (at) {
      pay(rs.res, costOf(pick.defId));
      if (at.extra) pay(rs.res, at.extra);
      rs.buildings.push({ defId: pick.defId, x: at.x, z: at.z, rot: Math.atan2(rs.hall[0] - at.x, rs.hall[1] - at.z) + (rnd() - 0.5) * 0.6, done: false, left: buildDays(pick.defId), area: pick.area });
    }
  }
  trainGarrison(f, rs, atWar, 1);
  return built;
}

/** 병사 힘 (자동 전투·관찰) */
export const UNIT_ARMY = ARMY;
