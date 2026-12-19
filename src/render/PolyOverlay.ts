import * as THREE from 'three';
import type { P2 } from '../core/geom';
import type { Terrain } from '../world/Terrain';

export interface OverlayShape { pts: readonly P2[]; color: number; fill: boolean; opacity?: number; /** 닫지 않는 꺾은선 */ open?: boolean }

/**
 * 땅 위 다각형 표시 (고스트 점유·디버그 오버레이): 변은 지형을 따라 0.5m마다 꺾인 선, 면은 반투명 삼각형.
 * 깊이 검사 없이 위에 그려서 경사에서 묻히지 않는다.
 */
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

  set(shapes: readonly OverlayShape[]) {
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
    const put = (g: THREE.BufferGeometry, p: number[], c: number[]) => {
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.computeBoundingSphere();
    };
    put(this.lines.geometry, lp, lc);
    put(this.fills.geometry, fp, fc);
  }

  clear() { this.set([]); }
}
