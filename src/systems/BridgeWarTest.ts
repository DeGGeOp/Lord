import type { GameState } from '../core/GameState';
import { bridgeDef, type BridgeId } from '../data/bridges';
import type { BuildingState } from '../entities/Building';
import type { BridgeShape, P2 } from '../entities/BridgeGeom';
import type { SquadState } from '../entities/Squad';
import type { UnitStateData } from '../entities/Unit';
import type { BridgeSystem } from './BridgeSystem';
import type { BridgeWar } from './BridgeWar';
import type { LaidBridge } from './BridgeTest';
import type { CombatSystem } from './CombatSystem';
import type { FerryPlan, FerrySystem } from './FerrySystem';
import type { MilitarySystem } from './MilitarySystem';
import type { Pathfinder } from './Pathfinder';

interface Hooks {
  /** 싸움에 드는 시스템만 한 틱 */
  step(dt: number): void;
  lay(kind: BridgeId, o: { from?: P2; far?: number; wet?: [number, number] }): LaidBridge | null;
  lift(L: LaidBridge): void;
  ferry(p: FerryPlan): BuildingState | string;
  unferry(uid: number): void;
  spots(): FerryPlan[];
}

/**
 * 다리 전쟁 시험 (콘솔 warTest()): 다리를 지키는 쪽이 들판보다 유리한가, 헐고 태우는 시간이 다리마다 다른가,
 * 적이 나루를 빼앗아 건너는가, 배를 감추면 못 쓰는가, 임시 다리를 놓아 건너는가(연구 전에는 안 됨), 깊은 물을 헤엄치지 않는가.
 * 부대와 다리는 끝나면 모두 치운다. games = 싸움을 되풀이하는 수
 */
export function warTest(war: BridgeWar, sys: BridgeSystem, ferries: FerrySystem, mil: MilitarySystem, combat: CombatSystem, pf: Pathfinder, state: GameState, h: Hooks, games = 6) {
  const bad: string[] = [], out: { bad: string[]; [k: string]: unknown } = { bad }, dt = 0.1, units0 = state.units, squads0 = state.squads, tech = war.tech, timber = war.timber, say = war.say;
  let swam = 0, part = '';
  const wet: Record<string, number> = {}, dry = new Set<number>();
  const run = (sec: number, stop: () => boolean) => {
    let s = 0;
    for (; s < sec && !stop(); s += dt) { h.step(dt); for (const q of state.squads) for (const id of q.members) { const u = state.unit(id); if (!u || ferries.aboard(id)) continue; if (war.wade(u.x, u.z) !== 3) dry.add(id); else if (dry.has(id)) { swam++; wet[part] = (wet[part] ?? 0) + 1; } } }
    return s;
  };
  const band = (f: string, n: number, [x, z]: P2, [dx, dz]: P2, unit = 'podol'): SquadState => {
    const id = mil.spawnBand(n, x, z, f, unit, mil.bandPerson), s = state.squads.find((q) => q.id === id)!;
    s.dirX = dx; s.dirZ = dz; return s;
  };
  const clear = () => { state.squads = []; state.units = []; war.reset(); for (let i = 0; i < 3; i++) h.step(dt); };
  const at = (S: BridgeShape, s: number, v = 0): P2 => [S.a[0] + S.dir[0] * s - S.dir[1] * v, S.a[1] + S.dir[1] * s + S.dir[0] * v];
  const dead = (s: SquadState) => !!s.rout || !s.members.length;
  // 마을 사람은 싸움에 휘말리지 않게 빼 둔다
  state.units = []; state.squads = [];
  try {
    war.tech = () => true; war.timber = () => true; war.say = () => {};

    // ── 다리 위의 싸움과 들판의 싸움 ──
    const L = h.lay('namu', { wet: [8, 30] });
    if (!L) out.싸움 = '자리 없음';
    else {
      const S = sys.shape(L.id)!, back: P2 = [-S.dir[0], -S.dir[1]], score = { bridge: 0, field: 0 }, lost = { bridge: [0, 0], field: [0, 0] };
      let most = 0;
      for (let g = 0; g < games; g++) for (const how of ['bridge', 'field'] as const) {
        part = how;
        const post = how === 'bridge' ? at(S, S.len + 3.5) : at(S, -9), D = band('player', 10, post, back), A = band('enemy', 10, at(S, how === 'bridge' ? -11 : -27), S.dir);
        [D.x, D.z] = post;
        mil.attack(A.id, 'squad', D.id);
        const n = [D.members.length, A.members.length];
        const s = run(150, () => {
          const on = A.members.map((id) => state.unit(id)!).filter((u) => S.on(u.x, u.z) && combat.fighting(u.id));
          if (how === 'bridge') most = Math.max(most, on.length);
          return dead(D) || dead(A);
        });
        if (dead(A) && !dead(D)) score[how]++;
        lost[how][0] += n[0] - D.members.length; lost[how][1] += n[1] - A.members.length;
        if (s >= 150) bad.push(`${how === 'bridge' ? '다리' : '들판'} 싸움이 끝나지 않음 (${D.members.length}:${A.members.length})`);
        clear();
      }
      out.싸움 = { 다리: `${score.bridge}/${games}`, 들판: `${score.field}/${games}`, 잃은사람: lost, 다리위: most };
      if (score.bridge <= score.field && score.bridge < games) bad.push(`다리를 지켜도 유리하지 않음 (다리 ${score.bridge}, 들판 ${score.field})`);
      h.lift(L);
    }

    // ── 헐기와 태우기 ──
    const cut: Record<string, number> = {}, burn: Record<string, string> = {};
    for (const kind of ['seop', 'namu', 'dolneol', 'hongye'] as const) {
      const B = h.lay(kind, {}), d = bridgeDef(kind);
      part = kind;
      if (!B) { cut[d.name] = -1; continue; }
      const S = sys.shape(B.id)!, Q = band('enemy', 8, at(S, -8), S.dir), why = war.order([Q.id], 'cut', B.id);
      if (why) bad.push(`${d.name} 헐기: ${why}`);
      // 돌다리는 오래 걸리므로 하는 빠르기로 셈한다
      const far = run(60, () => !!sys.get(B.id)?.down), b = sys.get(B.id);
      cut[d.name] = b?.down ? Math.round(far) : b?.take?.work ? Math.round(far / b.take.work) : -1;
      clear();
      if (b?.take) { b.take.work = 0; sys.stopTake(b.id); }
      if (b?.down) { sys.relay(B.id); sys.finish(B.id); }
      const F = band('enemy', 8, at(S, -8), S.dir), no = war.order([F.id], 'burn', B.id);
      if (!d.fire) { if (!no) bad.push(`${d.name}이 탐`); }
      else {
        const lit = run(60, () => !!sys.get(B.id)?.burn), shut = run(60, () => !sys.open(sys.get(B.id)!)), gone = run(200, () => !!sys.get(B.id)?.down);
        burn[d.name] = `${lit.toFixed(0)} → ${shut.toFixed(0)} → ${gone.toFixed(0)}초`;
        if (sys.get(B.id)?.down?.why !== 'burn') bad.push(`${d.name}이 타지 않음`);
        clear();
        // 불화살: 다리머리를 지키는 부대가 있으면 멀리서 쏜다
        sys.relay(B.id); sys.finish(B.id);
        const G = band('player', 8, at(S, -3), [-S.dir[0], -S.dir[1]]), W = band('enemy', 10, at(S, S.len + 24), [-S.dir[0], -S.dir[1]], 'waeguGung');
        G.hold = true; war.order([W.id], 'burn', B.id);
        const shot = run(120, () => !!sys.get(B.id)?.burn);
        burn[`${d.name} 불화살`] = `${shot.toFixed(0)}초`;
        if (shot >= 120) bad.push(`${d.name}에 불화살이 붙지 않음`);
      }
      clear(); h.lift(B);
    }
    out.헐기 = cut; out.태우기 = burn;
    if (cut['나무 널다리'] > 0 && cut['돌 널다리'] > 0 && !(cut['나무 널다리'] * 3 < cut['돌 널다리'])) bad.push('돌다리가 나무 다리만큼 빨리 헐림');
    if (cut['돌 널다리'] > 0 && cut['홍예교'] > 0 && !(cut['돌 널다리'] < cut['홍예교'])) bad.push('홍예교가 돌 널다리보다 빨리 헐림');

    // ── 나루 ──
    part = '나루';
    const p = h.spots()[0], fy = p ? h.ferry(p) : '자리 없음';
    if (typeof fy === 'string') out.나루 = fy;
    else {
      const boatman = () => { state.units.push({ id: state.nextUnitId++, role: 'gather', home: fy.uid, x: fy.ferry!.a[0], z: fy.ferry!.a[1], state: 'idle', timer: 0, sex: 'm', age: 30, seed: 5 } as UnitStateData); h.step(dt); };
      boatman();
      const S = ferries.shape(fy)!, E = (i: 0 | 1, d: number): P2 => {
        // 선착장에서 d만큼 물러난, 걸어서 닿는 자리
        const e = S.ends[i].at, g = i ? 1 : -1;
        for (let k = d; k > 0.5; k--) for (const a of [0, 0.5, -0.5, 1, -1]) { const c = Math.cos(a), n = Math.sin(a), x = e[0] + (S.dir[0] * c - S.dir[1] * n) * g * k, z = e[1] + (S.dir[1] * c + S.dir[0] * n) * g * k; if (!war.wade(x, z) && pf.byLand(e, [x, z], 'foot')) return [x, z]; }
        return e;
      }, path = (o: string) => { const r = pf.find(...E(0, 5), ...E(1, 5), 'foot', true, o); return !!r?.some((q) => Math.hypot(q[0] - S.ends[1].at[0], q[1] - S.ends[1].at[1]) < 0.1); };
      const R: Record<string, unknown> = { 사공: ferries.crewOf(fy).length, 우리: path(''), 적: path('enemy') };
      if (!path('') || path('enemy')) bad.push('나룻배를 임자만 쓰지 않음');
      // 감추기
      war.hideBoat(fy.uid, 1); run(200, () => ferries.sideOf(fy) === 1);
      if (path('') || ferries.sideOf(fy) !== 1) bad.push('감춘 배를 탐');
      const X = band('enemy', 8, E(0, 9), S.dir);
      war.take([X.id], fy.uid); const no = run(60, () => ferries.taken(fy) || !X.bridge);
      if (ferries.taken(fy)) bad.push('건너편에 감춘 배를 빼앗김'); R.감춘배 = `${no.toFixed(0)}초 뒤 포기`;
      war.hideBoat(fy.uid, 0); run(200, () => ferries.sideOf(fy) === 0);
      war.hideBoat(fy.uid, undefined); war.take([X.id], fy.uid);
      const got = run(90, () => ferries.taken(fy)); R.빼앗기 = `${got.toFixed(0)}초`;
      if (!ferries.taken(fy)) bad.push('나룻배를 빼앗지 못함');
      else {
        if (path('') || !path('enemy')) bad.push('빼앗은 배를 적이 쓰지 못함');
        const [gx, gz] = E(1, 9); mil.moveSquad(X.id, gx, gz);
        const w0 = swam, over = run(400, () => X.members.every((id) => { const u = state.unit(id)!; return Math.hypot(u.x - gx, u.z - gz) < 9; }));
        R.건너기 = `${over.toFixed(0)}초`; if (over >= 400) bad.push('적이 빼앗은 배로 건너지 못함'); if (swam > w0) bad.push(`배를 두고 헤엄침 ${swam - w0}`);
        clear(); boatman();
        const Y = band('player', 8, E(ferries.sideOf(fy) ?? 0, 8), S.dir); war.take([Y.id], fy.uid); run(120, () => !ferries.taken(fy));
        if (ferries.taken(fy) || !path('') || path('enemy')) bad.push('배를 되찾지 못함');
      }
      out.나루 = R; clear(); h.unferry(fy.uid);

      // ── 임시 다리: 나루가 없어진 그 강 ──
      part = '임시 다리';
      const T: Record<string, unknown> = {}, Z = band('enemy', 12, E(0, 12), S.dir), [gx, gz] = E(1, 14);
      war.tech = () => false;
      if (!/나루와 배다리/.test(war.lay([Z.id], gx, gz) ?? '')) bad.push('연구 없이 임시 다리를 놓음');
      war.tech = () => true; war.timber = () => false;
      if (!/통나무/.test(war.lay([Z.id], gx, gz) ?? '')) bad.push('통나무 없이 임시 다리를 놓음');
      let wood = 0; war.timber = (_f, n, spend) => { if (spend) wood = n; return true; };
      const err = war.lay([Z.id], gx, gz);
      if (err) bad.push(`임시 다리: ${err}`);
      else {
        const id = Z.bridge!.id, B = sys.get(id)!, made = run(400, () => !!sys.get(id) && sys.done(sys.get(id)!)), S2 = sys.shape(id)!;
        T.종류 = bridgeDef(B.kind).name; T.길이 = +S2.len.toFixed(0); T.통나무 = wood; T.놓기 = `${made.toFixed(0)}초`;
        if (made >= 400) bad.push('임시 다리가 다 놓이지 않음');
        const w0 = swam, go = run(240, () => Z.members.every((m) => { const u = state.unit(m)!; return Math.hypot(u.x - gx, u.z - gz) < 12; }));
        T.건너기 = `${go.toFixed(0)}초`; if (go >= 240) bad.push('임시 다리로 건너지 못함'); if (swam > w0) bad.push(`임시 다리를 두고 헤엄침 ${swam - w0}`);
        clear();
        if (sys.get(id)?.faction) bad.push('떠난 적의 임시 다리가 우리 것이 되지 않음');
        sys.remove(id);
      }
      // 사람이 시키지 않아도: 목표가 물 건너면 스스로 길을 낸다
      const V = band('enemy', 10, E(0, 12), S.dir), H = band('player', 3, E(1, 16), [-S.dir[0], -S.dir[1]]);
      mil.attack(V.id, 'squad', H.id); clearBridges(); part = '스스로';
      const self = run(700, () => V.members.some((m) => { const u = state.unit(m)!; return (u.x - S.a[0]) * S.dir[0] + (u.z - S.a[1]) * S.dir[1] > S.len - 1; }));
      T.스스로 = `${self.toFixed(0)}초`; if (self >= 700) bad.push('물에 막힌 적이 건너오지 못함');
      out.임시다리 = T; clear(); clearBridges();
    }
    out.헤엄 = wet;
  } finally {
    clear(); state.units = units0; state.squads = squads0; war.tech = tech; war.timber = timber; war.say = say;
  }
  function clearBridges() { for (const b of [...sys.list]) if (b.temp) sys.remove(b.id); }
  return out;
}
