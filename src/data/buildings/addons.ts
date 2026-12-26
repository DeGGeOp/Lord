import type { BuildingDef, StageDef, PropDef } from './types';
import type { PlotTypeId } from '../plots';

/**
 * 부지 부속 건물·장식 (효과·조건은 data/plotAddons — id가 같다).
 * - 지붕이 있는 것(곳간·헛간·외양간·뒷간·사당·행랑채): 한옥 공정을 줄여서 (터 → 기단 → 기둥 → 뼈대 → 벽 → 지붕)
 * - 작은 것(장독대·텃밭·닭장·평상·나무 …): 'addon' 구조 — 터 → 몸체 → 마무리, 소품으로 그린다 (render/hanok/yard)
 * 모두 가구 부지 안에만 (allowedPlots), 길 연결은 필요 없다.
 */
const small = (id: string, name: string, description: string, plots: PlotTypeId[], size: [number, number], props: PropDef[], cost: { wood?: number; stone?: number; clay?: number; straw?: number } = {}, work = 10): BuildingDef => ({
  id, name, description, addon: id,
  footprint: [1, 1],
  structure: 'addon',
  yardSize: size,
  stages: [
    { id: 'addon_site', work: Math.max(2, Math.round(work * 0.2)), materials: {} },
    { id: 'addon_body', work: Math.round(work * 0.5), materials: { ...(cost.stone ? { stone: cost.stone } : {}), ...(cost.clay ? { clay: cost.clay } : {}) } },
    { id: 'addon_finish', work: Math.round(work * 0.3), materials: { ...(cost.wood ? { wood: cost.wood } : {}), ...(cost.straw ? { straw: cost.straw } : {}) } },
  ] as StageDef[],
  role: { type: 'annex' },
  visual: { roof: 'matbae', foundation: { height: 0, margin: 0, material: 'earth' }, steps: false, chimney: false },
  maru: { type: 'none' },
  props,
  buildable: true,
  requiresRoad: false,
  allowedPlots: plots,
  tags: ['addon'],
});

/** 한옥 공정을 줄인 단계 (가벼운 집) */
const hanokStages = (k: number, roof: { straw?: number; tile?: number; clay?: number }): StageDef[] => [
  { id: 'site', work: Math.round(4 * k), materials: {} },
  { id: 'foundation', work: Math.round(6 * k), materials: { stone: Math.round(3 * k) } },
  { id: 'pillars', work: Math.round(8 * k), materials: { wood: Math.round(4 * k) } },
  { id: 'frame', work: Math.round(8 * k), materials: { wood: Math.round(3 * k) } },
  { id: 'walls', work: Math.round(8 * k), materials: { wood: Math.round(2 * k), clay: Math.round(2 * k) } },
  { id: 'roof', work: Math.round(8 * k), materials: roof },
];

const RAISE = 0.5;
const roofed: BuildingDef[] = [
  {
    id: 'gotgan', name: '곳간', addon: 'gotgan',
    description: '바닥을 띄운 작은 초가 창고. 자작지 수확을 쌓는 가구 곳간 (상민 조건). 세금 몫은 운반 일꾼이 식량 창고로 가져간다.',
    footprint: [1, 1],
    stages: hanokStages(1, { straw: 4 }),
    role: { type: 'annex' },
    taxBuffer: { resource: 'rice', capacity: 40 },
    maru: { type: 'none' }, doorStep: true,
    visual: {
      roof: 'choga', bay: [2.2, 1.8], pillarHeight: 1.75 + RAISE, pitch: 0.85, overhang: 0.5, thatch: 1.4, curve: 0.8,
      foundation: { height: 0.25, margin: 0.3, material: 'stone' }, raisedFloor: { height: RAISE, guards: false }, steps: false, chimney: false,
      walls: { finish: 'plank', front: ['door'], back: ['vent'], left: ['wall'], right: ['wall'] },
    },
    props: [
      { kind: 'woodStairs', from: 'front', x: 0, z: 0.2, stage: 'walls', order: 70000, params: { w: 0.8, h: RAISE + 0.3 } },
      { kind: 'sackPile', x: -0.45, z: -0.2, onFloor: true, stock: 'rice' },
      { kind: 'sackPile', x: 0.5, z: -0.25, rot: 90, onFloor: true, stock: 'rice', stockFill: 'after' },
    ],
    buildable: true, requiresRoad: false, allowedPlots: ['commoner'], tags: ['addon'],
  },
  {
    id: 'gotgan_giwa', name: '곳간 (기와)', addon: 'gotgan_giwa',
    description: '판벽과 널문의 작은 기와 창고. 양반가 곳간.',
    footprint: [2, 1],
    stages: hanokStages(1.4, { clay: 3, tile: 6 }),
    role: { type: 'annex' },
    taxBuffer: { resource: 'rice', capacity: 60 },
    maru: { type: 'none' }, doorStep: true,
    visual: {
      roof: 'matbae', bay: [2.0, 1.9], pillarHeight: 2.1 + RAISE, pillarRadius: 0.13,
      foundation: { height: 0.35, margin: 0.35, material: 'stone' }, raisedFloor: { height: RAISE, guards: true }, steps: false, chimney: false,
      walls: { finish: 'plank', front: ['vent', 'door'], back: ['vent', 'vent'], left: ['wall'], right: ['wall'] },
    },
    props: [
      { kind: 'woodStairs', from: 'front', x: 1.0, z: 0.2, stage: 'walls', order: 70000, params: { w: 0.9, h: RAISE + 0.42 } },
      { kind: 'sackPile', x: -1.2, z: -0.3, onFloor: true, stock: 'rice' },
      { kind: 'sackPile', x: 0.2, z: -0.4, rot: 90, onFloor: true, stock: 'rice', stockFill: 'after' },
    ],
    buildable: true, requiresRoad: false, allowedPlots: ['gentry'], tags: ['addon'],
  },
  {
    id: 'heotgan', name: '헛간', addon: 'heotgan',
    description: '앞이 트인 작은 초가 헛간. 농기구와 볏짚을 둔다 (곳간 대신 상민 조건).',
    footprint: [2, 1],
    stages: hanokStages(0.8, { straw: 3 }),
    role: { type: 'annex' },
    taxBuffer: { resource: 'rice', capacity: 20 },
    maru: { type: 'none' },
    visual: {
      roof: 'choga', bay: [1.9, 1.8], pillarHeight: 1.8, pitch: 0.85, overhang: 0.5, thatch: 1.3, curve: 0.8,
      foundation: { height: 0.1, margin: 0.25, material: 'earth' }, steps: false, chimney: false,
      walls: { front: ['open', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['wall'] },
    },
    props: [
      { kind: 'strawSheaves', x: -0.95, z: -0.3, onFloor: true, params: { n: 6 } },
      { kind: 'farmTools', x: 0.9, z: -0.55, onFloor: true },
      { kind: 'sackPile', x: 1.15, z: 0.05, rot: 90, onFloor: true, stock: 'rice' },
    ],
    buildable: true, requiresRoad: false, allowedPlots: ['commoner'], tags: ['addon'],
  },
  {
    id: 'oeyanggan', name: '외양간', addon: 'oeyanggan',
    description: '소 한두 마리가 있는 작은 초가 우리. 자작지 일이 빨라진다.',
    footprint: [2, 1],
    stages: hanokStages(1, { straw: 4 }),
    role: { type: 'annex' },
    maru: { type: 'none' },
    visual: {
      roof: 'choga', bay: [2.2, 2.2], pillarHeight: 1.85, pitch: 0.85, overhang: 0.55, thatch: 1.4, curve: 0.8,
      foundation: { height: 0.1, margin: 0.25, material: 'earth' }, steps: false, chimney: false,
      walls: { front: ['open', 'open'], back: ['wall', 'wall'], left: ['wall'], right: ['wall'] },
    },
    props: [
      { kind: 'cow', x: -1.1, z: 0, rot: 180, onFloor: true },
      { kind: 'cow', x: 1.1, z: 0.1, rot: 180, onFloor: true },
    ],
    buildable: true, requiresRoad: false, allowedPlots: ['commoner', 'gentry'], tags: ['addon'],
  },
  {
    id: 'dwitgan', name: '뒷간', addon: 'dwitgan',
    description: '작은 측간. 만족도가 오른다.',
    footprint: [1, 1],
    stages: hanokStages(0.5, { straw: 2 }),
    role: { type: 'annex' },
    maru: { type: 'none' },
    visual: {
      roof: 'choga', bay: [1.4, 1.3], pillarHeight: 1.7, pitch: 0.85, overhang: 0.4, thatch: 1.1, curve: 0.8,
      foundation: { height: 0.12, margin: 0.2, material: 'earth' }, steps: false, chimney: false,
      walls: { front: ['door'], back: ['wall'], left: ['wall'], right: ['wall'] },
    },
    buildable: true, requiresRoad: false, allowedPlots: ['commoner', 'gentry'], tags: ['addon'],
  },
  {
    id: 'sadang', name: '사당', addon: 'sadang',
    description: '조상을 모시는 작은 기와집. 낮은 돌담과 작은 문. 양반 가구 만족도 +.',
    footprint: [1, 1],
    stages: hanokStages(1.6, { clay: 3, tile: 6 }),
    role: { type: 'annex' },
    maru: { type: 'none' },
    visual: {
      roof: 'matbae', bay: [2.6, 2.2], pillarHeight: 2.3, pillarRadius: 0.13,
      foundation: { height: 0.55, margin: 0.4, material: 'stone' }, steps: true, chimney: false,
      walls: { front: ['tallDoor'], back: ['wall'], left: ['wall'], right: ['wall'] },
    },
    props: [
      { kind: 'lowWall', x: -2.4, z: 2.3, params: { len: 2.6 } },
      { kind: 'lowWall', x: 2.4, z: 2.3, params: { len: 2.6 } },
      { kind: 'lowWall', x: -3.6, z: 0, rot: 90, params: { len: 4.6 } },
      { kind: 'lowWall', x: 3.6, z: 0, rot: 90, params: { len: 4.6 } },
      { kind: 'lowWall', x: 0, z: -2.3, params: { len: 7.2 } },
    ],
    buildable: true, requiresRoad: false, allowedPlots: ['gentry'], tags: ['addon'],
  },
  {
    id: 'haengrang', name: '행랑채', addon: 'haengrang',
    description: '대문 옆 길쭉한 초가. 수용 인원 + (나중에 노비·머슴 거처).',
    footprint: [4, 1],
    stages: hanokStages(2, { straw: 8 }),
    role: { type: 'annex' },
    maru: { type: 'none' },
    visual: {
      roof: 'choga', bay: [2.2, 2.1], pillarHeight: 2.0, pitch: 0.85, overhang: 0.55, thatch: 1.5, curve: 0.8,
      foundation: { height: 0.25, margin: 0.3, material: 'stone' }, steps: false, chimney: true,
      walls: { front: ['door', 'window', 'door', 'wall'], back: ['wall', 'window', 'wall', 'wall'], left: ['wall'], right: ['wall'] },
    },
    buildable: true, requiresRoad: false, allowedPlots: ['gentry'], tags: ['addon'],
  },
];

const C: PlotTypeId[] = ['commoner'], CG: PlotTypeId[] = ['commoner', 'gentry'], G: PlotTypeId[] = ['gentry'];
const smalls: BuildingDef[] = [
  small('jangdokdae', '장독대', '낮은 돌단 위에 크고 작은 장독 (상민 조건). 식단이 나아진다.', CG, [2.6, 1.8],
    [{ kind: 'jangdok', x: 0, z: 0, stage: 'addon_body', params: { w: 2.2, d: 1.4, n: 7 } }], { stone: 4, clay: 2 }, 12),
  small('teotbat', '텃밭', '부지 안 작은 채소밭. 채소가 곳간에 쌓인다.', CG, [3.4, 2.4],
    [{ kind: 'vegBed', x: 0, z: 0, stage: 'addon_body', params: { w: 3, d: 2 } }], { wood: 1 }, 8),
  small('dakjang', '닭장', '닭 몇 마리가 사는 작은 닭장. 달걀이 곳간에 쌓인다.', C, [2, 1.8],
    [{ kind: 'coop', x: 0, z: -0.15, stage: 'addon_body' }], { wood: 2, straw: 1 }, 10),
  small('bangat', '디딜방아·절구', '곡식을 찧는 디딜방아와 절구. 같은 쌀로 더 오래 먹는다.', C, [3, 1.6],
    [{ kind: 'bangat', x: 0, z: 0, stage: 'addon_body' }], { wood: 3, stone: 1 }, 10),
  small('georeum', '거름더미', '두엄을 쌓아 띄운다. 자작지 수확이 는다.', C, [2, 1.8],
    [{ kind: 'manurePile', x: 0, z: 0, stage: 'addon_body' }], { straw: 1 }, 6),
  small('yeonmot', '연못과 정자', '네모난 연못과 작은 정자. 양반 만족도 +, 이웃도 조금.', G, [9, 5.5],
    [{ kind: 'pond', x: -1.8, z: 0, stage: 'addon_body', params: { w: 5, d: 4.4 } }, { kind: 'pavilion', x: 2.6, z: 0, stage: 'addon_finish' }], { stone: 8, wood: 6, clay: 2 }, 40),
  small('pyeongsang', '평상', '마당의 나무 평상. 식구들이 걸터앉아 쉰다.', CG, [2.6, 3.4],
    [{ kind: 'pyeongsang', x: 0, z: 0, stage: 'addon_body', params: { w: 2, d: 1.5 } }], { wood: 2 }, 6),
  small('ppaenjul', '빨랫줄', '흰 빨래가 걸린 줄.', CG, [3.6, 0.8],
    [{ kind: 'laundry', x: 0, z: 0, stage: 'addon_finish', params: { len: 3.2 } }], { wood: 1 }, 3),
  small('jangjak', '장작더미', '담 옆에 쌓은 장작.', CG, [2.4, 0.9],
    [{ kind: 'woodpile', x: 0, z: 0, stage: 'addon_body', params: { len: 2, h: 1, depth: 0.55 } }], { wood: 2 }, 4),
  small('gamnamu', '감나무', '마당 감나무. 가을에 감이 열리고 겨울에 잎이 진다.', CG, [1.4, 1.4],
    [{ kind: 'fruitTree', x: 0, z: 0, stage: 'addon_body', params: { kind: 0 } }], {}, 4),
  small('salgu', '살구나무', '마당 살구나무. 봄에 꽃이 핀다.', CG, [1.4, 1.4],
    [{ kind: 'fruitTree', x: 0, z: 0, stage: 'addon_body', params: { kind: 1, h: 3.2 } }], {}, 4),
  small('bak', '박 넝쿨', '담 위 박 넝쿨 (여름~가을에 박).', C, [2.4, 0.8],
    [{ kind: 'lowWall', x: 0, z: 0, stage: 'addon_body', params: { len: 2.2, h: 1.1 } }, { kind: 'gourdVine', x: 0, z: 0, stage: 'addon_finish', params: { len: 2, y: 1.3 } }], { stone: 2 }, 5),
  small('meongseok', '멍석 말리기', '멍석 위에 고추·곡식을 펼쳐 말린다 (가을).', CG, [2.4, 1.8],
    [{ kind: 'dryingMat', x: 0, z: 0, stage: 'addon_finish' }], { straw: 1 }, 3),
  small('hwagye', '화계', '뒤뜰의 계단식 꽃 단.', G, [4.4, 2.6],
    [{ kind: 'hwagye', x: 0, z: 0, stage: 'addon_body', params: { w: 4 } }], { stone: 6 }, 16),
  small('sonamu', '소나무', '정원 소나무.', G, [1.6, 1.6],
    [{ kind: 'pineTree', x: 0, z: 0, stage: 'addon_body' }], {}, 4),
  small('maehwa', '매화', '정원 매화 (이른 봄에 꽃).', G, [1.4, 1.4],
    [{ kind: 'fruitTree', x: 0, z: 0, stage: 'addon_body', params: { kind: 2 } }], {}, 4),
];

const ALL: BuildingDef[] = [...roofed, ...smalls];
export default ALL;
