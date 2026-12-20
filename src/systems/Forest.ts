import type { EventBus } from '../core/EventBus';
import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { pointInPoly, pointSegDist, type P2 } from '../core/geom';
import { FOREST, logsOf } from '../data/forestry';
import type { LShape } from '../entities/BuildingColliders';
import { standing, type ResourceNode } from '../entities/ResourceNode';
import type { ColliderSystem } from './ColliderSystem';
import type { Occupancy } from './Occupancy';

/** 쓰러진 줄기 길이 (m) */
export const trunkLen = (n: ResourceNode) => FOREST.trunkLen[n.variant] * n.scale;
/** 나무 전체 높이 (쓰러질 자리 검사) */
export const treeHeight = (n: ResourceNode) => (n.variant === 0 ? 4.8 : 4.3) * n.scale;
export const fallDir = (n: ResourceNode): P2 => [Math.cos(n.fall ?? 0), Math.sin(n.fall ?? 0)];
/** 자를 곳 수 (가지치기·토막내기 — 다 자르면 원목 토막) */
export const cutsOf = (n: ResourceNode) => logsOf(n.scale);
export const mature = (n: ResourceNode) => standing(n) && n.scale >= FOREST.matureScale;

/** 줄기 위 점 (밑동에서 f = 0 ~ 1) */
export function trunkPoint(n: ResourceNode, f: number): P2 {
  const [dx, dz] = fallDir(n), L = trunkLen(n) * 0.95;
  return [n.x + dx * L * f, n.z + dz * L * f];
}

/** k번째 자를 곳: 줄기 위 점 + 옆에 서는 자리 (바라보는 점 포함) */
export function cutSpot(n: ResourceNode, k: number): { x: number; z: number; fx: number; fz: number } {
  const total = cutsOf(n);
  // 끝(가지 쪽)부터 밑동 쪽으로
  const f = 1 - (k + 0.5) / total;
  const [px, pz] = trunkPoint(n, 0.12 + f * 0.85);
  const [dx, dz] = fallDir(n);
  const side = (n.id & 1) ? 1 : -1;
  const ox = -dz * side * 0.72, oz = dx * side * 0.72;
  return { x: px + ox, z: pz + oz, fx: px, fz: pz };
}

/** 원목 토막 자리 (줄기를 따라 나란히) */
export function logSpot(n: ResourceNode): { x: number; z: number; fx: number; fz: number } {
  const [px, pz] = trunkPoint(n, 0.45);
  const [dx, dz] = fallDir(n);
  const side = (n.id & 1) ? -1 : 1;
  return { x: px - dz * side * 0.8, z: pz + dx * side * 0.8, fx: px, fz: pz };
}

/** 베러 설 자리: 쓰러질 쪽 반대편 */
export function fellSpot(n: ResourceNode): { x: number; z: number; fx: number; fz: number } {
  const [dx, dz] = fallDir(n), r = FOREST.standOff * Math.max(0.9, n.scale);
  return { x: n.x - dx * r, z: n.z - dz * r, fx: n.x, fz: n.z };
}

/**
 * 쓰러질 방향 고르기: 건물·길·다른 사람·서 있는 나무가 없는 쪽, 그중 일꾼(from) 반대쪽에 가까운 방향.
 */
export function chooseFall(n: ResourceNode, from: P2, occ: Occupancy, others: readonly { x: number; z: number }[], nodes: readonly ResourceNode[]): number {
  const F = FOREST.fall;
  const H = treeHeight(n);
  const away = Math.atan2(n.z - from[1], n.x - from[0]);
  const box = { x0: n.x - H - 1, z0: n.z - H - 1, x1: n.x + H + 1, z1: n.z + H + 1 };
  const cores = occ.index.query(box, ['core', 'wall']);
  const roads = occ.index.query(box, ['road']);
  const near = nodes.filter((m) => m !== n && standing(m) && Math.abs(m.x - n.x) < H + 1 && Math.abs(m.z - n.z) < H + 1);
  const ppl = others.filter((o) => Math.abs(o.x - n.x) < H + 1 && Math.abs(o.z - n.z) < H + 1);
  let best = away, bs = Infinity;
  for (let k = 0; k < F.dirs; k++) {
    const a = away + (k / F.dirs) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const end: P2 = [n.x + dx * H, n.z + dz * H];
    let pen = 0;
    for (let t = 1; t <= H; t += 0.5) {
      const px = n.x + dx * t, pz = n.z + dz * t;
      for (const s of cores) if (s.kind === 'wall' ? pointSegDist([px, pz], s.pts[0], s.pts[s.pts.length - 1]) < 1 : pointInPoly(px, pz, s.pts)) { pen += 10; break; }
      for (const s of roads) for (let i = 0; i + 1 < s.pts.length; i++) if (pointSegDist([px, pz], s.pts[i], s.pts[i + 1]) < (s.r ?? 1) + 0.4) { pen += 6; break; }
    }
    for (const o of ppl) if (pointSegDist([o.x, o.z], [n.x, n.z], end) < F.clear) pen += 8;
    for (const m of near) if (pointSegDist([m.x, m.z], [n.x + dx, n.z + dz], end) < 0.9) pen += 1.5;
    let da = Math.abs(a - away) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    const s = pen * 10 + da;
    if (s < bs) { bs = s; best = a; }
  }
  return best;
}

/**
 * 숲: 그루터기 충돌체(작은 원, 한 묶음)와 다시 자라기(옵션).
 */
export class ForestSystem implements System {
  readonly name = 'forest';
  private dirty = true;
  private acc = 0;
  /** 그루터기 묶음의 충돌체 번호 (건물 번호와 겹치지 않게 음수) */
  static readonly STUMP_UID = -7;

  constructor(private state: GameState, private bus: EventBus, private colliders: ColliderSystem) {
    bus.on('tree:changed', () => { this.dirty = true; });
  }

  invalidate() { this.dirty = true; }

  update(dt: number) {
    if (FOREST.regrow.enabled && (this.acc += dt) >= 1) {
      const R = FOREST.regrow;
      for (const n of this.state.nodes) {
        if (n.kind !== 'tree' || (n.state !== 'stump' && n.state !== 'sapling')) continue;
        n.grow = (n.grow ?? 0) + this.acc;
        if (n.state === 'stump' && n.grow >= R.stumpTime) { n.state = 'sapling'; n.grow = 0; this.bus.emit('tree:changed', { id: n.id, what: 'grow' }); }
        else if (n.state === 'sapling' && n.grow >= R.growTime) { n.state = 'stand'; n.grow = undefined; n.amount = n.max ?? 20; this.bus.emit('tree:changed', { id: n.id, what: 'grow' }); }
      }
      this.acc = 0;
    }
    if (!this.dirty) return;
    this.dirty = false;
    const shapes: LShape[] = [];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const n of this.state.nodes) {
      if (n.kind !== 'tree' || n.state !== 'stump') continue;
      const r = FOREST.stump.collideR * n.scale;
      shapes.push({ id: `st${n.id}`, k: 'circle', x: n.x, z: n.z, r });
      x0 = Math.min(x0, n.x - r); z0 = Math.min(z0, n.z - r); x1 = Math.max(x1, n.x + r); z1 = Math.max(z1, n.z + r);
    }
    if (!shapes.length) { this.colliders.dropStatic(ForestSystem.STUMP_UID); return; }
    const key = shapes.map((s) => s.id).join(',');
    this.colliders.setStatic(ForestSystem.STUMP_UID, key, { shapes, floors: [], portals: [], box: { x0, z0, x1, z1 } });
  }
}
