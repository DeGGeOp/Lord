import { ROAD_LOOK, roadGrade, ROAD_ORDER, type RoadGradeId } from '../../data/roads';
import { pointAt, type RoadEdge, type RoadNode } from '../../entities/Road';
import type { Terrain } from '../../world/Terrain';

/**
 * 길 메시 조각 만들기 (순수 계산 — three.js 없음).
 *
 * - 간선 몸통: 가운데선을 따라 이어진 띠 하나. 가로로 나눠 지형에 붙이고(볼록 단면·바퀴 자국),
 *   급한 곡선 안쪽은 접히지 않게 막고(마이터 제한), 양옆에 풀 띠(대로는 배수로)를 붙인다.
 * - 노드:
 *   - 끝점 → 둥근 마감
 *   - 같은 등급 두 길이 완만하게 이어짐 → 조각 없음, 두 몸통이 같은 접선을 써서 한 곡선처럼 붙는다
 *   - 그 밖(세 길 이상·급한 꺾임·등급 다름) → 교차점 다각형:
 *     길을 각도순으로 늘어놓고, 이웃한 두 길의 가장자리선 교점으로 몸통을 잘라 낼 길이를 정하고,
 *     모서리는 곡선으로 둥글게. 재질·높이는 만나는 길 중 큰 등급을 따른다.
 * - 색 얼룩은 월드 좌표 노이즈라 조각 사이에 이음매가 없다. 법선은 지형 법선.
 */

export interface Piece {
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  idx: Uint32Array;
  /** 차지하는 범위 (지형이 바뀌면 다시 만들지 판단) */
  box: [number, number, number, number];
}

type V2 = [number, number];

/** 노드에서 본 간선 하나 */
export interface Arm {
  e: RoadEdge;
  /** 노드가 간선의 시작(a)인가 끝(b)인가 */
  atA: boolean;
  /** 노드에서 길 쪽으로 나가는 방향 (짧은 현) */
  u: V2;
  w: number;
  /** 몸통을 잘라 낼 길이 */
  T: number;
}

export interface NodeLayout {
  node: RoadNode;
  kind: 'end' | 'smooth' | 'junction';
  arms: Arm[];
  /** 교차점·끝 마감의 등급 (가장 큰 것) */
  grade: RoadGradeId;
  /** smooth: 노드에서 쓰는 공통 접선 (첫 팔의 간선 진행 방향 기준) 과 마이터 배율 */
  tan?: V2;
  miter?: number;
}

/** 간선 끝 처리 (몸통 조각이 알아야 할 것) */
export interface EndInfo {
  T: number;
  /** smooth 이음: 이 끝에서 쓸 진행 방향 접선과 배율 */
  tan?: V2;
  miter?: number;
  /** 교차점으로 섞여 들어갈 등급 (없으면 섞지 않음) */
  blend?: RoadGradeId;
}

const rank = (g: RoadGradeId) => ROAD_ORDER.indexOf(g);
const maxGrade = (gs: RoadGradeId[]) => gs.reduce((a, b) => (rank(b) > rank(a) ? b : a));

// ── 노이즈 (월드 좌표, 조각 사이 이음매 없음) ──────────
function h2(i: number, j: number) {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return x - Math.floor(x);
}
function vnoise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
/** 0..1, 두 겹 */
export function noise2(x: number, z: number) {
  const k = 1 / ROAD_LOOK.noiseScale;
  return vnoise(x * k, z * k) * 0.65 + vnoise(x * k * 3.1 + 17, z * k * 3.1 - 9) * 0.35;
}

function hexRgb(c: number): [number, number, number] {
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}

/** 조각을 쌓는 버퍼 */
class Buf {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  x0 = Infinity; z0 = Infinity; x1 = -Infinity; z1 = -Infinity;
  constructor(private terrain: Terrain) {}
  get n() { return this.pos.length / 3; }
  /** y = 지면 + off */
  v(x: number, z: number, off: number, c: [number, number, number]) {
    const t = this.terrain;
    const y = Math.max(t.heightAt(x, z), 0.05) + off;
    this.pos.push(x, y, z);
    const e = 0.6;
    const nx = t.heightAt(x - e, z) - t.heightAt(x + e, z), nz = t.heightAt(x, z - e) - t.heightAt(x, z + e);
    const L = Math.hypot(nx, 2 * e, nz);
    this.nrm.push(nx / L, (2 * e) / L, nz / L);
    this.col.push(c[0], c[1], c[2]);
    if (x < this.x0) this.x0 = x; if (x > this.x1) this.x1 = x;
    if (z < this.z0) this.z0 = z; if (z > this.z1) this.z1 = z;
    return this.n - 1;
  }
  /** 격자 (rows × cols 정점이 차례로 들어 있음). 열이 진행 방향의 왼쪽(+n)으로 늘면 flip=false → 법선 +Y */
  grid(start: number, rows: number, cols: number, flip: boolean) {
    for (let r = 0; r < rows - 1; r++)
      for (let k = 0; k < cols - 1; k++) {
        const a = start + r * cols + k, b = a + 1, c = a + cols, d = c + 1;
        if (flip) this.idx.push(a, d, b, a, c, d);
        else this.idx.push(a, b, d, a, d, c);
      }
  }
  done(): Piece {
    return {
      pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), col: new Float32Array(this.col), idx: new Uint32Array(this.idx),
      box: [this.x0, this.z0, this.x1, this.z1],
    };
  }
}

/** 한 단면 정점 */
interface RowPt { x: number; z: number; off: number; crown: number; o: number }

export class RoadMesher {
  constructor(private terrain: Terrain, private lengths: (e: RoadEdge) => number[]) {}

  // ── 간선 위 기하 ────────────────────

  /** s 지점의 진행 방향 (앞뒤 0.5m 현) */
  tangentAt(e: RoadEdge, s: number): V2 {
    const acc = this.lengths(e), L = acc[acc.length - 1];
    const a = pointAt(e.pts, acc, Math.max(0, s - 0.5)), b = pointAt(e.pts, acc, Math.min(L, s + 0.5));
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  /**
   * 단면 하나 (k = 0..across, 진행 방향 기준 오른쪽(-) → 왼쪽(+)).
   * 가장자리 두 점은 들쭉날쭉 (월드 위치 노이즈 → 이웃 조각과 같은 값).
   */
  row(e: RoadEdge, s: number, tan?: V2, scale = 1): RowPt[] {
    const acc = this.lengths(e);
    const p = pointAt(e.pts, acc, s);
    const [tx, tz] = tan ?? this.tangentAt(e, s);
    const g = roadGrade(e.grade), w = g.width / 2, A = ROAD_LOOK.across;
    const nx = -tz, nz = tx;
    const out: RowPt[] = [];
    for (let k = 0; k <= A; k++) {
      const o = -w + (2 * w * k) / A;
      let x = p.x + nx * o * scale, z = p.z + nz * o * scale;
      if (k === 0 || k === A) {
        const j = this.jitter(x, z, g.look.ragged);
        const sg = k === 0 ? -1 : 1;
        x += nx * j * sg; z += nz * j * sg;
      }
      out.push({ x, z, o, off: ROAD_LOOK.lift[e.grade], crown: g.look.crown * (1 - (o / w) ** 2) });
    }
    return out;
  }

  /** 가장자리 들쭉날쭉 (안쪽으로만 파고든다) */
  jitter(x: number, z: number, ragged: number) {
    if (!ragged) return 0;
    return -ragged * ROAD_LOOK.raggedAmp * noise2(x * 1.7 + 50, z * 1.7 - 30) * 0.6;
  }

  /** 흙 색 (바퀴 자국 포함) */
  dirt(grade: RoadGradeId, x: number, z: number, o: number, rutFade: number): [number, number, number] {
    const look = roadGrade(grade).look, L = ROAD_LOOK;
    const c = hexRgb(look.color);
    let f = 1 + look.rough * L.roughAmp * (noise2(x, z) - 0.5) * 2;
    if (look.ruts && rutFade > 0) {
      const d = (Math.abs(o) - L.rutGauge) / Math.max(0.05, look.rutSpread);
      f *= 1 - L.rutDark * look.ruts * rutFade * Math.exp(-d * d);
    }
    return [c[0] * f, c[1] * f, c[2] * f];
  }

  private grassCol(x: number, z: number): [number, number, number] {
    const c = hexRgb(ROAD_LOOK.grass), f = 0.9 + 0.2 * noise2(x + 300, z - 200);
    return [c[0] * f, c[1] * f, c[2] * f];
  }

  private mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  // ── 노드 배치 ──────────────────────

  layout(node: RoadNode, edges: RoadEdge[]): NodeLayout {
    const L = ROAD_LOOK;
    const arms: Arm[] = [];
    for (const e of edges) {
      const ends = e.a === e.b ? [true, false] : [e.a === node.id];
      for (const atA of ends) {
        const len = this.lengths(e)[this.lengths(e).length - 1];
        const acc = this.lengths(e);
        const d = Math.min(len * 0.5, roadGrade(e.grade).width);
        const p = pointAt(e.pts, acc, atA ? d : len - d);
        let ux = p.x - node.x, uz = p.z - node.z;
        const l = Math.hypot(ux, uz) || 1;
        ux /= l; uz /= l;
        arms.push({ e, atA, u: [ux, uz], w: roadGrade(e.grade).width / 2, T: 0 });
      }
    }
    const grade = maxGrade(arms.map((a) => a.e.grade));
    if (arms.length === 1) return { node, kind: 'end', arms, grade };
    if (arms.length === 2 && arms[0].e.grade === arms[1].e.grade && arms[0].e !== arms[1].e) {
      // 같은 등급 두 길: 덜 꺾였으면 한 곡선으로
      const [a, b] = arms;
      const ta = this.tangentAt(a.e, a.atA ? 0 : this.lengths(a.e)[this.lengths(a.e).length - 1]);
      const tb = this.tangentAt(b.e, b.atA ? 0 : this.lengths(b.e)[this.lengths(b.e).length - 1]);
      // 노드에서 나가는 방향
      const oa: V2 = a.atA ? ta : [-ta[0], -ta[1]];
      const ob: V2 = b.atA ? tb : [-tb[0], -tb[1]];
      const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, oa[0] * ob[0] + oa[1] * ob[1])));
      if (turn < (L.smoothTurn * Math.PI) / 180) {
        // a의 진행 방향 기준 공통 접선: 노드로 들어오는 a 방향(-oa)과 나가는 b 방향(ob)의 평균
        let tx = ob[0] - oa[0], tz = ob[1] - oa[1];
        const l = Math.hypot(tx, tz) || 1;
        tx /= l; tz /= l;
        const miter = Math.min(1 / Math.max(1e-3, Math.cos(turn / 2)), L.miterLimit);
        return { node, kind: 'smooth', arms, grade, tan: [tx, tz], miter };
      }
    }
    // 교차점: 각도순
    arms.sort((p, q) => Math.atan2(p.u[1], p.u[0]) - Math.atan2(q.u[1], q.u[0]));
    const n = arms.length;
    const need = arms.map(() => 0);
    for (let i = 0; i < n; i++) {
      const A = arms[i], B = arms[(i + 1) % n];
      const phi = this.gap(A, B);
      if (phi >= Math.PI - 0.05) continue;
      const [t, s] = this.corner(A, B);
      need[i] = Math.max(need[i], t);
      need[(i + 1) % n] = Math.max(need[(i + 1) % n], s);
    }
    const minW = Math.min(...arms.map((a) => a.w));
    for (let i = 0; i < n; i++) {
      const A = arms[i];
      const len = this.lengths(A.e)[this.lengths(A.e).length - 1];
      const share = A.e.a === A.e.b ? 0.24 : 0.45;
      A.T = Math.min(Math.max(need[i], 0) + L.cornerRound * minW + L.junctionPad, L.maxTrim * Math.max(A.w, minW), len * share);
    }
    return { node, kind: 'junction', arms, grade };
  }

  /** A에서 B까지 반시계 각 (0..2π) */
  private gap(A: Arm, B: Arm) {
    let d = Math.atan2(B.u[1], B.u[0]) - Math.atan2(A.u[1], A.u[0]);
    while (d <= 0) d += Math.PI * 2;
    return d;
  }

  /** A의 왼쪽(B쪽) 가장자리선과 B의 오른쪽(A쪽) 가장자리선의 교점: 각자 노드에서의 거리 */
  private corner(A: Arm, B: Arm): [number, number] {
    const a = A.u, b = B.u;
    const nA: V2 = [-a[1], a[0]], mB: V2 = [b[1], -b[0]];
    const c: V2 = [mB[0] * B.w - nA[0] * A.w, mB[1] * B.w - nA[1] * A.w];
    const cr = (p: V2, q: V2) => p[0] * q[1] - p[1] * q[0];
    const det = cr(a, b);
    if (Math.abs(det) < 1e-4) return [0, 0];
    return [cr(c, b) / det, -cr(a, c) / det];
  }

  /** 간선 끝 처리 정보 */
  endInfo(lay: NodeLayout, arm: Arm): EndInfo {
    if (lay.kind === 'smooth') {
      // 공통 접선은 첫 팔 간선의 진행 방향 기준 → 이 팔의 진행 방향으로 맞춘다
      const a0 = lay.arms[0];
      let [tx, tz] = lay.tan!;
      // tan은 "첫 팔로 들어와 둘째 팔로 나가는" 방향. 이 간선의 진행 방향과 같은가:
      // 첫 팔은 노드가 끝(b)일 때, 둘째 팔은 노드가 시작(a)일 때 같다
      const same = arm === a0 ? !arm.atA : arm.atA;
      if (!same) { tx = -tx; tz = -tz; }
      return { T: 0, tan: [tx, tz], miter: lay.miter };
    }
    return { T: arm.T, blend: lay.grade };
  }

  /** 이 팔의 입구 단면 (몸통 끝 단면과 똑같다) — 노드에서 볼 때 오른쪽(M) → 왼쪽(N) 순서 */
  mouth(arm: Arm): RowPt[] {
    const len = this.lengths(arm.e)[this.lengths(arm.e).length - 1];
    const r = this.row(arm.e, arm.atA ? arm.T : len - arm.T);
    // 진행 방향 기준 k=0 은 오른쪽. 노드가 시작(a)이면 노드에서 본 방향 = 진행 방향.
    return arm.atA ? r : r.reverse();
  }

  // ── 몸통 ───────────────────────────

  edgePiece(e: RoadEdge, ea: EndInfo, eb: EndInfo): Piece | null {
    const acc = this.lengths(e), L = acc[acc.length - 1];
    const s0 = ea.T, s1 = L - eb.T;
    if (s1 - s0 < 0.05) return null;
    const g = roadGrade(e.grade), look = ROAD_LOOK, A = look.across;
    const n = Math.max(1, Math.ceil((s1 - s0) / 1));
    const buf = new Buf(this.terrain);
    const rows: RowPt[][] = [];
    const tans: V2[] = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      let tan: V2 | undefined, scale = 1;
      if (i === 0 && ea.tan) { tan = ea.tan; scale = ea.miter ?? 1; }
      else if (i === n && eb.tan) { tan = eb.tan; scale = eb.miter ?? 1; }
      else if (i > 0 && i < n) {
        // 안쪽 단면: 앞뒤 접선 차이로 마이터
        const ta = this.tangentAt(e, s - 0.5), tb = this.tangentAt(e, s + 0.5);
        const cos = Math.max(-1, Math.min(1, ta[0] * tb[0] + ta[1] * tb[1]));
        scale = Math.min(1 / Math.max(1e-3, Math.cos(Math.acos(cos) / 2)), look.miterLimit);
      }
      const t = tan ?? this.tangentAt(e, s);
      tans.push(t);
      rows.push(this.row(e, s, t, scale));
    }
    unfold(rows, tans);
    // 색: 교차점 쪽으로 섞기
    const blendAt = (i: number): [RoadGradeId | undefined, number] => {
      const s = s0 + ((s1 - s0) * i) / n;
      const da = s - s0, db = s1 - s;
      if (ea.blend && ea.blend !== e.grade && da < look.blendLen && (!eb.blend || da <= db)) return [ea.blend, 1 - da / look.blendLen];
      if (eb.blend && eb.blend !== e.grade && db < look.blendLen) return [eb.blend, 1 - db / look.blendLen];
      return [undefined, 0];
    };
    const rutFadeAt = (i: number) => {
      const s = s0 + ((s1 - s0) * i) / n;
      let f = 1;
      if (ea.blend) f = Math.min(f, (s - s0) / look.blendLen);
      if (eb.blend) f = Math.min(f, (s1 - s) / look.blendLen);
      return Math.max(0, Math.min(1, f));
    };
    const start = buf.n;
    for (let i = 0; i <= n; i++) {
      const [bg, bt] = blendAt(i);
      const rf = rutFadeAt(i);
      for (const p of rows[i]) {
        let c = this.dirt(e.grade, p.x, p.z, p.o, rf);
        if (bg) c = this.mix(c, this.dirt(bg, p.x, p.z, p.o, 0), bt);
        buf.v(p.x, p.z, p.off + p.crown, c);
      }
    }
    buf.grid(start, n + 1, A + 1, false);
    // 양옆 풀 띠
    for (const side of [0, 1]) {
      const edgePts = rows.map((r, i) => {
        const p = r[side ? A : 0];
        const [tx, tz] = tans[i];
        const sg = side ? 1 : -1;
        return { x: p.x, z: p.z, ox: -tz * sg, oz: tx * sg };
      });
      this.strip(buf, edgePts, g.look.grass, g.look.ditch, ROAD_LOOK.lift[e.grade], side === 1);
    }
    return buf.done();
  }

  /**
   * 풀 띠: 길 가장자리 점들(바깥 방향 포함)에서 바깥으로.
   * 안쪽 끝은 길보다 조금 낮게, 바깥 끝은 땅 아래로 묻어 자연스럽게 섞인다.
   * 대로는 가장자리에서 조금 떨어진 곳에 어두운 배수로 줄.
   */
  private strip(buf: Buf, pts: { x: number; z: number; ox: number; oz: number }[], grass: number, ditch: boolean, lift: number, leftSide: boolean) {
    const L = ROAD_LOOK;
    const cols = ditch ? [0, 0.12, 0.12 + L.ditchWidth, 0.12 + L.ditchWidth + grass] : [0, grass * 0.5, grass];
    const start = buf.n;
    const dc = hexRgb(L.ditch);
    // 바깥 쪽도 접히지 않게
    const rings: { x: number; z: number }[][] = pts.map((p) => cols.map((d) => {
      const j = d > 0 ? (noise2(p.x * 2.3 - 70, p.z * 2.3 + 40) - 0.5) * 0.5 * d : 0;
      return { x: p.x + p.ox * (d + j), z: p.z + p.oz * (d + j) };
    }));
    unfold2(rings, pts);
    for (let i = 0; i < pts.length; i++) {
      for (let k = 0; k < cols.length; k++) {
        const q = rings[i][k];
        const last = k === cols.length - 1;
        const isDitch = ditch && (k === 1 || k === 2);
        const off = last ? -L.grassSink : isDitch ? lift * 0.4 - L.ditchDepth * 0.2 : k === 0 ? lift * 0.7 : lift * 0.5;
        const c = isDitch ? this.mix(dc, this.grassCol(q.x, q.z), 0.15) : this.grassCol(q.x, q.z);
        buf.v(q.x, q.z, off, c);
      }
    }
    buf.grid(start, pts.length, cols.length, !leftSide);
  }

  // ── 노드 조각 ──────────────────────

  nodePiece(lay: NodeLayout): Piece | null {
    if (lay.kind === 'smooth') return null;
    const L = ROAD_LOOK;
    const buf = new Buf(this.terrain);
    const g = roadGrade(lay.grade);
    // 경계 (반시계): 팔마다 입구 단면 → 다음 팔까지 모서리 곡선
    type B = { x: number; z: number; off: number; crown: number; o: number; mouth: boolean };
    const bound: B[] = [];
    const fillets: { pts: { x: number; z: number; ox: number; oz: number }[]; grass: number; ditch: boolean; lift: number }[] = [];
    const n = lay.arms.length;
    const mouths = lay.arms.map((a) => this.mouth(a));
    for (let i = 0; i < n; i++) {
      const A = lay.arms[i], B = lay.arms[(i + 1) % n];
      const mA = mouths[i], mB = mouths[(i + 1) % n];
      for (const p of mA) bound.push({ ...p, mouth: true });
      // A의 왼쪽 끝(N) → B의 오른쪽 끝(M)
      const P0 = mA[mA.length - 1], P3 = mB[0];
      const lenA = this.lengths(A.e)[this.lengths(A.e).length - 1], lenB = this.lengths(B.e)[this.lengths(B.e).length - 1];
      const tA = this.tangentAt(A.e, A.atA ? A.T : lenA - A.T), tB = this.tangentAt(B.e, B.atA ? B.T : lenB - B.T);
      // 노드에서 나가는 방향
      const uA: V2 = A.atA ? tA : [-tA[0], -tA[1]], uB: V2 = B.atA ? tB : [-tB[0], -tB[1]];
      const phi = n === 1 ? Math.PI * 2 : this.gap(A, B);
      let hA: number, hB: number;
      if (phi < Math.PI - 0.05) {
        const [t, s] = this.corner(A, B);
        hA = Math.max(0.1, A.T - t) * 0.6;
        hB = Math.max(0.1, B.T - s) * 0.6;
      } else {
        const k = (phi - Math.PI) / Math.PI;
        hA = A.T * 0.5 + 0.75 * A.w * k;
        hB = B.T * 0.5 + 0.75 * B.w * k;
      }
      const P1: V2 = [P0.x - uA[0] * hA, P0.z - uA[1] * hA], P2: V2 = [P3.x - uB[0] * hB, P3.z - uB[1] * hB];
      const steps = L.filletSteps;
      const fp: { x: number; z: number }[] = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, m = 1 - t;
        const x = m * m * m * P0.x + 3 * m * m * t * P1[0] + 3 * m * t * t * P2[0] + t * t * t * P3.x;
        const z = m * m * m * P0.z + 3 * m * m * t * P1[1] + 3 * m * t * t * P2[1] + t * t * t * P3.z;
        fp.push({ x, z });
        if (k > 0 && k < steps) bound.push({ x, z, off: P0.off + (P3.off - P0.off) * t, crown: 0, o: 0, mouth: false });
      }
      // 모서리 곡선의 풀 띠 (바깥 = 진행 방향 오른쪽)
      const fpts = fp.map((p, k) => {
        let tx: number, tz: number;
        if (k === 0) { tx = -uA[0]; tz = -uA[1]; }
        else if (k === steps) { tx = uB[0]; tz = uB[1]; }
        else { tx = fp[k + 1].x - fp[k - 1].x; tz = fp[k + 1].z - fp[k - 1].z; }
        const l = Math.hypot(tx, tz) || 1;
        return { x: p.x, z: p.z, ox: tz / l, oz: -tx / l };
      });
      const ga = roadGrade(A.e.grade).look, gb = roadGrade(B.e.grade).look;
      fillets.push({ pts: fpts, grass: (ga.grass + gb.grass) / 2, ditch: ga.ditch && gb.ditch, lift: (L.lift[A.e.grade] + L.lift[B.e.grade]) / 2 });
    }
    // 가운데: 교차점은 노드, 끝 마감은 조금 안쪽
    let cx = lay.node.x, cz = lay.node.z;
    if (lay.kind === 'end') { cx -= lay.arms[0].u[0] * lay.arms[0].w * 0.25; cz -= lay.arms[0].u[1] * lay.arms[0].w * 0.25; }
    const cOff = Math.max(...lay.arms.map((a) => L.lift[a.e.grade]));
    const cCrown = g.look.crown;
    let rmax = 0;
    for (const b of bound) rmax = Math.max(rmax, Math.hypot(b.x - cx, b.z - cz));
    const rings = Math.max(1, Math.ceil(rmax / L.ringStep));
    const nb = bound.length;
    const center = buf.v(cx, cz, cOff + cCrown, this.dirt(lay.grade, cx, cz, 0, 0));
    const ringStart: number[] = [];
    for (let r = 1; r <= rings; r++) {
      const f = r / rings;
      ringStart.push(buf.n);
      for (const b of bound) {
        const x = cx + (b.x - cx) * f, z = cz + (b.z - cz) * f;
        const off = cOff + (b.off - cOff) * f, crown = cCrown + (b.crown - cCrown) * f;
        // 끝 마감(같은 등급)은 입구 색이 몸통과 같게 바퀴 자국 없이 — 교차점은 큰 등급 흙
        buf.v(x, z, off + crown, this.dirt(lay.grade, x, z, b.mouth && r === rings ? b.o : 0, 0));
      }
    }
    // 부채꼴 + 고리 (경계가 반시계 → 위에서 볼 때 반시계)
    for (let k = 0; k < nb; k++) {
      const k2 = (k + 1) % nb;
      buf.idx.push(center, ringStart[0] + k2, ringStart[0] + k);
    }
    for (let r = 0; r < rings - 1; r++)
      for (let k = 0; k < nb; k++) {
        const k2 = (k + 1) % nb;
        const a = ringStart[r] + k, b = ringStart[r] + k2, c = ringStart[r + 1] + k, d = ringStart[r + 1] + k2;
        buf.idx.push(a, b, d, a, d, c);
      }
    for (const f of fillets) this.strip(buf, f.pts, f.grass, f.ditch, f.lift, false);
    return buf.done();
  }
}

/** 급한 곡선 안쪽에서 단면이 뒤로 접히면 앞 단면 자리에 붙잡아 둔다 */
function unfold(rows: RowPt[][], tans: V2[]) {
  for (let k = 0; k < rows[0].length; k++)
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i][k], q = rows[i - 1][k], [tx, tz] = tans[i];
      if ((p.x - q.x) * tx + (p.z - q.z) * tz < 0) { p.x = q.x; p.z = q.z; }
    }
}
function unfold2(rings: { x: number; z: number }[][], pts: { ox: number; oz: number }[]) {
  for (let k = 1; k < rings[0]?.length; k++)
    for (let i = 1; i < rings.length; i++) {
      const p = rings[i][k], q = rings[i - 1][k];
      // 진행 방향 = 바깥 방향을 90° 돌린 것 (부호는 앞뒤 점 차이로)
      const a = rings[i][0], b = rings[i - 1][0];
      const tx = a.x - b.x, tz = a.z - b.z;
      if (tx * tx + tz * tz < 1e-8) continue;
      if ((p.x - q.x) * tx + (p.z - q.z) * tz < 0) { p.x = q.x; p.z = q.z; }
      void pts;
    }
}
