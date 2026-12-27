import { jo } from '../core/josa';
import { AI_BRIDGE as A } from '../data/ai/bridges';
import { ABSTRACT } from '../data/ai/abstract';
import { STRATEGIES } from '../data/ai/strategies';
import { BRIDGES, bridgeDef, isBridgeId } from '../data/bridges';
import { BRIDGE_WORK } from '../data/bridgeStages';
import { BRIDGE_WAR } from '../data/bridgeWar';
import { BRIDGE_WEAR as W } from '../data/bridgeWear';
import { ARMY, BATTLE, CAMPAIGN, MARCH } from '../data/campaign';
import { BOATS, FERRY } from '../data/ferries';
import { region as regionDef } from '../data/regions';
import RESEARCH from '../data/research/tech';
import type { ResourceId } from '../data/resources';
import { ROAD_ORDER, type RoadGradeId } from '../data/roads';
import { WATER_CLASSES, WATERWAYS } from '../data/waterways';
import { pierSpots } from '../entities/BridgeGeom';
import { floodHit } from '../systems/BridgeWear';
import { depthOf } from '../world/Waterways';
import { headcount } from './battle';
import type { Campaign } from './Campaign';
import { addCross, crossingAt, standing } from './cross';
import { atWar, enemiesOf, regionsOf } from './diplomacy';
import { marchOf, openLand, type BankSpot, type MarchCross } from './geo';
import { costOf, type Sides } from './sim';
import type { Army, CampaignState, CrossSim, FactionSim, RegionSim, Res } from './types';
import { walled } from './walls';

/**
 * AI의 다리와 나루 (간추린 셈). 놓을 수 있는 자리와 종류, 자재와 품은 실제 지도의 규칙(data/bridges)을 그대로 따른다.
 * 경제: 강 건너 땅·숲·산이 아쉽거나 이웃 고을로 가는 큰길이 강에 막히면 놓고, 섶다리는 철마다 걷었다 다시 놓고, 낡으면 고친다.
 * 군사: 쳐들어오는 길목의 나무 다리를 끊고(방어 성향), 건널목에 부대를 보내 막는다. 값은 data/ai/bridges.
 */
type Kind = CrossSim['kind'];
const rname = (id: string) => regionDef(id).name;
const rank = (g: RoadGradeId) => ROAD_ORDER.indexOf(g);
/** 길 등급: 그 다리나 나루가 이을 수 있는 가장 넓은 길 */
export const kindGrade = (k: Kind): RoadGradeId => (isBridgeId(k) ? bridgeDef(k).grade : A.ferry[k].grade);
export const kindName = (k: Kind) => (isBridgeId(k) ? bridgeDef(k).name : k === 'ferry' ? '나루' : '큰 나루');
/** 고을 크기에 맞는 길 등급 */
export const townGrade = (pop: number): RoadGradeId => A.grades.reduce((g, [n, id]) => (pop >= n ? id : g), A.grades[0][1]);
/** 이웃 고을로 가는 큰길에 놓은 것 (까닭 글의 끝) */
const ROAD = ' 가는 길', onRoad = (q: { why?: string }) => !!q.why?.endsWith(ROAD);
const mineOf = (c: CampaignState, rs: RegionSim) => (c.cross ?? []).filter((q) => q.region === rs.id && !q.temp);
const spotName = (q: { river: string; w: number }) => q.river || (q.w > WATER_CLASSES[1].maxW ? '강' : '냇물');

/** 놓는 데 드는 자재와 품 (인일) */
export function crossCost(q: { kind: Kind; w: number }): { mat: Res; labor: number } {
  if (!isBridgeId(q.kind)) return { mat: costOf(q.kind), labor: A.ferry[q.kind].labor };
  const d = bridgeDef(q.kind), len = q.w + d.head * 2 + 1, n = q.kind === 'hongye' ? Math.max(1, Math.ceil(q.w / d.span)) : pierSpots(q.kind, q.w).length, mat: Res = {};
  for (const [m, k] of [[d.perM, len], [d.perPier, n]] as const) for (const [r, v] of Object.entries(m) as [ResourceId, number][]) mat[r] = (mat[r] ?? 0) + v * k;
  return { mat, labor: d.workM * len + d.workPier * n };
}

/** 배운 것에 따른 공사 빠르기 (발전표 bridge.speed.stone · wood) */
export function workRate(tech: readonly string[], kind: Kind): number {
  const key = `bridge.speed.${isBridgeId(kind) && !bridgeDef(kind).fire ? 'stone' : 'wood'}`; let k = 1;
  for (const r of RESEARCH) if (tech.includes(r.id)) for (const e of r.effects) if (e.kind === 'modifier' && e.key === key && e.op === 'mul') k *= e.value;
  return k;
}

// ── 강 양쪽 ──
/** 이 고을에서 지금 이어진 쪽들: 관아 쪽(0)과 다리나 나루로 건너는 땅. all = 끊기거나 걷어 둔 것도 */
export function openSides(c: CampaignState, rs: RegionSim, all = false): Set<number> {
  const out = new Set([0]), l = mineOf(c, rs).filter((q) => q.sides && (all || standing(q)));
  for (let g = true; g;) { g = false; for (const { sides } of l) { const [a, b] = sides!; if (out.has(a) !== out.has(b)) { out.add(a).add(b); g = true; } } }
  return out;
}
const reasonOf = (defId: string) => (defId.startsWith('field:') ? '논밭' : defId === 'lumber_camp' ? '숲' : defId === 'mine' ? '광맥' : '집터');
/** 건물을 놓을 때 강을 살피는 눈 (campaign/sim placeBuilding). 갈 수 없는 건너편이 더 나으면 아쉬움이 쌓인다 */
export function sidesOf(c: CampaignState, rs: RegionSim): Sides | undefined {
  const shore = openLand().shore?.(rs.id);
  if (!shore || shore.list.length < 2) return undefined;
  const open = openSides(c, rs), known = openSides(c, rs, true), home = shore.list.find((b) => !b.id);
  const reach = new Set(shore.spots.filter((s) => known.has(s.a) || known.has(s.b)).flatMap((s) => [s.a, s.b]));
  const miss = (side: number, why: string, n: number) => {
    if (known.has(side) || !reach.has(side)) return;
    const f = ((rs.far ??= {})[side] ??= { n: 0, why });
    f.n = Math.min(A.want.need * 2, f.n + n); f.why = why;
  };
  return {
    at: (x, z) => shore.at(x, z), open: (s) => open.has(s),
    miss: (side, defId, none) => miss(side, reasonOf(defId), none ? A.want.none : A.want.miss),
    only: (defId) => {
      const k = defId === 'lumber_camp' ? 'wood' : defId === 'mine' ? 'hill' : null;
      if (!k || !home || home[k] >= A.want[k]) return undefined;
      const best = shore.list.filter((b) => b.id && b[k] > Math.max(A.want[k], home[k]) && (open.has(b.id) || reach.has(b.id))).sort((a, b) => b[k] - a[k])[0];
      if (!best) return undefined;
      if (open.has(best.id)) return best.id;
      miss(best.id, reasonOf(defId), A.want.none);
      return undefined;
    },
  };
}

// ── 어디에 무엇을 ──
export interface CrossPlan { q: Omit<BankSpot, 'a' | 'b' | 'far'>; kind: Kind; why: string; sides?: [number, number]; mat: Res; labor: number; /** 이 다리를 헐고 그 자리에 */ was?: CrossSim }
const cutter = (f: FactionSim) => A.war.cut.includes((STRATEGIES[f.strategy] ?? STRATEGIES.gyeonggi).military.stance);
/** 이 물에 놓을 수 있는 종류 (배운 것만). 다리가 안 되면 나루 */
export function kindsAt(tech: readonly string[], q: { w: number; depth: number; ford: boolean }, grade: RoadGradeId): Kind[] {
  const out: Kind[] = BRIDGES.filter((d) => (!d.tech || tech.includes(d.tech)) && rank(d.grade) >= rank(grade) && q.w >= (A.minW[d.id] ?? 0) && q.w <= d.maxLen - 0.5 && q.depth <= d.maxDepth - 0.05 && (!d.minDepth || q.depth >= d.minDepth) && !(d.noFord && q.ford)).map((d) => d.id);
  for (const b of ['small', 'large'] as const) { const k: Kind = b === 'small' ? 'ferry' : 'ferry_large'; if (q.w >= BOATS[b].minWet + 1 && q.w <= FERRY.maxWet && q.depth >= FERRY.minDepth && rank(A.ferry[k].grade) >= rank(grade)) out.push(k); }
  return out;
}
/** 값 매기기: 자재 + 품 + 관아에서 먼 만큼. 내는 곳도 쌓아 둔 것도 없는 자재는 비싸게 친다 */
function scoreOf(rs: RegionSim, cost: { mat: Res; labor: number }, far: number): number {
  let v = cost.labor * A.labor + far * A.far;
  for (const [r, n] of Object.entries(cost.mat) as [ResourceId, number][]) {
    const pid = ABSTRACT.producer[r], lack = (rs.res[r] ?? 0) - (A.keep[r] ?? 0) < n && !(pid && rs.buildings.some((b) => b.done && b.defId === pid));
    v += n * (A.value[r] ?? 1) * (lack ? A.lack : 1);
  }
  return v;
}
/** 자리들 가운데 길 등급에 맞으면서 가장 싼 것. 맞는 것이 없으면 한 등급씩 낮춘다 */
function choose(f: FactionSim, rs: RegionSim, spots: { q: CrossPlan['q']; far: number; why: string; sides?: [number, number] }[], grade: RoadGradeId): CrossPlan | null {
  for (let g = rank(grade); g >= 0; g--) {
    let best: CrossPlan | null = null, bv = Infinity;
    for (const s of spots) for (const kind of kindsAt(f.tech, s.q, ROAD_ORDER[g])) {
      if (onRoad(s) && cutter(f) && isBridgeId(kind) && !bridgeDef(kind).fire) continue;
      const cost = crossCost({ kind, w: s.q.w }), v = scoreOf(rs, cost, s.far);
      if (v < bv) { bv = v; best = { q: s.q, kind, why: s.why, sides: s.sides, ...cost }; }
    }
    if (best) return best;
  }
  return null;
}
/** 이웃 고을로 가는 큰길이 이 고을 땅에서 강을 건너는 곳 */
function roadSpots(c: CampaignState, rs: RegionSim) {
  const land = openLand(), out: { q: CrossPlan['q']; far: number; why: string; sides?: [number, number] }[] = [], [hx, hz] = land.hallAt(rs.id), h0 = land.hall(rs.id), shore = land.shore?.(rs.id);
  for (const n of land.neighbors(rs.id)) {
    const o = c.regions[n]?.owner; if (o && rs.owner && o !== rs.owner && atWar(c, rs.owner, o)) continue;
    for (const q of land.march(hx, hz, n)?.cross ?? []) {
      if (land.regionId(q.reg) !== rs.id || q.w < A.road.minW || (c.cross ?? []).some((b) => !b.temp && b.river === q.river && Math.hypot(b.x - q.x, b.z - q.z) < BRIDGE_WAR.march.near)) continue;
      const ford = q.kind === 'ford' && q.w > MARCH.fordW, bank = (g: number) => shore?.at(q.x + g * q.dx * (q.w / 2 + 8) - hx + h0[0], q.z + g * q.dz * (q.w / 2 + 8) - hz + h0[1]) ?? 0, a = bank(-1), b = bank(1);
      out.push({ q: { x: q.x, z: q.z, dx: q.dx, dz: q.dz, w: q.w, depth: ford ? WATERWAYS.ford.depth : depthOf(q.w), river: q.river, ford }, far: Math.hypot(q.x - hx, q.z - hz), why: `${rname(n)}${ROAD}`, ...(a >= 0 && b >= 0 && a !== b ? { sides: [a, b] as [number, number] } : {}) });
    }
  }
  return out;
}
/** 다음에 놓을 것 (자재가 되는지는 보지 않는다). 없으면 null */
export function nextPlan(c: CampaignState, f: FactionSim, rs: RegionSim): CrossPlan | null {
  if (rs.pop < A.pop) return null;
  const shore = openLand().shore?.(rs.id), grade = townGrade(rs.pop), known = openSides(c, rs, true);
  const [side, want] = Object.entries(rs.far ?? {}).filter(([, v]) => v.n >= A.want.need).sort((a, b) => b[1].n - a[1].n)[0] ?? [];
  if (shore && want) {
    const s = +side!, l = shore.spots.filter((q) => (q.a === s && known.has(q.b)) || (q.b === s && known.has(q.a)));
    const p = choose(f, rs, l.map((q) => ({ q, far: q.far, why: want.why, sides: [q.a, q.b] })), grade);
    if (p) return p;
  }
  if (rs.pop < A.road.pop || mineOf(c, rs).filter(onRoad).length >= A.road.max) return null;
  return choose(f, rs, roadSpots(c, rs), grade);
}

// ── 하루 ──
/** 철: 섶다리처럼 큰물에 떠내려가는 다리를 놓아 둘 때인가 */
const washTime = (day: number) => {
  const s = Math.floor(day / CAMPAIGN.season) % 4, d = day % CAMPAIGN.season, F = WATERWAYS.flood;
  return (s === F.season && d < F.to) || (s === (F.season + 3) % 4 && d >= CAMPAIGN.season - W.warnDays);
};
const washes = (k: Kind) => isBridgeId(k) && bridgeDef(k).flood === 'wash';
const has = (rs: RegionSim, q: { kept?: Res }, r: ResourceId) => (q.kept?.[r] ?? 0) + Math.max(0, (rs.res[r] ?? 0) - (A.keep[r] ?? 0));
/** 자재를 쓴다 (곁에 쌓아 둔 것부터) */
function use(rs: RegionSim, q: CrossSim, mat: Res, k: number) {
  for (const [r, v] of Object.entries(mat) as [ResourceId, number][]) {
    const n = v * k, own = Math.min(n, q.kept?.[r] ?? 0);
    if (own) q.kept![r] = q.kept![r]! - own;
    rs.res[r] = (rs.res[r] ?? 0) - (n - own);
  }
}
/** 건널 수 없게 된다: 되찾는 자재는 곁에 쌓인다 (실제 지도와 같은 몫 — data/bridgeWear keep) */
export function crossDown(c: CampaignState, q: CrossSim, why: 'stow' | 'wash' | 'fall' | 'burn' | 'cut') {
  const kept: Res = {}, only = W.keepOnly[why], share = (W.keep[why] ?? 0) * q.hp;
  if (share) for (const [r, v] of Object.entries(crossCost(q).mat) as [ResourceId, number][]) if (!only || only.includes(r)) kept[r] = v * share;
  q.down = { why, at: c.last }; q.kept = kept; q.p = undefined; q.fix = undefined; q.wait = undefined;
}
/** 하루의 낡음과 큰물 (flood = 큰물이 끝나는 날, 0 = 큰물 아님). 실제 지도에 서 있는 것은 그쪽(systems/BridgeWear)이 셈한다 */
export function wearDay(c: CampaignState, flood: number) {
  for (const q of c.cross ?? []) {
    if (q.temp || !standing(q) || !isBridgeId(q.kind) || (q.region === c.active && q.sid != null)) continue;
    const d = bridgeDef(q.kind);
    q.hp -= d.rot / CAMPAIGN.year;
    if (flood && q.flood !== flood) {
      q.flood = flood;
      q.hp -= floodHit(c.seed, q.id, flood, d.flood).loss;
    }
    if (q.hp < W.collapse) { q.hp = Math.max(0, q.hp); crossDown(c, q, d.flood === 'wash' && flood ? 'wash' : 'fall'); q.hp = 0; }
  }
}

/** 경제 관리자의 다리 일 하루: 걷고 · 고치고 · 짓고 · 새로 정한다. say = 소식 · plan = false면 있는 것만 돌본다 (플레이어의 다스리지 않는 고을) */
export function bridgeDay(c: CampaignState, f: FactionSim, rs: RegionSim, war: boolean, flood: number, say: (text: string) => void, plan = true) {
  for (const [k, v] of Object.entries(rs.far ?? {})) if ((v.n -= A.want.fade) <= 0) delete rs.far![+k];
  if (rs.siege) return;
  const mine = mineOf(c, rs).filter((q) => q.owner === f.id && !(q.sid != null && q.region === c.active)), wash = washTime(c.last), winter = Math.floor(c.last / CAMPAIGN.season) % 4 === CAMPAIGN.winterSeason;
  let crew = Math.max(A.crewMin, (rs.pop * ABSTRACT.adultFrac - rs.garrison) * A.crew) * (winter ? BRIDGE_WORK.winter : 1);
  for (const q of mine) {
    // 섶다리: 큰물 철이 오기 전에 걷어 두고, 물이 빠진 가을에 다시 놓는다
    if (wash && washes(q.kind) && standing(q)) { crossDown(c, q, 'stow'); continue; }
    if (q.down && !flood && !(washes(q.kind) && wash)) {
      const w = q.down.why, wait = w === 'stow' ? 0 : w === 'cut' || w === 'burn' ? (war ? Infinity : A.again) : A.again;
      if (c.last - q.down.at >= wait && !mine.some((o) => o.p !== undefined)) { q.down = undefined; q.p = 0; q.hp = 1; }
    }
  }
  if (flood) return;
  // 고치기
  for (const q of mine) if (isBridgeId(q.kind) && standing(q) && (q.fix || q.hp < W.repair.at) && crew > 0) {
    q.fix = true;
    const { mat, labor } = crossCost(q); let dp = Math.min(1 - q.hp, crew * workRate(f.tech, q.kind) / (labor * W.repair.labor));
    for (const [r, v] of Object.entries(mat) as [ResourceId, number][]) dp = Math.min(dp, has(rs, q, r) / (v * W.repair.cost));
    if (dp <= 1e-6) continue;
    use(rs, q, mat, dp * W.repair.cost); crew -= (dp * labor * W.repair.labor) / workRate(f.tech, q.kind); q.hp += dp;
    if (q.hp >= 0.999) { q.hp = 1; q.fix = undefined; }
  }
  const job = mine.find((q) => q.p !== undefined);
  if (job) { build(c, f, rs, job, crew, say); return; }
  if (war || !plan) return;
  const p = nextPlan(c, f, rs) ?? upgrade(f, rs, mine);
  if (!p || (washes(p.kind) && (wash || Math.floor(c.last / CAMPAIGN.season) % 4 === WATERWAYS.flood.season))) return;
  if (Object.entries(p.mat).some(([r, v]) => has(rs, p.was ?? {}, r as ResourceId) < (v ?? 0) * A.start)) return;
  if (p.was) {
    // 고쳐 놓기: 헌 다리를 헐어 자재를 챙기고 그 자리에 새로 놓는다
    crossDown(c, p.was, 'cut'); Object.assign(p.was, { down: undefined, kind: p.kind, p: 0, hp: 1, made: c.last });
  } else {
    addCross(c, { kind: p.kind, region: rs.id, owner: f.id, x: p.q.x, z: p.q.z, dx: p.q.dx, dz: p.q.dz, w: p.q.w, depth: p.q.depth, river: p.q.river, made: c.last, p: 0, hp: 1, why: p.why, ...(p.sides ? { sides: p.sides } : {}) });
  }
}
/** 고을이 커져 더 넓은 길에 맞는 다리로 바꿀 것 */
function upgrade(f: FactionSim, rs: RegionSim, mine: CrossSim[]): CrossPlan | null {
  const g = townGrade(rs.pop);
  for (const q of mine) {
    if (!standing(q) || rank(kindGrade(q.kind)) >= rank(g)) continue;
    const p = choose(f, rs, [{ q: { ...q, ford: isBridgeId(q.kind) && q.depth <= WATERWAYS.ford.depth + 0.01 }, far: 0, why: q.why ?? '', sides: q.sides }], g);
    if (p && rank(kindGrade(p.kind)) > rank(kindGrade(q.kind))) return { ...p, was: q };
  }
  return null;
}
function build(c: CampaignState, f: FactionSim, rs: RegionSim, q: CrossSim, crew: number, say: (text: string) => void) {
  const { mat, labor } = crossCost(q); let dp = Math.min(1 - q.p!, (crew * workRate(f.tech, q.kind)) / labor);
  for (const [r, v] of Object.entries(mat) as [ResourceId, number][]) if (v > 0) dp = Math.min(dp, has(rs, q, r) / v);
  if (dp <= 1e-6) { q.wait = true; return; }
  q.wait = undefined; use(rs, q, mat, dp); q.p! += dp;
  if (q.p! < 1 - 1e-6) return;
  const again = q.made < c.last - CAMPAIGN.year / 4 && q.flood !== undefined;
  q.p = undefined; q.kept = undefined; q.hp = 1; q.flood ??= 0;
  // 건너편이 열렸으니 짓기 자리를 처음부터 다시 찾는다
  rs.spots = undefined;
  if (q.sides && rs.far) for (const s of q.sides) delete rs.far[s];
  if (!again) say(`${f.name} — ${rname(rs.id)}의 ${spotName(q)}에 <b>${jo(kindName(q.kind), '을')}</b> 놓았습니다${q.why ? ` (${q.why})` : ''}`);
}

// ── 전쟁 ──
interface Coming { a: Army; q: MarchCross; days: number }
/** 쳐들어오는 적이 이 세력의 땅에서 앞으로 건널 곳들 (닿을 날까지) */
function coming(cp: Campaign, f: string): Coming[] {
  const c = cp.c, land = openLand(), out: Coming[] = [];
  for (const a of c.armies) {
    if (a.goal !== 'attack' || !atWar(c, a.owner, f)) continue;
    const p = marchOf(a); if (!p) continue;
    const now = a.t! * p.days;
    for (const q of p.cross) { const d = p.day[q.i] - q.base - now, id = land.regionId(q.reg); if (d > 0 && id && c.regions[id]?.owner === f) out.push({ a, q, days: d / cp.armySpeed(a) }); }
  }
  return out;
}
/** 병사들이 다리를 헐어 끊는 데 드는 날 */
const cutDays = (q: CrossSim, men: number) => (crossCost(q).labor * bridgeDef(q.kind as 'seop').cut) / Math.max(1, Math.min(BRIDGE_WAR.cut.men, men) * BRIDGE_WAR.cut.power);
const burns = (q: CrossSim | undefined): q is CrossSim => !!q && isBridgeId(q.kind) && bridgeDef(q.kind).fire > 0;

/** 군사 관리자의 다리 일 하루: 쳐들어오는 길목의 나무 다리를 끊고, 건널목에 부대를 보내고, 적이 물러가면 불러들인다 */
export function crossWar(cp: Campaign, id: string) {
  const c = cp.c, f = c.factions[id], land = openLand();
  const foes = coming(cp, id);
  for (const b of c.armies) if (b.post && b.owner === id && !foes.some((q) => q.a.id === b.post!.vs)) cp.order(b, c.regions[b.at].owner === id ? b.at : regionsOf(c, id)[0].id, 'return');
  for (const { a, q, days } of foes) {
    const reg = land.regionId(q.reg)!, rs = c.regions[reg]; if (reg === c.active) continue;
    const b = crossingAt(c, q, false), foe = Math.round(headcount(a.units)), who = c.factions[a.owner]?.name ?? '적';
    if (burns(b) && b.owner === id && !b.temp && cutter(f) && days > A.war.late) {
      const need = Math.max(A.war.hurry, cutDays(b, rs.garrison)), why = days > need ? 'cut' : 'burn';
      crossDown(c, b, why);
      cp.log(`<b>${jo(f.name, '이')}</b> ${who} 군사 ${foe}명을 막으려고 ${spotName(b)}의 ${jo(kindName(b.kind), '을')} ${why === 'cut' ? '헐어 끊었습니다' : '태웠습니다'}`, reg);
    }
    // 건널목에서 막아서기: 덤까지 셈해 이길 만할 때만. 성벽이 있으면 성안에 둘 몫은 남기고 나간다
    if (rs.siege || a.to !== reg || c.armies.some((x) => x.post?.vs === a.id)) continue;
    const G = BRIDGE_WAR.march.guard, mul = crossingAt(c, q, false) ? G.bridge : q.kind === 'ford' ? G.ford : G.river;
    const n = Math.max(cp.spare(id, rs), walled(rs) ? 0 : Math.floor(rs.garrison * (1 - A.war.leave))), [hx, hz] = land.hallAt(reg), r = q.w / 2 + A.war.back, x = q.x + q.dx * r, z = q.z + q.dz * r, walk = Math.hypot(x - hx, z - hz) / MARCH.perDay;
    if (n < ARMY.minSize || n * mul < foe * A.war.odds || walk > days) continue;
    const food = Math.min((rs.res.rice ?? 0) * 0.5, n * ARMY.ration * A.war.food);
    rs.garrison -= n; rs.res.rice = (rs.res.rice ?? 0) - food;
    const g = cp.raiseArmy(id, reg, { [BATTLE.garrisonUnit]: n }, food, 'hold'), name = `${spotName(q)} ${b && standing(b) ? kindName(b.kind) : q.kind === 'ford' ? '여울' : q.kind === 'ferry' ? '나루' : '강가'}`;
    g.post = { x, z, from: [hx, hz], t: 0, days: Math.max(0.02, walk), vs: a.id, name };
    cp.log(`<b>${f.name}</b> 군사 ${n}명이 ${jo(name, '을')} 지키러 나갔습니다`, reg);
  }
}

// ── 관찰 도구 ──
export interface CrossNote { region: string; what: 'plan' | 'build' | 'cut' | 'guard' | 'stand' | 'down'; text: string; /** 지도 자리 */ x: number; z: number }
const DOWN = { stow: '걷어 둠', wash: '떠내려감', fall: '무너짐', burn: '불탐', cut: '끊음' };
/** AI가 지으려는 다리 · 놓는 중인 다리 · 끊으려는 다리 · 지키는 부대 */
export function crossNotes(cp: Campaign): CrossNote[] {
  const c = cp.c, out: CrossNote[] = [], land = openLand();
  const at = (q: { river: string; w: number }, k: Kind) => `${spotName(q)} ${kindName(k)} (폭 ${q.w.toFixed(0)}m)`;
  for (const f of Object.values(c.factions)) if (f.alive && !f.player) {
    const near = coming(cp, f.id);
    for (const rs of regionsOf(c, f.id)) {
      const [hx, hz] = land.hallAt(rs.id), put = (what: CrossNote['what'], text: string, p: { x: number; z: number } = { x: hx, z: hz }) => out.push({ region: rs.id, what, text, x: p.x, z: p.z });
      for (const q of mineOf(c, rs)) {
        const why = q.why ? ` · ${q.why}` : '';
        if (q.p !== undefined) put('build', `${at(q, q.kind)} ${Math.round(q.p * 100)}%${q.wait ? ' 자재 모자람' : ''}${why}`, q);
        else if (q.down) put('down', `${at(q, q.kind)} ${DOWN[q.down.why]}`, q);
        else put('stand', `${at(q, q.kind)} ${Math.round(q.hp * 100)}%${q.fix ? ' 고치는 중' : ''}${why}`, q);
        if (!burns(q) || !standing(q) || !cutter(f)) continue;
        const e = near.find((x) => crossingAt(c, x.q, false) === q);
        if (e) put('cut', `${at(q, q.kind)} — ${c.factions[e.a.owner]?.name} 군사 ${Math.round(headcount(e.a.units))}명이 ${e.days.toFixed(1)}일 뒤 닿음`, q);
        else for (const n of enemiesOf(c, f.id)) if (regionsOf(c, n).some((r) => land.march(...land.hallAt(r.id), rs.id)?.cross.some((x) => crossingAt(c, x, false) === q))) { put('cut', `${at(q, q.kind)} — ${c.factions[n].name} 군사가 오면`, q); break; }
      }
      const p = mineOf(c, rs).some((q) => q.p !== undefined) ? null : nextPlan(c, f, rs);
      if (p) { const lack = Object.entries(p.mat).filter(([r, v]) => has(rs, {}, r as ResourceId) < (v ?? 0) * A.start).map(([r]) => r); put('plan', `${at(p.q, p.kind)} · ${p.why}${lack.length ? ' · 자재 모으는 중' : ''}`, p.q); }
      for (const [s, v] of Object.entries(rs.far ?? {})) if (v.n < A.want.need) put('plan', `건너편 땅 ${s} · ${v.why} 아쉬움 ${v.n.toFixed(1)}/${A.want.need}`);
    }
  }
  for (const a of c.armies) if (a.post) out.push({ region: a.at, what: 'guard', text: `${c.factions[a.owner]?.name} 군사 ${Math.round(headcount(a.units))}명이 ${a.post.name}${a.post.t < 1 ? '로 가는 중' : ' 지킴'}`, x: a.post.x, z: a.post.z });
  return out;
}
