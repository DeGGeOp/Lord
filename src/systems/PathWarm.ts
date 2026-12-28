import { WORLD } from '../data/world';
import { MOVEMENT } from '../data/movement';
import type { WorldTerrain } from '../world/WorldTerrain';
import type { Pathfinder } from './Pathfinder';

/** 처음 땅 높이 한 조각을 다른 곳(작업자)에서 만들어 받는다 */
export type AskHeight = (x: number, z: number, size: number, prio: number, done: (h: Float32Array | null) => void) => void;

/**
 * 길찾기 표 미리 만들기. 먼 길을 처음 찾을 때 굵은 칸 수만 개와 그 밑의 땅 높이를 한꺼번에 만드느라 멈칫하던 것을,
 * 고을 가운데에서 가까운 곳부터 틈날 때 조금씩 해 둔다. 값은 쓸 때 만드는 것과 같으므로 찾은 길도 같다.
 * 차례: 높이 조각을 작업자에게 받아 두고 → 둘레 조각까지 다 온 곳의 굵은 칸을 칠하고 → 고을 안은 0.5m 칸 조각까지.
 */
export class PathWarm {
  private want: { k: number; x: number; z: number; d: number }[] = [];
  private asked = new Set<number>();
  private flying = 0;
  private at = 0;
  private coarse: { x: number; z: number; d: number }[] = [];
  private fine: [number, number][] = [];
  private ci = 0;
  private cell = 0;
  private fi = 0;
  readonly size: number;

  constructor(private t: WorldTerrain, private pf: Pathfinder, private ask: AskHeight, cx: number, cz: number) {
    const L = (this.size = 64 * WORLD.cell), W = WORLD.warm, seen = new Set<number>(), R = Math.ceil(W.radius / L) + 1;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const k = t.pageKey(cx + i * L, cz + j * L);
      if (k < 0 || seen.has(k)) continue;
      seen.add(k);
      const [x, z] = t.pageAt(k), d = Math.hypot(x + L / 2 - cx, z + L / 2 - cz);
      // 굵은 칸의 기울기는 옆 조각의 높이까지 본다 → 한 줄 더 받는다
      if (d <= W.radius + L * 1.5) this.want.push({ k, x, z, d });
      if (d <= W.radius) this.coarse.push({ x, z, d });
    }
    this.want.sort((a, b) => a.d - b.d); this.coarse.sort((a, b) => a.d - b.d);
    const F = 32;
    for (let z = -W.fine; z <= W.fine; z += F) for (let x = -W.fine; x <= W.fine; x += F) if (Math.hypot(x, z) <= W.fine) this.fine.push([cx + x, cz + z]);
    this.fine.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
  }
  get done() { return this.fi >= this.fine.length; }

  /** 받을 높이 조각을 몇 개씩 부탁한다 */
  private pull() {
    while (this.flying < WORLD.warm.inflight && this.at < this.want.length) {
      const q = this.want[this.at++];
      if (this.t.hasPage(q.k) || this.asked.has(q.k)) continue;
      this.asked.add(q.k); this.flying++;
      this.ask(q.x, q.z, this.size, 1e5 + q.d, (h) => { this.flying--; if (h) this.t.adoptPage(q.k, h); });
    }
  }
  /** 이 조각과 둘레 조각의 높이가 다 왔는가 */
  private ready(x: number, z: number) {
    const L = this.size, c = L / 2;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = this.t.pageKey(x + c + i * L, z + c + j * L); if (k >= 0 && !this.t.hasPage(k)) return false; }
    return true;
  }
  /** ms 동안 (넘으면 다음 장에 이어서). near = 이 거리 안을 다 했으면 참 */
  step(ms: number, near = Infinity): boolean {
    if (this.done) return true;
    this.pull();
    const until = performance.now() + ms, K = MOVEMENT.path.coarse * 0.5, n = this.size / K;
    while (this.ci < this.coarse.length) {
      const q = this.coarse[this.ci];
      if (q.d > near) return true;
      if (!this.ready(q.x, q.z)) { if (this.at >= this.want.length && !this.flying) { this.ci++; this.cell = 0; continue; } return false; }
      for (; this.cell < n * n; this.cell++) {
        if ((this.cell & 15) === 0 && performance.now() > until) return false;
        this.pf.warmCoarse(q.x + ((this.cell % n) + 0.5) * K, q.z + (Math.floor(this.cell / n) + 0.5) * K);
      }
      this.cell = 0; this.ci++;
    }
    while (this.fi < this.fine.length) {
      if (performance.now() > until) return false;
      this.pf.warmFine(...this.fine[this.fi++]);
    }
    return true;
  }
}
