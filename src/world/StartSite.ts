import type { ResourceNode } from '../entities/ResourceNode';
import { START_SITE } from '../data/startSite';
import type { Terrain } from './Terrain';

/**
 * 시작 자리 후보: 물가에서 멀지 않고(물을 길을 수 있게) 넓고 평탄한 땅.
 * 격자로 훑어 평탄한 원(반지름 flatR 안 경사·높이·물 없음)을 고르고, 물까지 거리와 평탄함으로 점수를 매긴다.
 * 숲·바위가 가까운지는 자연물을 만든 뒤 enoughNature로 본다 (모자라면 다음 후보).
 */
export function startCandidates(t: Terrain, relax = 1): [number, number][] {
  // relax > 1: 산이 많아 자리가 없을 때 조건을 늦춘다 (더 좁은 평지 · 더 가파른 땅 · 물이 멀어도)
  const S = relax === 1 ? START_SITE : { ...START_SITE, flatR: Math.max(16, START_SITE.flatR / relax), maxSlope: START_SITE.maxSlope * relax, maxRise: START_SITE.maxRise * relax, maxHeight: START_SITE.maxHeight * relax };
  const lim = t.half - S.margin;
  const out: { x: number; z: number; score: number }[] = [];
  for (let z = -lim; z <= lim; z += S.grid) for (let x = -lim; x <= lim; x += S.grid) {
    const h0 = t.heightAt(x, z);
    if (h0 < S.minHeight || h0 > S.maxHeight || t.isWater(x, z)) continue;
    let ok = true, slopeSum = 0, n = 0;
    for (let r = 8; r <= S.flatR && ok; r += 8) for (let a = 0; a < 12 && ok; a++) {
      const px = x + Math.cos((a / 12) * Math.PI * 2) * r, pz = z + Math.sin((a / 12) * Math.PI * 2) * r;
      const s = t.slopeAt(px, pz);
      if (t.isWater(px, pz) || s > S.maxSlope || Math.abs(t.heightAt(px, pz) - h0) > S.maxRise) ok = false;
      slopeSum += s; n++;
    }
    if (!ok) continue;
    // 물까지 거리: 16방향으로 waterMax까지
    let wd = Infinity;
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos((a / 16) * Math.PI * 2), dz = Math.sin((a / 16) * Math.PI * 2);
      for (let d = S.flatR; d <= S.waterMax; d += 6) if (t.isWater(x + dx * d, z + dz * d)) { wd = Math.min(wd, d); break; }
    }
    if (wd === Infinity) { if (relax === 1) continue; wd = S.waterMax; }
    // 늦춘 조건으로 고를 때도 성벽 한 바퀴가 설 만큼은 물에서 떨어진다
    if (relax > 1 && relax < 3 && wd < START_SITE.flatR) continue;
    out.push({ x, z, score: wd / S.waterMax + (slopeSum / n) * 4 + Math.hypot(x, z) / t.size * S.centerPull });
  }
  return out.sort((a, b) => a.score - b.score).map((c) => [c.x, c.z] as [number, number]);
}

/** 숲·바위가 가까이 있나 (나무 treeR 안 minTrees그루, 바위 rockR 안 minRocks개) */
export function enoughNature(nodes: ResourceNode[], at: [number, number]): boolean {
  const S = START_SITE;
  let trees = 0, rocks = 0;
  for (const n of nodes) {
    const d = Math.hypot(n.x - at[0], n.z - at[1]);
    if (n.kind === 'tree' && d <= S.treeR) trees++;
    else if (n.kind === 'rock' && d <= S.rockR) rocks++;
  }
  return trees >= S.minTrees && rocks >= S.minRocks;
}
