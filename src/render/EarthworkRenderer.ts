import * as THREE from 'three';
import { bboxOf, type P2 } from '../core/geom';
import { mulberry32 } from '../core/rng';
import { EARTH_RULES as R, EARTH_STAGES } from '../data/earthworks';
import { FORT_LOOK } from '../data/walls';
import type { EarthDesign, Earthwork } from '../entities/Earthwork';
import type { EarthworkSystem } from '../systems/EarthworkSystem';

/**
 * 축대·계단식 논밭 그리기: 돌벽(켜마다 엇갈린 막돌) + 뒤채움 흙판 + 돌계단. 땅 깎기는 지형만 바뀐다.
 * 공사 진행만큼 아래 켜부터 돌이 보이고, 뒤채움 때 흙판이 차오른다.
 */
export class EarthworkRenderer {
  readonly group = new THREE.Group();
  private items = new Map<number, { g: THREE.Group; stones: THREE.InstancedMesh; slab: THREE.Mesh; total: number; drop: number; sig: string }>();
  private stoneGeo = roughBlock();
  private stoneMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  private slabMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // 고스트
  private plan = new THREE.Group();
  private planTop: THREE.Mesh;
  private planWall: THREE.Mesh;
  private planLine: THREE.LineSegments;

  constructor(private sys: EarthworkSystem) {
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false });
    this.planTop = new THREE.Mesh(new THREE.BufferGeometry(), mat(0.38));
    this.planWall = new THREE.Mesh(new THREE.BufferGeometry(), mat(0.6));
    this.planLine = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    for (const m of [this.planTop, this.planWall, this.planLine]) { m.frustumCulled = false; m.renderOrder = 6; this.plan.add(m); }
    this.plan.visible = false;
    this.group.add(this.plan);
  }

  /** 새로 생기거나 없어진 것 */
  changed() {
    const live = new Set(this.sys.list.filter((w) => w.kind !== 'grade').map((w) => w.id));
    for (const [id, v] of this.items) if (!live.has(id)) this.drop(id, v.g);
    for (const w of this.sys.list) if (live.has(w.id)) this.frame(w);
  }
  private drop(id: number, g: THREE.Group) {
    this.group.remove(g);
    const v = this.items.get(id)!;
    v.stones.dispose(); v.slab.geometry.dispose();
    this.items.delete(id);
  }

  /** 공사 진행에 맞춘 모습 */
  frame(w: Earthwork) {
    if (w.kind === 'grade') return;
    const sig = w.benches.map((b) => b.y + ':' + b.poly.length + ':' + b.poly[0].join()).join('|');
    let v = this.items.get(w.id);
    if (v && v.sig !== sig) { this.drop(w.id, v.g); v = undefined; }
    if (!v) { v = this.make(w, sig); this.items.set(w.id, v); }
    const st = EARTH_STAGES[w.kind][w.stage]?.id;
    v.stones.count = st === 'base' ? 0 : st === 'courses' ? Math.floor(v.total * w.work) : v.total;
    const k = st === 'base' || st === 'courses' ? 0 : st === 'fill' ? w.work : 1;
    v.slab.visible = k > 0.02;
    v.slab.position.y = -v.drop * (1 - k);
  }

  private make(w: Earthwork, sig: string) {
    const g = new THREE.Group(), rand = mulberry32(w.id * 977 + 13), C = FORT_LOOK.colors;
    const ms: { m: THREE.Matrix4; c: THREE.Color; y: number }[] = [];
    const Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler();
    const cols = [new THREE.Color(C.stone), new THREE.Color(C.stoneDark), new THREE.Color(C.stoneWarm)];
    const color = () => cols[(rand() * 3) | 0].clone().multiplyScalar(0.86 + rand() * 0.26);
    const put = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number) => {
      E.set((rand() - 0.5) * 0.05, yaw + (rand() - 0.5) * 0.07, (rand() - 0.5) * 0.05);
      ms.push({ m: new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E), S.set(sx, sy, sz)), c: color(), y });
    };
    const s = w.stair;
    let drop = 0.5;
    const small = w.kind === 'paddy', hc = small ? 0.27 : 0.36;
    for (const q of w.walls) {
      const L = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), ux = (q.b[0] - q.a[0]) / L, uz = (q.b[1] - q.a[1]) / L, nx = uz, nz = -ux, yaw = Math.atan2(-uz, ux);
      const h = q.y - Math.min(q.ya, q.yb) + R.footing, n = Math.max(1, Math.round(h / hc)), ch = h / n;
      drop = Math.max(drop, h);
      for (let c = 0; c < n; c++) {
        const y = q.y - ch * (n - c - 0.5), up = c / n, len = (small ? 0.42 : 0.62) * (1.15 - up * 0.35), m = Math.max(1, Math.round(L / len)), off = c % 2 ? 0.5 : 0;
        // 위로 갈수록 안으로 들여쌓는다
        const lean = (q.y - y) * 0.1;
        for (let k = 0; k < m + (off ? 1 : 0); k++) {
          let a = (k - off) / m, b = (k + 1 - off) / m;
          a = Math.max(0, a); b = Math.min(1, b);
          if (b - a < 0.06) continue;
          const t = ((a + b) / 2) * L, gy = q.ya + (q.yb - q.ya) * (t / L);
          if (y + ch / 2 < gy - R.footing) continue;
          const jut = (rand() - 0.5) * 0.07;
          put(q.a[0] + ux * t + nx * (lean - 0.14 + jut), y + (rand() - 0.5) * 0.03, q.a[1] + uz * t + nz * (lean - 0.14 + jut), (b - a) * L * 1.03, ch * (0.98 + rand() * 0.1), small ? 0.36 : 0.46, yaw);
        }
      }
    }
    if (s) {
      const H = s.y1 - s.y0, n = Math.max(2, Math.round(H / R.stair.rise)), yaw = Math.atan2(-s.n[0], -s.n[1]), tx = -s.n[1], tz = s.n[0];
      for (let k = 0; k < n; k++) {
        const top = s.y1 - (H * (k + 1)) / (n + 1), u = (s.run * (k + 0.5)) / n, d = s.run / n + 0.12, hh = Math.max(0.3, top - s.y0 + 0.4);
        for (const j of [-1, 0, 1]) { const o = (j * R.stair.width) / 3; put(s.p[0] + s.n[0] * u + tx * o, top - hh / 2, s.p[1] + s.n[1] * u + tz * o, R.stair.width / 3 + 0.03, hh, d, yaw); }
      }
    }
    ms.sort((a, b) => a.y - b.y);
    const stones = new THREE.InstancedMesh(this.stoneGeo, this.stoneMat, Math.max(1, ms.length));
    ms.forEach((q, i) => { stones.setMatrixAt(i, q.m); stones.setColorAt(i, q.c); });
    stones.castShadow = stones.receiveShadow = true;
    stones.computeBoundingSphere();
    const slab = new THREE.Mesh(this.slabGeo(w, rand), this.slabMat);
    slab.receiveShadow = true;
    g.add(stones, slab);
    this.group.add(g);
    return { g, stones, slab, total: ms.length, drop, sig };
  }

  private slabGeo(w: EarthDesign, rand: () => number): THREE.BufferGeometry {
    const pos: number[] = [], col: number[] = [], A = new THREE.Color(0xa39a68), B = new THREE.Color(0x8f7d52), D = new THREE.Color(FORT_LOOK.colors.earthDark), c = new THREE.Color();
    const tri = (a: number[], b: number[], d: number[], cc: THREE.Color) => { for (const q of [a, b, d]) { pos.push(q[0], q[1], q[2]); col.push(cc.r, cc.g, cc.b); } };
    for (const b of w.benches) {
      const split = (p: P2, q: P2, r: P2, d: number) => {
        const l = [Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(q[0] - r[0], q[1] - r[1]), Math.hypot(r[0] - p[0], r[1] - p[1])], m = Math.max(...l);
        if (m > 2.6 && d < 10) {
          const i = l.indexOf(m), [u, v, o] = i === 0 ? [p, q, r] : i === 1 ? [q, r, p] : [r, p, q], h: P2 = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
          split(u, h, o, d + 1); split(h, v, o, d + 1);
          return;
        }
        const up = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
        c.copy(A).lerp(B, rand() * 0.75);
        const V = (e: P2) => [e[0], b.y, e[1]];
        if (up) tri(V(p), V(r), V(q), c); else tri(V(p), V(q), V(r), c);
      };
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(b.poly.map(([x, z]) => new THREE.Vector2(x, z)), [])) split(b.poly[i], b.poly[j], b.poly[k], 0);
    }
    // 돌 틈으로 하늘이 비치지 않게 벽 바로 뒤에 흙면
    for (const q of w.walls) {
      const L = Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]), nx = (q.b[1] - q.a[1]) / L, nz = -(q.b[0] - q.a[0]) / L, f = (p: P2, y: number) => [p[0] - nx * 0.1, y, p[1] - nz * 0.1];
      const y0 = q.ya - R.footing, y1 = q.yb - R.footing;
      tri(f(q.a, y0), f(q.a, q.y), f(q.b, q.y), D); tri(f(q.a, y0), f(q.b, q.y), f(q.b, y1), D);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }

  // ── 고스트 ──
  showPlan(p: EarthDesign, ok: boolean, outline: P2[], y: (x: number, z: number) => number) {
    this.plan.visible = true;
    const top: number[] = [], wall: number[] = [], line: number[] = [];
    const loop = (q: P2[], h: (x: number, z: number) => number) => q.forEach((a, i) => { const b = q[(i + 1) % q.length]; line.push(a[0], h(a[0], a[1]), a[1], b[0], h(b[0], b[1]), b[1]); });
    if (p.benches.length) for (const b of p.benches) {
      for (const t of THREE.ShapeUtils.triangulateShape(b.poly.map(([x, z]) => new THREE.Vector2(x, z)), [])) for (const i of t) top.push(b.poly[i][0], b.y + 0.06, b.poly[i][1]);
      loop(b.poly, () => b.y + 0.08);
    } else loop(outline, (x, z) => y(x, z) + 0.2);
    for (const q of p.walls) wall.push(q.a[0], q.ya, q.a[1], q.a[0], q.y, q.a[1], q.b[0], q.y, q.b[1], q.a[0], q.ya, q.a[1], q.b[0], q.y, q.b[1], q.b[0], q.yb, q.b[1]);
    const s = p.stair;
    if (s) { const w = R.stair.width / 2, tx = -s.n[1] * w, tz = s.n[0] * w, ex = s.p[0] + s.n[0] * s.run, ez = s.p[1] + s.n[1] * s.run, A = [s.p[0] + tx, s.y1, s.p[1] + tz], B = [s.p[0] - tx, s.y1, s.p[1] - tz], C = [ex - tx, s.y0 + 0.1, ez - tz], D = [ex + tx, s.y0 + 0.1, ez + tz]; wall.push(...A, ...B, ...C, ...A, ...C, ...D); }
    const set = (m: THREE.Mesh | THREE.LineSegments, a: number[]) => { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry(); m.geometry.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); m.visible = a.length > 0; };
    set(this.planTop, top); set(this.planWall, wall); set(this.planLine, line);
    (this.planTop.material as THREE.MeshBasicMaterial).color.set(ok ? 0xffe9a0 : 0xe0523f);
    (this.planWall.material as THREE.MeshBasicMaterial).color.set(ok ? 0xcfc6b4 : 0xe0523f);
    (this.planLine.material as THREE.LineBasicMaterial).color.set(ok ? 0xffffff : 0xff8a78);
  }
  hidePlan() { this.plan.visible = false; }
  boxOf(w: Earthwork) { return bboxOf(w.benches.flatMap((b) => b.poly)); }
}

/** 모서리를 조금 깎은 막돌 (1×1×1) */
function roughBlock(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)], n = v.filter((q) => Math.abs(q) > 0.49).length;
    const k = n === 3 ? 0.86 : n === 2 ? 0.95 : 1;
    p.setXYZ(i, v[0] * k, v[1] * (n === 3 ? 0.9 : k), v[2] * k);
  }
  g.computeVertexNormals();
  return g;
}
