import { simRandom } from '../core/simRng';
import type { UnitStateData } from '../entities/Unit';
import { FORT_RULES, fortDef } from '../data/walls';
import type { FortSite, FortSystem } from './FortSystem';

/** 들것 (두 사람이 앞뒤에서) — 그리기 자리 */
export interface Litter { x: number; z: number; rot: number; load: 'stone' | 'earth' | null; on: boolean }
export type CrewWant = Map<string, { x: number; z: number; act: string; fx: number; fz: number; litter?: number }>;
interface Man { u: UnitStateData; tx: number; tz: number; act?: string; fx?: number; fz?: number; slot: string; leave: boolean; litter?: number; delay: number }

/**
 * 성벽 공사 인부 (그림만 — 저장하지 않는다). FortSystem.sites를 보고 자리·동작을 나눈다.
 * 단계마다 동작이 다르다: 자리 표시·구덩이 = 삽질, 말뚝 = 떠받치기 둘 + 메질, 흙 다지기 = 달구질(박자 맞춤),
 * 뒤채움·쌓기 = 들것(두 사람)으로 나르기 + 돌 놓기·두드려 맞추기.
 * 공사가 멈추거나 밤이 되면 성안 쪽으로 걸어 나가 사라진다.
 */
export class FortCrew {
  units: UnitStateData[] = [];
  litters: Litter[] = [{ x: 0, z: 0, rot: 0, load: null, on: false }, { x: 0, z: 0, rot: 0, load: null, on: false }];
  private men: Man[] = [];
  protected nextId = -900000;
  protected t = 0;
  /** 화면 가까이일 때만 자세한 사람 수 */
  max = FORT_RULES.crew;
  onHit: (x: number, z: number, kind: 'clay' | 'wood' | 'stone' | 'dust') => void = () => {};
  private hitT = 0;

  constructor(private fort: FortSystem) {}
  /** 지금 필요한 자리들 */
  protected collect(want: CrewWant) { for (const [i, s] of this.fort.sites.slice(0, 2).entries()) this.plan(s, i, want); }

  reset() { this.men = []; this.units = []; for (const l of this.litters) l.on = false; }

  update(dt: number) {
    this.t += dt;
    const want: CrewWant = new Map();
    this.collect(want);
    // 자리 → 사람 (같은 자리는 같은 사람이 이어 맡는다)
    const free = this.men.filter((m) => !want.has(m.slot) || m.leave);
    for (const [slot, w] of want) {
      let m = this.men.find((q) => q.slot === slot && !q.leave);
      if (!m) {
        m = free.filter((q) => q.litter === w.litter || q.litter == null).sort((a, b) => Math.hypot(a.u.x - w.x, a.u.z - w.z) - Math.hypot(b.u.x - w.x, b.u.z - w.z))[0];
        if (m && Math.hypot(m.u.x - w.x, m.u.z - w.z) < 40) free.splice(free.indexOf(m), 1);
        else {
          if (this.men.length >= this.max + 4) continue;
          m = this.spawn(w.x, w.z, slot);
          this.men.push(m);
        }
        m.slot = slot; m.leave = false;
      }
      m.tx = w.x; m.tz = w.z; m.act = w.act; m.fx = w.fx; m.fz = w.fz; m.litter = w.litter;
    }
    for (const m of free) if (!m.leave) { m.leave = true; m.slot = ''; m.litter = undefined; const [x, z] = this.out(m.u.x, m.u.z); m.tx = x; m.tz = z; }
    const speed = 1.35;
    for (const m of this.men) {
      const u = m.u, dx = m.tx - u.x, dz = m.tz - u.z, d = Math.hypot(dx, dz);
      const arrive = m.litter != null ? 0.02 : 0.15;
      if (d > arrive) {
        const v = Math.min(d, (m.litter != null ? 3.2 : speed) * dt);
        u.x += (dx / d) * v; u.z += (dz / d) * v;
      }
      const there = d < 0.35;
      u.state = there ? 'work' : 'toNode';
      u.fortAct = m.litter != null ? 'haul' : there && !m.leave ? m.act : undefined;
      u.fx = m.fx; u.fz = m.fz;
      if (there && m.leave) m.delay = 99;
    }
    this.men = this.men.filter((m) => m.delay < 99);
    this.units = this.men.map((m) => m.u);
    // 튀는 흙·나뭇조각
    if ((this.hitT += dt) > 0.7) {
      this.hitT = 0;
      for (const m of this.men) if (m.u.state === 'work' && m.fx !== undefined && simRandom() < 0.5) {
        const a = m.u.fortAct;
        if (a === 'dig') this.onHit(m.fx, m.fz!, 'clay'); else if (a === 'ram') this.onHit(m.fx, m.fz!, 'dust'); else if (a === 'tap') this.onHit(m.fx, m.fz!, 'stone'); else if (a === 'mallet') this.onHit(m.fx, m.fz!, 'wood');
      }
    }
  }

  /** 이 자리를 맡은 사람 */
  protected unitAt(slot: string) { return this.men.find((m) => m.slot === slot && !m.leave)?.u; }
  private spawn(x: number, z: number, slot: string): Man {
    const [ox, oz] = this.out(x, z), id = this.nextId--;
    const u = { id, x: ox + (simRandom() - 0.5) * 3, z: oz + (simRandom() - 0.5) * 3, role: 'idle', state: 'toNode', timer: 0, home: 0, sex: simRandom() < 0.8 ? 'm' : 'f', age: 20 + simRandom() * 30, seed: (simRandom() * 1e9) | 0 } as unknown as UnitStateData;
    return { u, tx: x, tz: z, slot, leave: false, delay: 0 };
  }
  /** 성안 쪽으로 조금 물러난 자리 */
  protected out(x: number, z: number): [number, number] {
    const l = this.fort.lines.find((q) => { const B = this.fort.geo(q).box; return x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1; });
    if (!l) return [x + 6, z + 6];
    const n = this.fort.nearest(l, x, z), p = this.fort.at(l, n.s);
    return [p.x - p.nx * 15, p.z - p.nz * 15];
  }

  /** 자리 나누기 (s: 공사 자리, i: 몇 번째 자리) */
  private plan(s: FortSite, i: number, out: Map<string, { x: number; z: number; act: string; fx: number; fz: number; litter?: number }>) {
    const l = s.line, f = this.fort, D = fortDef(s.type), hw = D.baseW / 2, len = Math.max(1.5, s.s1 - s.s0);
    const put = (k: string, ds: number, u: number, act: string, fs: number, fu: number, litter?: number) => {
      const p = f.at(l, s.s0 + ds), q = f.at(l, s.s0 + fs);
      out.set(`${i}:${k}`, { x: p.x + p.nx * u, z: p.z + p.nz * u, act, fx: q.x + q.nx * fu, fz: q.z + q.nz * fu, litter });
    };
    const c = s.frac * len;
    // 부대 시설·해자·수리: 정해진 바깥 거리에서
    if (s.at === 'part' || s.at === 'moat' || s.at === 'repair') {
      const u = s.u ?? -(hw + 0.9), side = u > 0 ? 1 : -1;
      const A = s.act === 'dig' ? ['dig', 'dig', 'dig', 'dig'] : s.act === 'stake' ? ['mallet', 'raise', 'tap', 'raise'] : ['set', 'tap', 'set', 'tap'];
      A.forEach((a, k) => put(`p${k}`, ((k + 0.5) * len) / A.length, u + side * (k % 2 ? 1.1 : s.at === 'moat' ? -1.2 : 0.2), a, ((k + 0.7) * len) / A.length, u + (s.at === 'moat' ? 0 : -side * 0.9)));
      if (s.act !== 'stake') this.haul(s, i, u + side * 2.5, u + side * 11, s.act === 'dig' ? 'earth' : 'stone', out);
      return;
    }
    const thin = hw < 1;
    switch (s.act) {
      case 'dig':
        for (let k = 0; k < 4; k++) put(`d${k}`, Math.min(len, c + k * 0.8), (k % 2 ? 1 : -1) * (thin ? hw + 0.75 : hw * 0.45), 'dig', Math.min(len, c + k * 0.8), 0);
        break;
      case 'stake': {
        const u0 = thin ? 0 : hw - 0.2;
        // 새 말뚝을 둘이 떠받치고 하나가 메질, 하나는 다음 자리
        put('r0', Math.min(len, c + 0.45), u0 - 1.0, 'raise', c, u0); put('r1', Math.max(0, c - 0.45), u0 - 1.05, 'raise', c, u0);
        put('m', Math.max(0, c - 0.9), u0 + 0.85, 'mallet', c, u0); put('t', Math.min(len, c + 1.4), u0 + 0.9, 'dig', c + 1.2, u0);
        break;
      }
      case 'ram': {
        // 넷이 둘러서서 박자를 맞춰 다진다 (윗면에 선다 — 높이는 render가 땅을 따르므로 성벽 곁에서)
        for (let k = 0; k < 4; k++) put(`g${k}`, ((k + 0.5) * len) / 4, k % 2 ? hw * 0.35 : -hw * 0.35, 'ram', ((k + 0.5) * len) / 4, k % 2 ? hw * 0.35 - 1 : -hw * 0.35 + 1);
        this.haul(s, i, -hw - 0.8, -hw - 10, 'earth', out);
        break;
      }
      case 'lay':
        put('s0', len * 0.2, hw + 0.75, 'set', len * 0.2, hw); put('s1', len * 0.75, hw + 0.75, 'set', len * 0.75, hw); put('s2', len * 0.48, hw + 0.8, 'tap', len * 0.48, hw);
        this.haul(s, i, hw + 1.6, hw + 11, 'stone', out);
        break;
      case 'haul':
        put('g0', len * 0.3, -hw - 0.6, 'dig', len * 0.3, -hw + 0.5); put('g1', len * 0.7, -hw - 0.6, 'dig', len * 0.7, -hw + 0.5);
        this.haul(s, i, -hw - 1.2, -hw - 11, i ? 'stone' : 'earth', out);
        break;
    }
  }

  /** 들것: 두 사람이 바깥(u1)에서 싣고 와 성벽 곁(u0)에 부린다 */
  private haul(s: FortSite, i: number, u0: number, u1: number, load: 'stone' | 'earth', out: CrewWant) {
    this.carry(i, this.fort.at(s.line, (s.s0 + s.s1) / 2), u0, u1, load, out);
  }
  protected carry(i: number, p: { x: number; z: number; nx: number; nz: number }, u0: number, u1: number, load: 'stone' | 'earth', out: CrewWant) {
    const lt = this.litters[i], T = 24, t = ((this.t + i * 9) % T) / T;
    // 0~.08 싣기 · ~.5 오기 · ~.58 부리기 · ~1 가기
    const k = t < 0.08 ? 1 : t < 0.5 ? 1 - (t - 0.08) / 0.42 : t < 0.58 ? 0 : (t - 0.58) / 0.42;
    const u = u0 + (u1 - u0) * k, coming = t < 0.54;
    const dir = Math.sign(u0 - u1) * (coming ? 1 : -1);
    const x = p.x + p.nx * u, z = p.z + p.nz * u;
    lt.on = true; lt.x = x; lt.z = z; lt.rot = Math.atan2(p.nx * dir, p.nz * dir); lt.load = coming && t > 0.04 ? load : null; this.seen[i] = this.t;
    for (const [q, d] of [[0, 0.95], [1, -0.95]]) out.set(`${i}:h${q}`, { x: x + p.nx * dir * d, z: z + p.nz * dir * d, act: 'haul', fx: x + p.nx * dir * 9, fz: z + p.nz * dir * 9, litter: i });
  }
  private seen = [-9, -9];
  /** 지금 보이는 들것 (사람이 자리에 닿았을 때만) */
  shown(): Litter[] {
    return this.litters.filter((l, i) => l.on && this.t - this.seen[i] < 0.5 && this.men.filter((m) => m.litter === i && Math.hypot(m.u.x - m.tx, m.u.z - m.tz) < 0.6).length === 2);
  }
}
