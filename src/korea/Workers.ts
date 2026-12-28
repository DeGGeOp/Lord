import type { KoreaPrep } from './KoreaTerrain';
import type { HeightOut, Job, NatureOut, TileOut } from './worker';

type Out = TileOut | NatureOut | HeightOut;
type Want = Extract<Job, { id: number }>;

/** 작업자 묶음: 급한 일(값이 작은 것)부터 몇 개씩만 맡긴다 */
export class Workers {
  private list: { w: Worker; busy: number }[] = [];
  private queue: { job: Want; prio: () => number; done: (o: Out) => void }[] = [];
  private wait = new Map<number, (o: Out) => void>();
  private next = 1;
  constructor(prep: KoreaPrep, private inflight: number) {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      const s = { w: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), busy: 0 };
      s.w.onmessage = (e: MessageEvent<Out>) => { s.busy--; const f = this.wait.get(e.data.id); this.wait.delete(e.data.id); f?.(e.data); };
      s.w.postMessage({ k: 'init', prep } satisfies Job);
      this.list.push(s);
    }
  }
  /** prio가 음수면 이제 필요 없는 일 (버린다) */
  ask(k: Want['k'], x: number, z: number, size: number, prio: () => number, done: (o: Out | null) => void) {
    this.queue.push({ job: { k, id: this.next++, x, z, size }, prio, done });
  }
  /** 매 프레임: 빈 작업자에게 급한 일부터 */
  pump() {
    if (!this.queue.length) return;
    const free = this.list.reduce((s, l) => s + Math.max(0, Math.ceil(this.inflight / this.list.length) - l.busy), 0);
    if (!free) return;
    const scored = this.queue.map((q) => ({ q, p: q.prio() }));
    for (const s of scored) if (s.p < 0) (s.q.done as (o: Out | null) => void)(null);
    const keep = scored.filter((s) => s.p >= 0).sort((a, b) => a.p - b.p);
    for (const s of keep.splice(0, free)) {
      const l = this.list.reduce((a, b) => (b.busy < a.busy ? b : a));
      l.busy++; this.wait.set(s.q.job.id, s.q.done); l.w.postMessage(s.q.job);
    }
    this.queue = keep.map((s) => s.q);
  }
  get pending() { return this.queue.length + this.wait.size; }
  dispose() { for (const l of this.list) l.w.terminate(); this.queue = []; this.wait.clear(); }
}
