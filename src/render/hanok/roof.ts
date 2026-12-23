import * as THREE from 'three';
import type { RoofStyle } from '../../data/buildings/types';

export interface RoofParams {
  style: RoofStyle;
  /** 기둥 중심선 기준 정면·측면 길이 */
  W: number;
  D: number;
  /** 주심(앞뒤 기둥선)에서 서까래 윗면 높이 */
  Ypp: number;
  pitch: number;
  overhang: number;
  lift: number;
  curve: number;
  /** 지붕 마루가 놓일 수 있는 보 위치 (초가 우진각의 마루 길이를 보에 맞춤) */
  beamXs: number[];
  /** 건물 좌표에서의 중심 */
  cx?: number;
  cz?: number;
  /** true면 용마루가 Z 방향 (날개채) */
  alongZ?: boolean;
  /**
   * 지붕 로컬 x 양 끝(-x, +x)의 모양. 없으면 둘 다 style.
   * 'hip' = 우진각 끝(합각 없음, 끝 면도 같은 물매) — 다른 몸체 처마 안으로 들어가 덮이는 끝 (ㄱ·ㄷ자 이음)
   */
  ends?: [EndStyle, EndStyle];
  /** 기와 단면 오목함: 처마 쪽 물매 / 평균 물매 (1이면 평면). 마루 쪽은 2 - 이 값 */
  eaveRatio?: number;
  /** 귀 들림이 처마를 따라 오르기 시작하는 곳: 끝에서 처마 반길이의 이 비율 안쪽 */
  liftReach?: number;
}

export type EndStyle = RoofStyle | 'hip';

/** 경사 지붕면 하나. 볼록 다각형이며 첫 변이 처마선이다. */
export interface RoofFace {
  poly: THREE.Vector3[];
  origin: THREE.Vector3;
  /** 처마선 방향 */
  lat: THREE.Vector3;
  /** 면을 따라 위(마루) 방향 */
  up: THREE.Vector3;
  normal: THREE.Vector3;
  /** 면 좌표 (u: 처마 방향, s: 경사 방향) */
  poly2: [number, number][];
  eaveLen: number;
}

/** 초가 지붕이 중턱에서 솟는 건물: 최고점에서 용마루까지 더 오르는 양 (볼록 값 배율) */
const ROOF_CHOGA_RISE = 0.12;

const dedupe = (pts: THREE.Vector3[]) =>
  pts.filter((p, i) => p.distanceTo(pts[(i + pts.length - 1) % pts.length]) > 1e-3);

/**
 * 지붕 골격 계산. 맞배·팔작·우진각(초가)을 하나의 매개변수 체계로 다룬다.
 *
 * - rx: 용마루 반길이, zg: 합각(박공) 반너비
 *   · 맞배: rx = 처마 끝, zg = 처마 끝 → 측면 경사면 없음
 *   · 우진각(초가): zg = 0 → 측면은 삼각형
 *   · 팔작: 0 < zg < ez → 아래는 우진각, 위는 합각
 * - 끝마다 모양이 다를 수 있다(ends): 다른 몸체 처마 안으로 들어간 끝은 우진각('hip') — ㄱ·ㄷ자에서
 *   몸체 지붕들의 높이 중 가장 높은 것(RoofSet)이 그대로 한 지붕이 되어 바깥 귀 추녀·안쪽 45도 회첨·같은 높이 용마루가 나온다.
 * - 평면·교선·자르기는 평면 기준면에서 계산하고, 높이만 단조 함수 warp(단면 오목함, 조사 R1)로 휜다 —
 *   서까래·개판·보토·기와가 모두 같은 곡면을 따르고, 면이 만나는 선은 그대로 맞물린다.
 *   귀 들림(앙곡·안허리)은 위치의 함수로 그 위에 더한다. 초가의 볼록함은 덮개층에만 (curveOffset).
 */
export class Roof {
  readonly H: number;
  readonly Ye: number;
  readonly ex: number;
  readonly ez: number;
  /** 용마루 반길이 (두 끝 중 큰 쪽) — 끝마다는 rxAt */
  readonly rx: number;
  readonly zg: number;
  readonly Yg: number;
  /** 끝마다 [-x, +x]: 용마루 끝 위치(절댓값)·합각 반너비·합각 아래 높이·모양 */
  readonly rxE: [number, number];
  readonly zgE: [number, number];
  readonly YgE: [number, number];
  readonly endE: [EndStyle, EndStyle];
  readonly faces: RoofFace[] = [];
  /** 박공 삼각형 (x = ±rx) */
  readonly gables: THREE.Vector3[][] = [];
  /** 추녀선: [처마 모서리, 위끝] */
  readonly hips: [THREE.Vector3, THREE.Vector3][] = [];

  readonly cx: number;
  readonly cz: number;
  readonly alongZ: boolean;
  /**
   * 귀마다 들림 배율 (지붕 로컬 [x+z+, x+z-, x-z+, x-z-]). 다른 지붕에 덮이거나 회첨 안쪽인 귀는 0 —
   * 바깥 귀만 휘어 오르고, 안쪽 귀에서는 두 처마가 낮게 만난다 (RoofSet이 정함)
   */
  cornerW = [1, 1, 1, 1];
  /** 덮개 곡선의 기준 높이 (여러 지붕이면 묶음 전체에서 같게 — 회첨·같은 면 이음에서 기와 높이가 맞는다) */
  curveYe: number;
  curveH: number;
  /** 앞뒤 면 (용마루 양쪽) — 합각 안쪽(|x| ≤ rx)의 높이는 이 두 면만 따른다 */
  private mainFaces: RoofFace[] = [];

  constructor(readonly p: RoofParams) {
    this.cx = p.cx ?? 0;
    this.cz = p.cz ?? 0;
    this.alongZ = !!p.alongZ;
    const k = p.pitch;
    const ov = p.overhang;
    this.ez = p.D / 2 + ov;
    this.H = p.Ypp + k * (p.D / 2);
    this.Ye = p.Ypp - k * ov;
    this.endE = p.ends ?? [p.style, p.style];
    const allMatbae = this.endE.every((e) => e === 'matbae');
    const ovSide = allMatbae ? ov * 0.6 : ov;
    this.ex = p.W / 2 + ovSide;

    const endOf = (e: EndStyle): [number, number] => {
      if (e === 'matbae') return [this.ex, this.ez];
      if (e === 'choga') {
        let rx = Math.max(0.5, this.ex - this.ez);
        if (this.ex - this.ez < 0.5) rx = Math.max(0.05, this.ex - this.ez);
        // 마루 끝을 가까운 보 위에 맞춰 구조가 자연스럽게
        const near = p.beamXs.filter((x) => x > 0.3).sort((a, b) => Math.abs(a - rx) - Math.abs(b - rx))[0];
        if (near !== undefined && Math.abs(near - rx) < 0.7 && near < this.ex - 0.8) rx = near;
        return [rx, 0];
      }
      // 우진각 끝(덮인 끝): 끝 면도 앞뒤 면과 같은 물매 — 다른 몸체의 같은 쪽 면과 한 평면으로 이어진다
      if (e === 'hip') return [Math.max(0.05, this.ex - this.ez), 0];
      const zg = this.ez * 0.42;
      return [Math.max(0.6, this.ex - (this.ez - zg)), zg];
    };
    const e0 = endOf(this.endE[0]), e1 = endOf(this.endE[1]);
    this.rxE = [e0[0], e1[0]];
    this.zgE = [e0[1], e1[1]];
    const ygOf = (e: EndStyle, zg: number) => (e === 'matbae' ? this.Ye : this.Ye + (this.H - this.Ye) * (1 - zg / this.ez));
    this.YgE = [ygOf(this.endE[0], e0[1]), ygOf(this.endE[1], e1[1])];
    this.rx = Math.max(...this.rxE);
    this.zg = Math.max(...this.zgE);
    this.Yg = Math.min(...this.YgE);
    this.curveYe = this.Ye;
    this.curveH = this.H;

    this.build();
  }

  /** 지붕 로컬(용마루 = X) → 건물 좌표 */
  toWorld(v: THREE.Vector3): THREE.Vector3 {
    if (this.alongZ) return v.set(this.cx - v.z, v.y, this.cz + v.x);
    return v.set(v.x + this.cx, v.y, v.z + this.cz);
  }

  /** 건물 좌표 → 지붕 로컬 */
  toLocal(v: THREE.Vector3): THREE.Vector3 {
    const dx = v.x - this.cx, dz = v.z - this.cz;
    if (this.alongZ) return v.set(dz, v.y, -dx);
    return v.set(dx, v.y, dz);
  }

  /** 끝 번호: 로컬 x < 0 → 0, 아니면 1 */
  endIdx(lx: number): 0 | 1 { return lx < 0 ? 0 : 1; }
  /** 로컬 x 쪽 끝의 용마루 끝 위치(절댓값) */
  rxAt(lx: number): number { return this.rxE[this.endIdx(lx)]; }
  /** 로컬 x 쪽 끝의 합각 반너비 (우진각·덮인 끝은 0) */
  zgAt(lx: number): number { return this.zgE[this.endIdx(lx)]; }
  /** 로컬 x 쪽 끝 모양 */
  endAt(lx: number): EndStyle { return this.endE[this.endIdx(lx)]; }

  private build() {
    const { ex, ez, Ye, H } = this;
    const V = (x: number, y: number, z: number) => this.toWorld(new THREE.Vector3(x, y, z));
    const [rN, rP] = this.rxE, [gN, gP] = this.zgE, [yN, yP] = this.YgE;

    const front = dedupe([V(-ex, Ye, ez), V(ex, Ye, ez), V(rP, yP, gP), V(rP, H, 0), V(-rN, H, 0), V(-rN, yN, gN)]);
    const back = dedupe([V(ex, Ye, -ez), V(-ex, Ye, -ez), V(-rN, yN, -gN), V(-rN, H, 0), V(rP, H, 0), V(rP, yP, -gP)]);

    this.addFace(front);
    this.addFace(back);
    this.mainFaces = this.faces.slice();
    for (const sx of [1, -1] as const) {
      const i = sx > 0 ? 1 : 0;
      if (this.endE[i] === 'matbae') continue;
      const rx = this.rxE[i], zg = this.zgE[i], Yg = this.YgE[i];
      this.addFace(dedupe(sx > 0
        ? [V(ex, Ye, ez), V(ex, Ye, -ez), V(rx, Yg, -zg), V(rx, Yg, zg)]
        : [V(-ex, Ye, -ez), V(-ex, Ye, ez), V(-rx, Yg, zg), V(-rx, Yg, -zg)]));
      for (const sz of [1, -1]) this.hips.push([V(sx * ex, Ye, sz * ez), V(sx * rx, Yg, sz * zg)]);
    }
    for (const sx of [1, -1] as const) {
      const i = sx > 0 ? 1 : 0;
      const rx = this.rxE[i], zg = this.zgE[i], Yg = this.YgE[i];
      if (zg > 0.05) this.gables.push(sx > 0 ? [V(rx, Yg, zg), V(rx, Yg, -zg), V(rx, H, 0)] : [V(-rx, Yg, -zg), V(-rx, Yg, zg), V(-rx, H, 0)]);
    }
  }

  private addFace(poly: THREE.Vector3[]) {
    if (poly.length < 3) return;
    // 면 좌표의 u축은 반드시 처마선: 두 끝이 모두 가장 낮은 모서리(처마)에서 시작하게 돌린다.
    // (맞배는 겹친 꼭짓점을 지우면서 첫 모서리가 박공 끝이 되어 u·s축이 뒤바뀌고 기와가 처마와 나란히 깔렸었다)
    const yMin = Math.min(...poly.map((p) => p.y));
    let k0 = poly.findIndex((p, i) => Math.abs(p.y - yMin) < 1e-4 && Math.abs(poly[(i + 1) % poly.length].y - yMin) < 1e-4);
    if (k0 < 0) k0 = 0;
    poly = [...poly.slice(k0), ...poly.slice(0, k0)];
    const origin = poly[0].clone();
    const lat = poly[1].clone().sub(poly[0]);
    const eaveLen = lat.length();
    lat.normalize();
    const normal = new THREE.Vector3().crossVectors(poly[1].clone().sub(poly[0]), poly[2].clone().sub(poly[0])).normalize();
    const up = new THREE.Vector3().crossVectors(normal, lat).normalize();
    const poly2 = poly.map((p) => {
      const d = p.clone().sub(origin);
      return [d.dot(lat), d.dot(up)] as [number, number];
    });
    this.faces.push({ poly, origin, lat, up, normal, poly2, eaveLen });
  }

  /** 기준면 위의 점 */
  point(f: RoofFace, u: number, s: number): THREE.Vector3 {
    return f.origin.clone().addScaledVector(f.lat, u).addScaledVector(f.up, s);
  }

  /** u 위치에서 면 안에 들어가는 경사 구간 [sMin, sMax] */
  sRange(f: RoofFace, u: number): [number, number] | null {
    const ss: number[] = [];
    const P = f.poly2;
    for (let i = 0; i < P.length; i++) {
      const [u0, s0] = P[i], [u1, s1] = P[(i + 1) % P.length];
      if ((u0 - u) * (u1 - u) > 0 || u0 === u1) continue;
      const t = (u - u0) / (u1 - u0);
      ss.push(s0 + (s1 - s0) * t);
    }
    if (ss.length < 2) return null;
    return [Math.min(...ss), Math.max(...ss)];
  }

  /** 추녀 들림 + 안허리곡: 위치의 함수라 모든 면에 일관되게 적용된다 */
  lift(v: THREE.Vector3): THREE.Vector3 {
    const L = this.p.lift;
    if (L <= 0) return v;
    this.toLocal(v);
    const c = this.liftC(v.x, v.z);
    if (c <= 0) return this.toWorld(v);
    v.y += L * c;
    v.x += Math.sign(v.x) * L * 0.45 * c;
    v.z += Math.sign(v.z) * L * 0.45 * c;
    return this.toWorld(v);
  }

  /** 귀 들림 세기 (지붕 로컬 x·z) — 귀에서 1, 그 귀가 덮였으면 0 */
  liftC(lx: number, lz: number): number {
    if (this.p.style === 'choga') {
      const cx = Math.min(1.25, Math.abs(lx) / this.ex);
      const cz = Math.min(1.25, Math.abs(lz) / this.ez);
      return Math.min(1.6, cx ** 3 * cz ** 3) * this.cornerW[this.cornerIdx(lx, lz)];
    }
    // 기와: 처마 끝에서 반길이의 liftReach 안쪽부터 제곱으로 (가운데 처마는 곧고 귀로 갈수록 가파르게 오른다 — 조사 R2)
    const reach = this.p.liftReach ?? 0.4;
    const f = (a: number) => {
      const t = THREE.MathUtils.clamp((a - (1 - reach)) / reach, 0, 1.25);
      return t * t;
    };
    return Math.min(1.6, f(Math.abs(lx) / this.ex) * f(Math.abs(lz) / this.ez)) * this.cornerW[this.cornerIdx(lx, lz)];
  }

  /** 귀 번호 (cornerW 순서) */
  cornerIdx(lx: number, lz: number): number {
    return (lx >= 0 ? 0 : 2) + (lz >= 0 ? 0 : 1);
  }

  /** 처마 귀 (건물 좌표, 기준면) — cornerW 순서 */
  corners(): THREE.Vector3[] {
    return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => this.toWorld(new THREE.Vector3(sx * this.ex, this.Ye, sz * this.ez)));
  }

  /** 귀 들림이 처마를 바깥으로 미는 양 (지붕 로컬 x·z에서, m — 축마다 같은 값) */
  liftPush(lx: number, lz: number): number {
    const L = this.p.lift;
    if (L <= 0) return 0;
    return L * 0.45 * this.liftC(lx, lz);
  }

  /** 기준면 높이 (처마 밖이면 -Infinity) */
  heightAt(x: number, z: number): number {
    const l = this.toLocal(new THREE.Vector3(x, 0, z));
    if (Math.abs(l.x) > this.ex + 1e-4 || Math.abs(l.z) > this.ez + 1e-4) return -Infinity;
    // 합각 안쪽(|x| ≤ rx)은 앞뒤 면만 — 옆 면(추녀 쪽 삼각·사다리꼴)은 합각 밖에만 있다.
    // (모든 면의 최솟값을 쓰면 합각 아래 옆 면이 위로 이어진 것처럼 낮게 잡혀, 다른 지붕과 만나는 곳을 틀리게 잘랐다)
    const fs = Math.abs(l.x) <= this.rxAt(l.x) + 1e-4 ? this.mainFaces : this.faces;
    let h = Infinity;
    for (const f of fs) h = Math.min(h, planeY(f, x, z));
    return h;
  }

  /**
   * 마루 밑 채움·들뜸 검사용 높이: 모든 면의 최솟값 (합각 바깥 위로 내민 마루 끝·합각 내림마루 바깥 절반 밑에서도
   * 끊기지 않고 이어지는 높이 — 채움 아랫면이 매끈하다). 다른 지붕과 만나는 곳·가림은 heightAt (합각 안쪽은 앞뒤 면만)을 쓴다.
   */
  heightExt(x: number, z: number): number {
    const l = this.toLocal(new THREE.Vector3(x, 0, z));
    if (Math.abs(l.x) > this.ex + 1e-4 || Math.abs(l.z) > this.ez + 1e-4) return -Infinity;
    let h = Infinity;
    for (const f of this.faces) h = Math.min(h, planeY(f, x, z));
    return h;
  }

  /** 귀 들림으로 기준면이 오르는 양 (건물 좌표) */
  liftY(x: number, z: number): number {
    const L = this.p.lift;
    if (L <= 0) return 0;
    const l = this.toLocal(new THREE.Vector3(x, 0, z));
    return L * this.liftC(l.x, l.z);
  }

  /** 초가 볼록함: 기준면 위로 더하는 양 (h = 처마 0 ~ 용마루 1) */
  private chogaBulge(h: number): number {
    return this.p.curve * Math.sin(Math.PI * Math.min(1, h * 1.08));
  }

  /**
   * 초가 지붕이 중턱에서 가장 높아지는 곳 (h). 없으면 1.
   * 측면이 좁은(1칸) 건물은 경사 높이보다 볼록함이 커서 중턱이 용마루보다 솟고 용마루를 따라 골이 졌다 →
   * 그 지점부터 용마루까지는 낮아지지 않게 둥글게 잇는다 (chogaPeak 뒤는 chogaRise만큼 살짝 더 오름).
   */
  private chogaPeak = -1;
  private chogaTop = 0;
  private peak(): number {
    if (this.chogaPeak >= 0) return this.chogaPeak;
    const R = this.H - this.Ye;
    const N = 400;
    let best = 0, at = 1;
    for (let i = 0; i <= N; i++) {
      const h = i / N, y = h * R + this.chogaBulge(h);
      if (y > best + 1e-6) { best = y; at = h; }
    }
    // 용마루 높이보다 2cm 넘게 솟을 때만 고친다 (초가집·벌목장은 그대로)
    const ridge = R + this.chogaBulge(1);
    this.chogaPeak = best - ridge > 0.02 && at < 0.98 ? at : 1;
    this.chogaTop = best;
    return this.chogaPeak;
  }

  /** 덮개층 곡선. baseY = 기준면 높이 */
  curveOffset(baseY: number): number {
    if (this.p.style !== 'choga') {
      const hc = THREE.MathUtils.clamp((baseY - this.curveYe) / (this.curveH - this.curveYe), 0, 1);
      return this.p.curve * hc * hc;   // 기와: 마루 쪽으로 가파른 오목함 (묶음 전체 같은 기준)
    }
    const h = THREE.MathUtils.clamp((baseY - this.Ye) / (this.H - this.Ye), 0, 1);
    // 초가: 볼록. 중턱 최고점을 넘으면 용마루까지 낮아지지 않고 둥글게 (기울기 0에서 시작해 0으로 끝남)
    const hp = this.peak();
    if (h <= hp) return this.chogaBulge(h);
    const R = this.H - this.Ye;
    const t = (h - hp) / (1 - hp);
    const rise = ROOF_CHOGA_RISE * this.p.curve;
    return this.chogaTop + rise * Math.sin((Math.PI / 2) * t) ** 2 - h * R;
  }

  /**
   * 단면 오목함 (조사 R1): 평면 기준면 높이 y → 휜 높이. 모든 면·모든 지붕(묶음 전체 같은 기준)에 같은 단조 함수라
   * 면이 만나는 선(마루·골·추녀)은 그대로 맞물린다. 처마 쪽 물매 = 평균 × eaveRatio, 마루 쪽 = 평균 × (2 - eaveRatio).
   * 주심(기둥선) 높이 Ypp는 그대로 둔다 (벽·기둥·주심도리와 맞음). 초가는 휘지 않는다 (curveOffset의 볼록함).
   */
  warp(y: number): number {
    const a = this.p.eaveRatio ?? 1;
    if (this.p.style === 'choga' || Math.abs(a - 1) < 1e-6) return y;
    const S = this.curveH - this.curveYe;
    const Q = (t: number) => (t <= 0 ? a * t : t >= 1 ? 1 + (2 - a) * (t - 1) : a * t + (1 - a) * t * t);
    const tp = (this.p.Ypp - this.curveYe) / S;
    return this.p.Ypp + S * (Q((y - this.curveYe) / S) - Q(tp));
  }

  /** 기준면 점 → 덮개층 점 (휨 + vertical offset + 보토 두께 곡선 + 들림) */
  cover(v: THREE.Vector3, offset: number): THREE.Vector3 {
    const out = v.clone();
    out.y = this.warp(v.y) + offset + this.curveOffset(v.y);
    return this.lift(out);
  }

  /** 기준면 점 → 서까래·개판 층 점 (휨 + 들림) */
  base(v: THREE.Vector3, offset: number): THREE.Vector3 {
    const out = v.clone();
    out.y = this.warp(v.y) + offset;
    return this.lift(out);
  }

  /** (x, z)에서 서까래 윗면(기준면을 휘고 들림을 더한) 높이. 지붕 밖이면 -Infinity */
  surfaceY(x: number, z: number): number {
    const h = this.heightAt(x, z);
    return h === -Infinity ? h : this.warp(h) + this.liftY(x, z);
  }

  /**
   * 높이 [y0, y1] 사이의 지붕 띠(한 켜). 모든 경사면을 잘라 하나의 고리 지오메트리로 만든다.
   * 위/아래 면은 수직 오프셋으로 띄워 추녀선에서 틈이 생기지 않는다.
   */
  band(opts: BandOpts): THREE.BufferGeometry {
    return bandOf(this.faces.map((f) => ({ ...f, roof: this })), opts);
  }

  /**
   * 지붕 밑 공간을 볼록 덩이로 (반평면 a·x + b·z + c > 0, 높이 차는 호출하는 쪽이 면마다 더한다):
   * 처마 사각형 안 · 모든 면 아래 + (합각이 있으면) 합각 안쪽 · 앞뒤 면 아래. 덩이 하나는 [면들, 사각형 반평면들].
   */
  solids(): { faces: RoofFace[]; rect: HP[] }[] {
    const rect = rectHPs(this);
    if (this.faces.length === this.mainFaces.length || this.zg < 0.05) return [{ faces: this.faces, rect }];
    // 합각 안쪽 띠: 로컬 |x| ≤ rx
    const o = this.toWorld(new THREE.Vector3(0, 0, 0));
    const d = this.toWorld(new THREE.Vector3(1, 0, 0)).sub(o);
    const band: HP[] = [
      [-d.x, -d.z, this.rxE[1] + d.x * o.x + d.z * o.z],
      [d.x, d.z, this.rxE[0] - d.x * o.x - d.z * o.z],
    ];
    return [{ faces: this.faces, rect }, { faces: this.mainFaces, rect: [...rect, ...band] }];
  }
}

export interface BandOpts {
  y0: number; y1: number;
  bottom: number; topLow: number; topHigh: number;
  coverTop: boolean; coverBottom: boolean; withBottom?: boolean;
  /** 윗면에 면 좌표 uv (처마 방향 u / uvScale[0], 경사 방향 s / uvScale[1]) — 먼 기와 텍스처용 */
  uvScale?: [number, number];
  /** 이 지붕 면만 (몸채·날개채 지붕을 따로 덮는 순서용). 없으면 모든 지붕 */
  roof?: Roof;
}

export type RoofPiece = RoofFace & { roof: Roof };

/**
 * 높이 [y0, y1] 사이의 지붕 띠(한 켜). 모든 경사면을 잘라 하나의 고리 지오메트리로 만든다.
 * 위/아래 면은 수직 오프셋으로 띄워 추녀선에서 틈이 생기지 않는다.
 */
function bandOf(faces: RoofPiece[], opts: BandOpts): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [];
  const push = (...vs: THREE.Vector3[]) => vs.forEach((v) => pos.push(v.x, v.y, v.z));
  for (const f of faces) {
    const R = f.roof;
    if (opts.roof && R !== opts.roof) continue;
    let poly = clipY(f.poly, opts.y0, true);
    poly = clipY(poly, opts.y1, false);
    if (poly.length < 3) continue;
    const span = Math.max(1e-4, opts.y1 - opts.y0);
    const top = poly.map((v) => {
      const t = THREE.MathUtils.clamp((v.y - opts.y0) / span, 0, 1);
      const off = opts.topLow + (opts.topHigh - opts.topLow) * t;
      return opts.coverTop ? R.cover(v, off) : R.base(v, off);
    });
    const bot = poly.map((v) => (opts.coverBottom ? R.cover(v, opts.bottom) : R.base(v, opts.bottom)));
    const UV = opts.uvScale;
    const uvOf = (v: THREE.Vector3): [number, number] => {
      const d = v.clone().sub(f.origin);
      return [d.dot(f.lat) / UV![0], d.dot(f.up) / UV![1]];
    };
    const tuv = UV ? poly.map(uvOf) : null;
    const pushUV = (...ks: ([number, number] | null)[]) => { if (UV) ks.forEach((k) => uvs.push(...(k ?? [0, 0]))); };
    for (let i = 1; i < top.length - 1; i++) { push(top[0], top[i], top[i + 1]); pushUV(tuv?.[0] ?? null, tuv?.[i] ?? null, tuv?.[i + 1] ?? null); }
    if (opts.withBottom) for (let i = 1; i < bot.length - 1; i++) { push(bot[0], bot[i + 1], bot[i]); pushUV(null, null, null); }
    for (let i = 0; i < top.length; i++) {
      const j = (i + 1) % top.length;
      push(bot[i], bot[j], top[j]);
      push(bot[i], top[j], top[i]);
      pushUV(null, null, null, null, null, null);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (opts.uvScale) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/** 면의 기준 평면에서 (x, z)의 높이 */
function planeY(f: RoofFace, x: number, z: number): number {
  const n = f.normal, o = f.origin;
  return o.y - (n.x * (x - o.x) + n.z * (z - o.z)) / n.y;
}

type HP = [number, number, number]; // a·x + b·z + c > 0
type Q = [number, number];

function clipHP(poly: Q[], h: HP): Q[] {
  const out: Q[] = [];
  const f = (p: Q) => h[0] * p[0] + h[1] * p[1] + h[2];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

const area2 = (p: Q[]) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - a[1] * b[0];
  }
  return Math.abs(s) / 2;
};

/** 볼록 다각형 - 볼록 영역(반평면 교집합) → 볼록 조각들 */
function subtractConvex(poly: Q[], hs: HP[]): Q[][] {
  const out: Q[][] = [];
  let rem = poly;
  for (const h of hs) {
    const outside = clipHP(rem, [-h[0], -h[1], -h[2]]);
    if (outside.length >= 3 && area2(outside) > 1e-5) out.push(outside);
    rem = clipHP(rem, h);
    if (rem.length < 3 || area2(rem) < 1e-6) return out;
  }
  return out;
}

/**
 * 여러 몸체 지붕의 묶음 (ㄱ자집: 몸채 + 날개채).
 * 각 지붕면에서 다른 지붕 아래로 들어가는 부분을 잘라내 골(valley)에서 이음매 없이 맞물린다.
 * 같은 높이로 겹치는 면은 앞 지붕이 이긴다.
 */
export class RoofSet {
  readonly pieces: RoofPiece[] = [];

  constructor(readonly roofs: Roof[], tol = 0.004) {
    // 덮개 곡선 기준을 묶음 전체에서 같게 (가장 높은 지붕 기준)
    if (roofs.length > 1) {
      const Hmax = Math.max(...roofs.map((r) => r.H)), Ymin = Math.min(...roofs.map((r) => r.Ye));
      for (const r of roofs) { r.curveH = Hmax; r.curveYe = Ymin; }
    }
    // 덮인 귀는 들지 않는다: 귀에서 두 처마를 따라 조금 들어간 자리가 다른 지붕 아래(같은 높이면 앞 지붕이 이김)면 덮인 귀
    roofs.forEach((R, i) => {
      R.corners().forEach((c, ci) => {
        const l = R.toLocal(c.clone());
        const sx = Math.sign(l.x), sz = Math.sign(l.z);
        const probes = [[sx * (R.ex - 0.35), sz * (R.ez - 0.03)], [sx * (R.ex - 0.03), sz * (R.ez - 0.35)], [sx * (R.ex - 0.03), sz * (R.ez - 0.03)]];
        const covered = probes.some(([px, pz]) => {
          const w = R.toWorld(new THREE.Vector3(px, 0, pz));
          const own = R.heightAt(w.x, w.z);
          return roofs.some((S, j) => {
            if (j === i) return false;
            const hs = S.heightAt(w.x, w.z);
            return hs > own + (j < i ? -tol : tol);
          });
        });
        if (covered) R.cornerW[ci] = 0;
      });
    });
    roofs.forEach((R, i) => {
      for (const f of R.faces) {
        let parts: Q[][] = [f.poly.map((p) => [p.x, p.z] as Q)];
        roofs.forEach((S, j) => {
          if (j === i) return;
          const e = j < i ? -tol : tol;
          const pf = planeCoef(f);
          for (const sol of S.solids()) {
            const hs: HP[] = sol.faces.map((k) => {
              const pk = planeCoef(k);
              return [pk[0] - pf[0], pk[1] - pf[1], pk[2] - pf[2] - e];
            });
            hs.push(...sol.rect);
            parts = parts.flatMap((p) => subtractConvex(p, hs));
          }
        });
        for (const q of parts) {
          const poly = q.map(([x, z]) => new THREE.Vector3(x, planeY(f, x, z), z));
          const poly2 = poly.map((p) => {
            const d = p.clone().sub(f.origin);
            return [d.dot(f.lat), d.dot(f.up)] as [number, number];
          });
          this.pieces.push({ ...f, poly, poly2, roof: R });
        }
      }
    });
  }

  /** 지붕 i의 기준면 위 점 p가 다른 지붕 아래에 묻히는가 */
  hidden(i: number, p: THREE.Vector3, tol = 0.004): boolean {
    return this.roofs.some((S, j) => j !== i && S.heightAt(p.x, p.z) > p.y + (j < i ? -tol : tol));
  }

  band(opts: BandOpts): THREE.BufferGeometry {
    return bandOf(this.pieces, opts);
  }
}

/** y = a·x + b·z + c */
function planeCoef(f: RoofFace): HP {
  const n = f.normal, o = f.origin;
  return [-n.x / n.y, -n.z / n.y, o.y + (n.x * o.x + n.z * o.z) / n.y];
}

/** 지붕 처마 사각형 안쪽 반평면 4개 */
function rectHPs(S: Roof): HP[] {
  const out: HP[] = [];
  for (const [lx, lz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    // 로컬 축 방향 (건물 좌표)
    const o = S.toWorld(new THREE.Vector3(0, 0, 0));
    const d = S.toWorld(new THREE.Vector3(lx, 0, lz)).sub(o);
    const lim = lx ? S.ex : S.ez;
    // 점 p: (p - o)·d < lim  →  -d.x·x - d.z·z + (lim + d·o) > 0
    out.push([-d.x, -d.z, lim + d.x * o.x + d.z * o.z]);
  }
  return out;
}

/** 다각형을 y 평면으로 자르기 (keepAbove=true면 y >= c 쪽을 남김) */
function clipY(poly: THREE.Vector3[], c: number, keepAbove: boolean): THREE.Vector3[] {
  const inside = (v: THREE.Vector3) => (keepAbove ? v.y >= c - 1e-6 : v.y <= c + 1e-6);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (c - a.y) / (b.y - a.y);
      out.push(a.clone().lerp(b, t));
    }
  }
  return dedupe(out);
}
