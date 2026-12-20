import * as THREE from 'three';
import type { MaruZone } from '../../entities/BuildingLayout';
import { boxAt, seg } from './geometry';
import type { GenCtx } from './types';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * 우물마루.
 * - 동바리(짧은 기둥)와 그 밑 작은 초석 → pillars 단계, 기둥 다음
 * - 장귀틀(긴 틀) · 동귀틀(가로 틀) → walls 단계, 흙벽 바른 뒤
 * - 마루널(청판): 동귀틀 사이 '우물'마다 짧은 널을 끼운다. 한쪽 끝부터 한 장씩 → walls 단계, 창호 달기 전
 * - 툇마루 앞 댓돌 하나
 *
 * yBase = 기단 윗면, h = 마루 높이 (기단 위)
 */
export function generateMaru(ctx: GenCtx, zones: MaruZone[], yBase: number, h: number) {
  const { add, jitter } = ctx;
  const yTop = yBase + h;
  const fw = 0.13, fh = 0.13, bt = 0.05;
  let oPost = 1000, oFrame = 30000, oBoard = 32000, oStep = 39000;

  let zi = -1;
  for (const zone of zones) {
    zi++;
    let tagged = false;
    const r = zone.rect;
    const ax = zone.along === 'x';
    const L = ax ? r.x1 - r.x0 : r.z1 - r.z0;
    const Dp = ax ? r.z1 - r.z0 : r.x1 - r.x0;
    // (u: 긴 방향, v: 폭 방향) → 건물 좌표
    const P = (u: number, y: number, v: number) => (ax ? V(r.x0 + u, y, r.z0 + v) : V(r.x0 + v, y, r.z0 + u));
    // 툇마루는 바깥쪽(처마 끝) 귀틀부터, 널은 한쪽 끝에서부터
    const nCross = Math.max(1, Math.round(L / 0.95));
    const crossU = Array.from({ length: nCross + 1 }, (_, i) => (L * i) / nCross);
    const nLong = Math.max(1, Math.ceil(Dp / 2.4));
    const longV = Array.from({ length: nLong + 1 }, (_, k) => (Dp * k) / nLong);
    const cu = (u: number) => THREE.MathUtils.clamp(u, fw / 2, L - fw / 2);
    const cv = (v: number) => THREE.MathUtils.clamp(v, fw / 2, Dp - fw / 2);

    // 동바리 + 초석
    const yFrameBot = yTop - fh;
    for (const u of crossU) for (const v of longV) {
      const p = P(cu(u), 0, cv(v));
      add({
        stage: 'pillars', order: oPost++, geom: 'plinth', mat: 'fieldstone',
        matrix: boxAt(p.x, yBase + 0.05, p.z, 0.28 + jitter(0.03), 0.1, 0.28 + jitter(0.03), ctx.rand() * 3),
        tint: 0.9 + jitter(0.08), appear: 'drop', dropH: 0.5,
      });
      add({
        stage: 'pillars', order: oPost++, geom: 'box', mat: 'floorFrame',
        matrix: seg(V(p.x, yBase + 0.1, p.z), V(p.x, yFrameBot, p.z), 0.12, 0.12),
        tint: 0.95 + jitter(0.05), appear: 'rise', dropH: 0.3,
      });
    }

    // 장귀틀 (긴 방향)
    const yF = yTop - fh / 2;
    for (const v of longV) {
      // 첫 장귀틀이 놓이면 마루 충돌체(윗면·가장자리)가 켜진다
      const collide = tagged ? undefined : `maru:${zi}`;
      tagged = true;
      add({
        stage: 'walls', order: oFrame++, geom: 'box', mat: 'floorFrame', collide,
        matrix: seg(P(0, yF, cv(v)), P(L, yF, cv(v)), fw, fh),
        appear: 'drop', dropH: 0.5,
      });
    }
    // 동귀틀 (가로)
    for (const u of crossU) {
      for (let k = 0; k < nLong; k++) {
        const v0 = longV[k] + (k === 0 ? fw : fw / 2), v1 = longV[k + 1] - (k === nLong - 1 ? fw : fw / 2);
        if (v1 - v0 < 0.05) continue;
        add({
          stage: 'walls', order: oFrame++, geom: 'box', mat: 'floorFrame',
          matrix: seg(P(cu(u), yF, v0), P(cu(u), yF, v1), fw, fh),
          appear: 'drop', dropH: 0.5,
        });
      }
    }
    // 마루널: 우물마다 짧은 널, 한쪽 끝에서부터 한 장씩
    for (let i = 0; i < nCross; i++) {
      const u0 = crossU[i] + (i === 0 ? fw : fw / 2), u1 = crossU[i + 1] - (i === nCross - 1 ? fw : fw / 2);
      if (u1 - u0 < 0.05) continue;
      for (let k = 0; k < nLong; k++) {
        const v0 = longV[k] + (k === 0 ? fw : fw / 2), v1 = longV[k + 1] - (k === nLong - 1 ? fw : fw / 2);
        const nb = Math.max(1, Math.round((v1 - v0) / 0.24));
        const bwid = (v1 - v0) / nb;
        for (let b = 0; b < nb; b++) {
          const v = v0 + bwid * (b + 0.5);
          const c = P((u0 + u1) / 2, yTop - bt / 2 - 0.006, v);
          const lenU = u1 - u0 - 0.006, lenV = bwid - 0.012;
          add({
            stage: 'walls', order: oBoard++, geom: 'box', mat: 'floor',
            matrix: ax ? boxAt(c.x, c.y, c.z, lenU, bt, lenV) : boxAt(c.x, c.y, c.z, lenV, bt, lenU),
            tint: 0.9 + jitter(0.1), appear: 'drop', dropH: 0.28,
          });
        }
      }
    }
    // 댓돌
    if (zone.step) {
      const [sx, sz] = zone.step;
      const yaw = ax ? 0 : Math.PI / 2;
      add({
        stage: 'walls', order: oStep++, geom: 'box', mat: 'fieldstone', collide: `step:${zi}`,
        matrix: boxAt(sx, yBase + 0.11, sz, 0.95 + jitter(0.08), 0.22, 0.46, yaw + jitter(0.06)),
        tint: 0.92 + jitter(0.06), appear: 'drop', dropH: 0.5,
      });
    }
  }
}
