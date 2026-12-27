import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { bridgeDef } from '../data/bridges';
import { CROSSINGS } from '../data/crossings';
import type { BridgeShape } from '../entities/BridgeGeom';
import type { UnitStateData } from '../entities/Unit';
import type { BridgeSystem } from './BridgeSystem';
import type { Pt } from './Pathfinder';

const L = CROSSINGS.lane;
type End = 0 | 1;
interface Wait { id: number; seen: number; held: boolean }
interface Lane {
  id: number; S: BridgeShape;
  /** 다리머리(0 = a, 1 = b)마다 기다리는 수레, 온 차례대로 */
  queue: [Wait[], Wait[]];
  /** 건널 차례를 받은 수레 (다리 위거나 곧 오를) */
  pass: Map<number, { end: End; at: number; on: boolean }>;
  /** 지난번에 들어선 쪽 · 그쪽에서 이어 건넌 수 */
  last: End; run: number;
}

/**
 * 한 줄 다리(data/bridges twoLane이 거짓이고 수레가 건너는 다리)에서 수레가 비켜 주기.
 * 다리에는 한쪽에서 온 수레만 오른다. 맞은편 수레는 다리 앞 길가로 비켜 서서 줄을 서고,
 * 양쪽이 다 기다리면 batch대씩 번갈아 건넌다. 사람은 비켜 지나므로 막지 않는다.
 * 줄과 차례는 저장하지 않는다 — 불러오면 서 있는 자리에서 다시 정한다.
 */
export class BridgeTraffic implements System {
  readonly name = 'bridgeTraffic';
  private lanes = new Map<number, Lane>();
  private t = 0;
  /** 비켜 설 만한 자리인가 */
  free: (x: number, z: number) => boolean = () => true;

  constructor(private state: GameState, private bridges: BridgeSystem) {}

  /** 다리가 바뀌었다 */
  sync() {
    const keep = new Map<number, Lane>();
    for (const b of this.bridges.list) {
      const d = bridgeDef(b.kind), S = this.bridges.shape(b.id);
      if (d.twoLane || !d.cart || !S || !this.bridges.done(b)) continue;
      const old = this.lanes.get(b.id);
      keep.set(b.id, old && old.S === S ? old : { id: b.id, S, queue: [[], []], pass: new Map(), last: 0, run: 0 });
    }
    this.lanes = keep;
  }

  update(dt: number) {
    this.t += dt;
    if (!this.lanes.size) return;
    const carts = this.state.units.filter((u) => u.vehicle), byId = new Map(carts.map((u) => [u.id, u]));
    for (const l of this.lanes.values()) {
      for (const q of l.queue) for (let i = q.length - 1; i >= 0; i--) if (this.t - q[i].seen > L.forget || !byId.has(q[i].id)) q.splice(i, 1);
      for (const [id, p] of l.pass) {
        const u = byId.get(id), on = !!u && inside(l.S, u.x, u.z, p.on ? L.clear : 0);
        if (on) p.on = true;
        else if (!u || p.on || this.t - p.at > L.hurry) l.pass.delete(id);
      }
      // 불러온 뒤 다리 위에 있던 수레
      for (const u of carts) if (!l.pass.has(u.id) && inside(l.S, u.x, u.z, 0)) l.pass.set(u.id, { end: l.pass.values().next().value?.end ?? l.last, at: this.t, on: true });
    }
  }

  /** 앞에 한 줄 다리가 있으면 서야 할 자리 (그냥 가도 되면 null). pts[i] = 다음 꼭짓점 */
  hold(u: UnitStateData, pts: Pt[], i: number): Pt | null {
    for (const l of this.lanes.values()) {
      const { a, b, len } = l.S;
      if (Math.min(Math.hypot(u.x - a[0], u.z - a[1]), Math.hypot(u.x - b[0], u.z - b[1])) > L.see + len || l.pass.has(u.id)) continue;
      // 비켜 서느라 지나친 꼭짓점은 건너뛴다
      const g = Math.hypot(u.x - a[0], u.z - a[1]) < Math.hypot(u.x - b[0], u.z - b[1]) ? a : b;
      while (i < pts.length - 1 && Math.hypot(g[0] - u.x, g[1] - u.z) < L.stop + L.turn && (pts[i][0] - u.x) * (g[0] - u.x) + (pts[i][1] - u.z) * (g[1] - u.z) < 0) i++;
      // 비켜 선 자리가 아니라 길 위에서 잰다
      const [x, z] = onPath(pts[Math.max(0, i - 1)], pts[i], u.x, u.z), e = entry(l.S, x, z, pts, i);
      if (!e) continue;
      const q = l.queue[e.end], other = l.queue[1 - e.end];
      let w = q.find((x) => x.id === u.id);
      if (!w) { w = { id: u.id, seen: this.t, held: false }; q.push(w); }
      w.seen = this.t;
      const k = q.indexOf(w);
      if (k === 0 && e.d <= L.ask && this.may(l, e.end, other)) {
        q.shift();
        l.run = l.last === e.end ? l.run + 1 : 1; l.last = e.end;
        l.pass.set(u.id, { end: e.end, at: this.t, on: false });
        return null;
      }
      // 앞 수레가 차례를 받았어도 다리에 오를 때까지는 그 자리를 비워 둔다
      let ahead = 0;
      for (const p of l.pass.values()) if (p.end === e.end && !p.on) ahead++;
      const stop = L.stop + (k + ahead) * L.gap;
      w.held = e.d <= stop + L.turn;
      if (!w.held) return null;
      // 길 오른쪽으로 비켜 선다 (막힌 자리면 길 위)
      const [px, pz, dx, dz] = before(l.S, x, z, pts, i, Math.max(0, e.d - stop)), sx = px - dz * L.side, sz = pz + dx * L.side;
      if (e.d < stop) return [u.x, u.z];
      return this.free(sx, sz) ? [sx, sz] : [px, pz];
    }
    return null;
  }

  private may(l: Lane, end: End, other: Wait[]) {
    for (const [id, p] of l.pass) {
      if (p.end !== end) return false;
      const u = this.state.units.find((x) => x.id === id), g = end ? l.S.b : l.S.a;
      if (u && (!p.on || Math.hypot(u.x - g[0], u.z - g[1]) < L.follow)) return false;
    }
    return !(other.some((w) => w.held) && l.last === end && l.run >= L.batch);
  }

  /** 다리 앞에 서서 기다리는 수레 수 [a쪽, b쪽] */
  waiting(id: number): [number, number] {
    const l = this.lanes.get(id);
    return l ? [l.queue[0].filter((w) => w.held).length, l.queue[1].filter((w) => w.held).length] : [0, 0];
  }
  /** 시험·디버그: 지금 다리에 오른 수레의 쪽 */
  passing(id: number) { return [...(this.lanes.get(id)?.pass.entries() ?? [])].map(([u, p]) => ({ id: u, end: p.end, on: p.on })); }
  /** 이 수레는 다리 앞에서 기다리는 중인가 */
  holds(id: number) { for (const l of this.lanes.values()) for (const q of l.queue) if (q.some((w) => w.id === id && w.held)) return true; return false; }
}

/** 다리 바닥(길이로 pad만큼 넉넉히) 위인가 */
function inside(S: BridgeShape, x: number, z: number, pad: number) {
  const u = x - S.a[0], v = z - S.a[1], s = u * S.dir[0] + v * S.dir[1];
  return s >= -pad && s <= S.len + pad && Math.abs(-u * S.dir[1] + v * S.dir[0]) <= S.hw + (pad ? 1 : 0);
}

/** 점에서 가장 가까운 선분 위 자리 */
function onPath(p: Pt, q: Pt, x: number, z: number): Pt {
  const u = q[0] - p[0], v = q[1] - p[1], n = u * u + v * v, f = n > 1e-9 ? Math.max(0, Math.min(1, ((x - p[0]) * u + (z - p[1]) * v) / n)) : 0;
  return [p[0] + u * f, p[1] + v * f];
}

/** 남은 경로가 다리에 오르는 곳까지의 거리와 어느 쪽 끝인가 */
function entry(S: BridgeShape, x: number, z: number, pts: Pt[], i: number): { d: number; end: End } | null {
  let d = 0;
  for (let k = i; k < pts.length && d < L.see; k++) {
    const [bx, bz] = pts[k], n = Math.hypot(bx - x, bz - z), m = Math.max(1, Math.ceil(n / 0.5));
    for (let q = 1; q <= m; q++) {
      const px = x + ((bx - x) * q) / m, pz = z + ((bz - z) * q) / m;
      if (S.on(px, pz)) return { d: d + (n * q) / m, end: (px - S.a[0]) * S.dir[0] + (pz - S.a[1]) * S.dir[1] < S.len / 2 ? 0 : 1 };
    }
    d += n; x = bx; z = bz;
  }
  return null;
}
/** 경로를 따라 d만큼 간 점과 그 자리의 방향 (다리 쪽을 본다) */
function before(S: BridgeShape, x: number, z: number, pts: Pt[], i: number, d: number): [number, number, number, number] {
  let ux = 0, uz = 0;
  for (let k = i; k < pts.length; k++) {
    const [bx, bz] = pts[k], n = Math.hypot(bx - x, bz - z);
    if (n > 1e-6) { ux = (bx - x) / n; uz = (bz - z) / n; }
    if (n >= d) return [x + ux * d, z + uz * d, ux, uz];
    d -= n; x = bx; z = bz;
  }
  return [x, z, ux || S.dir[0], uz || S.dir[1]];
}
