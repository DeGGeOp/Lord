import { BRIDGES, type BridgeId } from '../data/bridges';
import type { P2 } from '../entities/BridgeGeom';
import type { Terrain } from '../world/Terrain';
import type { BridgeSystem } from './BridgeSystem';
import type { Pathfinder, Pt } from './Pathfinder';
import type { RoadNetwork } from './RoadNetwork';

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
  const on = (p: Pt[] | null, S: { on(x: number, z: number): boolean }) => !!p && p.some((b, i) => i > 0 && [0, 0.25, 0.5, 0.75, 1].some((f) => S.on(p[i - 1][0] + (b[0] - p[i - 1][0]) * f, p[i - 1][1] + (b[1] - p[i - 1][1]) * f)));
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
      const p = ctrl[0], q = ctrl[1], go = (m: 'foot' | 'cart') => on(pf.find(p[0], p[1], q[0], q[1], m, true), now);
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
