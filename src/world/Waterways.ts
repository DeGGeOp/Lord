import { clamp, mulberry32 } from '../core/rng';
import { CALENDAR } from '../data/calendar';
import { SEA_CLASS, WATER_CLASSES, WATERWAYS, type WaterClass } from '../data/waterways';
import type { Ford, KoreaTerrain } from '../korea/KoreaTerrain';

/** 폭으로 강 종류를 */
export const waterClass = (w: number): WaterClass => WATER_CLASSES.find((c) => w <= c.maxW)!;
/** 폭에 따른 한가운데 깊이 (m) */
export function depthOf(w: number): number {
  const D = WATERWAYS.depth;
  if (w <= D[0][0]) return D[0][1];
  for (let i = 1; i < D.length; i++) if (w <= D[i][0]) return D[i - 1][1] + ((D[i][1] - D[i - 1][1]) * (w - D[i - 1][0])) / (D[i][0] - D[i - 1][0]);
  return D[D.length - 1][1];
}
export const flowName = (v: number) => WATERWAYS.flowNames.find(([m]) => v < m)![1];

/** 그 해의 큰물 [시작, 끝) (그 해 첫날부터의 날) — 시드와 해만으로 정해져 저장하지 않는다 */
export function floodsOf(year: number, seed: number): [number, number][] {
  const F = WATERWAYS.flood, r = mulberry32((seed ^ 0x5f3a) + year * 7919), out: [number, number][] = [];
  const pick = ([a, b]: [number, number]) => a + Math.floor(r() * (b - a + 1));
  const n = pick(F.count), s0 = F.season * CALENDAR.seasonDays, part = (F.to - F.from) / n;
  for (let i = 0; i < n; i++) {
    const days = Math.min(pick(F.days), part - F.gap), a = s0 + F.from + i * part + r() * (part - F.gap - days);
    out.push([a, a + days]);
  }
  return out;
}
/** 지금 큰물이면 [든 날, 끝나는 날] (게임 날짜), 아니면 null. 큰물 판정은 여기 한 곳 */
export function floodSpan(time: number, seed: number): [number, number] | null {
  const y = Math.floor(time / CALENDAR.yearDays), y0 = y * CALENDAR.yearDays, d = time - y0;
  const f = floodsOf(y, seed).find(([a, b]) => d >= a && d < b);
  return f ? [y0 + f[0], y0 + f[1]] : null;
}
/** 지금 큰물이면 끝나는 날, 아니면 0 */
export const floodAt = (time: number, seed: number): number => floodSpan(time, seed)?.[1] ?? 0;

export interface WaterInfo { cls: WaterClass; name: string; w: number; depth: number; /** 강 한가운데 깊이 */ mid: number; flow: number; ford: Ford | null }

/** 물 정보 묻기 (지도 좌표). 지형에서 바로 셈하므로 저장하지 않는다 */
export class Waterways {
  /** 큰물이 끝나는 날 (0 = 큰물 아님) · 든 날 */
  flood = 0;
  floodFrom = 0;
  /** 거짓이면 예전 저장: 좁은 강도 어디서나 건넌다 */
  fordsOnly = true;
  constructor(readonly t: KoreaTerrain) {}
  at(x: number, z: number): WaterInfo | null {
    const t = this.t, r = t.river(x, z), F = WATERWAYS.flood;
    if (r.edge < 0) {
      const { w, y, grad } = r, cls = waterClass(w), ford = t.fordAt(x, z), rise = this.flood ? F.rise[cls.id] : 0, V = WATERWAYS.flow;
      const flow = clamp(V.base + Math.sqrt(grad) * V.slopeK, 0, V.max) * (ford ? V.ford : 1) * (this.flood ? V.flood : 1);
      return { cls, name: r.name, w, depth: Math.max(0, y - t.heightAt(x, z)) + rise, mid: (ford ? WATERWAYS.ford.depth : depthOf(w)) + rise, flow, ford };
    }
    const h = t.heightAt(x, z);
    return h < 0 ? { cls: SEA_CLASS, name: '', w: 0, depth: -h, mid: -h, flow: 0, ford: null } : null;
  }
  /** 이 여울을 지금 걸어서 건널 수 있는가 */
  open(_f: Ford) { return !this.flood; }
}
