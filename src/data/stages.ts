/**
 * 건설 단계 (한옥 공정 기준). 순서가 곧 공정 순서다.
 * 건물 정의는 이 중 일부를 골라 쓸 수 있고, 'complete'(완공)는 항상 마지막에 자동으로 붙는다.
 */
export const STAGES = [
  { id: 'site',       name: '터 닦기',     hanja: '整地', desc: '부지를 고르고 말뚝과 새끼줄로 경계를 표시한다' },
  { id: 'foundation', name: '기단 쌓기',   hanja: '基壇', desc: '돌과 흙으로 기단을 한 켜씩 쌓아 올린다' },
  { id: 'plinth',     name: '주춧돌 놓기', hanja: '礎石', desc: '기둥이 설 자리마다 주춧돌을 놓는다' },
  { id: 'pillars',    name: '기둥 세우기', hanja: '立柱', desc: '주춧돌 위에 기둥을 하나씩 세운다' },
  { id: 'frame',      name: '뼈대 짜기',   hanja: '架構', desc: '창방, 보, 도리를 차례로 결구한다' },
  { id: 'rafters',    name: '서까래 걸기', hanja: '椽',   desc: '서까래를 지붕 경사를 따라 건다' },
  { id: 'walls',      name: '벽 올리기',   hanja: '壁',   desc: '외를 엮고 흙벽을 바른 뒤 창호를 단다' },
  { id: 'roof',       name: '지붕 덮기',   hanja: '蓋瓦', desc: '개판과 적심을 깔고 지붕을 아래에서 위로 덮는다' },
  { id: 'complete',   name: '완공',       hanja: '落成', desc: '비계를 걷고 건물을 가동한다' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
export type BuildStageId = Exclude<StageId, 'complete'>;

export const STAGE_INFO: Record<StageId, (typeof STAGES)[number]> =
  Object.fromEntries(STAGES.map((s) => [s.id, s])) as never;
