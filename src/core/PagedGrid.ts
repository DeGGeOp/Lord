import { WORLD } from '../data/world';

type Arr = Int32Array | Uint8Array | Uint16Array | Float32Array;
const PB = 6, PS = 1 << PB, PM = PS - 1;

/**
 * n×n 격자. 작은 지도는 배열 하나(예전과 같은 셈), 큰 지도는 64×64칸 조각을 값을 쓸 때만 만든다.
 * 칸 번호는 어느 쪽이든 j × n + i 그대로라 쓰는 쪽은 다르지 않다. 값이 없는 칸은 0.
 */
export class PagedGrid<T extends Arr> {
  readonly dense: T | null;
  private pages = new Map<number, T>();
  private px: number;
  private lastK = -1;
  private last: T | undefined;
  constructor(readonly n: number, private make: new (len: number) => T, paged = n * n > WORLD.denseCells) {
    this.px = Math.ceil(n / PS);
    this.dense = paged ? null : new make(n * n);
  }
  get(c: number): number {
    if (this.dense) return this.dense[c];
    const i = c % this.n, j = (c - i) / this.n, p = this.page((j >> PB) * this.px + (i >> PB));
    return p ? p[((j & PM) << PB) | (i & PM)] : 0;
  }
  set(c: number, v: number) {
    if (this.dense) { this.dense[c] = v; return; }
    const i = c % this.n, j = (c - i) / this.n, k = (j >> PB) * this.px + (i >> PB);
    let p = this.page(k);
    if (!p) {
      if (!v) return;
      this.pages.set(k, (p = new this.make(PS * PS)));
      this.lastK = k; this.last = p;
    }
    p[((j & PM) << PB) | (i & PM)] = v;
  }
  add(c: number, v: number) { this.set(c, this.get(c) + v); }
  clear() {
    if (this.dense) this.dense.fill(0);
    else { this.pages.clear(); this.lastK = -1; this.last = undefined; }
  }
  private page(k: number): T | undefined {
    if (k !== this.lastK) { this.lastK = k; this.last = this.pages.get(k); }
    return this.last;
  }
  get bytes(): number { return this.dense ? this.dense.byteLength : this.pages.size * new this.make(1).byteLength * PS * PS; }
}
