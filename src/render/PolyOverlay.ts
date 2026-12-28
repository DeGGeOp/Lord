import * as THREE from 'three';
import type { P2 } from '../core/geom';
import type { Terrain } from '../world/Terrain';

export interface OverlayShape { pts: readonly P2[]; color: number; fill: boolean; opacity?: number; /** 닫지 않는 꺾은선 */ open?: boolean }

/**
 * 땅 위 다각형 표시 (고스트 점유·디버그 오버레이): 변은 지형을 따라 0.5m마다 꺾인 선, 면은 반투명 삼각형.
 * 깊이 검사 없이 위에 그려서 경사에서 묻히지 않는다.
 */
/** 도형 하나를 땅에 붙인 조각 (선 · 면의 자리와 색) */
export interface OverlayPiece { lp: number[]; lc: number[]; fp: number[]; fc: number[] }

export class PolyOverlay {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private fills: THREE.Mesh;

  constructor(private terrain: Terrain, private lift = 0.12, opacity = 0.32, depthTest = false) {
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest, transparent: true }));
    this.fills = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, depthTest, side: THREE.DoubleSide }));
    for (const o of [this.lines, this.fills]) { o.frustumCulled = false; o.renderOrder = 3; this.group.add(o); }
    this.lines.renderOrder = 4;
  }

  set(shapes: readonly OverlayShape[]) { this.put([this.piece(shapes)]); }

  /** 도형들을 땅에 붙인다 (그리지는 않는다 — put에 넘긴다) */
  piece(shapes: readonly OverlayShape[]): OverlayPiece {
    const t = this.terrain, lift = this.lift;
    const lp: number[] = [], lc: number[] = [], fp: number[] = [], fc: number[] = [];
    const col = new THREE.Color();
    for (const s of shapes) {
      const n = s.pts.length;
      if (n < 2) continue;
      col.setHex(s.color);
      for (let i = 0; i < (s.open ? n - 1 : n); i++) {
        const a = s.pts[i], b = s.pts[(i + 1) % n];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const k = Math.max(1, Math.ceil(L / 0.5));
        for (let j = 0; j < k; j++) {
          const x0 = a[0] + ((b[0] - a[0]) * j) / k, z0 = a[1] + ((b[1] - a[1]) * j) / k;
          const x1 = a[0] + ((b[0] - a[0]) * (j + 1)) / k, z1 = a[1] + ((b[1] - a[1]) * (j + 1)) / k;
          lp.push(x0, t.heightAt(x0, z0) + lift, z0, x1, t.heightAt(x1, z1) + lift, z1);
          lc.push(col.r, col.g, col.b, col.r, col.g, col.b);
        }
      }
      if (!s.fill || s.open || n < 3) continue;
      const tris = THREE.ShapeUtils.triangulateShape(s.pts.map(([x, z]) => new THREE.Vector2(x, z)), []);
      // 큰 삼각형은 2m 아래로 나눠 지형에 붙인다
      const emit = (a: P2, b: P2, c: P2, d: number) => {
        const l = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
        if (l > 2 && d < 8) {
          const ab: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bc: P2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], ca: P2 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
          emit(a, ab, ca, d + 1); emit(ab, b, bc, d + 1); emit(ca, bc, c, d + 1); emit(ab, bc, ca, d + 1);
          return;
        }
        for (const [x, z] of [a, b, c]) { fp.push(x, t.heightAt(x, z) + lift, z); fc.push(col.r, col.g, col.b); }
      };
      for (const [i, j, k] of tris) emit(s.pts[i] as P2, s.pts[j] as P2, s.pts[k] as P2, 0);
    }
    return { lp, lc, fp, fc };
  }

  /** 조각들을 모아 그린다 (차례가 겹쳐 칠하는 차례) */
  put(list: readonly OverlayPiece[]) {
    fillGeo(this.lines.geometry, list, 'lp', 'lc');
    fillGeo(this.fills.geometry, list, 'fp', 'fc');
  }

  clear() { this.set([]); }
}

type Key<T> = { [K in keyof T]: T[K] extends number[] ? K : never }[keyof T];
/** 조각들의 자리·색을 이어 붙여 형상에 넣는다 */
export function fillGeo<T>(g: THREE.BufferGeometry, list: readonly T[], pos: Key<T>, col: Key<T>) {
  const join = (k: Key<T>) => {
    let n = 0; for (const q of list) n += (q[k] as number[]).length;
    const a = new Float32Array(n); n = 0;
    for (const q of list) { const v = q[k] as number[]; a.set(v, n); n += v.length; }
    return new THREE.BufferAttribute(a, 3);
  };
  g.setAttribute('position', join(pos)); g.setAttribute('color', join(col));
}
