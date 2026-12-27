import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { BRIDGE_LOOK } from '../data/bridges';
import { BRIDGE_STAGES, BRIDGE_WORK as K } from '../data/bridgeStages';
import { ROAD_LOOK } from '../data/roads';
import { WATERWAYS } from '../data/waterways';
import { bridgeParts, finished, ruinParts, shapeOf, wearLevel, wornParts, type BridgeShape, type BridgeState, type P2, type P3, type Part } from '../entities/BridgeGeom';
import type { BridgeId } from '../data/bridges';
import type { WorkBoat } from '../systems/BridgeCrew';
import type { BridgeSystem } from '../systems/BridgeSystem';
import type { Terrain } from '../world/Terrain';

const ICO = new THREE.IcosahedronGeometry(1, 1);

/** 부재들을 한 메시로 (다리마다 하나 — 그리는 횟수 = 다리 수). userData.starts = 부재마다 첫 꼭짓점 */
export function partsGeometry(S: BridgeShape, parts: Part[], seed: number): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], lift: number[] = [], rnd = mulberry32(seed + 5), c = new THREE.Color(), starts: number[] = [], floats = S.kind === 'bae';
  const [ax, az] = S.a, [dx, dz] = S.dir;
  // 다리 좌표 [s, y, v] → 세상
  const W = (p: THREE.Vector3) => new THREE.Vector3(ax + dx * p.x - dz * p.z, p.y, az + dz * p.x + dx * p.z);
  const u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    n.crossVectors(u.subVectors(b, a), v.subVectors(d, a)).normalize();
    for (const p of [a, b, d]) { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
  };
  const V = (p: P3) => new THREE.Vector3(...p);
  const up = new THREE.Vector3(0, 1, 0), alt = new THREE.Vector3(1, 0, 0);
  /** 배다리: 부재마다 물을 따라 떠오르는 몫 */
  const float = () => { if (floats) for (let i = lift.length; i < pos.length / 3; i++) lift.push(S.float((pos[i * 3] - ax) * dx + (pos[i * 3 + 2] - az) * dz)); };
  for (const P of parts) {
    float();
    starts.push(pos.length / 3);
    c.setHex(P.c).multiplyScalar(1 + (rnd() - 0.5) * 2 * BRIDGE_LOOK.vary);
    if (P.t === 'rock') {
      const g = ICO.getAttribute('position'), r = mulberry32(P.seed ?? 1), jit = new Map<string, number>(), pt: THREE.Vector3[] = [];
      for (let i = 0; i < g.count; i++) {
        const x = g.getX(i), y = g.getY(i), z = g.getZ(i), k = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
        let q = jit.get(k); if (q === undefined) jit.set(k, (q = 0.88 + r() * 0.2));
        // 윗면은 디디기 좋게 납작하다
        pt.push(W(new THREE.Vector3(P.p[0] + (x * q * P.w) / 1.7, P.p[1] + (Math.min(y, 0.62) / 0.62) * (y > 0 ? P.h / 2 : P.h * 0.31), P.p[2] + (z * q * P.d) / 1.7)));
      }
      for (let i = 0; i < pt.length; i += 3) tri(pt[i], pt[i + 1], pt[i + 2]);
      continue;
    }
    // 각재는 늘 s가 커지는 쪽으로 (뒤집히면 면이 안을 본다)
    const flip = P.t === 'beam' && P.p[0] > P.q[0], a = V(flip ? P.q : P.p), b = V(flip ? P.p : P.q), axis = b.clone().sub(a), L = axis.length();
    if (L < 1e-4) continue;
    axis.divideScalar(L);
    if (P.t === 'log') {
      const e1 = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? alt : up).normalize(), e2 = new THREE.Vector3().crossVectors(axis, e1), N = 6;
      const ring = (o: THREE.Vector3, r: number) => Array.from({ length: N }, (_, k) => W(o.clone().addScaledVector(e1, Math.cos((k / N) * Math.PI * 2) * r).addScaledVector(e2, Math.sin((k / N) * Math.PI * 2) * r)));
      const A = ring(a, P.r), B = ring(b, P.r * 0.9), ca = W(a), cb = W(b);
      for (let k = 0; k < N; k++) { const q = (k + 1) % N; tri(A[k], A[q], B[q]); tri(A[k], B[q], B[k]); tri(ca, A[q], A[k]); tri(cb, B[k], B[q]); }
    } else {
      // 윗면이 p–q 높이인 각재
      const side = new THREE.Vector3(0, 0, 1), dn = new THREE.Vector3().crossVectors(axis, side).normalize(); if (dn.y > 0) dn.negate();
      const cor = (o: THREE.Vector3) => [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([g, h]) => W(o.clone().addScaledVector(side, (g * P.w) / 2).addScaledVector(dn, h * P.h)));
      const A = cor(a), B = cor(b), quad = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3) => { tri(p, q, r); tri(p, r, s); };
      quad(A[0], A[1], B[1], B[0]); quad(A[2], A[3], B[3], B[2]); quad(A[1], A[2], B[2], B[1]); quad(A[3], A[0], B[0], B[3]); quad(A[0], A[3], A[2], A[1]); quad(B[0], B[1], B[2], B[3]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  float();
  if (floats) g.setAttribute('aLift', new THREE.Float32BufferAttribute(lift, 1));
  g.computeBoundingSphere();
  g.userData.starts = [...starts, pos.length / 3];
  return g;
}

interface Mover { mesh: THREE.Mesh; i: number; t: number; dur: number; out: boolean; landed: boolean }
/** 조각들을 차례대로 드러내는 메시 하나: 자리 잡은 앞부분은 그리는 범위로, 들어오는 조각은 따로 움직인다 */
interface Rows { mesh: THREE.Mesh; rows: { g: number; n: number; from: number; to: number; at: THREE.Vector3; s: number }[]; shown: number; movers: Mover[]; pool: THREE.Mesh[] }
interface Job { kind: BridgeId; S: BridgeShape; main: Rows; tmp: Rows | null; /** 걷거나 헐어 내리는 중 */ down: boolean }

/** 다리 재질: 배다리의 물 위 부재(aLift)는 물이 불어 오른 만큼 떠오른다 */
export function bridgeMaterial(rise: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uRise = rise;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLift; uniform float uRise;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += aLift * uRise;');
  };
  return m;
}
/** 다리 그리기: 다 놓인 다리는 메시 하나, 놓기 미리보기는 비치는 모습 */
export class BridgeRenderer {
  readonly group = new THREE.Group();
  /** 배다리가 떠오른 높이 */
  private rise = { value: 0 };
  private mat = bridgeMaterial(this.rise);
  private meshes = new Map<number, THREE.Mesh>();
  private ghosts: { mesh: THREE.Mesh; sig: string }[] = [];
  private okMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: true });
  private badMat = new THREE.MeshBasicMaterial({ color: ROAD_LOOK.previewBad, transparent: true, opacity: 0.5 });
  private hot = new THREE.MeshBasicMaterial({ color: ROAD_LOOK.previewBad, transparent: true, opacity: 0.4, depthTest: false });
  private pickMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  private marked: THREE.Mesh | null = null;
  private markOf: { id: number; pick: boolean } | null = null;

  /** 짓는 중인 다리 */
  private jobs = new Map<number, Job>();
  /** 불타는 다리: 타들어 갈수록 검게 그을린다 */
  private scorch = new Map<number, THREE.MeshLambertMaterial>();
  private lift: THREE.Group | null = null;
  private liftT = 0;
  private boats: THREE.Mesh[] = [];
  private boatGeo: THREE.BufferGeometry | null = null;
  /** main이 잇는다: 0 없음 · 1 녹로 · 2 거중기, 그 모형 · 조각이 자리 잡음 */
  liftLevel: () => number = () => 0;
  makeLift: (lv: number) => THREE.Group = () => new THREE.Group();
  onLand: (x: number, y: number, z: number, wet: boolean, what: 'wood' | 'stone' | 'earth') => void = () => {};

  constructor(private sys: BridgeSystem, private terrain: Terrain) {}

  changed(ids: number[]) {
    for (const id of ids) {
      const S = this.sys.shape(id), m = this.meshes.get(id), b = this.sys.get(id);
      this.endJob(id);
      if (!S || !b) { if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(id); } continue; }
      if (b.stage !== undefined || b.take) { if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(id); } this.startJob(b, S); continue; }
      const g = partsGeometry(S, b.down ? ruinParts(S, id, b.down.why, b.kept?.wood ?? 0) : wornParts(S, id, wearLevel(this.sys.ratio(b))), id);
      if (m) { m.geometry.dispose(); m.geometry = g; continue; }
      const mesh = new THREE.Mesh(g, this.mat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh); this.meshes.set(id, mesh);
    }
    if (this.markOf && ids.includes(this.markOf.id)) this.mark(this.markOf.id, this.markOf.pick);
  }

  // ── 짓는 모습 ──

  private startJob(b: BridgeState, S: BridgeShape) {
    const parts = this.sys.pieces(b.id)!.parts, heads = BRIDGE_STAGES[b.kind].findIndex((q) => q.id === 'head'), all = finished(parts);
    // 걷거나 헐 때 다리머리는 끝까지 남는다
    const main = this.rows(S, b.take ? [...all.filter((p) => p.g === heads), ...all.filter((p) => p.g !== heads)] : all, b.id), tmp = b.take ? [] : parts.filter((p) => p.tmp);
    const job: Job = { kind: b.kind, S, main, tmp: tmp.length ? this.rows(S, tmp, b.id) : null, down: !!b.take };
    this.jobs.set(b.id, job);
    // 불러온 공사: 이미 놓인 만큼은 바로 보인다
    const [a, t] = this.targets(b, job);
    main.shown = a; if (job.tmp) job.tmp.shown = t;
    this.range(main); if (job.tmp) this.range(job.tmp);
  }
  private rows(S: BridgeShape, parts: Part[], seed: number): Rows {
    const g = partsGeometry(S, parts, seed), starts = g.userData.starts as number[], mesh = new THREE.Mesh(g, this.mat), out: Rows['rows'] = [];
    parts.forEach((p, i) => {
      const last = out[out.length - 1], q = p.t === 'rock' ? p.p : p.q, s = (p.p[0] + q[0]) / 2, v = (p.p[2] + q[2]) / 2;
      if (last && last.g === p.g && last.n === p.n) { last.to = starts[i + 1]; return; }
      out.push({ g: p.g, n: p.n, from: starts[i], to: starts[i + 1], s, at: new THREE.Vector3(S.a[0] + S.dir[0] * s - S.dir[1] * v, (p.p[1] + q[1]) / 2, S.a[1] + S.dir[1] * s + S.dir[0] * v) });
    });
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return { mesh, rows: out, shown: 0, movers: [], pool: [] };
  }
  private endJob(id: number) {
    const j = this.jobs.get(id);
    if (!j) return;
    this.jobs.delete(id);
    for (const r of [j.main, j.tmp]) if (r) { for (const m of [r.mesh, ...r.pool]) { this.group.remove(m); m.geometry.dispose(); } }
  }
  /** 지금 보여야 할 조각 수 [다리, 임시 틀] */
  private targets(b: BridgeState, j: Job): [number, number] {
    if (j.down) return [j.main.rows.length - this.sys.placed(b), 0];
    const g = b.stage ?? 99, k = this.sys.placed(b), n = (r: Rows) => { let c = 0; while (c < r.rows.length && (r.rows[c].g < g || (r.rows[c].g === g && r.rows[c].n < k))) c++; return c; };
    const strike = BRIDGE_STAGES[j.kind][g]?.strike;
    return [n(j.main), j.tmp ? (strike ? j.tmp.rows.length - k : n(j.tmp)) : 0];
  }
  private range(r: Rows) {
    const lo = r.movers.reduce((m, q) => (q.landed && !q.out ? m : Math.min(m, q.i)), r.shown);
    for (const q of [...r.movers]) if (q.landed && !q.out && q.i < lo) this.free(r, q);
    r.mesh.geometry.setDrawRange(0, lo > 0 ? r.rows[lo - 1].to : 0);
    r.mesh.visible = lo > 0;
  }
  private free(r: Rows, q: Mover) { q.mesh.visible = false; r.movers.splice(r.movers.indexOf(q), 1); }
  private mover(r: Rows, i: number, dur: number, out: boolean) {
    let mesh = r.pool.find((m) => !m.visible);
    if (!mesh) {
      // 꼭짓점은 본 메시와 나눠 쓰고 그리는 범위만 다르다
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(r.mesh.geometry.attributes)) g.setAttribute(k, a);
      mesh = new THREE.Mesh(g, this.mat); mesh.frustumCulled = false; mesh.castShadow = true;
      r.pool.push(mesh); this.group.add(mesh);
    }
    mesh.geometry.setDrawRange(r.rows[i].from, r.rows[i].to - r.rows[i].from);
    mesh.visible = true;
    r.movers.push({ mesh, i, t: 0, dur, out, landed: false });
  }
  private advance(j: Job, r: Rows, goal: number, dt: number) {
    const st = (i: number) => BRIDGE_STAGES[j.kind][r.rows[i].g];
    // 한꺼번에 너무 많이 바뀌면(빨리 감기) 바로 보인다
    if (Math.abs(goal - r.shown) > K.movers) { for (const q of [...r.movers]) this.free(r, q); r.shown = goal; }
    while (r.shown < goal && r.movers.filter((q) => !q.landed).length < K.movers) { this.mover(r, r.shown, K.moveSec[st(r.shown).move], false); r.shown++; }
    while (r.shown > goal) { r.shown--; const was = r.movers.find((q) => q.i === r.shown); if (was) this.free(r, was); this.mover(r, r.shown, 1.5, true); }
    for (const q of [...r.movers]) {
      if (q.landed) continue;
      q.t += dt / q.dur;
      const row = r.rows[q.i], S = j.S, p = q.mesh.position, k = Math.min(1, q.t), e = 1 - (1 - k) ** 3, g = row.s < S.len / 2 ? -1 : 1;
      p.set(0, 0, 0);
      if (q.out && j.down) { const o = 2.2 * k * k * g; p.set(S.dir[0] * o, 0.9 * Math.sin((k * Math.PI) / 2), S.dir[1] * o); } // 떼어 낸 부재는 들어 물가 쪽으로
      else if (q.out) p.y = -2.6 * k * k; // 걷어 낸 틀은 아래로 내려앉아 물에 든다
      else switch (st(q.i).move) {
        case 'drive': p.y = 1.5 * (1 - Math.min(1, (Math.floor(k * 5) + Math.min(1, (k * 5) % 1 * 4)) / 5)); break;
        case 'slide': { const o = K.slideFrom * (1 - e) * g; p.set(S.dir[0] * o, 0.25 * Math.sin(Math.PI * k), S.dir[1] * o); break; }
        case 'float': { const o = K.floatFrom * (1 - e); p.set(S.dir[1] * o, Math.sin(k * 14) * 0.03, -S.dir[0] * o); break; }
        case 'heap': p.y = -0.12 * (1 - e); break;
        default: p.y = K.dropFrom * (1 - k * k);
      }
      if (q.t < 1) continue;
      const wet = (q.out && !j.down) || (st(q.i).at === 'water' && row.at.y < S.water + 0.8 && row.s > S.s0 && row.s < S.s1);
      this.onLand(row.at.x, wet ? S.water : row.at.y, row.at.z, wet, st(q.i).id === 'earth' ? 'earth' : j.kind === 'seop' || j.kind === 'namu' || j.kind === 'bae' || r === j.tmp ? 'wood' : 'stone');
      p.set(0, 0, 0);
      if (q.out) this.free(r, q); else q.landed = true;
    }
    this.range(r);
  }

  /** 매 프레임 (dt = 게임 초) */
  frame(dt: number, boats: WorkBoat[]) {
    this.rise.value = this.terrain.swell * WATERWAYS.swell.up.big;
    for (const b of this.sys.list) {
      const m = b.burn && this.meshes.get(b.id);
      if (!m) continue;
      let q = this.scorch.get(b.id);
      if (!q) { q = this.mat.clone(); q.onBeforeCompile = this.mat.onBeforeCompile; this.scorch.set(b.id, q); }
      m.material = q; q.color.setRGB(1 - 0.74 * b.burn!.p, 1 - 0.79 * b.burn!.p, 1 - 0.82 * b.burn!.p);
    }
    for (const [id, q] of this.scorch) if (!this.sys.get(id)?.burn) { const m = this.meshes.get(id); if (m) m.material = this.mat; q.dispose(); this.scorch.delete(id); }
    for (const [id, j] of this.jobs) {
      const b = this.sys.get(id);
      if (!b) continue;
      const [a, t] = this.targets(b, j);
      this.advance(j, j.main, a, dt);
      if (j.tmp) this.advance(j, j.tmp, t, dt);
    }
    boats.forEach((q, i) => {
      if (!this.boats[i]) { const m = new THREE.Mesh((this.boatGeo ??= boatGeometry()), this.mat); m.castShadow = true; this.boats.push(m); this.group.add(m); }
      const m = this.boats[i]; m.visible = q.on; m.position.set(q.x, q.y + Math.sin(this.liftT * 40 + i) * 0.01, q.z); m.rotation.y = q.rot;
    });
    for (let i = boats.length; i < this.boats.length; i++) this.boats[i].visible = false;
    this.frameLift(dt);
  }
  /** 무거운 돌을 드는 장치 (연구했을 때, 돌 얹는 공정에만) */
  private frameLift(dt: number) {
    this.liftT = (this.liftT + dt / 7) % 1;
    const lv = this.liftLevel(), q = lv ? this.sys.sites.find((s) => s.st.lift && s.piece) : undefined;
    if (!q) { if (this.lift) this.lift.visible = false; return; }
    if (!this.lift || this.lift.userData.lv !== lv) { if (this.lift) this.group.remove(this.lift); this.lift = this.makeLift(lv); this.lift.userData.lv = lv; this.lift.scale.setScalar(K.liftScale); this.group.add(this.lift); }
    const g = this.lift, S = q.shape, left = q.piece!.s < S.len / 2, s = left ? 0.4 : S.len - 0.4, v = S.hw + 1.5;
    const x = S.a[0] + S.dir[0] * s - S.dir[1] * v, z = S.a[1] + S.dir[1] * s + S.dir[0] * v;
    g.visible = true;
    g.position.set(x, this.terrain.groundAt(x, z), z);
    g.rotation.y = Math.atan2(-S.dir[1], S.dir[0]);
    const t = this.liftT, k = t < 0.6 ? t / 0.6 : t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25, load = g.getObjectByName('load'), rope = g.getObjectByName('rope');
    if (!load || !rope) return;
    const top = g.userData.top as number, y = 0.2 + Math.max(1.2, (S.top(S.len / 2) - g.position.y + 0.6) / K.liftScale) * k;
    load.position.y = y; load.children[0].visible = t < 0.75;
    rope.position.y = (top + y + 0.6) / 2; rope.scale.y = Math.max(0.05, top - y - 0.6);
  }

  /** 미리보기 (ok가 거짓이면 붉게) */
  preview(list: { kind: BridgeId; a: P2; b: P2; ok: boolean }[]) {
    list.forEach((p, i) => {
      const sig = `${p.kind}|${[...p.a, ...p.b].map((v) => v.toFixed(2)).join()}`;
      let g = this.ghosts[i];
      if (!g) { g = { mesh: new THREE.Mesh(new THREE.BufferGeometry(), this.okMat), sig: '' }; this.ghosts.push(g); this.group.add(g.mesh); }
      if (g.sig !== sig) { g.sig = sig; g.mesh.geometry.dispose(); const S = shapeOf(this.terrain, p.kind, p.a, p.b); g.mesh.geometry = partsGeometry(S, finished(bridgeParts(S, 1)), 1); }
      g.mesh.material = p.ok ? this.okMat : this.badMat;
      g.mesh.visible = true;
    });
    for (let i = list.length; i < this.ghosts.length; i++) this.ghosts[i].mesh.visible = false;
  }
  /** 허물 다리를 붉게 (pick = 고른 다리를 밝게) */
  mark(id: number | null, pick = false) {
    this.markOf = id === null ? null : { id, pick };
    if (this.marked) { this.group.remove(this.marked); this.marked = null; }
    const m = id === null ? undefined : this.meshes.get(id) ?? this.jobs.get(id)?.main.mesh;
    if (m) { this.marked = new THREE.Mesh(m.geometry, pick ? this.pickMat : this.hot); this.marked.renderOrder = 6; this.group.add(this.marked); }
  }
  stats() { let tris = 0; for (const m of this.meshes.values()) tris += m.geometry.getAttribute('position').count / 3; return { bridges: this.meshes.size, jobs: this.jobs.size, movers: [...this.jobs.values()].reduce((n, j) => n + j.main.movers.length + (j.tmp?.movers.length ?? 0), 0), tris }; }
}

/** 물일에 쓰는 작은 배: 길이는 z축, 물낯이 y = 0 */
function boatGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [], L = BRIDGE_LOOK, log = (p: P3, q: P3, r: number, c: number) => parts.push({ t: 'log', p, q, r, c, g: 0, n: 0 });
  const rib: [number, number, number][] = [[-2.2, 0.36, 0.3], [-1.3, 0.05, 0.6], [0, 0, 0.68], [1.3, 0.05, 0.6], [2.2, 0.36, 0.3]];
  for (let i = 0; i + 1 < rib.length; i++) {
    const [v0, u0, w0] = rib[i], [v1, u1, w1] = rib[i + 1];
    for (const q of [-0.6, -0.2, 0.2, 0.6]) log([q * w0, u0 - 0.02, v0], [q * w1, u1 - 0.02, v1], 0.13, L.hullIn);
    for (const g of [-1, 1]) for (const [o, h] of [[0.9, 0.14], [1, 0.32]]) log([g * w0 * o, u0 + h, v0], [g * w1 * o, u1 + h, v1], 0.1, L.hull);
  }
  return partsGeometry({ a: [0, 0], dir: [1, 0] } as unknown as BridgeShape, parts, 9);
}
