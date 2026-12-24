import * as THREE from 'three';
import type { FlapSpec } from '../../data/flaps';
import type { Pose } from './Pose';
import { BODY, type PartSlot, type Rig } from './Rig';

/**
 * 옷자락 부품 (data/flaps): 판마다 [바탕(골반, 판 가운데 방향으로 돌림) → 위 마디(판 위 끝에서 바깥으로 벌어짐) → 아래 마디].
 * 매 프레임 다리(허벅지·정강이 캡슐)가 판을 밀어내는 최소 각을 구하고, 스프링 각과 비교해 큰 쪽을 쓴다
 * → 옷이 다리를 뚫지 않고, 다리가 빠지면 스프링으로 늦게 돌아온다. 멀면 스프링·충돌을 건너뛴다 (판은 제자리).
 */

const profR = (prof: [number, number][], y: number) => {
  for (let i = 1; i < prof.length; i++) {
    const [r0, y0] = prof[i - 1], [r1, y1] = prof[i];
    if (y >= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || -1);
  }
  return prof[prof.length - 1][0];
};

interface PanelRig { c: number; w: number; base: THREE.Group; up: THREE.Group; low: THREE.Group; grow: number }
export interface FlapRig { spec: FlapSpec; panels: PanelRig[] }

/** 판 한 마디 지오메트리: 높이 y0→y1, 각 −w~w (판 바탕 좌표, 바깥 = +Z) — 원점 = 마디 축 (y0 높이의 판 겉면) */
function panelGeo(spec: FlapSpec, w: number, y0: number, y1: number, grow: number, pivotY: number, pivotZ: number) {
  const { cols, rows } = spec;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = y0 + ((y1 - y0) * j) / rows;
    const r = profR(spec.prof, y) + grow;
    for (let i = 0; i <= cols; i++) {
      const a = -w + (2 * w * i) / cols;
      pos.push(r * Math.sin(a), y - pivotY, r * Math.cos(a) - pivotZ);
      uv.push(i / cols, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const geoCache = new Map<string, THREE.BufferGeometry[]>();

/** 골격에 옷자락을 단다 (견본 골격마다) */
export function addFlaps(r: Rig, spec: FlapSpec, mat: THREE.Material, slot: PartSlot): FlapRig {
  const key = spec.id;
  let geos = geoCache.get(key);
  const panels: PanelRig[] = [];
  const rT = (g: number) => profR(spec.prof, spec.top) + g, rM = (g: number) => profR(spec.prof, spec.mid) + g;
  if (!geos) {
    geos = [];
    spec.panels.forEach((p, i) => {
      const w = (p.to - p.from) / 2, grow = (i % 2) * 0.008;
      geos!.push(panelGeo(spec, w, spec.top, spec.mid, grow, spec.top, rT(grow)));
      geos!.push(panelGeo(spec, w, spec.mid, spec.bottom, grow, spec.mid, rM(grow)));
    });
    geoCache.set(key, geos);
  }
  spec.panels.forEach((p, i) => {
    const c = (p.from + p.to) / 2, w = (p.to - p.from) / 2, grow = (i % 2) * 0.008;
    const base = new THREE.Group();
    base.rotation.y = c;
    r.pelvis.add(base);
    const up = new THREE.Group();
    up.position.set(0, spec.top, rT(grow));
    base.add(up);
    const low = new THREE.Group();
    low.position.set(0, spec.mid - spec.top, rM(grow) - rT(grow));
    up.add(low);
    r.add(geos![i * 2], mat, up, slot);
    r.add(geos![i * 2 + 1], mat, low, slot);
    panels.push({ c, w, base, up, low, grow });
  });
  const fr = { spec, panels };
  r.flaps.push(fr);
  return fr;
}

/** 사람마다 옷자락 상태: 판마다 [위 각, 위 각속도, 아래 각, 아래 각속도] + 직전 자리·속도 */
export interface FlapState { a: Float32Array; px: number; pz: number; vf: number; vl: number; init: boolean }
export const newFlapState = (n: number): FlapState => ({ a: new Float32Array(n * 4), px: 0, pz: 0, vf: 0, vl: 0, init: false });

/** 다리 표본 점 (골반 좌표) [x, y, z, 반지름] — 허벅지 가운데·무릎·정강이 셋 */
const LEG = new Float32Array(2 * 5 * 4);
function legPoints(p: Pose, R: [number, number]) {
  let o = 0;
  for (const side of [1, -1]) {
    const h = side > 0 ? p.hipL : p.hipR, k = side > 0 ? p.kneeL : p.kneeR;
    const th = side > 0 ? p.hipAbdL : -p.hipAbdR;
    const hx = side * BODY.HIP_W, hy = -0.02;
    const T = BODY.THIGH, S = BODY.SHIN;
    const st = Math.sin(th), ct = Math.cos(th);
    const kx = hx + T * Math.cos(h) * st, ky = hy - T * Math.cos(h) * ct, kz = T * Math.sin(h);
    const q = h - k;
    const sx = S * Math.cos(q) * st, sy = -S * Math.cos(q) * ct, sz = S * Math.sin(q);
    const pts: [number, number, number, number][] = [
      [hx + (kx - hx) * 0.5, hy + (ky - hy) * 0.5, kz * 0.5, R[0]],
      [kx, ky, kz, (R[0] + R[1]) / 2],
      [kx + sx * 0.33, ky + sy * 0.33, kz + sz * 0.33, R[1]],
      [kx + sx * 0.66, ky + sy * 0.66, kz + sz * 0.66, R[1]],
      [kx + sx, ky + sy, kz + sz, R[1] * 0.85],
    ];
    for (const [x, y, z, r] of pts) { LEG[o++] = x; LEG[o++] = y; LEG[o++] = z; LEG[o++] = r; }
  }
}

/**
 * 판 하나가 다리를 피하려면 필요한 최소 각 [위 마디, 아래 마디(절대)] — 판 바탕 좌표에서 (z 바깥, y 위)
 * 마디 축에서 점까지 각 + 반지름이 이루는 각 − 판이 쉴 때의 각
 */
function need(spec: FlapSpec, pr: PanelRig, s1: number, out: [number, number]) {
  const cs = Math.cos(pr.c), sn = Math.sin(pr.c);
  const rT = profR(spec.prof, spec.top) + pr.grow, rM = profR(spec.prof, spec.mid) + pr.grow, rB = profR(spec.prof, spec.bottom) + pr.grow;
  const Lu = Math.hypot(rM - rT, spec.top - spec.mid), a0u = Math.atan2(rM - rT, spec.top - spec.mid);
  const a0l = Math.atan2(rB - rM, spec.mid - spec.bottom), Ll = Math.hypot(rB - rM, spec.mid - spec.bottom);
  // 위 마디가 s1만큼 벌어졌을 때 아래 마디 축 자리
  const mz = rT + Math.sin(a0u + s1) * Lu, my = spec.top - Math.cos(a0u + s1) * Lu;
  let n1 = -9, n2 = -9;
  for (let i = 0; i < LEG.length; i += 4) {
    const x = LEG[i], y = LEG[i + 1], z = LEG[i + 2], R = LEG[i + 3] + 0.015;
    // 판 바탕 좌표: 판 가운데 방향이 +Z
    const px = x * cs - z * sn, pz = x * sn + z * cs;
    const rr = Math.hypot(px, pz) || 1e-6;
    // 판 가로 폭 밖 (각도로) 이면 건너뜀
    const ang = Math.atan2(px, pz);
    if (Math.abs(ang) > pr.w + Math.asin(Math.min(1, R / Math.max(R, rr)))) continue;
    const zz = pz; // 판 가운데 단면 위로 투영 (가로 휨은 작다고 본다)
    // 위 마디
    const dy = spec.top - y, dz = zz - rT, D = Math.hypot(dy, dz);
    if (dy > -R && D < Lu + R) {
      const a = Math.atan2(dz, dy) + Math.asin(Math.min(1, R / Math.max(D, R)));
      n1 = Math.max(n1, a - a0u);
    }
    // 아래 마디 (절대 각 = 쉴 때 각에서 벌어진 정도)
    const ey = my - y, ez = zz - mz, E = Math.hypot(ey, ez);
    if (ey > -R && E < Ll + R) {
      const a = Math.atan2(ez, ey) + Math.asin(Math.min(1, R / Math.max(E, R)));
      n2 = Math.max(n2, a - a0l);
    }
  }
  out[0] = n1; out[1] = n2;
  return out;
}

const _need: [number, number] = [0, 0];

/** 옷자락 풀기: 자세(다리)·몸 움직임 → 판 각도. 반환: 남은 최대 파고듦 (m, 검사용) */
export function solveFlaps(r: Rig, pose: Pose, st: FlapState | undefined, x: number, z: number, heading: number, dt: number, far: boolean, check: boolean): number {
  let worst = 0;
  for (const fr of r.flaps) {
    const S = fr.spec;
    if (far || !st) {
      for (const p of fr.panels) { p.up.rotation.x = 0; p.low.rotation.x = 0; p.base.updateMatrixWorld(true); }
      continue;
    }
    legPoints(pose, S.legR);
    const h = Math.min(0.05, Math.max(1e-3, dt));
    // 몸 속도 (사람 로컬: 앞·왼쪽) 와 가속
    if (!st.init) { st.px = x; st.pz = z; st.init = true; }
    const vx = (x - st.px) / h, vz = (z - st.pz) / h;
    st.px = x; st.pz = z;
    const sh = Math.sin(heading), ch = Math.cos(heading);
    const vf = vx * sh + vz * ch, vl = vx * ch - vz * sh;
    const af = (vf - st.vf) / h, al = (vl - st.vl) / h;
    st.vf += (vf - st.vf) * Math.min(1, h * 8); st.vl += (vl - st.vl) * Math.min(1, h * 8);
    fr.panels.forEach((p, i) => {
      const a = st.a, o = i * 4;
      const ox = Math.sin(p.c), oz = Math.cos(p.c);
      // 움직이는 쪽 판은 눌리고 반대쪽은 끌린다 · 갑자기 서면 앞으로 쏠린다
      const drive = Math.max(-S.maxIn, Math.min(S.maxOut, -(st.vl * ox + st.vf * oz) * S.drag - Math.max(-6, Math.min(6, al * ox + af * oz)) * S.accel));
      // 위 마디
      a[o + 1] += ((drive - a[o]) * S.stiff - a[o + 1] * S.damp) * h;
      a[o] += a[o + 1] * h;
      need(S, p, a[o], _need);
      if (a[o] < _need[0]) { a[o] = _need[0]; if (a[o + 1] < 0) a[o + 1] = 0; }
      a[o] = Math.max(-S.maxIn, Math.min(S.maxOut, a[o]));
      // 아래 마디: 위 마디를 늦게 따라가고, 다리에 밀린다
      need(S, p, a[o], _need);
      const t2 = a[o] + drive * S.lowLag;
      a[o + 3] += ((t2 - a[o + 2]) * S.stiff * 0.8 - a[o + 3] * S.damp * 0.8) * h;
      a[o + 2] += a[o + 3] * h;
      if (a[o + 2] < _need[1]) { a[o + 2] = _need[1]; if (a[o + 3] < 0) a[o + 3] = 0; }
      a[o + 2] = Math.max(-S.maxIn, Math.min(S.maxOut, a[o + 2]));
      if (check) worst = Math.max(worst, _need[0] - a[o], _need[1] - a[o + 2]);
      // 골격: 위 마디 −s1 (바깥 = +Z로 아래 끝이 나감), 아래 마디는 위 마디에 대한 상대 각
      p.up.rotation.x = -a[o];
      p.low.rotation.x = -(a[o + 2] - a[o]);
      p.base.updateMatrixWorld(true);
    });
  }
  return worst;
}
