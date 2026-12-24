import type { ResourceId } from './resources';
import type { PlotTypeId } from './plots';

/**
 * 부지 부속 건물·장식 (가구 부지 안에 짓는다 — systems/AddonSystem).
 * 모양·공정은 data/buildings/addons.ts (작은 것: 터 → 몸체 → 마무리 / 지붕 있는 것: 한옥 공정을 줄여서).
 * 효과는 그 부지에 사는 가구에 붙는다 (같은 효과는 가장 큰 것 하나만 — stack이면 더한다).
 *
 * 효과 종류:
 * - satisfaction: 가구 만족도 + · variety: 식단 만족도 + (장독대)
 * - produce: 곳간에 자원이 쌓인다 (하루 양) · granary: 가구 곳간 용량 (곳간 건물)
 * - farmSpeed / farmYield: 그 가구 자작지 일 속도 · 수확량 배율 (research가 있으면 그 연구 뒤 값)
 * - riceSaving: 곳간 쌀을 먹는 양 배율 (같은 쌀로 더 오래)
 * - capacity: 수용 인원 + (나중에 노비·머슴)
 * - neighbor: 반경 안 다른 가구 만족도 + · rest: 쉼 자리 (평상 — 식구가 앉아 쉰다)
 */
export type AddonEffect =
  | { kind: 'satisfaction'; value: number }
  | { kind: 'variety'; value: number }
  | { kind: 'produce'; res: ResourceId; perDay: number }
  | { kind: 'granary'; capacity: number }
  | { kind: 'farmSpeed'; value: number }
  | { kind: 'farmYield'; value: number; research?: string; researchValue?: number }
  | { kind: 'riceSaving'; value: number }
  | { kind: 'capacity'; value: number }
  | { kind: 'neighbor'; value: number; radius: number }
  | { kind: 'rest' };

export type AddonGroup = 'class' | 'effect' | 'deco';

export interface PlotAddonDef {
  id: string;
  name: string;
  group: AddonGroup;
  /** 지을 수 있는 부지 */
  plots: PlotTypeId[];
  /** 신분 조건과의 관계 (패널 표시) */
  classNote?: string;
  effects: AddonEffect[];
  /** 부지 하나에 몇 개까지 (없으면 1) */
  max?: number;
  /** 패널 설명 */
  desc: string;
}

export const ADDON_GROUPS: Record<AddonGroup, string> = { class: '신분 조건', effect: '살림', deco: '장식' };

export const PLOT_ADDONS: PlotAddonDef[] = [
  // ── 신분 조건에 쓰이는 것 ──
  { id: 'gotgan', name: '곳간', group: 'class', plots: ['commoner'], classNote: '상민 조건', desc: '바닥을 띄운 작은 초가 창고. 가구 곳간이 되어 자작지 수확을 쌓는다.',
    effects: [{ kind: 'granary', capacity: 40 }] },
  { id: 'gotgan_giwa', name: '곳간 (기와)', group: 'class', plots: ['gentry'], classNote: '곳간', desc: '판벽·널문의 작은 기와 창고. 양반가 곳간.',
    effects: [{ kind: 'granary', capacity: 80 }] },
  { id: 'heotgan', name: '헛간', group: 'class', plots: ['commoner'], classNote: '상민 조건 (곳간 대신)', desc: '한쪽이 트인 초가 헛간. 농기구와 볏짚을 둔다. 곳간보다 적게 쌓는다.',
    effects: [{ kind: 'granary', capacity: 20 }] },
  { id: 'jangdokdae', name: '장독대', group: 'class', plots: ['commoner', 'gentry'], classNote: '상민 조건', desc: '낮은 돌단 위에 크고 작은 장독. 식단이 나아진다.',
    effects: [{ kind: 'variety', value: 0.04 }] },

  // ── 살림 (실제 효과) ──
  { id: 'teotbat', name: '텃밭', group: 'effect', plots: ['commoner', 'gentry'], desc: '부지 안 작은 채소밭. 채소가 곳간에 쌓여 식단이 다양해진다.',
    effects: [{ kind: 'produce', res: 'veg', perDay: 0.35 }] },
  { id: 'oeyanggan', name: '외양간', group: 'effect', plots: ['commoner', 'gentry'], desc: '소 한두 마리가 있는 작은 초가 우리. 자작지 일이 빨라진다.',
    effects: [{ kind: 'farmSpeed', value: 1.3 }] },
  { id: 'dakjang', name: '닭장', group: 'effect', plots: ['commoner'], desc: '닭 몇 마리. 달걀이 곳간에 쌓인다.',
    effects: [{ kind: 'produce', res: 'egg', perDay: 0.2 }] },
  { id: 'bangat', name: '디딜방아·절구', group: 'effect', plots: ['commoner'], desc: '곡식을 찧는 곳. 같은 쌀로 더 오래 먹는다.',
    effects: [{ kind: 'riceSaving', value: 0.85 }] },
  { id: 'dwitgan', name: '뒷간', group: 'effect', plots: ['commoner', 'gentry'], desc: '작은 측간. 만족도가 오른다 (질병 대비는 나중에).',
    effects: [{ kind: 'satisfaction', value: 0.03 }] },
  { id: 'georeum', name: '거름더미', group: 'effect', plots: ['commoner'], desc: '두엄을 쌓아 띄운다. 자작지 수확이 는다 (거름 만들기를 익히면 더).',
    effects: [{ kind: 'farmYield', value: 1.1, research: 'compost', researchValue: 1.2 }] },
  { id: 'sadang', name: '사당', group: 'effect', plots: ['gentry'], desc: '조상을 모시는 작은 기와집과 낮은 담. 양반 가구 만족도 +.',
    effects: [{ kind: 'satisfaction', value: 0.05 }] },
  { id: 'haengrang', name: '행랑채', group: 'effect', plots: ['gentry'], desc: '대문 옆 길쭉한 초가. 수용 인원 + (나중에 노비·머슴 거처).',
    effects: [{ kind: 'capacity', value: 2 }] },
  { id: 'yeonmot', name: '연못과 정자', group: 'effect', plots: ['gentry'], desc: '네모난 연못과 작은 정자. 양반 만족도 +, 이웃 가구도 조금.',
    effects: [{ kind: 'satisfaction', value: 0.05 }, { kind: 'neighbor', value: 0.02, radius: 40 }] },

  // ── 장식 (효과 없음 또는 아주 작음) ──
  { id: 'pyeongsang', name: '평상', group: 'deco', plots: ['commoner', 'gentry'], max: 2, desc: '마당의 나무 평상. 식구들이 앉아 쉰다.',
    effects: [{ kind: 'rest' }, { kind: 'satisfaction', value: 0.01 }] },
  { id: 'ppaenjul', name: '빨랫줄', group: 'deco', plots: ['commoner', 'gentry'], desc: '흰 빨래가 걸린 줄. 바람에 살짝 흔들린다.', effects: [] },
  { id: 'jangjak', name: '장작더미', group: 'deco', plots: ['commoner', 'gentry'], max: 2, desc: '담 옆에 쌓은 장작.', effects: [] },
  { id: 'gamnamu', name: '감나무', group: 'deco', plots: ['commoner', 'gentry'], max: 3, desc: '마당 감나무. 가을에 감이 열리고 겨울에 잎이 진다.', effects: [{ kind: 'satisfaction', value: 0.005 }] },
  { id: 'salgu', name: '살구나무', group: 'deco', plots: ['commoner', 'gentry'], max: 3, desc: '마당 살구나무. 봄에 꽃, 겨울에 잎이 진다.', effects: [{ kind: 'satisfaction', value: 0.005 }] },
  { id: 'bak', name: '박 넝쿨', group: 'deco', plots: ['commoner'], desc: '담 위 박 넝쿨 (여름~가을에 박).', effects: [] },
  { id: 'meongseok', name: '멍석 말리기', group: 'deco', plots: ['commoner', 'gentry'], desc: '멍석 위에 고추·곡식을 펼쳐 말린다 (가을).', effects: [] },
  { id: 'hwagye', name: '화계', group: 'deco', plots: ['gentry'], desc: '뒤뜰의 계단식 꽃 단.', effects: [{ kind: 'satisfaction', value: 0.01 }] },
  { id: 'sonamu', name: '소나무', group: 'deco', plots: ['gentry'], max: 3, desc: '정원 소나무.', effects: [] },
  { id: 'maehwa', name: '매화', group: 'deco', plots: ['gentry'], max: 3, desc: '정원 매화 (이른 봄에 꽃).', effects: [{ kind: 'satisfaction', value: 0.005 }] },
];

export const addonDef = (id: string) => PLOT_ADDONS.find((a) => a.id === id);
export const isAddon = (id: string) => PLOT_ADDONS.some((a) => a.id === id);

/** 계절별 소품 (봄·여름·가을·겨울): 잎·열매·꽃·박·멍석 위 고추 — 비율 0~1 */
export const SEASON_LOOK: Record<'leaf' | 'fruit' | 'flower' | 'gourd' | 'drying', [number, number, number, number]> = {
  leaf: [0.6, 1, 0.75, 0],
  fruit: [0, 0.15, 1, 0],
  flower: [1, 0, 0, 0],
  gourd: [0.1, 0.6, 1, 0],
  drying: [0, 0.2, 1, 0.1],
};
