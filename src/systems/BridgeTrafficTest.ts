import type { GameState } from '../core/GameState';
import { CROSSINGS } from '../data/crossings';
import type { P2 } from '../entities/BridgeGeom';
import type { UnitStateData } from '../entities/Unit';
import type { Terrain } from '../world/Terrain';
import type { BridgeSystem } from './BridgeSystem';
import type { BridgeTraffic } from './BridgeTraffic';
import type { Mover } from './Movement';
import type { Pathfinder } from './Pathfinder';
import type { RoadLink } from './RoadLink';
import type { RoadNetwork } from './RoadNetwork';

export interface TrafficSpot { mid: P2; dir: P2; ctrl: P2[]; kind: 'namu'; a: P2; b: P2 }

/** 외나무다리(한 줄)를 놓을 만한 곳. 여울이 없어 다리 없이는 못 건너는 곳을 먼저 */
export function trafficSpot(sys: BridgeSystem, roads: RoadNetwork, pf: Pathfinder, t: Terrain, half: number, hub: P2): TrafficSpot | null {
  let spare: TrafficSpot | null = null, tries = 0;
  const at: [number, number, number, number][] = [];
  for (const c of t.channels() ?? []) for (let k = 2; k + 2 < c.pts.length; k += 3) {
    const [x, z] = c.pts[k], u = c.pts[k + 1][0] - c.pts[k - 1][0], v = c.pts[k + 1][1] - c.pts[k - 1][1], n = Math.hypot(u, v) || 1;
    if (Math.abs(x) < half - 110 && Math.abs(z) < half - 110) at.push([x, z, u / n, v / n]);
  }
  at.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
  for (const [x, z, u, v] of at) {
    const dx = -v, dz = u, w = sys.crossing([x, z], [dx, dz], 3);
    if (w.why || roads.nearest(x, z, w.wet / 2 + 60)) continue;
    const L = w.wet / 2 + 45, ctrl: P2[] = [[x - dx * L, z - dz * L], [x + dx * L, z + dz * L]];
    // 마을과 수레로 이어진 쪽이 꼭 하나인 곳이 가장 좋다
    const near = ctrl.map((q) => pf.nearLand(q, hub, 'cart')), half1 = near[0] !== near[1];
    if (!half1 && spare) { if (++tries > 80) break; continue; }
    const o = sys.planRoad(ctrl, 'medium', ['namu']);
    if (!o?.ok || o.crosses.length !== 1 || o.crosses[0].pick!.kind !== 'namu') continue;
    const p = o.crosses[0].pick!, s: TrafficSpot = { mid: [x, z], dir: [dx, dz], ctrl, kind: 'namu', a: p.a, b: p.b };
    if (half1) return s;
    spare ??= s;
  }
  return spare;
}

/**
 * 한 줄 다리 시험 (콘솔 trafficTest()): 양쪽에서 수레가 n대씩 온다.
 * 마주 오르지 않는가, 모두 건너는가, 비켜 선 수레가 보이는가, 사람은 막지 않는가, 물 건너 길 연결이 다리를 따라 바뀌는가, 길이 없으면 물가에서 서는가.
 */
export function trafficTest(sys: BridgeSystem, roads: RoadNetwork, pf: Pathfinder, t: Terrain, mover: Mover, traffic: BridgeTraffic, link: RoadLink, state: GameState, half: number, hub: P2, n = 5) {
  const bad: string[] = [], info: Record<string, unknown> = {}, sp = trafficSpot(sys, roads, pf, t, half, hub);
  if (!sp) return { bad: ['시험할 자리가 없음'], info };
  const [A, B] = sp.ctrl, plan = sys.planRoad(sp.ctrl, 'medium', ['namu'])!, dt = 0.1, made: number[] = [];
  info.자리 = sp.mid.map(Math.round);
  // 걸어서도 못 건너는 곳 (물가에서 서는지 볼 자리)
  let gap: [P2, P2] | null = null;
  for (const c of t.channels() ?? []) for (let k = 2; k + 2 < c.pts.length && !gap; k += 6) {
    const [x, z] = c.pts[k], u = c.pts[k + 1][0] - c.pts[k - 1][0], v = c.pts[k + 1][1] - c.pts[k - 1][1], m = Math.hypot(u, v) || 1;
    if (Math.abs(x) > half - 110 || Math.abs(z) > half - 110 || mover.wade(x, z) !== 3) continue;
    const p: P2 = [x + (v / m) * 40, z - (u / m) * 40], q: P2 = [x - (v / m) * 40, z + (u / m) * 40];
    if (!t.isWater(...p) && !t.isWater(...q) && !pf.byLand(p, q, 'foot')) gap = [p, q];
  }
  const mk = (from: P2, k: number, cart: boolean, to: P2): UnitStateData => {
    const L = Math.hypot(to[0] - from[0], to[1] - from[1]), f = (k * 5) / L;
    return { id: state.nextUnitId++, role: 'debug', debug: true, home: -1, x: from[0] + (to[0] - from[0]) * f, z: from[1] + (to[1] - from[1]) * f, state: 'wander', timer: 0, ...(cart ? { vehicle: 'ox_cart' } : {}) } as unknown as UnitStateData;
  };
  const timed = mover.timed, units = state.units, swims = mover.swims, say = mover.onBank;
  mover.timed = false; mover.swims = () => false; mover.onBank = () => {};
  const run = (us: { u: UnitStateData; to: P2 }[], sec: number, each?: () => void) => {
    const left = new Set(us); let time = 0;
    state.units = [...units, ...us.map((q) => q.u)];
    for (; time < sec && left.size; time += dt) { mover.update(); traffic.update(dt); for (const q of left) if (mover.walk(q.u, q.to[0], q.to[1], dt)) left.delete(q); each?.(); }
    state.units = units;
    return { time, left: left.size };
  };
  try {
    // 1) 다리가 없을 때: 물가에서 선다
    let wet = 0;
    if (gap) {
      const [G, H] = gap, w = mk(G, 0, false, H);
      run([{ u: w, to: H }], 120, () => { if (mover.wade(w.x, w.z) === 3) wet++; });
      if (wet) bad.push(`길이 없는데 깊은 물에 들어감 (${wet}틱)`);
      if (!(mover.strandedFor(w.id) > CROSSINGS.deep.giveUp)) bad.push('물가에 서지 않음');
      if (mover.reachable(w, H[0], H[1])) bad.push('못 가는 곳으로 기억하지 못함');
      let d = 0; while (d < 60 && mover.wade(w.x + ((H[0] - w.x) / 80) * d, w.z + ((H[1] - w.z) / 80) * d) !== 3) d++;
      info.물가까지 = d;
    }
    // 2) 다리를 놓는다: 길 연결
    const id = sys.build('namu', sp.a, sp.b, false);
    made.push(...plan.segs.flatMap((s) => roads.commit(s.ctrl, 'medium')));
    const S0 = sys.shape(id)!, far = made.filter((m) => roads.edge(m)), ends = far.map((m) => link.joined(m));
    sys.finish(id);
    const S = sys.shape(id)!;
    info.길이 = +S.len.toFixed(1); void S0;
    const after = far.map((m) => link.joined(m));
    info.연결 = { 짓는중: ends, 다지음: after };
    if (new Set(after).size > 1) bad.push('다리를 다 지었는데 양쪽 길 연결이 다름');
    if (pf.nearLand(A, hub, 'cart') !== pf.nearLand(B, hub, 'cart')) bad.push('다리를 지었는데 수레가 한쪽에서만 마을로 감');
    if (ends.includes(false) && !ends.every((q) => !q) && after.includes(false)) bad.push('다리를 지었는데 길이 여전히 끊김');
    // 3) 양쪽에서 수레 n대씩, 사람 하나
    const carts = [...Array(n).keys()].flatMap((k) => [{ u: mk(A, k, true, B), to: B, e: 0 }, { u: mk(B, k, true, A), to: A, e: 1 }]), man = { u: mk(A, 0, false, B), to: B };
    const was = new Map<number, [number, number]>(), still = new Set<number>();
    let clash = 0, line = 0, stops = 0, manT = 0, near = Infinity;
    const r = run([...carts, man], 600, () => {
      still.clear();
      for (const { u } of carts) { const p = was.get(u.id); if (p && traffic.holds(u.id) && Math.hypot(p[0] - u.x, p[1] - u.z) < 1e-3) still.add(u.id); was.set(u.id, [u.x, u.z]); }
      const on = carts.filter((c) => S.on(c.u.x, c.u.z));
      if (new Set(on.map((c) => c.e)).size > 1) clash++;
      const q = traffic.waiting(id); line = Math.max(line, q[0] + q[1]); if (q[0] + q[1]) stops++;
      if (Math.hypot(man.u.x - B[0], man.u.z - B[1]) > 0.5) manT += dt;
      // 비켜 선 수레와 마주 오는 수레 사이
      for (const c of carts) if (still.has(c.u.id)) for (const d of carts) if (d.e !== c.e && !traffic.holds(d.u.id)) near = Math.min(near, Math.hypot(c.u.x - d.u.x, c.u.z - d.u.z));
    });
    Object.assign(info, { 다건넘: +r.time.toFixed(0), 가장긴줄: line, 기다림초: +(stops * dt).toFixed(0), 사람초: +manT.toFixed(0), 스침: +near.toFixed(2) });
    if (r.left) bad.push(`${r.left}이(가) 못 건넘`);
    if (clash) bad.push(`마주 오름 ${clash}틱`);
    if (!line) bad.push('기다리는 줄이 없음');
    if (near < 1.3) bad.push(`비켜 선 수레와 부딪힘 ${near.toFixed(2)}m`);
    // 4) 혼자 오는 수레는 서지 않는다
    const one = { u: mk(A, 0, true, B), to: B }; let held = 0;
    const s = run([one], 300, () => { if (traffic.holds(one.u.id)) held++; });
    if (s.left || held) bad.push(`혼자 온 수레가 ${s.left ? '못 건넘' : `${held}틱 섬`}`);
    // 5) 허물면 다시 끊긴다
    sys.remove(id);
    const cutAgain = far.map((m) => link.joined(m));
    if (cutAgain.join() !== ends.join()) bad.push('허문 뒤 길 연결이 처음과 다름');
    if (traffic.passing(id).length) bad.push('없어진 다리에 차례가 남음');
  } finally {
    for (const m of made) if (roads.edge(m)) roads.remove(m);
    mover.timed = timed; mover.swims = swims; mover.onBank = say; state.units = units;
  }
  return { bad, info };
}
