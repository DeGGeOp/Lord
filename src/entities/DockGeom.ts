import { FISH } from '../data/fishing';
import type { Terrain } from '../world/Terrain';
import { WATER_LEVEL } from '../world/Terrain';
import { localToWorld } from './BuildingLayout';
import type { Footprint } from '../systems/Occupancy';

/** 낚시 자리: 부두 끝(앉기) · 부두 옆(앉기) · 기슭 왼쪽·오른쪽(서기) */
export interface FishSpot {
  x: number;
  z: number;
  /** 바라보는 쪽 (atan2(dx, dz)) */
  heading: number;
  sit: boolean;
  /** 부두 위 자리 — 부두 뿌리(땅)까지 걸어가서 널빤지를 따라 곧장 */
  onDock: boolean;
}

/** 부두 (월드 좌표). 부두 축 = 출입구가 바라보는 쪽 */
export interface Dock {
  /** 시작(땅 위) · 끝(물 위) */
  sx: number; sz: number;
  ex: number; ez: number;
  /** 축 방향 단위 벡터 · 옆(왼쪽) 단위 벡터 */
  nx: number; nz: number;
  lx: number; lz: number;
  len: number;
  width: number;
  /** 널빤지 윗면 높이 */
  deckY: number;
  /** 출입구에서 물까지 (m) */
  shore: number;
  spots: FishSpot[];
  /** 나룻배 자리·방향 */
  boat: { x: number; z: number; heading: number };
}

/**
 * 출입구 앞으로 물을 찾아 부두를 놓는다. 물이 없거나 너무 가깝거나 멀면 null + 까닭.
 * 지형만 보고 계산하므로 저장하지 않는다 (건물 자리·회전으로 언제든 다시).
 */
export function dockFor(fp: Footprint, t: Terrain): { dock: Dock | null; reason: string } {
  const e = fp.layout.entrance;
  const [ox, oz] = localToWorld(e.p[0], e.p[1], fp.x, fp.z, fp.rot);
  const [ax, az] = localToWorld(e.p[0] + e.n[0], e.p[1] + e.n[1], fp.x, fp.z, fp.rot);
  let nx = ax - ox, nz = az - oz;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl; nz /= nl;
  const lx = nz, lz = -nx;
  const [minS, maxS] = FISH.shore;
  const wet = (x: number, z: number) => t.isWater(x, z);
  let tw = -1;
  for (let s = 0; s <= maxS + 0.01; s += 0.25) if (wet(ox + nx * s, oz + nz * s)) { tw = s; break; }
  if (tw < 0) return { dock: null, reason: `출입구 앞 ${maxS}m 안에 강·바다가 없음` };
  if (tw < minS) return { dock: null, reason: '물가에 너무 붙음 (마당이 없음)' };
  const D = FISH.dock;
  const s0 = Math.max(minS - 1, tw - D.landIn);
  // 물 쪽으로 뻗되, 건너편 기슭에 닿지 않게 (끝이 물이어야 한다)
  let s1 = tw + D.out;
  while (s1 > tw + 2 && !wet(ox + nx * s1, oz + nz * s1)) s1 -= 0.25;
  if (s1 < tw + 2) return { dock: null, reason: '강이 너무 좁음' };
  const sx = ox + nx * s0, sz = oz + nz * s0, ex = ox + nx * s1, ez = oz + nz * s1;
  const deckY = Math.max(WATER_LEVEL + D.deckH, t.heightAt(sx, sz) + 0.12);
  const head = Math.atan2(nx, nz);
  const spots: FishSpot[] = [
    { x: ex - nx * 0.3, z: ez - nz * 0.3, heading: head, sit: true, onDock: true },
  ];
  // 부두 옆 (물 쪽 절반, 왼쪽 가장자리에 걸터앉아 옆을 본다)
  const sm = tw + (s1 - tw) * 0.45;
  spots.push({ x: ox + nx * sm + lx * (D.width / 2 - 0.25), z: oz + nz * sm + lz * (D.width / 2 - 0.25), heading: Math.atan2(lx, lz), sit: true, onDock: true });
  // 기슭 양옆: 부두 축에서 옆으로 bankSide만큼 떨어진 줄을 따라 물가를 찾아 그 앞 0.6m에 선다
  for (const side of [-1, 1]) {
    const bx = ox + lx * FISH.bankSide * side, bz = oz + lz * FISH.bankSide * side;
    let bw = -1;
    for (let s = Math.max(1, tw - 6); s <= tw + 6; s += 0.25) if (wet(bx + nx * s, bz + nz * s)) { bw = s; break; }
    if (bw < 0) continue;
    const px = bx + nx * (bw - 0.6), pz = bz + nz * (bw - 0.6);
    if (wet(px, pz) || t.slopeAt(px, pz) > 0.6) continue;
    spots.push({ x: px, z: pz, heading: head + side * 0.25, sit: false, onDock: false });
  }
  // 나룻배: 부두 오른쪽 물 위 (배 몸 끝까지 물이 되도록 바깥쪽부터 찾는다)
  const side = D.width / 2 + 0.8;
  let bs = s1 - 1;
  for (; bs > tw + 1.5; bs -= 0.25) {
    const cx = ox + nx * bs - lx * side, cz = oz + nz * bs - lz * side;
    if (wet(cx - nx * 1.8, cz - nz * 1.8) && wet(cx + nx * 1.8, cz + nz * 1.8)) break;
  }
  const boat = { x: ox + nx * bs - lx * side, z: oz + nz * bs - lz * side, heading: head + 0.08 };
  return { dock: { sx, sz, ex, ez, nx, nz, lx, lz, len: s1 - s0, width: D.width, deckY, shore: tw, spots, boat }, reason: '' };
}

/** 이 점이 부두 널빤지 위인가 (여유 m) */
export function onDeck(d: Dock, x: number, z: number, pad = 0.05): boolean {
  const rx = x - d.sx, rz = z - d.sz;
  const a = rx * d.nx + rz * d.nz, b = rx * d.lx + rz * d.lz;
  return a >= -pad && a <= d.len + pad && Math.abs(b) <= d.width / 2 + pad;
}
