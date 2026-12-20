/**
 * labor: 이 단계를 하는 노동 종류 (data/labor — 자격이 안 되는 일꾼은 이 단계 동안 자재를 나른다)
 * height: 이 단계의 작업 높이 low·mid·high (data/fidget 자세 — 손에 드는 것은 노동 종류 × 작업 높이 표 TOOL_RULE)
 *
 * 건설 단계 (한옥 공정 기준). 순서가 곧 공정 순서다.
 * 건물 정의는 이 중 일부를 골라 쓸 수 있고, 'complete'(완공)는 항상 마지막에 자동으로 붙는다.
 */
/** 작업 높이 (자세: 낮음 쪼그림·무릎 / 중간 서기 / 높음 올려다보기) */
export type WorkHeight = 'low' | 'mid' | 'high';

export const STAGES = [
  { id: 'site', labor: 'build_light', height: 'low' as WorkHeight, name: '터 닦기',     hanja: '整地', desc: '부지를 고르고 말뚝과 새끼줄로 경계를 표시한다' },
  { id: 'foundation', labor: 'build_heavy', height: 'low' as WorkHeight, name: '기단 쌓기',   hanja: '基壇', desc: '돌과 흙으로 기단을 한 켜씩 쌓아 올린다' },
  { id: 'plinth', labor: 'build_heavy', height: 'low' as WorkHeight, name: '주춧돌 놓기', hanja: '礎石', desc: '기둥이 설 자리마다 주춧돌을 놓는다' },
  { id: 'pillars', labor: 'build_heavy', height: 'mid' as WorkHeight, name: '기둥 세우기', hanja: '立柱', desc: '주춧돌 위에 기둥을 하나씩 세운다' },
  { id: 'frame', labor: 'build_heavy', height: 'high' as WorkHeight, name: '뼈대 짜기',   hanja: '架構', desc: '창방, 보, 도리를 차례로 결구한다' },
  { id: 'rafters', labor: 'build_heavy', height: 'high' as WorkHeight, name: '서까래 걸기', hanja: '椽',   desc: '서까래를 지붕 경사를 따라 건다' },
  { id: 'walls', labor: 'build_light', height: 'mid' as WorkHeight, name: '벽 올리기',   hanja: '壁',   desc: '외를 엮고 흙벽을 바른 뒤 창호를 단다' },
  { id: 'roof', labor: 'build_light', height: 'high' as WorkHeight, name: '지붕 덮기',   hanja: '蓋瓦', desc: '개판과 적심을 깔고 지붕을 아래에서 위로 덮는다' },
  // ── 우물 전용 단계 (data/buildings/well) ──
  { id: 'well_mark', labor: 'build_light', height: 'low' as WorkHeight, name: '터 표시',      hanja: '標',   desc: '말뚝과 새끼줄로 우물 자리에 둥근 경계를 표시한다' },
  { id: 'well_dig', labor: 'build_heavy', height: 'low' as WorkHeight, name: '우물 파기',    hanja: '鑿井', desc: '가운데를 깊게 파 내려가고, 파낸 흙은 옆에 쌓는다' },
  { id: 'well_stone', labor: 'build_heavy', height: 'low' as WorkHeight, name: '돌 쌓기',    hanja: '石築', desc: '둥근 막돌을 아래 켜부터 한 켜씩 둘레를 따라 쌓는다' },
  { id: 'well_post', labor: 'build_heavy', height: 'mid' as WorkHeight, name: '기둥과 가로대', hanja: '柱',   desc: '우물 양옆에 기둥을 세우고 가로대를 건다' },
  { id: 'well_roof', labor: 'build_light', height: 'high' as WorkHeight, name: '지붕',       hanja: '蓋',   desc: '작은 맞배 지붕을 아래에서 위로 덮는다' },
  { id: 'well_bucket', labor: 'build_light', height: 'mid' as WorkHeight, name: '두레박 걸기', hanja: '汲',   desc: '두레박을 걸고 우물가를 정리한다. 물이 차오른다' },
  { id: 'complete', labor: 'build_heavy', height: 'mid' as WorkHeight, name: '완공',       hanja: '落成', desc: '비계를 걷고 건물을 가동한다' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
export type BuildStageId = Exclude<StageId, 'complete'>;

export const STAGE_INFO: Record<StageId, (typeof STAGES)[number]> =
  Object.fromEntries(STAGES.map((s) => [s.id, s])) as never;
