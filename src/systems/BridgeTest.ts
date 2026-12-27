import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { BRIDGES, bridgeDef, type BridgeId } from '../data/bridges';
import { CALENDAR, seasonOf } from '../data/calendar';
import type { RoadGradeId } from '../data/roads';
import type { P2 } from '../entities/BridgeGeom';
import type { Terrain } from '../world/Terrain';
import type { BridgeSystem } from './BridgeSystem';
import type { BridgeWear } from './BridgeWear';
import type { FloodSystem } from './FloodSystem';
import type { Pathfinder, Pt } from './Pathfinder';
import type { RoadNetwork } from './RoadNetwork';

export interface LaidBridge { id: number; /** 함께 낸 길 */ roads: number[]; /** 길의 양 끝 */ from: P2; to: P2; wet: number }
/** 이 종류를 놓을 수 있는 가장 가까운 빈 물가를 찾아 길과 함께 놓는다 (시험과 시험 장면). 없으면 null */
export function layBridge(sys: BridgeSystem, roads: RoadNetwork, t: Terrain, half: number, kind: BridgeId, o: { from?: P2; far?: number; wet?: [number, number]; grade?: RoadGradeId; reach?: number } = {}): LaidBridge | null {
  const [fx, fz] = o.from ?? [0, 0], far = o.far ?? 40, [w0, w1] = o.wet ?? [0, 1e9], reach = o.reach ?? 14, grade = o.grade ?? bridgeDef(kind).grade;
  const cand: [number, number, number, number, number][] = [];
  for (const c of t.channels() ?? []) for (let k = 2; k + 2 < c.pts.length; k += 2) { const [x, z] = c.pts[k]; if (Math.abs(x) < half - 80 && Math.abs(z) < half - 80) cand.push([Math.hypot(x - fx, z - fz), x, z, c.pts[k + 1][0] - c.pts[k - 1][0], c.pts[k + 1][1] - c.pts[k - 1][1]]); }
  for (const [, x, z, u, v] of cand.sort((p, q) => p[0] - q[0])) {
    if (sys.list.some((b) => Math.hypot((b.a[0] + b.b[0]) / 2 - x, (b.a[1] + b.b[1]) / 2 - z) < far)) continue;
    const n = Math.hypot(u, v) || 1, dx = -v / n, dz = u / n, c = sys.crossing([x, z], [dx, dz], 2.5);
    if (c.why || c.wet < w0 || c.wet > w1 || roads.nearest(x, z, c.wet / 2 + reach + 6)) continue;
    const L = c.wet / 2 + reach, from: P2 = [x - dx * L, z - dz * L], to: P2 = [x + dx * L, z + dz * L], cp = sys.planRoad([from, to], grade, [kind]), pick = cp?.crosses.length === 1 ? cp.crosses[0].pick : null;
    if (!cp?.ok || pick?.kind !== kind) continue;
    const id = sys.build(kind, pick.a, pick.b, false);
    if (!sys.shape(id)) continue;
    sys.finish(id);
    return { id, roads: cp.segs.flatMap((s) => roads.commit(s.ctrl, grade)), from, to, wet: c.wet };
  }
  return null;
}
/** 이 경로가 다리 위를 지나는가 (좁은 개울의 징검다리는 3m도 안 되므로 촘촘히 본다) */
export const over = (p: Pt[] | null, S: { on(x: number, z: number): boolean }) => !!p && p.some((b, i) => {
  if (!i) return false;
  const [ax, az] = p[i - 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - ax, b[1] - az) / 0.4));
  for (let k = 0; k <= n; k++) if (S.on(ax + ((b[0] - ax) * k) / n, az + ((b[1] - az) * k) / n)) return true;
  return false;
});
/** layBridge로 놓은 것을 길까지 치운다 */
export function liftBridge(sys: BridgeSystem, roads: RoadNetwork, L: LaidBridge) { for (const m of L.roads) if (roads.edge(m)) roads.remove(m); if (sys.get(L.id)) sys.remove(L.id); }

/**
 * 계절 시험 (콘솔 seasonTest()): 두 해를 다리와 물만 돌려 본다. 섶다리 하나는 알림대로 걷고 하나는 그대로 둔다.
 * 여름 큰물에 떠내려가고, 가을에 다시 놓이고, 징검다리와 여울이 큰물 때만 막히고, 나루가 느려지는가. 끝나면 날짜와 땅을 되돌린다.
 */
export function seasonTest(sys: BridgeSystem, roads: RoadNetwork, wear: BridgeWear, flood: FloodSystem, state: GameState, pf: Pathfinder, t: Terrain, half: number, bus: EventBus, h: { flooded(): boolean; ferryPace(): number }) {
  const bad: string[] = [], out = { days: 0, floods: 0, stowed: 0, washed: 0, relaid: 0, shut: 0, slow: 1, wood: [0, 0], bad }, t0 = state.time;
  const A = layBridge(sys, roads, t, half, 'seop'), B = layBridge(sys, roads, t, half, 'seop'), C = layBridge(sys, roads, t, half, 'jing');
  const spent = new Map<number, number>(), take = sys.take, work = sys.working, men = sys.crewCount, wet0 = sys.flooded;
  const go = (L: LaidBridge) => { const S = sys.shape(L.id); return !!S && over(pf.find(L.from[0], L.from[1], L.to[0], L.to[1], 'foot', true), S); };
  const offs = [
    bus.on('bridge:season', ({ what, ids }) => { for (const id of ids) if (what === 'stow' ? id === A?.id : id === A?.id || id === B?.id) { const why = sys.order(id, what === 'stow' ? 'stow' : 'relay'); if (why) bad.push(`${what === 'stow' ? '걷어 두기' : '다시 놓기'} 안 됨: ${why}`); } }),
    bus.on('bridge:down', ({ id, why }) => { if (id === A?.id) { if (why === 'stow') out.stowed++; else bad.push(`걷은 다리가 ${why}`); } if (id === B?.id) { if (why === 'wash') { out.washed++; if (seasonOf(state.time) !== 1 || !h.flooded()) bad.push('큰물이 아닌데 떠내려감'); } else bad.push(`둔 다리가 ${why}`); } }),
  ];
  try {
    if (!A || !B || !C) { bad.push('섶다리나 징검다리 자리 없음'); return out; }
    sys.take = (m, b) => { spent.set(b.id, (spent.get(b.id) ?? 0) + (m.wood ?? 0)); return true; };
    sys.working = () => true; sys.crewCount = () => 5; sys.flooded = h.flooded;
    state.time = Math.floor(t0 / CALENDAR.yearDays) * CALENDAR.yearDays; wear.reset(); flood.sync(false);
    if (!go(C)) bad.push('큰물 전에 징검다리를 못 건넘');
    const step = 0.05, end = state.time + CALENDAR.yearDays * 2; let was = false;
    while (state.time < end) {
      state.time += step; out.days += step; flood.sync(false);
      sys.update(360 * step);
      wear.update();
      const now = h.flooded();
      if (now && !was) { out.floods++; out.slow = Math.min(out.slow, h.ferryPace()); if (go(C)) bad.push('큰물에 징검다리를 건넘'); else out.shut++; }
      if (!now && was && !go(C)) bad.push('큰물 뒤에도 징검다리가 막힘');
      was = now;
      if (state.time % CALENDAR.yearDays > 88 && state.time % CALENDAR.yearDays < 88 + step) for (const L of [A, B]) { if (sys.open(sys.get(L.id)!) && go(L)) out.relaid++; else bad.push('늦가을까지 섶다리가 다시 놓이지 않음'); }
    }
    out.wood = [spent.get(A.id) ?? 0, spent.get(B.id) ?? 0];
    if (out.stowed !== 2) bad.push(`걷은 해 ${out.stowed}번`); if (out.washed !== 2) bad.push(`떠내려간 해 ${out.washed}번`);
    if (!(out.wood[0] < out.wood[1])) bad.push('걷어 두어도 통나무가 덜 들지 않음'); if (!(out.slow < 1)) bad.push('큰물에 나루가 느려지지 않음');
  } finally {
    for (const off of offs) off();
    sys.take = take; sys.working = work; sys.crewCount = men; sys.flooded = wet0;
    for (const L of [A, B, C]) if (L) liftBridge(sys, roads, L);
    state.time = t0; flood.sync(false); wear.reset();
  }
  out.days = Math.round(out.days);
  return out;
}

/**
 * 다리 시험 (전체 게임 시험과 콘솔 bridgeTest()): 고을 안 물가를 돌며 종류마다 길과 함께 놓아 본다.
 * 길–다리–길이 틈 없이 이어지는가, 걷기·수레가 규칙대로 건너는가, 허물면 처음으로 돌아가는가. 놓은 것은 모두 치운다.
 */
export function bridgeTest(sys: BridgeSystem, roads: RoadNetwork, pf: Pathfinder, t: Terrain, half: number, per = 2) {
  const out = { spots: 0, built: {} as Partial<Record<BridgeId, number>>, bad: [] as string[] };
  const spots: [number, number, number, number][] = [];
  for (const c of t.channels() ?? []) for (let k = 2; k + 2 < c.pts.length; k += 3) {
    const [x, z] = c.pts[k], u = c.pts[k + 1][0] - c.pts[k - 1][0], v = c.pts[k + 1][1] - c.pts[k - 1][1];
    if (Math.abs(x) < half - 80 && Math.abs(z) < half - 80) spots.push([x, z, u, v]);
  }
  for (const [x, z, u, v] of spots) {
    if (BRIDGES.every((d) => (out.built[d.id] ?? 0) >= per)) break;
    out.spots++;
    // 물길의 직각에서 25도쯤 비뚤게 그은 길
    const a = Math.atan2(u, -v) + 0.45, dx = Math.cos(a), dz = Math.sin(a), c = sys.crossing([x, z], [dx, dz], 2.5);
    if (c.why) continue;
    // 마을 길 곁은 뺀다 (교차점이 생겨 처음과 견줄 수 없다)
    if (roads.nearest(x, z, c.wet / 2 + 30)) continue;
    const L = c.wet / 2 + 22, ctrl: P2[] = [[x - dx * L, z - dz * L], [x + dx * L, z + dz * L]];
    for (const d of BRIDGES) {
      if ((out.built[d.id] ?? 0) >= per) continue;
      const cp = sys.planRoad(ctrl, d.grade, [d.id]);
      if (!cp?.ok || cp.crosses.length !== 1 || cp.crosses[0].pick!.kind !== d.id) continue;
      const wetWas = t.isWater(...c.mid), nodes = roads.roads.nodes.length, edges = roads.roads.edges.length, o = cp.crosses[0].pick!, id = sys.build(o.kind, o.a, o.b, false), S = sys.shape(id), say = (s: string) => out.bad.push(`${d.name} (${Math.round(x)}, ${Math.round(z)}): ${s}`);
      if (!S) { say('놓이지 않음'); continue; }
      if (t.deckAt(...c.mid)) say('짓기도 전에 건널 수 있음');
      sys.finish(id);
      const made = cp.segs.flatMap((s) => roads.commit(s.ctrl, d.grade));
      out.built[d.id] = (out.built[d.id] ?? 0) + 1;
      if (cp.segs.length !== 2 || made.length < 2) say(`길이 ${made.length}토막`);
      const e = roads.bridgeEdge(id)!;
      if (roads.edgesAt(e.a).length < 2 || roads.edgesAt(e.b).length < 2) say('길과 이어지지 않음');
      const now = sys.shape(id)!;
      for (const s of [0, now.len]) if (Math.abs(now.top(s) - now.bed(s)) > 0.05) say(`끝이 땅에서 ${(now.top(s) - now.bed(s)).toFixed(2)}m 뜸`);
      for (let s = 0; s + 0.5 <= now.len; s += 0.5) {
        const y = now.top(s), slope = Math.abs(now.top(s + 0.5) - y) / 0.5;
        if (!Number.isFinite(y) || slope > 0.62) { say(`바닥이 가파름 ${slope.toFixed(2)}`); break; }
        if (s > now.s0 + 0.5 && s < now.s1 - 0.5 && y < now.water + 0.1) { say('바닥이 물에 잠김'); break; }
      }
      const p = ctrl[0], q = ctrl[1], go = (m: 'foot' | 'cart') => over(pf.find(p[0], p[1], q[0], q[1], m, true), now);
      if (!go('foot')) say('사람이 못 건넘');
      if (go('cart') !== d.cart) say(d.cart ? '수레가 못 건넘' : '수레가 건넘');
      for (const m of made) if (roads.edge(m)) roads.remove(m);
      sys.remove(id);
      const left = [roads.roads.nodes.length - nodes, roads.roads.edges.length - edges];
      if (left[0] || left[1] || t.isWater(...c.mid) !== wetWas) say(`허문 뒤 처음과 다름 (마디 ${left[0]}, 길 ${left[1]}, 가운데 물 ${wetWas}→${t.isWater(...c.mid)})`);
    }
  }
  return out;
}

/**
 * 짓는 시험 (콘솔 bridgeWorkTest()): 첫 자리에 다리를 놓아 공정이 끝까지 가는 것을 본다.
 * 멈춘 때·이은 때를 바깥(main)에서 걸 수 있게 큰물과 저장은 함수로 받는다. 놓은 것은 치운다.
 */
export function bridgeWorkTest(sys: BridgeSystem, pf: Pathfinder, t: Terrain, half: number, h: { flood(on: boolean): void; reload(): string | null; frame(dt: number): void; men(): number }) {
  const bad: string[] = [], stages: string[] = [];
  let spot: { id: number; mid: P2 } | null = null;
  for (const c of t.channels() ?? []) {
    for (let k = 2; k + 2 < c.pts.length && !spot; k += 3) {
      const [x, z] = c.pts[k], a = Math.atan2(c.pts[k + 1][0] - c.pts[k - 1][0], -(c.pts[k + 1][1] - c.pts[k - 1][1]));
      if (Math.abs(x) > half - 80 || Math.abs(z) > half - 80) continue;
      const q = sys.crossing([x, z], [Math.cos(a), Math.sin(a)], 2.5);
      if (q.why) continue;
      const L = q.wet / 2 + 22, cp = sys.planRoad([[x - Math.cos(a) * L, z - Math.sin(a) * L], [x + Math.cos(a) * L, z + Math.sin(a) * L]], 'medium', ['namu']);
      if (cp?.ok && cp.crosses.length === 1 && cp.crosses[0].pick!.kind === 'namu') { const o = cp.crosses[0].pick!; spot = { id: sys.build(o.kind, o.a, o.b, false), mid: q.mid }; }
    }
    if (spot) break;
  }
  if (!spot) return { stages, bad, men: 0 };
  const { id, mid } = spot, get = () => sys.get(id)!;
  let men = 0, reloaded = false, flooded = false, last = -1;
  for (let i = 0; i < 4000 && get() && !sys.done(get()); i++) {
    const b = get(), q = sys.status(b);
    if (stages[stages.length - 1] !== q.name) stages.push(q.name);
    if (q.total < last - 1e-6) bad.push(`진행이 뒤로 감 ${last.toFixed(3)}→${q.total.toFixed(3)}`);
    last = q.total;
    if (t.deckAt(...mid)) { bad.push(`${q.name}: 짓는 중에 바닥이 있음`); break; }
    if (!flooded && sys.stages(b)[b.stage!].st.at === 'water') {
      flooded = true; h.flood(true);
      sys.update(5); if (sys.status(b).stop !== 'flood' || sys.status(b).total !== last) bad.push('큰물에도 물일이 이어짐');
      h.flood(false);
    }
    if (!reloaded && q.name === '널판 깔기' && q.placed > 2) {
      reloaded = true;
      const why = h.reload(), n = get() && sys.status(get());
      if (why || !n || n.name !== q.name || n.placed !== q.placed) { bad.push(`불러오면 공사가 이어지지 않음 (${why ?? `${n?.name} ${n?.placed}`})`); break; }
    }
    sys.update(3); h.frame(0.5); men = Math.max(men, h.men());
  }
  if (!get() || !sys.done(get())) bad.push('다 지어지지 않음');
  else {
    if (!t.deckAt(...mid)) bad.push('다 지었는데 바닥이 없음');
    const S = sys.shape(id)!, p = pf.find(S.a[0] - S.dir[0] * 3, S.a[1] - S.dir[1] * 3, S.b[0] + S.dir[0] * 3, S.b[1] + S.dir[1] * 3, 'foot', true);
    if (!p) bad.push('다 지었는데 못 건넘');
  }
  if (!men) bad.push('일꾼이 없음');
  if (!flooded || !reloaded) bad.push('큰물이나 불러오기를 재지 못함');
  sys.remove(id);
  return { stages, bad, men };
}
