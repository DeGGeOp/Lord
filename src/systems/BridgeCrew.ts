import { BRIDGE_WORK as K } from '../data/bridgeStages';
import type { BridgeShape } from '../entities/BridgeGeom';
import type { BridgeSite, BridgeSystem } from './BridgeSystem';
import { FortCrew, type CrewWant } from './FortCrew';
import type { FortSystem } from './FortSystem';

/** 물일에 쓰는 작은 배 (그림만): 깊은 물의 기둥 곁으로 일꾼을 태우고 간다 */
export interface WorkBoat { id: number; x: number; z: number; y: number; rot: number; on: boolean }

/**
 * 다리 공사 인부 (그림만 — 저장하지 않는다). 성벽 인부와 같은 동작과 들것을 쓰고 자리만 다르다:
 * 얕은 물은 걸어 들어가고, 깊으면 배를 타고, 바닥이 깔리면 그 위에서 일한다.
 */
export class BridgeCrew extends FortCrew {
  protected nextId = -970000;
  max = K.men * 2 + 4;
  boats: WorkBoat[] = [];
  /** 물이 튄 자리 */
  onSplash: (x: number, z: number, size: number) => void = () => {};
  private wet = new Map<number, number>();
  private splashT = 0;
  private step = 0;
  constructor(private sys: BridgeSystem, fort: FortSystem, private bed: (x: number, z: number) => number, private waterAt: (x: number, z: number) => number) { super(fort); }

  has(id: number) { return id <= -970000; }
  reset() { super.reset(); this.boats = []; this.wet.clear(); }

  private to(S: BridgeShape, s: number, v: number): [number, number] { return [S.a[0] + S.dir[0] * s - S.dir[1] * v, S.a[1] + S.dir[1] * s + S.dir[0] * v]; }
  private local(S: BridgeShape, x: number, z: number): [number, number] { const dx = x - S.a[0], dz = z - S.a[1]; return [dx * S.dir[0] + dz * S.dir[1], -dx * S.dir[1] + dz * S.dir[0]]; }

  /** 인부의 발 높이: 깔린 바닥 위 · 배 위 · 물 밑바닥 (다리 공사와 상관없으면 null) */
  footY(x: number, z: number): number | null {
    const boat = this.boats.find((q) => q.on && Math.hypot(q.x - x, q.z - z) < 2.1);
    if (boat) return boat.y + 0.12;
    for (const b of this.sys.list) {
      const S = this.sys.shape(b.id);
      if (!S) continue;
      const [s, v] = this.local(S, x, z);
      if (s < 0 || s > S.len || Math.abs(v) > S.hw + 0.1) continue;
      if (this.sys.floored(b, s)) return S.yAt(x, z);
    }
    // 물에서는 가슴 아래까지만 잠긴다 (배에서 내려 물가로 나올 때도)
    const w = this.waterAt(x, z), g = this.bed(x, z);
    return w > g ? Math.max(g, w - K.sink) : null;
  }
  /** 젖은 높이 (발에서 m) — 물에서 나와도 한동안 젖어 있다 */
  wetOf(id: number): number { const w = this.wet.get(id); return w === undefined ? 0 : Math.min(1.1, w); }

  update(dt: number) {
    this.step = dt;
    super.update(dt);
    if ((this.splashT += dt) < 0.45) return;
    this.splashT = 0;
    const seen = new Set<number>();
    for (const u of this.units) {
      seen.add(u.id);
      const deep = this.waterAt(u.x, u.z) - (this.footY(u.x, u.z) ?? Infinity);
      if (deep > 0.05) { this.wet.set(u.id, Math.max(deep, this.wet.get(u.id) ?? 0)); if (u.id % 3 === Math.floor(this.t * 2) % 3) this.onSplash(u.x, u.z, 0.3); }
      else { const w = (this.wet.get(u.id) ?? 0) - 0.02; if (w > 0) this.wet.set(u.id, w); else this.wet.delete(u.id); }
    }
    for (const id of this.wet.keys()) if (!seen.has(id)) this.wet.delete(id);
  }

  protected collect(want: CrewWant) {
    for (const q of this.boats) if (!this.sys.sites.some((s) => s.id === q.id && s.deep && s.st.at === 'water')) q.on = false;
    this.boats = this.boats.filter((q) => q.on);
    // 부대가 헐 때는 병사들이 직접 한다 (임시 다리는 따라온 일꾼이 놓는다)
    this.sys.sites.forEach((s, i) => { if (s.by === undefined || s.job === 'build') this.spot(s, i, want); });
  }

  protected out(x: number, z: number): [number, number] {
    let best: [number, number] | null = null, bd = Infinity;
    for (const b of this.sys.list) {
      const S = this.sys.shape(b.id);
      if (!S) continue;
      for (const [s, g] of [[0, -1], [S.len, 1]] as const) { const p = this.to(S, s + g * 5, 1.5), d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; best = p; } }
    }
    return best ?? [x + 5, z + 5];
  }

  private spot(q: BridgeSite, i: number, out: CrewWant) {
    const S = q.shape, c = q.piece, st = q.st, H = S.hw;
    if (!c) return;
    const put = (k: string, s: number, v: number, act: string, fs: number, fv: number) => { const [x, z] = this.to(S, s, v), [fx, fz] = this.to(S, fs, fv); out.set(`${i}:${k}`, { x, z, act, fx, fz }); };
    // 가까운 물가 (a 쪽 −1, b 쪽 +1)
    const side = c.s < S.len / 2 ? -1 : 1, head = side < 0 ? 0 : S.len, n = K.men - (st.load ? 2 : 0);
    if (st.at === 'water' && q.deep) {
      let b = this.boats.find((o) => o.id === q.id);
      const goal = this.to(S, Math.max(S.s0 + 1, Math.min(S.s1 - 1, c.s + 1.5)), Math.max(-H, Math.min(H, c.v)) * 0.4 + (c.v < 0 ? -1 : 1) * (H + 1.1));
      if (!b) {
        const p = this.to(S, S.s0 + 1.2, H + 1.4);
        b = { id: q.id, x: p[0], z: p[1], y: S.water, rot: Math.atan2(S.dir[0], S.dir[1]) + Math.PI / 2, on: true };
        this.boats.push(b);
      }
      // 셋이 다 타면 노를 저어 간다
      const aboard = [0, 1, 2].every((k) => { const m = this.unitAt(`${i}:w${k}`); return m && Math.hypot(m.x - b.x, m.z - b.z) < 2; });
      const d = Math.hypot(goal[0] - b.x, goal[1] - b.z), mv = aboard && d > 0.3 ? Math.min(d, 0.9 * this.step) : 0;
      if (mv) { b.x += ((goal[0] - b.x) / d) * mv; b.z += ((goal[1] - b.z) / d) * mv; }
      const [cx, cz] = this.to(S, c.s, c.v), ax = Math.sin(b.rot), az = Math.cos(b.rot);
      for (let k = 0; k < 3; k++) out.set(`${i}:w${k}`, { x: b.x + ax * (k - 1) * 0.95, z: b.z + az * (k - 1) * 0.95, act: d < 1 ? st.acts[k % st.acts.length] : k === 1 ? 'pull' : 'stand', fx: cx, fz: cz });
      if (st.load) this.haulTo(S, side, i, head, st.load, out);
      return;
    }
    if (st.at === 'bank' || c.s < 0.2 || c.s > S.len - 0.2) {
      for (let k = 0; k < n; k++) { const v = (k % 2 ? 1 : -1) * (H + 0.55), s = head - side * (0.3 + (k >> 1) * 1.1); put(`b${k}`, s, v, st.acts[k % st.acts.length], s, v * 0.4); }
      if (st.load) this.haulTo(S, side, i, head, st.load, out);
      return;
    }
    if (st.at === 'water') {
      // 얕은 물: 부재 곁에 둘러선다
      for (let k = 0; k < n; k++) {
        // 걸쳐 놓는 통나무는 바깥에서 받든다 (다리 밑에 들어가면 머리가 끼인다)
        const v = st.move === 'slide' ? (k % 2 ? 1 : -1) * (H + 0.65) : c.v + [(c.v < 0 ? -1 : 1) * 0.85, (c.v < 0 ? 1 : -1) * 0.95, 0.3, -0.4, 0.2][k], s = c.s + [0.15, 0.2, -0.95, 0.95, -1.6][k];
        put(`w${k}`, Math.max(-0.5, Math.min(S.len + 0.5, s)), v, st.acts[k % st.acts.length], c.s, c.v);
      }
      if (st.load) this.haulTo(S, side, i, side < 0 ? S.s0 : S.s1, st.load, out);
      return;
    }
    // 바닥 위: 깔린 데까지 가서 앞을 본다
    const b = this.sys.get(q.id)!, back = st.deck ? c.s : c.s + 0.3;
    for (let k = 0; k < n; k++) {
      let s = back - 0.75 - (k > 1 ? 1.2 : 0); const v = ((k % 2 ? 1 : -1) * Math.max(0.3, H - 0.65)) * (k > 1 ? 0.5 : 0.8);
      if (s > 0 && !this.sys.floored(b, s)) s = Math.max(-0.6, s - 0.8);
      put(`d${k}`, Math.max(-0.8, s), v, st.acts[k % st.acts.length], c.s, st.deck ? v : c.v);
    }
    if (st.load) this.haulTo(S, -1, i, Math.max(0, back - 2.6), st.load, out);
  }
  /** 들것: 물가 바깥에서 싣고 s까지 (다리 줄을 따라) */
  private haulTo(S: BridgeShape, side: number, i: number, s: number, load: 'stone' | 'earth', out: CrewWant) {
    const [x, z] = this.to(S, s, 0);
    this.carry(i, { x, z, nx: S.dir[0] * side, nz: S.dir[1] * side }, 0.8, 9 + Math.abs(s - (side < 0 ? 0 : S.len)), load, out);
  }
}
