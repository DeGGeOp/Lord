import { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { mulberry32 } from '../core/rng';
import { WORLD } from '../data/world';
import type { Terrain } from '../world/Terrain';
import { ColliderSystem } from './ColliderSystem';
import { Occupancy } from './Occupancy';
import { Pathfinder } from './Pathfinder';
import { RoadNetwork } from './RoadNetwork';

/**
 * 조각 격자 검사 (개발자·e2e): 지금 게임의 건물과 길을 통짜 격자와 조각 격자에 똑같이 올려,
 * 막힌 칸과 길찾기 결과가 같은지 본다. 게임 상태는 바꾸지 않는다.
 */
export function pagedTest(state: GameState, land: Terrain, idsOf: ColliderSystem['idsOf'], pairs = 120) {
  // 통짜 격자는 한반도 전체를 담지 못한다 → 고을 둘레만 한 땅으로 보고 견준다 (높이는 그대로 묻는다)
  const terrain = new Proxy(land, { get(t, k) { if (k === 'size') return WORLD.home; if (k === 'half') return WORLD.home / 2; const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; } });
  const make = (cells: number) => {
    const old = WORLD.denseCells; WORLD.denseCells = cells;
    try {
      const occ = new Occupancy(terrain), roads = new RoadNetwork(state, terrain, occ, new EventBus()), pf = new Pathfinder(terrain, occ, roads), col = new ColliderSystem(state, occ);
      col.idsOf = idsOf; col.groundAt = (x, z) => terrain.heightAt(x, z); pf.colliders = col;
      for (const b of state.buildings) occ.occupy(b.uid, occ.footprint(Registry.building(b.defId), b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot));
      col.sync.update(0); roads.rebuild(); pf.sync();
      return { occ, roads, pf, col };
    } finally { WORLD.denseCells = old; }
  };
  const A = make(Infinity), B = make(0), rand = mulberry32(7), H = terrain.half - 20, out = { cells: 0, cellDiff: 0, paths: 0, found: 0, pathDiff: 0, denseMB: 0, pagedMB: 0, first: undefined as unknown };
  for (const b of state.buildings) for (let z = b.z - 30; z <= b.z + 30; z += 0.5) for (let x = b.x - 30; x <= b.x + 30; x += 0.5) {
    const c = A.pf.cellOf(x, z); if (c < 0) continue;
    out.cells++;
    if (A.pf.blockKind(c) !== B.pf.blockKind(c) || A.occ.ownerOf(c) !== B.occ.ownerOf(c) || A.roads.surfaceAt(x, z) !== B.roads.surfaceAt(x, z)) out.cellDiff++;
  }
  const home = state.buildings[0], near = (r: number) => (rand() * 2 - 1) * r;
  for (let i = 0; i < pairs; i++) {
    // 반은 마을 둘레, 반은 고을 둘레 끝까지
    const at = (): [number, number] => (i % 2 && home ? [home.x + near(60), home.z + near(60)] : [near(H), near(H)]);
    const [a, b] = at(), [c, d] = at(), p = A.pf.find(a, b, c, d, 'foot', true), q = B.pf.find(a, b, c, d, 'foot', true);
    out.paths++; if (p) out.found++;
    if (JSON.stringify(p) !== JSON.stringify(q)) { out.pathDiff++; if (!out.first) out.first = { from: [a, b], to: [c, d], dense: p, paged: q }; }
  }
  const mb = (o: typeof A) => Math.round((o.occ.bytes + o.roads.bytes + o.col.block.bytes + o.col.portal.bytes) / 1e5) / 10;
  out.denseMB = mb(A); out.pagedMB = mb(B);
  return out;
}
