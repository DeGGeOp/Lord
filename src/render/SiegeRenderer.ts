import * as THREE from 'three';
import { LADDER_K, SIEGE, engineDef, type EngineId } from '../data/siege';
import { FORT_LOOK, fortDef } from '../data/walls';
import type { SiegeEngine } from '../entities/Siege';
import { fortProfile, type FortSystem } from '../systems/FortSystem';
import type { SiegeSystem } from '../systems/SiegeSystem';
import { SceneBatch } from './SceneBatch';
import type { ArrowFx } from './ArrowFx';
import { Buf, COL, h3 } from './FortRenderer';

type V3 = [number, number, number];
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
const shade = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];

/** 성벽 치수에서 거꾸로 셈한 무기 치수 */
interface Dim { H: number; par: number; gap: number; lipZ: number; gapTop: () => number }
interface Model {
  root: THREE.Group;
  /** 단계마다 차례로 나타나는 조각 */
  stages: THREE.Object3D[][];
  wheels: THREE.Object3D[];
  a?: THREE.Object3D; b?: THREE.Object3D;
  ropes?: THREE.Object3D[];
  key: string;
  x: number; y: number; z: number; rot: number; roll: number; shown: number;
  wreck?: boolean;
}

const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
const charMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 1, flatShading: true });
/** 두 점을 잇는 각목 */
function beam(b: Buf, p: V3, q: V3, w: number, d: number, k: V3) {
  const v = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), L = v.length() || 1; v.divideScalar(L);
  const ref = Math.abs(v.x) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const z = new THREE.Vector3().crossVectors(ref, v).normalize(), x = new THREE.Vector3().crossVectors(v, z).normalize();
  b.box(p, [x.x, x.y, x.z], [v.x, v.y, v.z], [z.x, z.y, z.z], w, L, d, k);
}
const piece = (f: (b: Buf) => void) => { const b = new Buf(); f(b); const m = b.mesh(mat)!; return m; };
const wheel = (r: number) => {
  const g = new THREE.Group();
  const w = piece((b) => {
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, c = (( i + 1) / 10) * Math.PI * 2; beam(b, [0, Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9], [0, Math.cos(c) * r * 0.9, Math.sin(c) * r * 0.9], 0.13, r * 0.24, i % 2 ? COL.wood : COL.woodDark); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; beam(b, [0, Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88], [0, -Math.cos(a) * r * 0.88, -Math.sin(a) * r * 0.88], 0.07, 0.08, COL.plank); }
    beam(b, [-0.12, 0, 0], [0.12, 0, 0], 0.16, 0.16, COL.woodDark);
  });
  g.add(w);
  return g;
};
/** 사다리 (길이 L, 밑에서 위로 +y) */
function ladder(b: Buf, L: number, w: number, k = 1, gap = 0.36) {
  for (const s of [-1, 1]) beam(b, [s * w / 2, 0, 0], [s * w * 0.46, L, 0], 0.09, 0.08, shade(COL.wood, k));
  for (let y = 0.3; y < L - 0.1; y += gap) beam(b, [-w / 2 - 0.04, y, 0], [w / 2 + 0.04, y, 0], 0.055, 0.055, shade(COL.woodNew, k));
}

function build(kind: EngineId, D: Dim): Model {
  const root = new THREE.Group(), d = engineDef(kind), stages: THREE.Object3D[][] = d.stages.map(() => []), wheels: THREE.Object3D[] = [];
  const M: Model = { root, stages, wheels, key: '', x: 0, y: 0, z: 0, rot: 0, roll: 0, shown: -1 };
  const add = (st: number, o: THREE.Object3D, parent: THREE.Object3D = root) => { parent.add(o); stages[st].push(o); return o; };
  const w2 = d.w / 2, l2 = d.len / 2;
  const axles = (st: number, zs: number[], r: number, wide = w2 + 0.1) => { for (const z of zs) for (const s of [-1, 1]) { const g = wheel(r); g.position.set(s * wide, r, z); wheels.push(g); add(st, g); } for (const z of zs) add(st, piece((b) => beam(b, [-wide, r, z], [wide, r, z], 0.11, 0.11, COL.woodDark))); };
  const frame = (st: number, y: number) => { for (const s of [-1, 1]) add(st, piece((b) => beam(b, [s * (w2 - 0.12), y, -l2], [s * (w2 - 0.12), y, l2], 0.16, 0.18, COL.wood))); for (const z of [-l2 + 0.1, 0, l2 - 0.1]) add(st, piece((b) => beam(b, [-w2, y + 0.02, z], [w2, y + 0.02, z], 0.14, 0.14, COL.woodDark))); };
  if (kind === 'bije') {
    const rise = D.H + 0.12, run = D.gap - 0.12, L = Math.max(D.H * LADDER_K, Math.hypot(rise, run) + 0.7);
    const g = new THREE.Group(); root.add(g); M.a = g; g.userData.L = L; g.userData.lean = Math.atan2(run, rise);
    g.rotation.x = Math.PI / 2; g.position.set(0, 0.12, -L / 2);
    for (const s of [-1, 1]) add(0, piece((b) => beam(b, [s * 0.27, 0, 0], [s * 0.24, L, 0], 0.09, 0.08, COL.wood)), g);
    for (let y = 0.3; y < L - 0.1; y += 0.36) add(1, piece((b) => beam(b, [-0.31, y, 0], [0.31, y, 0], 0.055, 0.055, COL.woodNew)), g);
  } else if (kind === 'unje') {
    axles(0, [-1.9, 0, 1.9], 0.42); frame(0, 0.72);
    add(0, piece((b) => { for (let i = 0; i < 9; i++) b.box([0, 0.86, -l2 + 0.6 + i * 0.13], X, Y, Z, d.w - 0.3, 0.05, 0.12, shade(COL.plank, 0.9 + h3(i, 1) * 0.2)); }));
    // 1단: 뒤에서 앞 기둥 위로 · 2단: 끝에서 접었다 편다
    const rise = D.H + 0.12 - 0.95, run = 2 * l2 - 0.5 + D.lipZ, T = Math.hypot(rise, run), a = Math.atan2(run, rise), L1 = T * 0.56, L2 = T * 0.5 + 0.5;
    const pz = Math.min(l2 - 0.15, -l2 + 0.5 + Math.sin(a) * L1 * 0.86), py = 0.95 + Math.cos(a) * ((pz + l2 - 0.5) / Math.max(0.1, Math.sin(a)));
    for (const s of [-1, 1]) add(1, piece((b) => beam(b, [s * 0.72, 0.75, pz], [s * 0.5, py + 0.1, pz], 0.17, 0.17, COL.wood)));
    add(1, piece((b) => beam(b, [-0.8, py, pz], [0.8, py, pz], 0.14, 0.14, COL.woodDark)));
    for (const s of [-1, 1]) add(1, piece((b) => beam(b, [s * 0.75, 0.8, pz - 1.5], [s * 0.56, py * 0.7, pz], 0.1, 0.1, COL.woodDark)));
    const g = new THREE.Group(); g.position.set(0, 0.95, -l2 + 0.5); g.rotation.x = a; root.add(g);
    add(2, piece((b) => ladder(b, L1, 0.72)), g);
    const h = new THREE.Group(); h.position.set(0, L1, -0.09); g.add(h); M.b = h;
    add(3, piece((b) => { ladder(b, L2, 0.6, 1.08); for (const s of [-1, 1]) beam(b, [s * 0.3, L2 - 0.25, 0], [s * 0.3, L2 - 0.05, 0.32], 0.05, 0.05, COL.char); }), h);
    // 칸막이: 옆과 앞을 가린 널
    for (const s of [-1, 1]) add(4, piece((b) => { for (let i = 0; i < 8; i++) b.box([s * (w2 + 0.02), 0.55 + (i % 2) * 0.015, -l2 + 0.35 + i * 0.62], Z, Y, X, 0.6, 1.25, 0.06, shade(COL.plank, 0.85 + h3(i, s) * 0.25)); }));
    add(4, piece((b) => { for (let i = 0; i < 5; i++) b.box([(i - 2) * 0.47, 0.5, l2 + 0.02], X, [0, 0.96, -0.28], [0, 0.28, 0.96], 0.45, 1.75, 0.07, shade(COL.plank, 0.8 + h3(i, 9) * 0.25)); }));
  } else if (kind === 'nucha') {
    const deck = D.H + D.par + 0.14, top = deck + 1.75;
    axles(0, [-1.35, 1.35], 0.5, w2 + 0.05); frame(0, 0.72);
    for (const s of [-1, 1]) for (const z of [-l2 + 0.15, l2 - 0.15]) add(1, piece((b) => beam(b, [s * (w2 - 0.1), 0.7, z], [s * (w2 - 0.22), top, z * 0.94], 0.2, 0.2, COL.wood)));
    for (const y of [deck * 0.5, deck - 0.12]) for (const z of [-l2 + 0.18, l2 - 0.18]) add(1, piece((b) => beam(b, [-w2 + 0.1, y, z * 0.96], [w2 - 0.1, y, z * 0.96], 0.13, 0.14, COL.woodDark)));
    for (const s of [-1, 1]) add(1, piece((b) => { beam(b, [s * (w2 - 0.1), 0.9, -l2 + 0.2], [s * (w2 - 0.16), deck * 0.5, l2 - 0.2], 0.09, 0.09, COL.woodDark); beam(b, [s * (w2 - 0.14), deck * 0.5, -l2 + 0.2], [s * (w2 - 0.18), deck - 0.1, l2 - 0.2], 0.09, 0.09, COL.woodDark); }));
    add(2, piece((b) => { for (let i = 0; i < 9; i++) b.box([0, deck - 0.06, -0.55 + i * 0.29], X, Y, Z, d.w - 0.4, 0.06, 0.27, shade(COL.plank, 0.9 + h3(i, 3) * 0.2)); for (let i = 0; i < 7; i++) b.box([0, 0.8, -0.2 + i * 0.29], X, Y, Z, d.w - 0.4, 0.05, 0.27, shade(COL.plank, 0.8 + h3(i, 4) * 0.2)); }));
    { const g = new THREE.Group(), rise = deck - 0.7, run = 0.55; g.position.set(0, 0.7, -1.25); g.rotation.x = Math.atan2(run, rise); root.add(g); add(2, piece((b) => ladder(b, Math.hypot(rise, run) + 0.5, 0.75)), g); }
    // 앞판·옆판 (젖은 가죽을 덧댄다)
    const rows = Math.ceil(deck / 0.9);
    for (let r = 0; r < rows; r++) add(3, piece((b) => { const y0 = 0.6 + r * ((deck - 0.6) / rows), h = (deck - 0.6) / rows - 0.03; for (let i = 0; i < 6; i++) b.box([(i - 2.5) * 0.5, y0, l2 - 0.02], X, Y, Z, 0.48, h, 0.08, r % 3 === 1 ? shade(HIDE, 0.9 + h3(i, r) * 0.25) : shade(COL.plank, 0.75 + h3(i, r) * 0.25)); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) if (r % 2 === 0 || i > 1) b.box([s * (w2 - 0.04), y0, -l2 + 0.95 + i * 0.9], Z, Y, X, 0.87, h, 0.06, shade(COL.plank, 0.7 + h3(i, r * s) * 0.25)); }));
    for (const s of [-1, 1]) add(3, piece((b) => { for (let i = 0; i < 6; i++) b.box([s * (w2 - 0.14), deck, -l2 + 0.4 + i * 0.62], Z, Y, X, 0.6, 1.1, 0.06, shade(COL.plank, 0.8 + h3(i, s + 5) * 0.25)); }));
    // 다리판: 세워 둔 채 가다가 여장 위로 내린다
    const g = new THREE.Group(), L = 0.75 + D.gapTop(); g.position.set(0, deck, l2 + 0.02); root.add(g); M.b = g;
    add(4, piece((b) => { const n = Math.round(L / 0.24); for (let i = 0; i < n; i++) b.box([0, -0.05, ((i + 0.5) * L) / n], X, Y, Z, 1.9, 0.07, (L / n) * 0.94, shade(COL.plank, 0.95 + h3(i, 6) * 0.2)); for (const s of [-1, 1]) beam(b, [s * 0.85, -0.1, 0], [s * 0.85, -0.1, L], 0.1, 0.1, COL.woodDark); }), g);
  } else if (kind === 'dangcha' || kind === 'bunoncha') {
    const ram = kind === 'dangcha', h = ram ? 2.15 : 1.9;
    axles(0, [-l2 * 0.6, l2 * 0.6], 0.42); frame(0, 0.6);
    const zs = ram ? [-l2 + 0.25, 0, l2 - 0.25] : [-l2 + 0.2, l2 - 0.2];
    for (const z of zs) for (const s of [-1, 1]) add(1, piece((b) => beam(b, [s * (w2 - 0.12), 0.62, z], [s * (w2 - 0.12), h, z], 0.14, 0.14, COL.wood)));
    for (const z of zs) add(1, piece((b) => { beam(b, [-w2, h, z], [0, h + 0.95, z], 0.12, 0.12, COL.woodDark); beam(b, [w2, h, z], [0, h + 0.95, z], 0.12, 0.12, COL.woodDark); beam(b, [-w2 + 0.1, h, z], [w2 - 0.1, h, z], 0.12, 0.12, COL.woodDark); }));
    add(1, piece((b) => beam(b, [0, h + 0.92, -l2], [0, h + 0.92, l2], 0.14, 0.14, COL.wood)));
    if (ram) {
      const g = new THREE.Group(); g.position.set(0, h, 0); root.add(g); M.b = g;
      const y = -h + 1.28;
      add(2, piece((b) => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; beam(b, [Math.cos(a) * 0.13, y + Math.sin(a) * 0.13, -l2 + 0.1], [Math.cos(a) * 0.13, y + Math.sin(a) * 0.13, l2 + 0.35], 0.17, 0.17, shade(COL.wood, 0.85 + h3(i, 2) * 0.2)); } }), g);
      add(2, piece((b) => { for (const [z, r] of [[l2 + 0.28, 0.44], [l2 + 0.44, 0.34]] as const) b.box([0, y - r / 2, z], X, Y, Z, r, r, 0.18, shade(COL.char, 1.6)); for (const z of [-1.4, 0, 1.4]) b.box([0, y - 0.2, z], X, Y, Z, 0.4, 0.4, 0.09, shade(COL.char, 1.5)); }), g);
      add(2, piece((b) => { for (const z of [-1.4, 1.4]) for (const s of [-1, 1]) beam(b, [s * 0.12, y + 0.15, z], [s * 0.35, 0, z], 0.045, 0.045, COL.rope); }), g);
    }
    const st = 2 + (ram ? 1 : 0), n = Math.round(d.len / 0.5);
    for (let i = 0; i < n; i++) add(st, piece((b) => { const z = -l2 + ((i + 0.5) * d.len) / n, c = (k: number) => shade(HIDE, 0.8 + h3(i, k) * 0.35); for (const s of [-1, 1]) { const sl = Math.hypot(w2 + 0.2, 0.95 * ((w2 + 0.2) / w2)), nx = s * 0.95 / Math.hypot(0.95, w2), ny = w2 / Math.hypot(0.95, w2); const dn: V3 = [s * ny, -nx * s, 0]; b.box([dn[0] * sl * 0.5, h + 0.97 + dn[1] * sl * 0.5, z], [-dn[0], -dn[1], 0], [nx, ny, 0], Z, sl, 0.09, (d.len / n) * 0.98, c(s + 3)); } }));
    if (!ram) add(st, piece((b) => { for (let i = 0; i < 5; i++) b.box([(i - 2) * 0.46, 0.35, l2 + 0.06], X, [0, 0.97, -0.24], [0, 0.24, 0.97], 0.45, 1.7, 0.08, shade(COL.plank, 0.75 + h3(i, 8) * 0.25)); }));
  } else {
    // 투석기: 받침 위에 매단 긴 장대 — 앞 짧은 쪽 줄을 여럿이 당긴다
    axles(0, [-1.4, 1.4], 0.42, w2 + 0.05); frame(0, 0.6);
    const py = 3.3;
    for (const s of [-1, 1]) for (const z of [-1.25, 1.25]) add(1, piece((b) => beam(b, [s * (w2 - 0.2), 0.7, z], [s * 0.55, py + 0.1, 0], 0.17, 0.17, COL.wood)));
    add(1, piece((b) => { for (const s of [-1, 1]) beam(b, [s * 0.95, 1.75, -0.72], [s * 0.95, 1.75, 0.72], 0.1, 0.1, COL.woodDark); beam(b, [-0.75, py, 0], [0.75, py, 0], 0.16, 0.16, COL.woodDark); }));
    const g = new THREE.Group(); g.position.set(0, py, 0); root.add(g); M.b = g;
    add(2, piece((b) => { beam(b, [0, 0, -4], [0, 0, 2], 0.2, 0.2, COL.woodNew); for (const z of [-3, -1.6, -0.4, 0.9]) b.box([0, -0.13, z], X, Y, Z, 0.26, 0.26, 0.14, COL.rope); beam(b, [-1.15, 0, 1.95], [1.15, 0, 1.95], 0.12, 0.12, COL.woodDark); }), g);
    const sling = piece((b) => { beam(b, [0, 0, 0], [-0.1, -0.95, 0.1], 0.03, 0.03, COL.rope); beam(b, [0, 0, 0], [0.1, -0.95, 0.1], 0.03, 0.03, COL.rope); b.box([0, -1.15, 0.1], X, Y, Z, 0.42, 0.12, 0.42, shade(HIDE, 0.9)); });
    sling.position.set(0, 0, -4); add(3, sling, g);
    M.ropes = [];
    for (let i = 0; i < 6; i++) { const r = piece((b) => beam(b, [0, 0, 0], [0, -1, 0], 0.03, 0.03, COL.rope)); r.position.set(-1.05 + i * 0.42, 0, 1.95); add(3, r, g); M.ropes.push(r); }
  }
  return M;
}
const HIDE: V3 = [0.2, 0.13, 0.085];
interface Flight { kind: string; ax: number; ay: number; az: number; bx: number; by: number; bz: number; t: number; dur: number; arc: number; r: number }

/**
 * 공성 무기 · 진 · 날아가는 돌 · 불 (systems/SiegeSystem 상태 → 메시).
 * 무기는 단계마다 조각이 하나씩 붙고, 사다리는 세우고, 다리판은 내리고, 통나무는 흔들리고, 투석 장대는 돈다.
 * 치수는 앞의 성벽(높이·여장·비탈)에서 셈해 SiegeSystem.path(오르는 길)와 꼭 맞는다.
 */
export class SiegeRenderer {
  readonly group = new THREE.Group();
  /** 장비와 진의 조각은 모두 여기 한 묶음으로 그린다 */
  private batch = new SceneBatch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }));
  private models = new Map<number, Model>();
  private camps = new Map<number, { g: THREE.Group; logs: THREE.Object3D[] }>();
  private flights: Flight[] = [];
  private rocks: THREE.InstancedMesh;
  private flame: THREE.InstancedMesh;
  private core: THREE.InstancedMesh;
  private smoke: THREE.InstancedMesh;
  private puffs: { x: number; y: number; z: number; t: number; s: number }[] = [];
  private t = 0;
  private puffT = 0;
  /** 불 자리 (성벽·성문·지붕 — main) */
  fires: () => { x: number; y: number; z: number; s: number }[] = () => [];
  groundAt: (x: number, z: number) => number = () => 0;
  tentColor: (faction: string | undefined) => number = () => 0xb9ac8d;

  constructor(private siege: SiegeSystem, private fort: FortSystem, private arrows: ArrowFx) {
    this.rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8f897d, flatShading: true }), 64);
    this.flame = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0).scale(0.7, 1.5, 0.7).translate(0, 0.55, 0), new THREE.MeshBasicMaterial({ color: 0xf08a2c, transparent: true, opacity: 0.86 }), 480);
    this.core = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 0).scale(0.7, 1.4, 0.7).translate(0, 0.35, 0), new THREE.MeshBasicMaterial({ color: 0xffd873 }), 240);
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: 0x4a4541, transparent: true, opacity: 0.3, depthWrite: false }), 200);
    for (const m of [this.rocks, this.flame, this.core, this.smoke]) { m.count = 0; m.frustumCulled = false; this.group.add(m); }
    this.rocks.castShadow = true;
    this.group.add(this.batch.mesh);
  }
  reset() { this.models.clear(); this.camps.clear(); this.flights = []; this.puffs = []; }

  private dim(e: SiegeEngine): Dim {
    const l = this.fort.line(e.fort ?? this.siege.camp(e.camp)?.fort), D = fortDef(l ? (e.s != null ? this.fort.typeAt(l, e.s) : l.type) : 'mokchaek'), P = fortProfile(D);
    const foot = P.outBase + Math.max(0.45, D.height * 0.2);
    return { H: D.height, par: D.parapet?.h ?? 0.3, gap: foot - P.outTop, lipZ: P.outBase - P.outTop + 0.9 - 0.12, gapTop: () => P.outBase - P.outTop + (D.topW > 0 ? (D.parapet?.thick ?? 0) + 0.1 : D.baseW + 0.2) };
  }

  /** 날리기 (siege:missile) */
  shoot(m: { kind: 'stone' | 'boulder' | 'fire' | 'arrow'; ax: number; ay: number; az: number; bx: number; by: number; bz: number }) {
    const d = Math.hypot(m.bx - m.ax, m.bz - m.az);
    if (m.kind === 'arrow' || m.kind === 'fire') this.arrows.shoot(m.ax, m.ay, m.az, m.bx, m.by, m.bz, 34);
    if (m.kind === 'arrow') return;
    const dur = m.kind === 'boulder' ? SIEGE.boulder.base + d / SIEGE.boulder.speed : m.kind === 'fire' ? Math.max(0.12, d / 34) : Math.max(0.35, Math.sqrt(2 * Math.max(0.6, m.ay - m.by) / 9.8));
    this.flights.push({ ...m, t: 0, dur, arc: m.kind === 'boulder' ? d * 0.24 : m.kind === 'fire' ? d * 0.08 : 0.25, r: m.kind === 'boulder' ? 0.3 : m.kind === 'fire' ? 0.12 : 0.13 });
  }

  frame(dt: number) {
    this.t += dt;
    this.frameEngines(dt);
    this.frameCamps();
    this.batch.sync(this.roots());
    this.frameFx(dt);
  }

  private *roots() { for (const m of this.models.values()) yield m.root; for (const c of this.camps.values()) yield c.g; }

  private frameEngines(dt: number) {
    const seen = new Set<number>();
    for (const e of this.siege.engines) {
      seen.add(e.id);
      const D = this.dim(e), key = `${e.kind}:${D.H}:${D.par}:${D.gap.toFixed(2)}`;
      let m = this.models.get(e.id);
      if (m && m.key !== key && e.state !== 'wreck') m = undefined;
      if (!m) { m = build(e.kind, D); m.key = key; m.x = e.x; m.z = e.z; m.rot = e.rot; m.y = this.groundAt(e.x, e.z); this.models.set(e.id, m); }
      this.pose(e, m, dt);
    }
    for (const [id, m] of this.models) if (!seen.has(id)) { m.root.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); }); this.models.delete(id); }
  }

  private pose(e: SiegeEngine, m: Model, dt: number) {
    const d = engineDef(e.kind), k = Math.min(1, dt * 9);
    const px = m.x, pz = m.z;
    if (Math.hypot(e.x - m.x, e.z - m.z) > 6) { m.x = e.x; m.z = e.z; }
    m.x += (e.x - m.x) * k; m.z += (e.z - m.z) * k;
    const dr = ((e.rot - m.rot + Math.PI * 3) % (Math.PI * 2)) - Math.PI; m.rot += dr * k;
    const c = Math.cos(m.rot), s = Math.sin(m.rot), go = (m.x - px) * s + (m.z - pz) * c;
    m.roll += go / 0.42;
    for (const w of m.wheels) w.rotation.x = m.roll;
    // 땅 기울기 (서 있을 때는 바로 세운다)
    const h = d.len * 0.4, f = this.groundAt(m.x + s * h, m.z + c * h), b = this.groundAt(m.x - s * h, m.z - c * h), g = this.groundAt(m.x, m.z);
    const flat = e.state === 'act' || e.state === 'raise' || e.state === 'down';
    m.y += ((flat ? g : (f + b) / 2) - m.y) * k;
    m.root.position.set(m.x, m.y, m.z);
    m.root.rotation.order = 'YXZ';
    m.root.rotation.y = m.rot;
    m.root.rotation.x += ((flat || !d.wheels ? 0 : -Math.atan2(f - b, h * 2)) - m.root.rotation.x) * k;
    // 공정: 끝난 단계까지 + 하는 단계의 몫만큼
    const total = m.stages.reduce((a, q) => a + q.length, 0);
    let vis = 0;
    m.stages.forEach((q, i) => { vis += i < e.stage ? q.length : i === e.stage ? Math.floor(q.length * e.work + 0.02) : 0; });
    if (e.state !== 'build') vis = total;
    if (vis !== m.shown) { let i = 0; for (const q of m.stages) for (const o of q) o.visible = i++ < vis; m.shown = vis; }
    if (e.state === 'wreck') {
      if (!m.wreck) { m.wreck = true; m.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = charMat; }); let i = 0; for (const q of m.stages) for (const o of q) if (h3(i++, e.id) < 0.45) o.visible = false; }
      const q = sm(e.t / 1.6);
      m.root.rotation.z = q * 0.16 * (e.id % 2 ? 1 : -1); m.root.scale.y = 1 - q * 0.45; m.root.position.y = m.y - Math.max(0, e.t - 50) * 0.12;
      return;
    }
    const cl = d.climb, up = !cl ? 0 : e.state === 'act' ? 1 : e.state === 'raise' ? sm(e.t / cl.raise) : 0;
    if (e.kind === 'bije' && m.a) {
      const L = m.a.userData.L as number, lean = m.a.userData.lean as number, carry = e.state === 'move';
      // 들고 가기: 앞뒤로 눕혀 허리 높이 · 세우기 · 밀려 넘어지기 (뒤로)
      let a = Math.PI / 2, z = -L / 2, y = carry ? 1.0 : 0.12;
      if (e.state === 'act') { a = lean; z = 0; y = 0; }
      else if (e.state === 'raise') { const from = (e.falls ?? 0) > 0 ? -Math.PI / 2 : Math.PI / 2; const q = up; a = from + (lean - from) * q; z = (e.falls ? 0 : -L / 2) * (1 - q); y = 0.12 * (1 - q); }
      else if (e.state === 'down') { const q = Math.min(1, e.t / 1.1); a = lean + (-Math.PI / 2 + 0.03 - lean) * q * q; z = 0; y = 0.08 * q; }
      m.a.rotation.x += (a - m.a.rotation.x) * Math.min(1, dt * 14); m.a.position.z += (z - m.a.position.z) * Math.min(1, dt * 14); m.a.position.y += (y - m.a.position.y) * Math.min(1, dt * 14);
    } else if (e.kind === 'unje' && m.b) m.b.rotation.x = (e.state === 'down' ? -0.5 * (1 - Math.abs(1 - Math.min(2, e.t))) : 0) + (1 - (e.state === 'down' ? 1 : up)) * -Math.PI * 0.985;
    else if (e.kind === 'nucha' && m.b) m.b.rotation.x = -(1 - up) * Math.PI * 0.49;
    else if (e.kind === 'dangcha' && m.b) { const per = d.hit!.every, q = 1 - Math.max(0, Math.min(1, e.cd / per)); const sw = e.state !== 'act' ? 0 : q < 0.7 ? -0.55 * sm(q / 0.7) : -0.55 + 1.35 * ((q - 0.7) / 0.3) ** 2; m.b.position.z += ((q < 0.08 && e.state === 'act' ? 0.8 * (1 - q / 0.08) : sw) - m.b.position.z) * Math.min(1, dt * 18); }
    else if (e.kind === 'tuseokgi' && m.b) {
      const q = e.state === 'act' ? e.t : 9, rest = -0.62, hi = 1.05;
      const a = q < 0.38 ? rest + (hi - rest) * (q / 0.38) ** 2 : q < 0.7 ? hi : rest + (hi - rest) * (1 - sm((q - 0.7) / 2.2));
      m.b.rotation.x = a;
      const y = 3.3 - Math.sin(a) * 1.95;
      for (const r of m.ropes ?? []) { r.rotation.x = -a; r.scale.y = Math.max(0.3, y - 1.35); }
    }
  }

  private frameCamps() {
    const seen = new Set<number>();
    for (const c of this.siege.camps) {
      if (c.phase === 'in') continue;
      seen.add(c.id);
      let v = this.camps.get(c.id);
      const l = this.fort.line(c.fort);
      if (!v && l) {
        const g = new THREE.Group(), p = this.fort.at(l, c.s), men = c.squads.length, cloth = new THREE.MeshStandardMaterial({ color: this.tentColor(c.faction), roughness: 1, flatShading: true, side: THREE.DoubleSide });
        for (let i = 0; i < Math.min(4, 1 + men); i++) {
          const o = (i - Math.min(3, men) / 2) * 6.5, x = c.x + p.nx * (11 + (i % 2) * 2.5) + p.tx * o, z = c.z + p.nz * (11 + (i % 2) * 2.5) + p.tz * o;
          const t = new THREE.Group();
          const cone = new THREE.Mesh(new THREE.ConeGeometry(2, 1.5, 10, 1, true).translate(0, 1.95, 0), cloth), wall = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 2.05, 1.25, 10, 1, true, 0.35, Math.PI * 2 - 0.7).translate(0, 0.62, 0), cloth);
          cone.castShadow = wall.castShadow = true;
          t.add(cone, wall, piece((b) => { beam(b, [0, 0, 0], [0, 3.1, 0], 0.09, 0.09, COL.wood); }));
          t.position.set(x, this.groundAt(x, z), z); t.rotation.y = Math.atan2(-p.nx, -p.nz);
          g.add(t);
        }
        const logs: THREE.Object3D[] = [], bx = c.x + p.tx * 12 + p.nx * 4, bz = c.z + p.tz * 12 + p.nz * 4;
        for (let i = 0; i < 15; i++) { const r = i < 5 ? 0 : i < 9 ? 1 : i < 12 ? 2 : i < 14 ? 3 : 4, n = [5, 4, 3, 2, 1][r], j = i - [0, 5, 9, 12, 14][r]; const q = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.6, 7).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: FORT_LOOK.colors.wood, flatShading: true })); q.castShadow = true; q.position.set(bx + p.tx * (j - (n - 1) / 2) * 0.35, this.groundAt(bx, bz) + 0.17 + r * 0.3, bz + p.tz * (j - (n - 1) / 2) * 0.35); q.rotation.y = Math.atan2(p.nx, p.nz); g.add(q); logs.push(q); }
        v = { g, logs };
        this.camps.set(c.id, v);
      }
      v?.logs.forEach((o, i) => { o.visible = c.wood > i * 3; });
    }
    for (const id of [...this.camps.keys()]) if (!seen.has(id)) this.camps.delete(id);
  }

  private frameFx(dt: number) {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
    let n = 0;
    const burning: { x: number; y: number; z: number; s: number }[] = this.fires();
    for (const e of this.siege.engines) if (e.burn && e.state !== 'wreck') { const d = engineDef(e.kind); for (let i = 0; i < 3; i++) { const [x, z] = this.siege.toWorld(e, (h3(e.id, i) - 0.5) * d.w, (h3(e.id, i + 5) - 0.5) * d.len); burning.push({ x, y: this.groundAt(x, z) + 1 + h3(i, e.id) * 1.6, z, s: 1.1 }); } }
    this.flights = this.flights.filter((f) => (f.t += dt) < f.dur);
    for (const f of this.flights) {
      const k = f.t / f.dur, y = f.kind === 'stone' ? f.ay + (f.by - f.ay) * k * k + Math.sin(k * Math.PI) * f.arc : f.ay + (f.by - f.ay) * k + Math.sin(k * Math.PI) * f.arc;
      P.set(f.ax + (f.bx - f.ax) * k, y, f.az + (f.bz - f.az) * k);
      if (f.kind === 'fire') { burning.push({ x: P.x, y: P.y - 0.1, z: P.z, s: 0.32 }); continue; }
      if (n >= 64) continue;
      Q.setFromEuler(new THREE.Euler(f.t * 5, f.t * 3, 0)); S.setScalar(f.r); this.rocks.setMatrixAt(n++, M.compose(P, Q, S));
    }
    this.rocks.count = n; this.rocks.instanceMatrix.needsUpdate = true;
    let a = 0, b = 0;
    this.puffT += dt;
    const puff = this.puffT > 0.3; if (puff) this.puffT = 0;
    burning.slice(0, 160).forEach((f, i) => {
      for (let j = 0; j < 3 && a < 480; j++) {
        const w = this.t * (5 + h3(i, j) * 3) + h3(j, i) * 9, r = f.s * 0.28;
        P.set(f.x + Math.sin(j * 2.1 + i) * r, f.y, f.z + Math.cos(j * 2.1 + i) * r); Q.setFromEuler(new THREE.Euler(Math.sin(w) * 0.12, w * 0.1, Math.cos(w * 0.8) * 0.12));
        S.set(f.s * (0.75 + Math.sin(w) * 0.12), f.s * (0.8 + Math.sin(w * 1.3) * 0.28 + h3(j, i) * 0.3), f.s * (0.75 + Math.cos(w) * 0.12)); this.flame.setMatrixAt(a++, M.compose(P, Q, S));
      }
      if (b < 240) { P.set(f.x, f.y, f.z); S.setScalar(f.s * (0.9 + Math.sin(this.t * 9 + i) * 0.15)); Q.identity(); this.core.setMatrixAt(b++, M.compose(P, Q, S)); }
      if (puff && f.s > 0.5 && this.puffs.length < 200 && Math.random() < 0.6) this.puffs.push({ x: f.x, y: f.y + f.s, z: f.z, t: 0, s: f.s });
    });
    this.flame.count = a; this.core.count = b; this.flame.instanceMatrix.needsUpdate = this.core.instanceMatrix.needsUpdate = true;
    this.puffs = this.puffs.filter((p) => (p.t += dt) < 3.2);
    this.puffs.forEach((p, i) => { const k = p.t / 3.2; P.set(p.x + k * 1.4, p.y + p.t * 1.5, p.z + k * 0.5); S.setScalar(p.s * (0.5 + k * 1.7) * (k > 0.7 ? (1 - k) / 0.3 : 1) + 0.001); Q.identity(); this.smoke.setMatrixAt(i, M.compose(P, Q, S)); });
    this.smoke.count = this.puffs.length; this.smoke.instanceMatrix.needsUpdate = true;
  }
}
