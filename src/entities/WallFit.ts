import { OPENING, WALL } from '../data/wallJoint';
import type { BayKind, ResolvedSpec } from '../data/buildings/types';
import type { Facade } from './BuildingLayout';

/**
 * 칸 구멍 계산 — 생성기(벽)·충돌체(문 틈)·출입문이 같은 값을 쓴다.
 * 기둥은 옆면이 벽 쪽을 보는 팔각(geometry 'post')이라 납작한 면에 벽이 빈틈없이 닿는다.
 */
const COS = Math.cos(Math.PI / 8), SIN = Math.sin(Math.PI / 8);

export interface WallDims {
  /** 기둥 중심 ~ 납작한 옆면 */
  post: number;
  /** 문설주 반 폭 */
  stud: number;
  /** 하방·상인방·문얼굴 두께 */
  beamT: number;
  /** 흙벽·판벽 두께 */
  fillT: number;
  /** 기단 위, 하방 밑, 칸 구멍 아래·위, 기둥 머리 */
  yBase: number;
  ySill: number;
  y0: number;
  y1: number;
  yTop: number;
}

export function wallDims(s: ResolvedSpec): WallDims {
  const pr = s.pillarRadius, k = s.scale;
  const beamT = Math.min(WALL.beamT * k, 2 * SIN * pr);
  const yBase = s.foundation.height;
  const ySill = yBase + WALL.plinthH + (s.raisedFloor?.height ?? 0);
  const yTop = yBase + WALL.plinthH + s.pillarHeight;
  return {
    post: COS * pr, stud: (WALL.stud * k) / 2, beamT, fillT: beamT - 2 * WALL.setback * k,
    yBase, ySill, y0: ySill + WALL.sillH, y1: yTop - WALL.lintel.h, yTop,
  };
}

/** 벽면 i번 칸 구멍의 좌우 끝 (a에서 잰 거리) */
export function baySpan(s: ResolvedSpec, f: Facade, i: number): [number, number] {
  const d = wallDims(s);
  const half = (k: number) => (f.posts?.[k] === 'stud' ? d.stud : d.post);
  return [f.cuts[i] + half(i), f.cuts[i + 1] - half(i + 1)];
}

/** 구멍 안 창호 자리 [왼쪽, 오른쪽, 아래, 위]. 창호가 아니면 null */
export function openingRect(s: ResolvedSpec, kind: BayKind | 'baraji', a0: number, a1: number, yBaseTop = 0): [number, number, number, number] | null {
  const { y0, y1 } = wallDims(s), k = s.scale, W = a1 - a0, mid = (a0 + a1) / 2;
  const fit = (w: number): [number, number] => {
    const v = Math.min(w, W);
    return (W - v) / 2 < WALL.minPanel ? [a0, a1] : [mid - v / 2, mid + v / 2];
  };
  if (s.gentry) {
    const G = OPENING.gentry;
    if (kind === 'baraji') {
      const [p0, p1] = fit(Math.min(G.baraji.w * k, W - 2 * G.baraji.side));
      return [p0, p1, y0, Math.min(y1 - G.baraji.head * k, y0 + G.baraji.h * k)];
    }
    if (kind === 'door') {
      const [p0, p1] = fit(Math.min(G.door.w * k, W - 2 * G.door.side));
      return [p0, p1, y0, y1];
    }
    if (kind === 'window') {
      const [p0, p1] = fit(Math.min(G.window.w * k, Math.max(G.window.min * k, W - 2 * G.window.side)));
      return [p0, p1, y0, Math.min(y1 - G.window.head * k, y0 + (G.window.meoreum + G.window.h) * k)];
    }
  }
  const P = OPENING.plain;
  if (kind === 'door') {
    const [p0, p1] = fit(Math.min(P.door.w * k, Math.max(0.7, W - 2 * P.door.side)));
    return [p0, p1, y0, y1 - P.door.head * k];
  }
  if (kind === 'window') {
    const [p0, p1] = fit(Math.min(P.window.w * k, Math.max(0.5, W - 2 * P.window.side)));
    const q0 = Math.max(y0 + P.window.sill * k, yBaseTop + 0.12);
    return [p0, p1, q0, Math.min(y1 - P.window.head * k, Math.max(q0 + 0.5, y0 + (P.window.sill + P.window.h) * k))];
  }
  if (kind === 'tallDoor') return [a0, a1, y0, y1];
  if (kind === 'vent') {
    const [p0, p1] = fit(Math.max(P.vent.min, W - 2 * P.vent.side));
    return [p0, p1, y1 - (P.vent.head + P.vent.h) * k, y1 - P.vent.head * k];
  }
  return null;
}

/** 문 칸에서 사람이 지나는 폭 */
export function doorGap(s: ResolvedSpec, f: Facade, i: number): number {
  const [a0, a1] = baySpan(s, f, i), o = openingRect(s, 'door', a0, a1)!;
  return Math.min(WALL.passage, o[1] - o[0]);
}
