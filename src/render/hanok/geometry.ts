import * as THREE from 'three';

/**
 * 공용 기본 지오메트리. 모든 부재는 이 단위 형상을 행렬로 늘이고 돌려서 만든다.
 * - 긴 축은 로컬 Y, 크기 1 (원기둥은 지름 1)
 * - 비색인 + position/normal만 → 완공 후 병합(bake) 가능
 */
function finalize(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  n.computeVertexNormals();
  return n;
}

function halfPrism(): THREE.BufferGeometry {
  // 수키와: 반원 단면(6각)을 Y축으로 뽑은 형상, 둥근 면이 +Z. 아래쪽 끝(-Y)은 살짝 두툼하게(겹쳐 얹힌 느낌)
  const seg = 6;
  const pts: [number, number][] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    pts.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]);
  }
  const pos: number[] = [];
  const v = (x: number, y: number, z: number) => pos.push(x, y, z);
  const lo = 1.12; // 아래 끝 배율
  for (let i = 0; i < seg; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    v(x0 * lo, -0.5, z0 * lo); v(x1 * lo, -0.5, z1 * lo); v(x1, 0.5, z1);
    v(x0 * lo, -0.5, z0 * lo); v(x1, 0.5, z1); v(x0, 0.5, z0);
  }
  for (const y of [-0.5, 0.5]) {
    const k = y < 0 ? lo : 1;
    for (let i = 0; i < seg; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      if (y < 0) { v(0, y, 0); v(x1 * k, y, z1 * k); v(x0 * k, y, z0 * k); }
      else { v(0, y, 0); v(x0, y, z0); v(x1, y, z1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return finalize(g);
}

/**
 * 암키와: 넓고 오목한 기와 한 장. 단면 x∈[-0.5,0.5], 가장자리 z=0, 가운데 z=-0.5 (sz배).
 * 정점 음영(shade)으로 골 바닥을 어둡게 — 그림자가 없어도 기왓골이 보인다.
 */
function troughTile(): THREE.BufferGeometry {
  const seg = 6;
  const xs = Array.from({ length: seg + 1 }, (_, i) => -0.5 + i / seg);
  const zOf = (x: number) => (2 * x) ** 2 * 0.5 - 0.5;
  const shOf = (x: number) => 0.58 + 0.42 * Math.abs(2 * x) ** 1.4;
  const pos: number[] = [], sh: number[] = [];
  const v = (x: number, y: number, z: number, s: number) => { pos.push(x, y, z); sh.push(s); };
  for (let i = 0; i < seg; i++) {
    const x0 = xs[i], x1 = xs[i + 1];
    const z0 = zOf(x0), z1 = zOf(x1), s0 = shOf(x0), s1 = shOf(x1);
    v(x0, -0.5, z0, s0); v(x1, 0.5, z1, s1); v(x1, -0.5, z1, s1);
    v(x0, -0.5, z0, s0); v(x0, 0.5, z0, s0); v(x1, 0.5, z1, s1);
  }
  // 아래 끝 단면 (처마 쪽에서 두께가 보이게)
  for (let i = 0; i < seg; i++) {
    const x0 = xs[i], x1 = xs[i + 1];
    const z0 = zOf(x0), z1 = zOf(x1);
    v(x0, -0.5, z0, 0.7); v(x1, -0.5, z1, 0.7); v(x1, -0.5, z1 - 0.35, 0.7);
    v(x0, -0.5, z0, 0.7); v(x1, -0.5, z1 - 0.35, 0.7); v(x0, -0.5, z0 - 0.35, 0.7);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(sh, 1));
  g.computeVertexNormals();
  return g;
}

function plinthStone(): THREE.BufferGeometry {
  // 덤벙주초: 살짝 찌그러진 낮은 돌
  const g = new THREE.CylinderGeometry(0.4, 0.5, 1, 7, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 9.1 + z * 5.3) * 0.08 + (y > 0 ? Math.cos(z * 7.7) * 0.05 : 0);
    p.setXYZ(i, x * k, y, z * k);
  }
  return finalize(g);
}

/** 살 판: XY 평면 단위 사각형 (uv 0~1, 법선 +Z) — 살 무늬 텍스처를 입힌다 */
function panelQuad(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1).toNonIndexed();
  return g;
}

let prims: Record<string, THREE.BufferGeometry> | null = null;

export function primitives(): Record<string, THREE.BufferGeometry> {
  if (prims) return prims;
  prims = {
    box: finalize(new THREE.BoxGeometry(1, 1, 1)),
    cyl8: finalize(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
    // 기둥: 납작한 면이 벽 쪽(±x, ±z)을 보는 팔각 — 벽·하방 끝이 빈틈없이 닿는다
    post: finalize(new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, false, Math.PI / 8)),
    cyl6: finalize(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
    log: finalize(new THREE.CylinderGeometry(0.5, 0.45, 1, 7)),
    plinth: plinthStone(),
    sukiwa: halfPrism(),
    amkiwa: troughTile(),
    panel: panelQuad(),
    cone: finalize(new THREE.ConeGeometry(0.5, 1, 7)),
    // 둥근 봉우리 (흙 더미·낟가리): 바닥 y=0, 높이 0.5, 지름 1
    dome: finalize(new THREE.SphereGeometry(0.5, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2)),
  };
  return prims;
}

export const UP = new THREE.Vector3(0, 1, 0);
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

/**
 * a→b 구간을 잇는 부재 행렬. 로컬 Y가 a→b, 로컬 Z는 upHint 쪽(단면의 '높이' 방향).
 * sx = 단면 너비, sz = 단면 높이.
 */
export function seg(a: THREE.Vector3, b: THREE.Vector3, sx: number, sz: number, upHint: THREE.Vector3 = UP): THREE.Matrix4 {
  _y.subVectors(b, a);
  const len = _y.length() || 1e-4;
  _y.divideScalar(len);
  _z.copy(upHint);
  if (Math.abs(_z.dot(_y)) > 0.97) _z.set(0, 0, 1);
  if (Math.abs(_z.dot(_y)) > 0.97) _z.set(1, 0, 0);
  _z.addScaledVector(_y, -_z.dot(_y)).normalize();
  _x.crossVectors(_y, _z).normalize();
  const m = new THREE.Matrix4().makeBasis(_x, _y, _z);
  m.scale(new THREE.Vector3(sx, len, sz));
  m.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return m;
}

/** 축 정렬 상자 (yaw 회전 선택) */
export function boxAt(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw = 0): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeRotationY(yaw);
  m.scale(new THREE.Vector3(sx, sy, sz));
  m.setPosition(cx, cy, cz);
  return m;
}

/** 임의 기저(t: 길이 방향, n: 두께 방향)로 놓인 상자 — 벽판용 */
export function boxBasis(center: THREE.Vector3, t: THREE.Vector3, n: THREE.Vector3, len: number, h: number, thick: number): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeBasis(t, UP, n);
  m.scale(new THREE.Vector3(len, h, thick));
  m.setPosition(center);
  return m;
}

/** 다각형을 두께만큼 뽑은 판 (박공 삼각형 등) */
export function extrudePolygon(pts: THREE.Vector3[], normal: THREE.Vector3, thick: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const off = normal.clone().multiplyScalar(thick / 2);
  const A = pts.map((p) => p.clone().add(off));
  const B = pts.map((p) => p.clone().sub(off));
  const push = (...vs: THREE.Vector3[]) => vs.forEach((v) => pos.push(v.x, v.y, v.z));
  for (let i = 1; i < pts.length - 1; i++) {
    push(A[0], A[i], A[i + 1]);
    push(B[0], B[i + 1], B[i]);
  }
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    push(A[i], B[i], B[j]);
    push(A[i], B[j], A[j]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
