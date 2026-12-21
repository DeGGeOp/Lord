import { mulberry32, Noise2D } from '../core/rng';
import type { ResourceNode } from '../entities/ResourceNode';
import { Terrain } from './Terrain';
import { MAP } from '../data/map';

/**
 * 지형 위에 나무와 바위를 배치한다 (시드 결정론적).
 * clear = 시작 자리 (그 둘레는 비워 둔다, 예전 지형은 맵 가운데). 지역 지형이면 숲·바위 밀도와 침엽수 비율을 따른다.
 */
export function generateNature(terrain: Terrain, clear: [number, number] = [0, 0]): ResourceNode[] {
  const L = terrain.land;
  const forestK = L?.forest ?? 1, rockK = L?.rock ?? 1;
  const coniferLow = L?.conifer ?? 0.55, coniferHigh = L ? Math.min(0.98, L.conifer + 0.35) : 0.9;
  const rand = mulberry32(terrain.seed ^ 0x9e3779b9);
  const forest = new Noise2D(terrain.seed + 101);
  const nodes: ResourceNode[] = [];
  let id = 1;
  const half = terrain.half - 4;
  const spawnClear = 38; // 시작 지점 주변은 비워 둔다

  // 수: 맵 넓이에 비례 (data/map MAP.treesPer10k · rocksPer10k)
  const area = (terrain.size * terrain.size) / 1e4;
  const maxTrees = Math.round(area * MAP.treesPer10k * forestK), maxRocks = Math.round(area * MAP.rocksPer10k * rockK);
  // 나무: 숲 노이즈가 높은 곳에 군락
  for (let k = 0; k < maxTrees * 8.2 && nodes.length < maxTrees; k++) {
    const x = (rand() * 2 - 1) * half;
    const z = (rand() * 2 - 1) * half;
    if (Math.hypot(x - clear[0], z - clear[1]) < spawnClear) continue;
    const h = terrain.heightAt(x, z);
    if (h < 0.9 || h > 52) continue;
    const slope = terrain.slopeAt(x, z);
    if (slope > 0.9) continue;
    const f = forest.fbm(x * 0.018, z * 0.018, 3) + (h > 8 ? 0.25 : 0);
    if (f < 0.12 + rand() * 0.25) continue;
    // 높은 곳일수록 소나무
    const pine = h > 10 ? rand() < coniferHigh : rand() < coniferLow;
    nodes.push({
      id: id++, kind: 'tree', variant: pine ? 0 : 1, x, z,
      rot: rand() * Math.PI * 2,
      scale: 0.75 + rand() * 0.6,
      amount: 20, max: 20,
    });
  }

  // 바위: 산자락(경사 중간)과 강가
  let rocks = 0;
  for (let k = 0; k < maxRocks * 19 && rocks < maxRocks; k++) {
    const x = (rand() * 2 - 1) * half;
    const z = (rand() * 2 - 1) * half;
    if (Math.hypot(x - clear[0], z - clear[1]) < spawnClear) continue;
    const h = terrain.heightAt(x, z);
    if (h < 0.5) continue;
    const slope = terrain.slopeAt(x, z);
    const nearMountain = slope > 0.25 && slope < 1.1 && h < 40;
    const clusters = forest.noise(x * 0.03 + 50, z * 0.03) > 0.35;
    if (!nearMountain && !clusters) continue;
    if (rand() < 0.5) continue;
    nodes.push({
      id: id++, kind: 'rock', variant: 0, x, z,
      rot: rand() * Math.PI * 2,
      scale: 0.6 + rand() * 1.6,
      amount: 40, max: 40,
    });
    rocks++;
  }
  return nodes;
}
