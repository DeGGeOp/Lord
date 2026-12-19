import { bboxOf, type Box, type P2 } from '../core/geom';

/** 겹침 검사 대상 종류 */
export type ShapeKind =
  | 'core'   // 건물 몸채·기단·계단·굴뚝·소품 (겹침 불가)
  | 'eave'   // 처마 (겹침 허용 영역)
  | 'clear'  // 출입로 (남의 몸채 불가)
  | 'wall'   // 담장 (꺾은선 + 반두께)
  | 'road'   // 길 (꺾은선 + 반폭)
  | 'node'   // 나무·바위 (원)
  | 'plot';  // 부지 (다각형)

export interface IndexedShape {
  id: number;
  kind: ShapeKind;
  /** 주인 (건물 uid, 부지 id, 길 간선 id, 노드 id) */
  owner: number;
  /** 다각형 / 꺾은선 */
  pts: P2[];
  /** 꺾은선 반폭 (wall·road), 원 반지름 (node: pts[0]이 중심) */
  r?: number;
  /** 꺾은선이 닫혀 있는가 (담장) */
  closed?: boolean;
  /** 담장 문 구간처럼 비워 둔 곳 (꺾은선 둘레 거리 범위) — 길찾기에서 통과 */
  box: Box;
  /** 쿼리 중복 제거용 */
  mark?: number;
}

/**
 * 공간 해시: 모양들을 bucket(m) 칸에 나눠 담고, 상자 범위로 후보를 빠르게 거른다.
 * 정밀 판정은 부르는 쪽(geom.ts)이 한다.
 */
export class ShapeIndex {
  private cells = new Map<number, IndexedShape[]>();
  private byId = new Map<number, { s: IndexedShape; keys: number[] }>();
  private nextId = 1;
  private stamp = 0;

  constructor(private bucket = 8) {}

  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  private range(b: Box) {
    const k = this.bucket;
    return [Math.floor(b.x0 / k), Math.floor(b.z0 / k), Math.floor(b.x1 / k), Math.floor(b.z1 / k)];
  }

  add(kind: ShapeKind, owner: number, pts: P2[], opts: { r?: number; closed?: boolean } = {}): number {
    const pad = kind === 'node' ? opts.r ?? 0 : opts.r ?? 0;
    const s: IndexedShape = { id: this.nextId++, kind, owner, pts, r: opts.r, closed: opts.closed, box: bboxOf(pts, pad) };
    const [i0, j0, i1, j1] = this.range(s.box);
    const keys: number[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = this.key(i, j);
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, (list = []));
      list.push(s);
      keys.push(k);
    }
    this.byId.set(s.id, { s, keys });
    return s.id;
  }

  remove(id: number) {
    const e = this.byId.get(id);
    if (!e) return;
    for (const k of e.keys) {
      const list = this.cells.get(k);
      if (!list) continue;
      const i = list.indexOf(e.s);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) this.cells.delete(k);
    }
    this.byId.delete(id);
  }

  /** 주인·종류가 같은 모양 전부 지우기 */
  removeOwner(kind: ShapeKind, owner: number) {
    for (const [id, e] of [...this.byId]) if (e.s.kind === kind && e.s.owner === owner) this.remove(id);
  }

  removeKind(kind: ShapeKind) {
    for (const [id, e] of [...this.byId]) if (e.s.kind === kind) this.remove(id);
  }

  /** 상자와 bbox가 겹치는 모양들 (kinds로 거름) */
  query(b: Box, kinds?: readonly ShapeKind[]): IndexedShape[] {
    const out: IndexedShape[] = [];
    const st = ++this.stamp;
    const [i0, j0, i1, j1] = this.range(b);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const list = this.cells.get(this.key(i, j));
      if (!list) continue;
      for (const s of list) {
        if (s.mark === st) continue;
        s.mark = st;
        if (kinds && !kinds.includes(s.kind)) continue;
        if (s.box.x0 > b.x1 || s.box.x1 < b.x0 || s.box.z0 > b.z1 || s.box.z1 < b.z0) continue;
        out.push(s);
      }
    }
    return out;
  }

  all(kind?: ShapeKind): IndexedShape[] {
    const out: IndexedShape[] = [];
    for (const { s } of this.byId.values()) if (!kind || s.kind === kind) out.push(s);
    return out;
  }

  clear() { this.cells.clear(); this.byId.clear(); }
  get size() { return this.byId.size; }
}
