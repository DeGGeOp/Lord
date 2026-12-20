/**
 * labor: 이 단계를 하는 노동 종류 (data/labor — 자격이 안 되는 일꾼은 이 단계 동안 자재를 나른다)
 * tool: 이 단계 일꾼이 손에 드는 것 — mallet 작은 손망치(뚝딱) / none 맨손(주섬주섬) (data/fidget)
 * height: 다음 부재가 없을 때(자재 기다림 등) 쓰는 작업 높이 low·mid·high (data/fidget 자세)
 *
 * 건설 단계 (한옥 공정 기준). 순서가 곧 공정 순서다.
 * 건물 정의는 이 중 일부를 골라 쓸 수 있고, 'complete'(완공)는 항상 마지막에 자동으로 붙는다.
 */
/** 단계에서 손에 드는 것 */
export type StageTool = 'mallet' | 'none';
/** 작업 높이 (자세: 낮음 쪼그림·무릎 / 중간 서기 / 높음 올려다보기) */
export type WorkHeight = 'low' | 'mid' | 'high';

export const STAGES = [
  { id: 'site', labor: 'build_light', tool: 'none' as StageTool, height: 'low' as WorkHeight, name: '터 닦기',     hanja: '整地', desc: '부지를 고르고 말뚝과 새끼줄로 경계를 표시한다' },
  { id: 'foundation', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'low' as WorkHeight, name: '기단 쌓기',   hanja: '基壇', desc: '돌과 흙으로 기단을 한 켜씩 쌓아 올린다' },
  { id: 'plinth', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'low' as WorkHeight, name: '주춧돌 놓기', hanja: '礎石', desc: '기둥이 설 자리마다 주춧돌을 놓는다' },
  { id: 'pillars', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'mid' as WorkHeight, name: '기둥 세우기', hanja: '立柱', desc: '주춧돌 위에 기둥을 하나씩 세운다' },
  { id: 'frame', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'high' as WorkHeight, name: '뼈대 짜기',   hanja: '架構', desc: '창방, 보, 도리를 차례로 결구한다' },
  { id: 'rafters', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'high' as WorkHeight, name: '서까래 걸기', hanja: '椽',   desc: '서까래를 지붕 경사를 따라 건다' },
  { id: 'walls', labor: 'build_light', tool: 'none' as StageTool, height: 'mid' as WorkHeight, name: '벽 올리기',   hanja: '壁',   desc: '외를 엮고 흙벽을 바른 뒤 창호를 단다' },
  { id: 'roof', labor: 'build_light', tool: 'none' as StageTool, height: 'high' as WorkHeight, name: '지붕 덮기',   hanja: '蓋瓦', desc: '개판과 적심을 깔고 지붕을 아래에서 위로 덮는다' },
  { id: 'complete', labor: 'build_heavy', tool: 'mallet' as StageTool, height: 'mid' as WorkHeight, name: '완공',       hanja: '落成', desc: '비계를 걷고 건물을 가동한다' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
export type BuildStageId = Exclude<StageId, 'complete'>;

export const STAGE_INFO: Record<StageId, (typeof STAGES)[number]> =
  Object.fromEntries(STAGES.map((s) => [s.id, s])) as never;
