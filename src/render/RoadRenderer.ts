import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { ROAD_LOOK, roadGrade, type RoadGradeId } from '../data/roads';
import { pointAt, type RoadEdge } from '../entities/Road';
import type { RoadConstruction } from '../systems/RoadConstruction';
import type { RoadNetwork } from '../systems/RoadNetwork';
import type { Terrain } from '../world/Terrain';

/** 가로 칸 수 (지형에 붙이기 + 바퀴 자국 줄) */
const ACROSS = 6;

/**
 * 길 그리기.
 * - 간선마다 지형에 붙인 띠(면 단위 색). 구간마다 끝난 공정에 따라 색이 바뀐다:
 *   경계 표시(말뚝·새끼줄만) → 흙 → 다진 길 (중로: 바퀴 자국·가장자리 돌, 대로: 자갈 → 박석·경계석)
 * - 지금 하는 단계는 진행만큼 앞부분이 다음 색으로 칠해진다
 * - 말뚝·돌·경계석은 InstancedMesh 하나씩
 * - 놓기 미리보기 띠 (놓을 수 없는 곳은 빨강)
 */
export class RoadRenderer {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private meshes = new Map<number, THREE.Mesh>();
  private stakes: THREE.InstancedMesh;
  private stones: THREE.InstancedMesh;
  private curbs: THREE.InstancedMesh;
  private rope: THREE.LineSegments;
  private preview: THREE.Mesh;
  private previewMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private dirty = new Set<number>();
  private propsDirty = true;
  private active = new Set<number>();
  private acc = 0;
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private terrain: Terrain, private net: RoadNetwork, private build: RoadConstruction) {
    const L = ROAD_LOOK;
    const mk = (geo: THREE.BufferGeometry, color: number, n: number) => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), n);
      im.count = 0;
      im.castShadow = true;
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    };
    this.stakes = mk(new THREE.BoxGeometry(0.06, 1, 0.06).translate(0, 0.5, 0), L.stake, 4096);
    this.stones = mk(new THREE.DodecahedronGeometry(0.13, 0), L.stone, 8192);
    this.curbs = mk(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), L.curb, 8192);
    this.rope = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: L.rope }));
    this.rope.frustumCulled = false;
    this.group.add(this.rope);
    this.preview = new THREE.Mesh(new THREE.BufferGeometry(), this.previewMat);
    this.preview.renderOrder = 3;
    this.preview.visible = false;
    this.group.add(this.preview);
  }

  /** 길 모양이 바뀜 (놓기·철거·자르기·올리기) */
  changed() {
    for (const id of [...this.meshes.keys()]) if (!this.net.edge(id)) this.drop(id);
    for (const e of this.net.roads.edges) this.dirty.add(e.id);
    this.propsDirty = true;
  }

  /** 구간 공정이 넘어감 */
  progressed(edge: number) { this.dirty.add(edge); this.propsDirty = true; }

  /** 지형이 바뀌면 다시 붙인다 */
  terrainChanged() { this.changed(); }

  frame(dt: number) {
    // 공사 중인 간선은 진행을 따라 조금씩 다시 칠한다
    if ((this.acc += dt) > 0.3) {
      this.acc = 0;
      for (const id of this.active) this.dirty.add(id);
    }
    if (this.dirty.size) {
      this.active.clear();
      for (const id of this.dirty) {
        const e = this.net.edge(id);
        if (e) this.rebuild(e);
      }
      for (const e of this.net.roads.edges) if (!this.net.edgeComplete(e)) this.active.add(e.id);
      this.dirty.clear();
    }
    if (this.propsDirty) { this.propsDirty = false; this.rebuildProps(); }
  }

  private drop(id: number) {
    const m = this.meshes.get(id);
    if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(id); }
  }

  private y(x: number, z: number, grade: RoadGradeId) {
    return Math.max(this.terrain.heightAt(x, z), 0.05) + ROAD_LOOK.lift[grade];
  }

  /** 구간의 겉모습 단계: 끝난 단계 id 목록 */
  private doneIds(e: RoadEdge, i: number) {
    return roadGrade(e.grade).stages.slice(0, e.segs[i].stage).map((s) => s.id);
  }

  /** 띠 색 (null = 아직 칠하지 않음) */
  private colorOf(e: RoadEdge, ids: string[], lane: number, along: number, seed: number): THREE.Color | null {
    const g = roadGrade(e.grade), L = ROAD_LOOK, c = this.c;
    if (!ids.includes('clear')) return null;
    if (ids.includes('pave')) {
      // 박석: 줄눈(가장자리 한 줄)·장마다 살짝 다른 색
      const k = Math.floor(along / L.paveSize) + lane * 7;
      // 줄마다 반 장씩 엇갈린 박석, 장 사이 색 차이로 줄눈을 대신한다
      const k2 = Math.floor(along / L.paveSize + (lane % 2) * 0.5) * 13 + lane * 7;
      c.set(L.paving).lerp(this.tmp.set(L.joint), 0.25 * hash(k2 + seed)).multiplyScalar(0.94 + 0.1 * hash(k + seed));
      return c;
    }
    if (ids.includes('gravel')) return c.set(L.gravel).multiplyScalar(0.92 + 0.14 * hash(lane * 131 + Math.floor(along * 2) + seed));
    if (ids.includes('tamp')) {
      c.set(g.look.color).multiplyScalar(0.96 + 0.06 * hash(lane * 17 + Math.floor(along) + seed));
      // 바퀴 자국: 가운데 양옆 줄
      if (g.look.ruts && ids.includes('edge') && (lane === 1 || lane === ACROSS - 2)) c.multiplyScalar(L.rutShade);
      if (lane === 0 || lane === ACROSS - 1) c.lerp(this.tmp.set(g.look.edgeColor), 0.45);
      return c;
    }
    return c.set(L.dirt).multiplyScalar(0.9 + 0.16 * hash(lane * 31 + Math.floor(along * 1.5) + seed));
  }
  private tmp = new THREE.Color();

  private rebuild(e: RoadEdge) {
    const g = roadGrade(e.grade);
    const acc = this.net.lengths(e);
    const Ltot = acc[acc.length - 1];
    const W = g.width / 2;
    const nSeg = e.segs.length;
    const pos: number[] = [], col: number[] = [];
    const step = 1;
    const nAlong = Math.max(1, Math.ceil(Ltot / step));
    const at = (s: number, k: number): [number, number, number] => {
      const p = pointAt(e.pts, acc, s);
      const L = Math.hypot(p.dx, p.dz) || 1;
      const off = -W + (2 * W * k) / ACROSS;
      const x = p.x - (p.dz / L) * off, z = p.z + (p.dx / L) * off;
      return [x, this.y(x, z, e.grade), z];
    };
    for (let a = 0; a < nAlong; a++) {
      const s0 = (Ltot * a) / nAlong, s1 = (Ltot * (a + 1)) / nAlong, sm = (s0 + s1) / 2;
      const si = Math.min(nSeg - 1, Math.floor((sm / Ltot) * nSeg));
      let ids = this.doneIds(e, si);
      // 지금 하는 단계: 구간 안에서 진행만큼은 다음 모습
      const st = g.stages[e.segs[si].stage];
      if (st) {
        const [r0, r1] = this.net.segRange(e, si);
        const need = st.workPerM * (r1 - r0);
        const f = need > 0 ? e.segs[si].work / need : 0;
        if ((sm - r0) / (r1 - r0) < f) ids = [...ids, st.id];
      }
      for (let k = 0; k < ACROSS; k++) {
        const col0 = this.colorOf(e, ids, k, sm, e.id * 977);
        if (!col0) continue;
        const A = at(s0, k), B = at(s1, k), C = at(s1, k + 1), D = at(s0, k + 1);
        // 반시계 (위에서 볼 때) → 법선 +Y
        pos.push(...A, ...C, ...B, ...A, ...D, ...C);
        for (let t = 0; t < 6; t++) col.push(col0.r, col0.g, col0.b);
      }
    }
    let mesh = this.meshes.get(e.id);
    if (!mesh) {
      mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      this.meshes.set(e.id, mesh);
      this.group.add(mesh);
    }
    const geo = mesh.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  /** 말뚝·새끼줄·가장자리 돌·경계석 */
  private rebuildProps() {
    const L = ROAD_LOOK;
    let ns = 0, nst = 0, nc = 0;
    const rope: number[] = [];
    for (const e of this.net.roads.edges) {
      const g = roadGrade(e.grade);
      const acc = this.net.lengths(e);
      const W = g.width / 2;
      const rand = mulberry32(e.id * 7919 + 3);
      for (let i = 0; i < e.segs.length; i++) {
        const ids = this.doneIds(e, i);
        const [r0, r1] = this.net.segRange(e, i);
        const complete = this.net.segComplete(e, i);
        const seg = e.segs[i];
        // 말뚝: 공사 중인 구간에만 (경계 표시 단계는 진행만큼)
        if (!complete) {
          const staking = seg.stage === 0;
          const frac = staking ? seg.work / Math.max(1e-6, g.stages[0].workPerM * (r1 - r0)) : 1;
          const n = Math.max(1, Math.round((r1 - r0) / L.stakeGap));
          let prev: [number, number, number][] | null = null;
          for (let k = 0; k <= n; k++) {
            if (k / n > frac + 1e-6) break;
            const s = r0 + ((r1 - r0) * k) / n;
            const p = pointAt(e.pts, acc, s);
            const len = Math.hypot(p.dx, p.dz) || 1;
            const cur: [number, number, number][] = [];
            for (const side of [-1, 1]) {
              const x = p.x - (p.dz / len) * (W + 0.15) * side, z = p.z + (p.dx / len) * (W + 0.15) * side;
              const y = this.terrain.heightAt(x, z);
              if (ns < this.stakes.instanceMatrix.count) {
                this.m.compose(this.v.set(x, y, z), this.q.identity(), this.s.set(1, L.stakeHeight * (0.9 + rand() * 0.2), 1));
                this.stakes.setMatrixAt(ns++, this.m);
              }
              cur.push([x, y + L.stakeHeight * 0.8, z]);
            }
            if (prev && (ids.includes('stake') || staking)) for (let sd = 0; sd < 2; sd++) rope.push(...prev[sd], ...cur[sd]);
            prev = cur;
          }
        }
        // 가장자리 돌 (중로)
        if (g.look.edgeStones > 0 && ids.includes('edge')) {
          const n = Math.round((r1 - r0) * g.look.edgeStones * 2);
          for (let k = 0; k < n && nst < this.stones.instanceMatrix.count; k++) {
            const s = r0 + (r1 - r0) * rand();
            const side = k % 2 ? 1 : -1;
            const p = pointAt(e.pts, acc, s);
            const len = Math.hypot(p.dx, p.dz) || 1;
            const off = W + (rand() - 0.3) * 0.2;
            const x = p.x - (p.dz / len) * off * side, z = p.z + (p.dx / len) * off * side;
            const sc = 0.8 + rand() * 0.9;
            this.q.setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
            this.m.compose(this.v.set(x, this.terrain.heightAt(x, z) + 0.03, z), this.q, this.s.set(sc, sc * 0.6, sc));
            this.stones.setMatrixAt(nst++, this.m);
          }
        }
        // 경계석 (대로)
        if (g.look.curbs && ids.includes('pave')) {
          const n = Math.max(1, Math.round((r1 - r0) / L.curbGap));
          for (let k = 0; k < n; k++) {
            const s = r0 + ((r1 - r0) * (k + 0.5)) / n;
            const p = pointAt(e.pts, acc, s);
            const len = Math.hypot(p.dx, p.dz) || 1;
            const yaw = Math.atan2(p.dx, p.dz);
            for (const side of [-1, 1]) {
              if (nc >= this.curbs.instanceMatrix.count) break;
              const x = p.x - (p.dz / len) * (W + 0.05) * side, z = p.z + (p.dx / len) * (W + 0.05) * side;
              this.q.setFromAxisAngle(this.v.set(0, 1, 0), yaw);
              this.m.compose(this.v.set(x, this.terrain.heightAt(x, z) - 0.05, z), this.q, this.s.set(0.16, 0.24, L.curbGap * 0.92));
              this.curbs.setMatrixAt(nc++, this.m);
            }
          }
        }
      }
    }
    this.stakes.count = ns; this.stakes.instanceMatrix.needsUpdate = true;
    this.stones.count = nst; this.stones.instanceMatrix.needsUpdate = true;
    this.curbs.count = nc; this.curbs.instanceMatrix.needsUpdate = true;
    this.rope.geometry.setAttribute('position', new THREE.Float32BufferAttribute(rope, 3));
  }

  /** 놓기 미리보기 */
  showPreview(pts: [number, number][], bad: boolean[], grade: RoadGradeId) {
    if (pts.length < 2) { this.preview.visible = false; return; }
    const W = roadGrade(grade).width / 2;
    const ok = new THREE.Color(ROAD_LOOK.previewOk), no = new THREE.Color(ROAD_LOOK.previewBad);
    const pos: number[] = [], col: number[] = [];
    const side = (i: number, sgn: number): [number, number, number] => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const x = pts[i][0] - dz * W * sgn, z = pts[i][1] + dx * W * sgn;
      return [x, Math.max(this.terrain.heightAt(x, z), 0) + 0.12, z];
    };
    for (let i = 1; i < pts.length; i++) {
      const A = side(i - 1, -1), B = side(i, -1), C = side(i, 1), D = side(i - 1, 1);
      pos.push(...A, ...C, ...B, ...A, ...D, ...C);
      const c = bad[i] || bad[i - 1] ? no : ok;
      for (let t = 0; t < 6; t++) col.push(c.r, c.g, c.b);
    }
    const geo = this.preview.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    this.preview.visible = true;
  }

  hidePreview() { this.preview.visible = false; }

  /** 진행 표시용 (패널) */
  progressOf(e: RoadEdge) { return this.build.progress(e); }
}

function hash(n: number) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
