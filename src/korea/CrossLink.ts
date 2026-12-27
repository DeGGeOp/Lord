import { kindName } from '../campaign/bridges';
import { addCross, isFerry } from '../campaign/cross';
import type { CampaignState, CrossSim } from '../campaign/types';
import { bridgeDef, isBridgeId } from '../data/bridges';
import type { BoatId } from '../data/ferries';
import { WATERWAYS } from '../data/waterways';
import type { BuildingState } from '../entities/Building';
import type { P2 } from '../entities/BridgeGeom';
import type { BridgeSystem } from '../systems/BridgeSystem';
import type { FerrySystem } from '../systems/FerrySystem';
import type { OpenWorld } from './OpenWorld';

/**
 * 팔도의 다리·나루(campaign CrossSim) ↔ 다스리는 고을의 실제 다리·나루.
 * 고을을 지도에 올릴 때 간추린 목록대로 놓고(build · apply), 날마다 그리고 떠날 때 실제 형편을 목록에 적는다(read). CrossSim.sid = 실제 번호.
 */
export class CrossLink {
  /** ferry = 나루를 다 된 채로 놓는다 (안 되면 까닭 글) */
  constructor(private w: OpenWorld, private bridges: BridgeSystem, private ferries: FerrySystem, private ferry: (boat: BoatId, a: P2, b: P2) => BuildingState | string) {}
  private live(q: CrossSim) { return isFerry(q) ? this.ferries.list().some((b) => b.uid === q.sid) : !!this.bridges.get(q.sid ?? -1); }

  /** 목록에 있고 지도에 없는 것을 놓는다 (fac = 적 고을). 놓을 자리가 없으면 목록에서 뺀다 */
  build(c: CampaignState, region: string, fac?: string) {
    // 새로 세운 땅: 지난번에 적어 둔 실제 번호는 버린다
    for (const q of c.cross ?? []) if (q.region === region) q.sid = undefined;
    this.lay(c, region, fac);
  }
  private lay(c: CampaignState, region: string, fac?: string) {
    const { ox, oz } = this.w.home;
    for (const q of [...(c.cross ?? [])]) {
      if (q.region !== region || !this.w.inside(region, q.x, q.z) || (q.sid != null && this.live(q))) continue;
      const id = this.put(q, [q.x - ox, q.z - oz], q.temp ? (q.owner !== c.player ? q.owner ?? undefined : undefined) : fac);
      if (id !== null) { q.sid = id; continue; }
      console.warn(`[팔도] ${q.river || '강'}의 ${kindName(q.kind)} — 실제 지도에 놓을 자리가 없어 뺍니다`);
      c.cross = c.cross!.filter((x) => x !== q);
    }
  }
  /** 그 자리에, 안 되면 물길을 따라 조금씩 옮겨 놓아 본다 */
  private put(q: CrossSim, [mx, mz]: P2, fac?: string): number | null {
    for (const o of [0, 4, -4, 8, -8, 14, -14, 22, -22]) {
      const c = this.bridges.crossing([mx - q.dz * o, mz + q.dx * o], [q.dx, q.dz], 1.5);
      if (!isBridgeId(q.kind)) {
        const b = c.wet ? this.ferry(q.kind === 'ferry_large' ? 'large' : 'small', c.a, c.b) : ''; if (typeof b === 'string') continue;
        b.faction = fac;
        return b.uid;
      }
      const p = this.bridges.option(c, bridgeDef(q.kind), undefined, true);
      const id = p.ok ? this.bridges.adopt(q.kind, p.a, p.b, { ...this.stateOf(q), ...(fac ? { faction: fac } : {}) }, q.hp, q.p) : -1;
      if (id >= 0) return id;
    }
    return null;
  }
  private stateOf(q: CrossSim) {
    const kept = Object.fromEntries(Object.entries(q.kept ?? {}).map(([r, v]) => [r, Math.round(v)]).filter(([, v]) => v));
    return { ...(q.down ? { down: { ...q.down } } : {}), ...(Object.keys(kept).length ? { kept } : {}), ...(q.flood ? { flood: q.flood } : {}), ...(q.temp ? { temp: true } : {}) };
  }

  /** 떠나 있던 동안 간추린 셈에서 바뀐 형편(낡음 · 큰물 · 걷기)을 실제 다리에 적고, 새로 생긴 것을 놓는다 */
  apply(c: CampaignState, region: string) {
    for (const q of c.cross ?? []) if (q.region === region && isBridgeId(q.kind) && this.bridges.get(q.sid ?? -1)) this.bridges.restate(q.sid!, this.stateOf(q), q.hp, q.p);
    this.lay(c, region);
  }

  /** 실제 다리와 나루 → 목록 (owner = 이 고을 주인). 짓는 중인 나루는 다 된 뒤에 */
  read(c: CampaignState, region: string, owner: string) {
    const { ox, oz } = this.w.home, seen = new Set<CrossSim>(), shore = this.w.shore(region), town = this.w.towns[region];
    const put = (sid: number, kind: CrossSim['kind'], a: P2, b: P2, w: number, depth: number, st: Partial<CrossSim>) => {
      const x = (a[0] + b[0]) / 2 + ox, z = (a[1] + b[1]) / 2 + oz, n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / n, dz = (b[1] - a[1]) / n;
      const at = (p: P2) => shore.at(p[0] + ox - town.ox, p[1] + oz - town.oz), s0 = at(a), s1 = at(b);
      let q = c.cross?.find((e) => e.region === region && e.sid === sid && isFerry(e) === !isBridgeId(kind));
      q ??= addCross(c, { kind, region, owner, x, z, dx, dz, w, depth, river: this.w.t.river(x, z).name, made: c.last, hp: 1, sid });
      Object.assign(q, { kind, owner, x, z, dx, dz, w, depth, hp: 1, p: undefined, down: undefined, kept: undefined, temp: undefined, sides: s0 >= 0 && s1 >= 0 && s0 !== s1 ? [s0, s1] : undefined, ...st });
      seen.add(q);
    };
    for (const b of this.bridges.list) {
      const S = this.bridges.shape(b.id); if (!S) continue;
      put(b.id, b.kind, b.a, b.b, S.s1 - S.s0, S.depth, {
        hp: this.bridges.done(b) ? this.bridges.ratio(b) : b.down ? 0 : 1, ...(b.stage !== undefined ? { p: this.bridges.status(b).total } : {}), ...(b.down ? { down: { ...b.down } } : {}),
        ...(b.kept ? { kept: { ...b.kept } } : {}), ...(b.flood ? { flood: b.flood } : {}), ...(b.temp ? { temp: true, owner: b.faction ?? c.player } : {}),
      });
    }
    const t = this.w.terrain;
    for (const b of this.ferries.list()) {
      const S = this.ferries.shape(b); if (!S || b.status !== 'complete') continue;
      const mx = (S.a[0] + S.b[0]) / 2, mz = (S.a[1] + S.b[1]) / 2;
      put(b.uid, S.boat.id === 'large' ? 'ferry_large' : 'ferry', S.a, S.b, S.len, Math.max(WATERWAYS.ford.depth, t.waterY(mx, mz) - t.groundAt(mx, mz)), {});
    }
    // 실제 지도에서 없어진 것
    c.cross = (c.cross ?? []).filter((q) => q.region !== region || q.sid == null || seen.has(q));
  }
}
