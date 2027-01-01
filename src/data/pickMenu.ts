import { EARTH_RULES } from './earthworks';
import { BRIDGES } from './bridges';
import { PICKABLE_PLOTS, type PlotTypeId } from './plots';
import { ROAD_GRADES } from './roads';
import { FORT_ORDER, FORT_PARTS, fortDef } from './walls';
import type { ResourceId } from './resources';

/**
 * 선택 창(길 · 건축 · 지도)에 나오는, 건물이 아닌 항목. 건물은 건물 정의에서 저절로 들어간다.
 * id = '도구:종류' (main의 pick이 도구를 켠다). tag = data/buildingTags의 갈래
 * per: 자재가 이만큼마다 드는 것 (예: 성벽 1m) · tech: 발전표 연구 · before: 건물보다 앞에 · toggle: 도구가 아니라 켜고 끄는 보기
 */
export interface PickDef { id: string; tag: string; name: string; icon: string; text: string; mats?: Partial<Record<ResourceId, number>>; per?: string; tech?: string; before?: boolean; toggle?: boolean }

const PLOT_TAG: Partial<Record<PlotTypeId, string>> = { commoner: 'housing', gentry: 'housing', work: 'production', dryfield: 'farming', paddy: 'farming', hwajeon: 'farming', public: 'public' };
const PLOT_TEXT: Partial<Record<PlotTypeId, string>> = {
  commoner: '초가집이 들어갈 집터', gentry: '안채와 사랑채가 들어갈 집터', work: '일터를 모아 둘 터', dryfield: '마른 땅의 밭', paddy: '물을 대는 논', hwajeon: '비탈의 숲을 태워 만드는 밭', public: '우물과 서당 같은 마을 건물의 터',
};
const ROAD_ICON: Record<string, string> = { small: 't_path', medium: 't_lane', large: 't_avenue' };

export const PICKS: PickDef[] = [
  // ── 길 ──
  ...ROAD_GRADES.map((g) => ({ id: `road:${g.id}`, tag: 'roads', name: g.name, icon: ROAD_ICON[g.id], text: `폭 ${g.width}m · ${g.allows.includes('cart') ? '사람과 수레가 다닌다' : '사람만 다닌다'}` })),
  { id: 'road:upgrade', tag: 'roads', name: '올리기', icon: 't_upgrade', text: '놓인 길을 한 등급 넓힌다 (소로 → 중로 → 대로)' },
  { id: 'road:demolish', tag: 'roads', name: '철거', icon: 't_roadcut', text: '끌어서 길을 걷어 낸다' },
  { id: 'bridge:build', tag: 'bridges', name: '다리', icon: 't_bridge', text: `양쪽 물가를 찍어 놓는다 — 물에 맞는 것을 ${BRIDGES.length}가지 가운데서 고른다`, before: true },
  { id: 'bridge:demolish', tag: 'bridges', name: '다리 허물기', icon: 't_bridgecut', text: '다리를 눌러 허문다' },
  // ── 부지 ──
  ...PICKABLE_PLOTS.map((t) => ({ id: `plot:${t.id}`, tag: PLOT_TAG[t.id] ?? 'public', name: t.name, icon: `p_${t.id}`, text: `${PLOT_TEXT[t.id] ?? ''}${t.minArea ? ` · 가장 작게 ${t.minArea}㎡` : ''}`, before: true })),
  // ── 비탈 ──
  { id: 'earth:terrace', tag: 'farming', name: EARTH_RULES.terrace.name, icon: 'e_terrace', text: `비탈 아래에 돌벽을 쌓고 뒤를 채워 평평한 터를 만든다 (높이 ${EARTH_RULES.terrace.maxWall}m까지)` },
  { id: 'earth:grade', tag: 'farming', name: EARTH_RULES.grade.name, icon: 'e_grade', text: '높은 곳을 깎아 낮은 곳을 메운다 — 돌이 들지 않는다. 남는 흙은 창고로' },
  { id: 'earth:demolish', tag: 'farming', name: '되돌리기', icon: 'e_undo', text: '축대나 깎은 터를 되돌린다' },
  // ── 성벽 ──
  ...FORT_ORDER.map((id) => { const d = fortDef(id); return { id: `fort:${id}`, tag: 'military', name: d.name, icon: `f_${id}`, text: `높이 ${d.height}m`, mats: d.mat, per: '1m마다', tech: d.tech }; }),
  { id: 'fort:gate', tag: 'military', name: '성문', icon: 'f_gate', text: '성벽을 눌러 성문을 더 낸다 (길이 지나는 곳에는 저절로)' },
  { id: 'fort:ongseong', tag: 'military', name: '옹성', icon: 'f_ongseong', tech: FORT_PARTS.ongseong.tech, text: '토성·석축 성문을 누른다 — 문 앞을 감싸는 반원 성벽' },
  { id: 'fort:chi', tag: 'military', name: '치', icon: 'f_chi', tech: FORT_PARTS.chi.tech, text: '성벽 밖으로 튀어나온 네모 — 벽에 붙은 적을 옆에서 친다' },
  { id: 'fort:stair', tag: 'military', name: '등성 계단', icon: 'f_stairs', text: '성벽 위로 오르내리는 계단 (성문 곁에는 저절로)' },
  { id: 'fort:mangru', tag: 'military', name: '망루', icon: 'f_tower', text: '성벽 안쪽 나무 대 — 둘레 수비병의 활 사거리가 는다' },
  { id: 'fort:moat', tag: 'military', name: '해자', icon: 'f_moat', tech: FORT_PARTS.moat.tech, text: '성벽 둘레에 도랑 — 수레 공성 무기가 메우기 전에는 못 건넌다' },
  { id: 'fort:stakes', tag: 'military', name: '목익', icon: 'f_mokik', tech: FORT_PARTS.moat.tech, text: '해자 바닥에 말뚝을 박는다 (해자가 없으면 함께 판다)' },
  { id: 'fort:nokgak', tag: 'military', name: '녹각', icon: 'f_nokgak', text: '성벽 둘레에 가시 나무 장애물 — 지나는 적이 느려진다' },
  { id: 'fort:demolish', tag: 'military', name: '허물기', icon: 'f_cut', text: '성벽을 눌러 허문다' },
  // ── 지도 ──
  { id: 'map:korea', tag: 'korea', name: '팔도 지도', icon: 'c_korea', text: '외교와 군사를 본다. 지도를 보는 동안에도 시간이 흐른다' },
  { id: 'view:land', tag: 'view', name: '동물', icon: 'v_land', text: '동물 서식 구역과 개체 수', toggle: true },
  { id: 'view:fish', tag: 'view', name: '물고기', icon: 'v_water', text: '물고기 서식 구역과 개체 수', toggle: true },
  { id: 'view:river', tag: 'view', name: '물길', icon: 'v_river', text: '강 종류 · 깊이 · 물살 · 여울', toggle: true },
  { id: 'view:vein', tag: 'view', name: '광맥', icon: 'v_vein', text: '광맥 영역과 남은 매장량', toggle: true },
  { id: 'view:owner', tag: 'view', name: '땅 소유', icon: 'v_owner', text: '나라 땅은 옅은 회색, 자작지는 가구마다 다른 색', toggle: true },
  { id: 'view:plots', tag: 'view', name: '부지 경계', icon: 'v_plots', text: '부지의 경계 · 종류 · 넓이', toggle: true },
];

/** 둥근 단추 (왼쪽부터) · key: data/keys의 글쇠 이름 */
export const DOCK = [
  { id: 'road', name: '길', icon: 'road', key: 'menuRoad', text: '길과 다리, 나루' },
  { id: 'build', name: '건축', icon: 'build', key: 'menuBuild', text: '집터와 집, 논밭, 일터, 성벽' },
  { id: 'map', name: '지도', icon: 'map', key: 'menuMap', text: '팔도 지도와 땅 위에 겹쳐 보기' },
  { id: 'book', name: '사전', icon: 'book', key: 'help', text: '건물 · 자원 · 일 · 신분 · 조작법, 발전표와 지난 소식' },
  { id: 'gear', name: '설정', icon: 'gear', key: 'menuGear', text: '소리와 화면, 글쇠' },
] as const;
export type DockId = (typeof DOCK)[number]['id'];
export const pickDef = (id: string) => PICKS.find((p) => p.id === id);
