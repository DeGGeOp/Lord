import { CROSSINGS } from '../data/crossings';
import type { GameState } from '../core/GameState';
import { type BoatId } from '../data/ferries';
import type { P2 } from '../entities/BridgeGeom';
import type { BuildingState } from '../entities/Building';
import type { UnitStateData } from '../entities/Unit';
import type { Terrain } from '../world/Terrain';
import type { FerryPlan, FerrySystem } from './FerrySystem';
import type { Mover } from './Movement';
import type { Pathfinder } from './Pathfinder';

/** 고을 안의 강 줄기에서 나루 자리를 찾는다 (가까운 것부터) */
export function ferrySpots(sys: FerrySystem, t: Terrain, half: number, boat: BoatId, most = 3): FerryPlan[] {
  const out: FerryPlan[] = [];
  for (const c of t.channels() ?? []) for (let k = 2; k + 2 < c.pts.length && out.length < most; k += 2) {
    const [x, z, w] = c.pts[k], dx = c.pts[k + 1][0] - c.pts[k - 1][0], dz = c.pts[k + 1][1] - c.pts[k - 1][1], L = Math.hypot(dx, dz) || 1;
    if (w < 10 || Math.abs(x) > half - 60 || Math.abs(z) > half - 60) continue;
    const r = w / 2 + 4, p: P2 = [x - (dz / L) * r, z + (dx / L) * r], q: P2 = [x + (dz / L) * r, z - (dx / L) * r];
    for (const [a, b] of [[p, q], [q, p]]) { const g = sys.between(boat, a, b); if (typeof g !== 'string' && g.ok) { out.push(g); break; } }
  }
  return out;
}

interface Hooks {
  build(p: FerryPlan): BuildingState | string; finish(b: BuildingState): void; remove(uid: number): void; crew(b: BuildingState, n: number): void;
  reload(): string | null;
}
/**
 * 나루 시험 (콘솔 ferryTest()): 놓고, 사공 없이는 뜨지 않고, 줄 서서 여러 번에 나눠 건너고, 달구지는 큰 배에만 타고,
 * 건너는 가운데 저장해도 물에 남는 사람이 없고, 허물면 길이 끊기는 것을 본다. 놓은 것은 치운다.
 */
export function ferryTest(sys: FerrySystem, state: GameState, mover: Mover, pf: Pathfinder, t: Terrain, half: number, h: Hooks) {
  const bad: string[] = [], info: Record<string, unknown> = {};
  const test = (boat: BoatId, cart: boolean, men: number) => {
    // 움막은 사공이 멀리 돌지 않고 닿는 물가에 (건너편만 닿으면 뒤집어 놓는다)
    const home = state.units.find((u) => u.role === 'villager' && !t.isWater(u.x, u.z)), dry = (q: FerryPlan) => { const r = home && pf.find(home.x, home.z, ...q.shape!.ends[0].at, 'foot', true); return !home || (!!r && pf.timeOf(r, 'foot', true, 1.7) < 900); };
    const spots = ferrySpots(sys, t, half, boat, 24).flatMap((q) => { if (dry(q)) return [q]; const f = sys.between(boat, q.shape!.b, q.shape!.a); return typeof f !== 'string' && f.ok && dry(f) ? [f] : []; });
    const p = spots.find((q) => { const [e, f] = q.shape!.ends, r = pf.find(...e.at, ...f.at, cart ? 'cart' : 'foot', true); return !r || pf.timeOf(r, 'foot', true, 1.7) > 300; });
    if (!p) { info[boat] = '자리 없음'; return; }
    const say = (s: string) => bad.push(`${p.shape!.boat.name}: ${s}`), S = p.shape!, mode = cart ? 'cart' : 'foot';
    // 물 양쪽에서 조금 떨어진 자리
    const far = (i: 0 | 1): P2 => { const e = S.ends[i], g = i ? 1 : -1; for (const d of [9, 7, 5, 3, 1]) { const x = e.at[0] + S.dir[0] * g * d, z = e.at[1] + S.dir[1] * g * d; if (!t.isWater(x, z) && pf.find(e.at[0], e.at[1], x, z, mode, true)) return [x, z]; } return [...e.at]; };
    const A = far(0), B = far(1), via = () => { const r = pf.find(...A, ...B, mode, true); return !!r?.some((q, i) => i && Math.hypot(q[0] - r[i - 1][0], q[1] - r[i - 1][1]) > S.len * 0.9 && Math.hypot(q[0] - S.ends[1].at[0], q[1] - S.ends[1].at[1]) < 0.1); };
    if (via()) say('나루가 없는데 뱃길이 있음');
    const b = h.build(p);
    if (typeof b === 'string') { say(`짓지 못함 ${b}`); return; }
    if (Math.hypot(b.ferry!.a[0] - S.a[0], b.ferry!.a[1] - S.a[1]) + Math.hypot(b.ferry!.b[0] - S.b[0], b.ferry!.b[1] - S.b[1]) > 0.01) say('미리보기와 다른 자리에 지어짐');
    sys.update(0.1); if (via()) say('짓는 중인데 배를 탐');
    h.finish(b); h.crew(b, 0); sys.update(0.1);
    if (via()) say('사공이 없는데 배를 탐');
    h.crew(b, 1); sys.update(0.1);
    if (!sys.crewOf(b).length) { say('사공이 배정되지 않음'); h.remove(b.uid); return; }
    if (!via()) say('배를 타는 길을 찾지 못함');
    if (!S.boat.cart && pf.find(...A, ...B, 'cart', true)?.some((q) => Math.hypot(q[0] - S.ends[1].at[0], q[1] - S.ends[1].at[1]) < 0.05)) say('작은 배에 달구지가 탐');
    const us: UnitStateData[] = Array.from({ length: men }, (_, i) => ({ id: state.nextUnitId++, role: 'test', home: undefined, x: A[0] + (i % 3) * 0.4, z: A[1] + Math.floor(i / 3) * 0.3, state: 'idle', timer: 0, sex: i % 2 ? 'f' : 'm', age: 25, seed: i * 77, vehicle: cart ? 'ox_cart' : undefined, debug: true }) as unknown as UnitStateData);
    state.units.push(...us);
    const at = new Map<number, number>(), T = (S.len / S.boat.speed + 90) * (Math.ceil((cart ? S.boat.seats * men : men) / S.boat.seats) * 2 + 2);
    let maxQ = 0, most = 0, swam = 0, saved = false, time = 0;
    const run = (goal: P2, until: number, stop?: () => boolean) => {
      const done = new Set<number>(), t1 = time + until;
      while (time < t1 && done.size < us.length && !stop?.()) {
        time += 0.1; mover.update(); sys.update(0.1);
        for (const u of us) if (!done.has(u.id) && mover.walk(u, goal[0], goal[1], 0.1)) { done.add(u.id); at.set(u.id, time); }
        const q = sys.status(b); maxQ = Math.max(maxQ, q.queue[0] + q.queue[1]); most = Math.max(most, q.aboard);
        for (const u of us) if (!sys.aboard(u.id) && t.isWater(u.x, u.z) && t.waterY(u.x, u.z) - t.groundAt(u.x, u.z) > 0.7) swam++;
      }
      return done.size === us.length;
    };
    if (!run(B, T)) say(`${us.length}명이 다 건너지 못함 (${sys.status(b).state}, 줄 ${maxQ})`);
    const trips = sys.status(b).trips, first = Math.min(...at.values()), last = Math.max(...at.values());
    if (most > S.boat.seats) say(`정원을 넘김 ${most}`);
    if (!cart && men > S.boat.seats && !maxQ) say('줄이 서지 않음');
    if (swam) say(`물속을 걸은 사람이 있음 ${swam}`);
    // 돌아오는 길, 가운데에서 저장하고 불러오기
    run(A, T, () => sys.moving(b) !== 0 && sys.status(b).aboard > 0 && Math.abs(sys.boatS(b) - S.len / 2) < S.len * 0.2);
    if (sys.moving(b) && sys.status(b).aboard) {
      saved = true;
      const on = sys.status(b).aboard, why = h.reload();
      if (why) say(`불러오기 ${why}`);
      const n = state.building(b.uid);
      if (!n?.ferry) say('불러오니 나루가 없음');
      us.splice(0, us.length, ...state.units.filter((u) => u.role === 'test'));
      const wet = state.units.filter((u) => !sys.aboard(u.id) && t.isWater(u.x, u.z) && t.waterY(u.x, u.z) - t.groundAt(u.x, u.z) > 0.7).length;
      if (wet) say(`불러오니 물에 ${wet}명`);
      if (n?.ferry && sys.status(n).aboard !== on) say(`불러오니 탄 사람 ${on} → ${sys.status(n).aboard}`);
      at.clear();
    } else say('배가 가는 가운데를 잡지 못함');
    if (us.length && !run(A, T)) say('불러온 뒤 돌아오지 못함');
    // 사공이 떠나면 길이 끊긴다 · 허물면 처음으로
    h.crew(state.building(b.uid)!, 0); for (let i = 0; i < 1200; i++) sys.update(0.1);
    if (via()) say('사공이 떠났는데 배를 탐');
    if (state.units.some((u) => sys.aboard(u.id))) say('사공이 배에서 내리지 않음');
    state.units = state.units.filter((u) => u.role !== 'test');
    h.remove(b.uid); sys.update(0.1);
    if (via()) say('허물었는데 뱃길이 있음');
    info[boat] = { 물폭: +S.len.toFixed(0), 첫손님: +first.toFixed(0), 끝손님: +last.toFixed(0), 번: trips, 줄: maxQ, 탄사람: most, 저장: saved, at: S.a.map(Math.round), 어림: +(CROSSINGS.ferry.wait + S.len / S.boat.speed).toFixed(0) };
  };
  test('small', false, 11);
  test('large', true, 2);
  return { info, bad };
}
