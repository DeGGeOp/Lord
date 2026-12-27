import { categoryOf, type ResourceCategory, type ResourceId } from '../resources';
import type { BuildStageId, StageId } from '../stages';
import type { PlotTypeId } from '../plots';
import type { LaborKind } from '../labor';

export interface StageDef {
  id: BuildStageId;
  /** 필요한 노동량 (인부 1명이 1초에 1) */
  work: number;
  /** 이 단계에 필요한 자재 */
  materials: Partial<Record<ResourceId, number>>;
}

export type BuildingRole =
  | { type: 'hq'; capacity?: number }
  | { type: 'housing'; capacity: number }
  | {
    type: 'production'; output: ResourceId; rate: number; workers: number;
    /**
     * 임시 저장: 이 건물이 만든 자원만 소량 쌓아 둔다 (창고와 다름, HUD 총량에 안 셈).
     * 운반 일꾼이 창고로 날라 간다. 가득 차면 생산이 멈춘다.
     */
    buffer?: BufferSpec;
  }
  | StorageRole
  | GatherRole
  /** 우물: 사용 반경 안 가구가 물을 길어 간다 (data/water — 반경은 수정자 'well.radius') */
  | { type: 'well'; radius: number }
  | { type: 'military'; trains: string }
  /** 교육 건물 (서당): 훈장과 학생 — systems/SchoolSystem */
  | { type: 'school' }
  /** 부속 건물 (연무장 지휘청·무기고·대기소) — 쓰임은 거느린 건물(annexOf)이 정한다 */
  | { type: 'annex' }
  /** 나루: 사공이 배로 건네준다 (systems/FerrySystem, data/ferries) */
  | { type: 'ferry'; boat: import('../ferries').BoatId; maxWorkers: number }
  /** 도적 산채 (systems/BanditSystem) — 일꾼·운반 없음 */
  | { type: 'den' };

/**
 * 채집 거점: 배정된 일꾼이 채집 구역(workArea) 안의 자원 노드로 걸어가 캐서 돌아와 buffer에 쌓는다.
 * 채석장(바위)·벌목장(나무)·흙채취장(흙) 공통.
 */
export interface GatherRole {
  type: 'gather';
  /** 캐는 노드 종류 */
  node: 'rock' | 'tree' | 'soil' | 'game' | 'fish' | 'ore';
  output: ResourceId;
  /** 배정할 수 있는 최대 인원 */
  maxWorkers: number;
  /** 한 번 캐는 데 걸리는 시간 (초) — 수정자 yield.<output>로 나눈다 */
  workTime: number;
  /** 한 번에 지고 오는 양 — 수정자 carry.<output>를 거친다 */
  carry: number;
  /** 한 노드에서 동시에 일할 수 있는 인원 (벌목: 나무 한 그루에 한 명) */
  nodeLimit: number;
  /** 채집 구역 (벌목장) — 채석장은 구역 대신 채석 구덩이 */
  workArea?: { defaultRadius: number };
  buffer: BufferSpec;
}

export interface BufferSpec {
  resource: ResourceId;
  capacity: number;
  /** 부산물: 같이 생겨 이 건물에 쌓아 두기만 하는 자원 (운반하지 않음 — 사냥막 가죽) */
  byproduct?: { resource: ResourceId; capacity: number };
  /** 변형마다 다른 저장 자원·용량 (광산: 광맥 종류 → 광석) */
  byVariant?: Record<string, { resource: ResourceId; capacity: number }>;
}

/**
 * 창호/벽 종류
 * - wall 벽, door 외여닫이 문, window 창, tallDoor 키 큰 분합문
 * - open 트인 칸 (벽 없음), lifted 들어열개 분합문을 들쇠에 걸어 올린 칸
 * - low 낮은 흙벽 (허리 높이 — visual.lowWall, 위는 트임. 자재 창고 뒷벽)
 * - vent 벽 위쪽에 세로 나무살 살창 (바람이 통하게 — 식량 창고)
 */
export type BayKind = 'wall' | 'door' | 'window' | 'tallDoor' | 'open' | 'lifted' | 'low' | 'vent';

export type RoofStyle = 'choga' | 'matbae' | 'paljak';

/** 재질 키. 색은 render/hanok/materials.ts 기본값을 쓰고, palette로 덮어쓸 수 있다. */
export type MatKey =
  | 'earth' | 'stake' | 'rope' | 'stone' | 'fieldstone' | 'fill'
  | 'wood' | 'woodDark' | 'beam' | 'bamboo' | 'lath' | 'clay' | 'plaster'
  | 'paper' | 'lattice' | 'deck' | 'soil' | 'thatch' | 'tile' | 'tileDark'
  | 'ridgePlaster' | 'flag' | 'pole'
  | 'floor' | 'floorFrame' | 'iron' | 'rawWood' | 'split' | 'rock' | 'signboard'
  | 'jangpan' | 'ondol' | 'hearth'
  | 'wellDark' | 'wet'
  | 'hwangto' | 'mud' | 'mat'
  | 'meat' | 'hide' | 'fish' | 'net'
  | 'rockCut' | 'mineDark' | 'lamp' | 'oreBig' | 'oreSmall'
  | 'leaf' | 'lacquer' | 'drumSkin' | 'target' | 'yard'
  // 부지 부속 건물·장식
  | 'jar' | 'cloth' | 'fruit' | 'blossom' | 'veg' | 'manure' | 'pond' | 'chicken' | 'cow' | 'pepper' | 'pine' | 'gourd';

/**
 * 마루.
 * - toet  툇마루: 정면(또는 sides에 적은 면) 처마 밑을 따라 길게 놓이는 좁은 마루
 * - daecheong 대청마루: bays에 적은 칸 전체를 마루로 깐다 (toet: true면 정면 툇마루도 함께)
 * - jjok  쪽마루: 한두 칸에만 붙는 작은 마루
 * - none  마루 없음 (논·밭, 기와가마, 훈련장 등)
 */
export interface MaruSpec {
  type: 'toet' | 'daecheong' | 'jjok' | 'none';
  /** toet/jjok: 마루를 붙일 면의 칸 번호, daecheong: 대청이 될 정면 칸 번호 (0부터) */
  bays?: number[];
  /** 마루를 붙일 면 (front, back, left, right, wingInner …) 기본 front / ㄱ자는 front+wingInner */
  sides?: string[];
  /** 기단 윗면에서 마루 윗면까지 높이 (m) 기본 0.45 */
  height?: number;
  /** 툇마루·쪽마루 폭 (m) */
  depth?: number;
  /** daecheong일 때 정면 툇마루도 둘지 */
  toet?: boolean;
  /** 마루에 드는 목재 (동바리 → pillars 단계, 귀틀·마루널 → walls 단계) */
  wood?: { pillars: number; walls: number };
}

/** 평면. rect: 일자 / L: ㄱ자 (몸채 + 날개채) */
export type PlanSpec =
  | { shape: 'rect'; front: number; side: number; /** 앞뒤로 트인 칸 번호 (0부터) */ openBay?: number }
  | { shape: 'L'; main: [number, number]; wing: [number, number]; wingSide: 'left' | 'right' }
  /** ㄷ자: 몸채 양 끝에서 날개채 둘이 앞으로 (안마당을 감싼다). 칸 번호: 몸채 → 왼쪽 날개 → 오른쪽 날개 */
  | { shape: 'U'; main: [number, number]; wing: [number, number] };

/** 한 건물의 평면 변형. 배치할 때 weight 비율로 무작위 선택된다. */
export interface VariantDef {
  id: string;
  name: string;
  weight: number;
  plan: PlanSpec;
  /** 예전 id (세이브 호환) */
  aliases?: string[];
  maru?: MaruSpec;
  /**
   * 면 이름별 창호 (front, back, left, right / ㄱ자: wingInner, wingFront, outer, end).
   * 칸 순서는 외곽선을 도는 방향이다 — ㄱ자 outer는 날개채 끝(앞)에서 몸채 뒤쪽으로 센다.
   */
  walls?: Partial<Record<string, BayKind[]>>;
  /** 이 변형만의 칸 너비 [정면, 측면] (ㄱ자: 측면 = 날개채 너비) */
  bay?: [number, number];
  /** 이 변형만의 칸별 너비. ㄱ자: front = 몸채 칸(모서리 칸 제외), wing = 날개채 칸 (모서리에서 바깥으로) */
  bayWidths?: { front?: number[]; side?: number[]; wing?: number[] };
  /** 이 변형만의 소품 (있으면 건물 props 대신 쓴다) */
  props?: PropDef[];
  /** 거주 건물: 이 변형의 수용 인원 (없으면 role.capacity) */
  capacity?: number;
  /**
   * 누마루: 이 칸(칸 번호)의 바닥을 기단보다 height(m) 높이 띄우고 둘레에 계자 난간을 두른다.
   * 아래는 기둥만 (벽·바닥 충돌 없음 — 사람이 밑으로 지나갈 수 있다). 바깥 면은 트이고 방 쪽은 칸막이 데이터대로
   */
  numaru?: { bays: number[]; height: number };
  /** 대문 겸 사랑채: 이 칸(칸 번호)이 앞뒤로 트인 대문간 — 부지 문을 대신한다 (길에 닿은 부지 가장자리에만) */
  gateBay?: number;
  /** 자재·일 배율 (큰 평면은 더 든다 — 기본 1) */
  costScale?: number;
  /** 이 변형만의 기단 앞 돌계단 (없으면 visual.steps) */
  steps?: boolean;
  /** 이 변형만의 지붕 모양 (없으면 visual.roof) */
  roof?: RoofStyle;
  /** 이 변형만의 날개채 지붕 바깥 끝 모양 (없으면 visual.wingRoof.end) — 맞배 몸채에 팔작 날개채 등 */
  wingRoof?: { end?: RoofStyle };
  /** 이 변형만의 맞배 박공 막음 (없으면 visual.gable) */
  gable?: GableClose;
  /** 이 변형만의 처마 꾸밈 (없으면 visual.eaves) */
  eaves?: EaveStyle;
  /** 시드에 따라 기와 빛·기단 돌·나무 색을 조금씩 바꾼다 (기와집) */
  seedTint?: boolean;
  /** 칸 용도 (정면 칸 왼쪽부터, ㄱ자는 몸채 칸 뒤에 날개채 칸 — 없으면 data/rooms 기본 용도표) */
  bayUses?: import('../rooms').RoomUse[];
  /**
   * 방: 칸 묶음 (칸 번호는 bayUses와 같다 — 정면 칸 왼쪽부터, ㄱ자는 몸채 칸 뒤에 날개채 칸, ㄴ자는 자동으로 뒤집힌다).
   * 있으면 bayUses 대신 쓴다. 한 방 안의 칸 사이에는 벽이 없다.
   */
  rooms?: import('../rooms').RoomPlan[];
  /** 칸막이 벽: 이 목록에 적은 방 사이에만 벽이 선다 (between = rooms 번호). 없으면 용도가 다른 이웃 방 사이만 (data/rooms PARTITION) */
  partitions?: import('../rooms').PartitionPlan[];
}

/** 소품. 위치는 from으로 정한 기단 가장자리 기준 (z+ = 정면, x+ = 오른쪽) */
export interface PropDef {
  kind: PropKind;
  x: number;
  z: number;
  /** 회전 (도) */
  rot?: number;
  from?: 'center' | 'front' | 'back' | 'left' | 'right';
  /** 종류별 매개변수 (개수, 길이, 크기 …) */
  params?: Record<string, number>;
  /** 등장 단계 (기본: complete) */
  stage?: StageId;
  /** 같은 단계 안의 순서 */
  order?: number;
  /** 이 자원 재고에 따라 양이 늘고 준다 (건물 역할에 buffer가 있으면 그 건물의 저장량을 따른다) */
  stock?: import('../resources').StockKey;
  /** 건물 안 소품: 기단 윗면(흙바닥)에 놓는다 */
  onFloor?: boolean;
  /** 대청 소품: 마루 윗면에 놓는다 (서당 서안) */
  onMaru?: boolean;
  /**
   * 재고 채우는 순서: 'after'면 앞에 적은 같은 자원 소품이 다 찬 뒤에 찬다 (자재 창고 칸 → 앞마당 넘친 더미).
   * 없으면 같은 자원 소품끼리 함께 늘고 준다.
   */
  stockFill?: 'after';
}

export type PropKind =
  | 'logCrib' | 'woodpile' | 'choppingBlock' | 'chest' | 'logPile'
  | 'rockPile' | 'workbench' | 'splitStone' | 'jige'
  | 'canopy' | 'flagPole' | 'paving'
  | 'derrick' | 'stoneStack' | 'sleepers' | 'toolStone' | 'stretcher'
  // 창고 마당 더미 (재고에 따라 늘고 준다)
  | 'strawStack' | 'clayMound' | 'tileStack' | 'sackPile'
  // 자재 창고 칸: 세워 쌓은 볏단
  | 'strawSheaves'
  // 자재 창고 포장 구역: 포대·궤짝·묶음 더미 (params.pack)
  | 'packStack'
  // 식량 창고: 문 앞 짧은 나무 계단 + 디딤돌
  | 'woodStairs'
  // 흙채취장
  | 'sieve' | 'mixPit' | 'shovels' | 'baskets'
  // 사냥막
  | 'meatRack' | 'hideFrame' | 'bowRack'
  | 'fishRack' | 'netHang' | 'rodLean' | 'fishTrap' | 'basket'
  // 서당: 서안(앉은뱅이 책상)·방석·벽에 건 회초리·책장·마당 나무
  | 'seoan' | 'hoechori' | 'bookshelf' | 'yardTree'
  // 연무장: 짚 허수아비·창 걸이·북 받침대·활쏘기 과녁
  | 'scarecrow' | 'spearRack' | 'drum' | 'archeryTarget'
  // 부지 부속 건물·장식 (data/plotAddons)
  | 'jangdok' | 'vegBed' | 'coop' | 'bangat' | 'manurePile' | 'pyeongsang' | 'laundry' | 'fruitTree'
  | 'pineTree' | 'gourdVine' | 'dryingMat' | 'hwagye' | 'pond' | 'pavilion' | 'cow' | 'lowWall' | 'farmTools';

/**
 * 한옥 외형 파라미터. 생략한 값은 지붕 형식에 맞는 기본값으로 채워진다.
 */
export interface HanokSpec {
  roof: RoofStyle;
  /** 칸 너비 [정면, 측면] (m) */
  bay?: [number, number];
  /** 칸별 너비 (m). 정면은 왼쪽부터, 측면은 뒤에서 앞으로. 생략하면 bay 값 */
  bayWidths?: { front?: number[]; side?: number[]; wing?: number[] };
  /** 기와집 창호 선택 (openingStyle 'gentry'): 방문 살 무늬 · 대청 분합문 상태 (기본 닫힘) */
  gentryOpenings?: { roomDoor?: 'ttisal' | 'ajasal'; bunhap?: 'closed' | 'lifted' };
  /**
   * ㄱ자·ㄷ자 날개채 지붕. 날개채는 몸채보다 폭(깊이)이 좁고 같은 물매라 용마루가 저절로 낮아진다
   * (날개채 용마루 = 처마 높이 + 날개채 폭/2 × 물매 — 몸채 높이를 물려받지 않는다).
   * - depth: 날개채 폭 / 몸채 깊이 (기본 0.82)
   * - minDrop: 날개채 용마루가 몸채보다 적어도 이만큼(m) 낮게 — 폭 비율로 모자라면 날개채 폭을 더 줄인다 (기본 0.6)
   * - end: 날개채 바깥 끝 모양 (기본 = 몸채 지붕: 팔작이면 작은 합각, 'matbae'면 박공)
   */
  wingRoof?: { depth?: number; minDrop?: number; end?: RoofStyle };
  /**
   * 맞배 박공(지붕 끝 삼각형)을 막는 방법 (기와지붕). 기본 'pungpan':
   * - pungpan 풍판: 박공 아래에 세로 널을 이어 댄 판 — 지붕 끝선에서 조금 안쪽에 달고 아래 끝은 가지런히
   * - wall 박공벽: 기둥선 위 흰 회벽에 나무 틀
   */
  gable?: GableClose;
  /** 기와 처마 꾸밈 (없으면 홑처마·막새) — EaveStyle */
  eaves?: EaveStyle;
  pillarHeight?: number;
  pillarRadius?: number;
  foundation?: { height: number; margin: number; material: 'stone' | 'earth' };
  /** 지붕 물매 (높이/수평거리) */
  pitch?: number;
  /** 처마 내밀기 (m). 마루가 처마 안에 들도록 자동으로 늘어날 수 있다 */
  overhang?: number;
  /** 추녀 끝 들림 (m) */
  lift?: number;
  /** 볏짚 두께 배율 (초가) */
  thatch?: number;
  /** 마루 바깥으로 처마를 더 내미는 거리 (m) */
  eaveCover?: number;
  /** 지붕 곡선: 초가는 볼록함, 기와는 오목함의 세기 */
  curve?: number;
  walls?: {
    /** clay 흙벽 · plaster 회벽 · plank 세로 널빤지 판벽 (판벽이면 문도 두꺼운 널문 + 자물쇠) */
    finish?: 'clay' | 'plaster' | 'plank';
    front?: BayKind[];
    back?: BayKind[];
    left?: BayKind[];
    right?: BayKind[];
  };
  /** 벽 아래쪽 막돌 쌓기 (이 높이까지 돌벽, 그 위는 흙벽). 벽 단계에서 흙벽보다 먼저 한 켜씩 쌓인다 */
  wallBase?: { height: number; course?: number };
  /** 땅에서 띄운 마루 바닥 (식량 창고): 기단 위 height(m)에 바닥, 아래는 짧은 동바리 + 쥐막이 돌판. 벽은 바닥 위부터 */
  raisedFloor?: { height: number; guards?: boolean };
  /** 창호 살 간격 (m) 기본 0.11 — 기와집은 촘촘하게 */
  lattice?: number;
  /** 낮은 흙벽(BayKind 'low') 높이 (m, 하방 위) 기본 1.1 */
  lowWall?: number;
  /** 칸막이: 정면 칸 경계마다 앞뒤로 낮은 나무 칸막이 (자재 창고 칸 나누기) — 벽 단계 */
  stalls?: { height: number; /** 정면 쪽에서 비우는 거리 (m) */ front?: number; /** 칸막이를 둘 안쪽 기둥선 번호 (0 = 첫 칸|둘째 칸). 없으면 모든 칸 경계 */ at?: number[] };
  /** 정면에서 개방할 칸. style: open(벽 없음) | liftedDoors(들어열개를 들어 올림) */
  openBays?: { front: number[]; style?: 'open' | 'liftedDoors'; signboard?: boolean };
  chimney?: boolean;
  /** 기단 정면 계단 (기와집 기본) */
  steps?: boolean;
  palette?: Partial<Record<MatKey, number>>;
}

/** 창고 역할 */
export interface StorageRole {
  type: 'storage'; capacity: number;
    /** 받는 자원 분류 (data/resources category). 없으면 모두 받는다 (관아 임시 창고) */
    accepts?: ResourceCategory[];
    /** 칸마다 둘 자원 (정면 칸 왼쪽부터) — 운반 일꾼이 그 칸 앞에 내려놓고 꺼낸다 (Stockpile.storePoint). 없으면 출입구 앞 */
    bays?: (ResourceId | import('../resources').Packaging)[];
    /** 자원별 상한 (없으면 전체 용량까지) */
    caps?: Partial<Record<ResourceId, number>>;
    /** 이 창고에 딸린 운반 일꾼 수 (임시 저장 건물에서 창고로 나른다) */
    haulers?: number;
    /** 운반 일꾼이 한 번에 나르는 양 */
    haulCarry?: number;
    /** 보유 탈것 (data/vehicles id → 대수) */
    vehicles?: Record<string, number>;
}

export interface BuildingDef {
  id: string;
  name: string;
  description: string;
  /** 칸 수 [정면, 측면] — plan/variants가 없을 때 쓰는 직사각형 평면 */
  footprint: [number, number];
  stages: StageDef[];
  role: BuildingRole;
  visual: HanokSpec;
  /** 평면 변형 (없으면 footprint 직사각형 하나) */
  variants?: VariantDef[];
  /** 마루 (생략 시 초가=툇마루, 기와=대청+툇마루) */
  maru?: MaruSpec;
  /** 소품 */
  props?: PropDef[];
  /**
   * 크기 배율. 칸 폭·기둥 높이·기단·처마·마루·소품 위치에 곱한다 (부재 굵기는 그대로).
   * 메쉬를 늘리지 않으므로 서까래 간격·점유 격자가 어긋나지 않는다.
   */
  sizeScale?: number;
  /** 출입구 방향 — 이 앞은 소품·다른 건물이 막지 않는다 */
  entrance?: 'front' | 'back' | 'left' | 'right';
  /** 개발자 메뉴·건설 메뉴에 노출 여부 */
  buildable?: boolean;
  /** 길과 연결되어야 제대로 돌아가는가 (기본 true, 논·밭 등만 false) */
  requiresRoad?: boolean;
  /** 길과 이어지지 않으면 아예 못 짓는다 (서당·연무장) */
  roadMandatory?: boolean;
  /** 창고가 없을 때 임시 창고 노릇 (관아 — data/startConditions gwanaStore). 진짜 창고가 완공되면 더 받지 않는다 */
  tempStore?: StorageRole;
  /** 지을 수 있는 부지 종류 (없으면 부지 밖에만 — 관아 같은 특수 건물) */
  allowedPlots?: PlotTypeId[];
  /** 완공 뒤 이 건물 일의 노동 종류 (data/labor — 자격 있는 사람만 배정된다) */
  labor?: LaborKind;
  /** 모양 생성기: hanok(기본, 한옥 평면) / well(둥근 돌 우물 — entities/WellGeom, render/hanok/well) / yard(넓은 마당 — entities/YardGeom, 부속 건물을 거느린다) */
  structure?: 'hanok' | 'well' | 'mine' | 'yard' | 'addon';
  /** 건설 메뉴 분류 태그 (data/buildingTags) — 예: education 교육, military 군사 */
  tags?: string[];
  /** 교육 건물: 학생 수강 자격·정원·수강 반경 (systems/SchoolSystem — 자격은 수정자 school.attend.<신분>.<나이대>.<성별>) */
  attendance?: AttendanceSpec;
  /** 교육 건물: 훈장 자격 (자리 1) */
  teacher?: { eligible: ClassRule[] };
  /** 부지 없이 놓을 때 자동으로 만드는 부지 종류 (기본 work) */
  autoPlot?: PlotTypeId;
  /** 자동 부지에 세울 담장 (기본 없음) — afterAnnexes면 부속 건물이 다 지어진 뒤 */
  plotWall?: { type: import('../plots').WallId; afterAnnexes?: boolean };
  /** 자동 부지를 건물 둘레보다 넓게: 앞마당 깊이·옆 여유 (m) */
  plotYard?: { front?: number; side?: number; back?: number };
  /** 이 건물 가까이에만 지을 수 있다 (관아 산하 시설): 거리·관아 하나당 개수 */
  nearBuilding?: { defId: string; maxDist: number; perParent: number; label: string };
  /** 부속 건물 (한 부지 안의 여러 동): 차례로 한옥 9단계를 거쳐 지어진다 (systems/AnnexSystem) */
  annexes?: AnnexSpec[];
  /** 이 건물은 다른 건물의 부속 건물 (건설 메뉴에 없음) */
  annexOf?: string;
  /** 군사 훈련 시설 (systems/MilitarySystem — data/military) */
  training?: { unit: string; maxTrainees: number };
  /** 마당 구조(yard)의 크기 [가로, 세로] (m) */
  yardSize?: [number, number];
  /** 세금 자리 (가구 곳간): 낼 세금이 여기 쌓이고 운반 일꾼이 식량 창고로 가져간다 (임시 저장과 같은 흐름) */
  taxBuffer?: BufferSpec;
  /** 부지 부속 건물 (data/plotAddons id) — 그 부지 가구에 효과 */
  addon?: string;
  /** 부지 밖 마을 공용 공간에도 지을 수 있다 (자동 생산 부지를 만들지 않는다) */
  publicSpace?: boolean;
  /** 배치할 때 물이 나오는 자리여야 한다 (world/waterSource.hasWater — 지금은 늘 참, 나중에 수맥) */
  needsWater?: boolean;
  /** 강가 건물: 출입구 앞으로 부두가 물까지 뻗어야 한다 (entities/DockGeom — 낚시터) */
  riverside?: boolean;
  /** 창호 양식: commoner = 초가집처럼 단순 (기본), gentry = 기와집 고급 창호 (분합문·머름·살문·쌍창·교창·바라지문) */
  openingStyle?: 'commoner' | 'gentry';
  /**
   * 문 앞 마루 대신 계단 단 (식량 창고 — 바닥이 높아 마루를 두지 않는다).
   * 문 앞 마루 검증(validateDoorMaru)에서 빠진다
   */
  doorStep?: boolean;
  /** 이 건물이 돌아가는 데 드는 자원 (나중: 기와가마 물 등 — 지금은 구조만, 가구 물만 구현) */
  inputs?: { water?: number };
}

/** 신분·나이대·성별 조건 (빈 칸은 아무나) — data/classes */
export interface ClassRule { class?: string | string[]; age?: 'child' | 'adult'; sex?: 'm' | 'f' }

/** 교육 건물 수강 */
export interface AttendanceSpec {
  eligible: ClassRule[];
  maxStudents: number;
  /** 이 거리(m) 안에 사는 자격 있는 아이가 자동으로 다닌다 */
  radius: number;
}

/** 부속 건물 한 동: 건물 정의 id와 마당 로컬 자리 (x, z m · rot 도 — 0이면 정면이 +Z) */
export interface AnnexSpec { defId: string; x: number; z: number; rot: number; variantId?: string }

/** 맞배 박공 막음 */
export type GableClose = 'pungpan' | 'wall';

export type ResolvedSpec = Required<Omit<HanokSpec, 'palette' | 'walls' | 'bayWidths' | 'openBays' | 'wallBase' | 'stalls' | 'raisedFloor' | 'gentryOpenings' | 'wingRoof' | 'gable' | 'eaves'>> & {
  /** 건물 크기 배율 (def.sizeScale) — 벽·창호 치수에도 똑같이 곱한다 */
  scale: number;
  /** 기와집 창호를 쓰는가 (판벽 건물은 아님) */
  gentry: boolean;
  raisedFloor: HanokSpec['raisedFloor'];
  wallBase: HanokSpec['wallBase'];
  stalls: HanokSpec['stalls'];
  walls: NonNullable<HanokSpec['walls']>;
  palette: NonNullable<HanokSpec['palette']>;
  bayWidths: NonNullable<HanokSpec['bayWidths']>;
  openBays: HanokSpec['openBays'];
};

/**
 * 초가 기본 비율. 정면에서 지붕 높이 : 몸채(기단 위~처마 아래) 높이 ≈ 1 : 1 을 목표로 맞춘 값.
 * 여기 숫자를 바꾸면 모든 초가 건물(정의에서 따로 적지 않은 값)이 함께 바뀐다.
 */
export const CHOGA_STYLE = {
  /** 칸 너비 [정면, 측면] (m) */
  bay: [2.4, 2.3] as [number, number],
  /** 기둥 높이 (주춧돌 위 ~ 보 아래) */
  pillarHeight: 2.8,
  /** 지붕 물매 — 클수록 용마루가 높다 */
  pitch: 0.6,
  /** 기본 처마 내밀기 */
  overhang: 1.0,
  /** 마루가 있으면 마루 바깥으로 처마를 이만큼 더 내민다 */
  eaveCover: 0.5,
  /** 볏짚 두께 배율 */
  thatch: 1.3,
  /** 둥근 정도 */
  curve: 0.62,
};

/** 기와 기본 비율 */
export const TILE_STYLE = {
  bay: [2.7, 2.4] as [number, number],
  pillarHeight: 2.9,
  pitch: 0.62,
  overhang: 1.15,
  eaveCover: 0.32,
  /** 보토 두께가 마루 쪽으로 더해지는 양 (단면 오목함은 TILE_ROOF_SHAPE.eaveRatio가 맡는다) */
  curve: 0.12,
};

/**
 * 기와지붕 모양 (조사 docs/reference/giwa_roof.md 규칙 R1~R11에 맞춘 값)
 * - eaveRatio: 단면 오목함 — 처마 쪽 물매 / 평균 물매 (마루 쪽은 2 - 이 값). 0.65 × 0.62 ≈ 0.40 / 0.84 (R1)
 * - liftReach: 귀 들림(앙곡)이 처마 반길이의 이 비율 안쪽에서 오르기 시작 (R2)
 * - matbaeLift: 맞배 지붕의 들림 배율 (맞배는 귀가 거의 들리지 않는다)
 * - ridgeRise: 용마루 양 끝이 가운데보다 오르는 양 (m, 용마루곡) — 갈고리처럼 끝만 꺾지 않고 마루 전체를 따라
 * - fanReach: 선자연(부챗살 서까래) — 귀에서 처마를 따라 내민 길이 × 이 배율 안의 서까래가 추녀 뒤 한 점으로 모인다 (R11)
 * - pyeonggodae: 서까래 끝을 잇는 평고대 단면 (m)
 * - buyeonLen·buyeonLap·buyeonSize: 겹처마 부연 (EaveStyle.buyeon)
 */
export const TILE_ROOF_SHAPE = {
  eaveRatio: 0.65,
  liftReach: 0.4,
  matbaeLift: 0.35,
  ridgeRise: 0.1,
  fanReach: 1.25,
  pyeonggodae: 0.09,
  /** 겹처마: 부연이 처마 끝에서 경사를 따라 차지하는 길이 (m, 처마 내밂의 약 1/3) · 부연이 서까래 위로 겹치는 길이 · 부연 단면 */
  buyeonLen: 0.42,
  buyeonLap: 0.28,
  buyeonSize: 0.1,
};

/**
 * 기와 처마 꾸밈 (조사 R6·2-10)
 * - buyeon: 겹처마 — 둥근 서까래 끝에 네모난 부연을 한 단 더 내밀고, 서까래 끝(초매기)·부연 끝(이매기)에 평고대
 * - wagutoh: 처마 끝 수키와 구멍을 막새 대신 흰 와구토(회)로 막는다 (살림집에 흔함). 암막새도 없다
 */
export interface EaveStyle {
  buyeon?: boolean;
  wagutoh?: boolean;
}

/** 지붕 형식별 기본 외형 (sizeScale을 곱한 값) */
export function resolveSpec(def: BuildingDef): ResolvedSpec {
  const v = def.visual;
  const straw = v.roof === 'choga';
  const k = def.sizeScale ?? 1;
  const S = straw ? CHOGA_STYLE : TILE_STYLE;
  const bay = v.bay ?? S.bay;
  const bw = v.bayWidths ?? {};
  const scl = (a?: number[]) => a?.map((x) => x * k);
  const fd = v.foundation ?? (straw
    ? { height: 0.35, margin: 0.6, material: 'earth' as const }
    : { height: 0.75, margin: 0.9, material: 'stone' as const });
  return {
    roof: v.roof,
    bay: [bay[0] * k, bay[1] * k],
    bayWidths: { front: scl(bw.front), side: scl(bw.side), wing: scl(bw.wing) },
    pillarHeight: (v.pillarHeight ?? S.pillarHeight) * k,
    pillarRadius: (v.pillarRadius ?? (straw ? 0.12 : 0.16)) * k,
    scale: k,
    gentry: def.openingStyle === 'gentry' && v.walls?.finish !== 'plank',
    foundation: { ...fd, height: fd.height * k, margin: fd.margin * k },
    pitch: v.pitch ?? S.pitch,
    overhang: (v.overhang ?? S.overhang) * k,
    lift: (v.lift ?? (straw ? 0 : 0.45)) * k,
    curve: v.curve ?? S.curve,
    thatch: v.thatch ?? (straw ? CHOGA_STYLE.thatch : 1),
    eaveCover: (v.eaveCover ?? S.eaveCover) * k,
    walls: v.walls ?? {},
    openBays: v.openBays,
    wallBase: v.wallBase && { ...v.wallBase, height: v.wallBase.height * k },
    lowWall: (v.lowWall ?? 1.1) * k,
    raisedFloor: v.raisedFloor && { ...v.raisedFloor, height: v.raisedFloor.height * k },
    lattice: v.lattice ?? (straw ? 0.11 : 0.085),
    stalls: v.stalls && { ...v.stalls, height: v.stalls.height * k },
    chimney: v.chimney ?? straw,
    steps: v.steps ?? !straw,
    palette: v.palette ?? {},
  };
}

/** 정의의 변형 목록 (변형이 없으면 footprint로 만든 기본 변형 하나) */
export function variantsOf(def: BuildingDef): VariantDef[] {
  if (def.variants?.length) return def.variants;
  return [{ id: 'base', name: def.name, weight: 1, plan: { shape: 'rect', front: def.footprint[0], side: def.footprint[1] } }];
}

/** id로 변형 찾기. 없거나 모르는 id면 첫 변형 (예전 세이브 호환) */
export function resolveVariant(def: BuildingDef, id?: string): VariantDef {
  const list = variantsOf(def);
  return list.find((v) => v.id === id) ?? list.find((v) => id && v.aliases?.includes(id)) ?? list[0];
}

/** 가중치 무작위 선택 (rand: 0~1) */
export function pickVariant(def: BuildingDef, r: number): VariantDef {
  const list = variantsOf(def);
  const total = list.reduce((a, v) => a + Math.max(0, v.weight), 0);
  let t = r * total;
  for (const v of list) {
    t -= Math.max(0, v.weight);
    if (t < 0) return v;
  }
  return list[list.length - 1];
}

/** 변형에 적용되는 마루 설정 */
export function resolveMaru(def: BuildingDef, variant: VariantDef): MaruSpec {
  const m = variant.maru ?? def.maru;
  if (m) return m;
  return def.visual.roof === 'choga' ? { type: 'toet' } : { type: 'daecheong', toet: true };
}

const MARU_WOOD: Record<MaruSpec['type'], { pillars: number; walls: number }> = {
  toet: { pillars: 1, walls: 3 },
  daecheong: { pillars: 2, walls: 6 },
  jjok: { pillars: 1, walls: 1 },
  none: { pillars: 0, walls: 0 },
};

const stageCache = new Map<string, StageDef[]>();

/**
 * 변형까지 반영한 실제 공정표. 마루 목재를 동바리(pillars)·귀틀/마루널(walls) 단계에 더한다.
 * (daecheong + toet이면 툇마루 몫도 더한다)
 */
export function buildingStages(def: BuildingDef, variantId?: string): StageDef[] {
  const variant = resolveVariant(def, variantId);
  const key = `${def.id}|${variant.id}`;
  const hit = stageCache.get(key);
  if (hit) return hit;
  const maru = resolveMaru(def, variant);
  const wood = { ...(maru.wood ?? MARU_WOOD[maru.type]) };
  if (!maru.wood && maru.type === 'daecheong' && maru.toet) {
    wood.pillars += MARU_WOOD.toet.pillars;
    wood.walls += MARU_WOOD.toet.walls;
  }
  const k = variant.costScale ?? 1;
  const stages = def.stages.map((s) => {
    const add = s.id === 'pillars' ? wood.pillars : s.id === 'walls' ? wood.walls : 0;
    if (!add && k === 1) return s;
    const mats = { ...s.materials, ...(add ? { wood: (s.materials.wood ?? 0) + add } : {}) };
    // 변형 크기 배율 (큰 평면은 자재·일이 더 든다)
    if (k !== 1) for (const r of Object.keys(mats) as ResourceId[]) mats[r] = Math.round(mats[r]! * k);
    return { ...s, work: Math.round(s.work * k), materials: mats };
  });
  stageCache.set(key, stages);
  return stages;
}

export function totalWork(def: BuildingDef): number {
  return def.stages.reduce((a, s) => a + s.work, 0);
}

/** 건물의 임시 저장 설정 (없으면 undefined) */
/** 임시 저장 (변형마다 자원이 다른 건물 — 광산은 광맥 종류 — 은 byVariant로 바꾼다) */
export function bufferOf(def: BuildingDef, variantId?: string): BufferSpec | undefined {
  const b = (def.role.type === 'production' || def.role.type === 'gather' ? def.role.buffer : undefined) ?? def.taxBuffer;
  if (!b?.byVariant) return b;
  const v = variantId ? b.byVariant[variantId] : undefined;
  return v ? { ...b, ...v } : b;
}

/** 이 건물(변형)이 캐는 자원 */
export function outputOf(def: BuildingDef, variantId?: string): ResourceId | undefined {
  const g = gatherOf(def);
  if (!g) return undefined;
  return bufferOf(def, variantId)?.resource ?? g.output;
}

/** 창고 역할 (진짜 창고 또는 관아의 임시 창고) */
export function storageOf(def: BuildingDef): StorageRole | undefined {
  return def.role.type === 'storage' ? def.role : def.tempStore;
}

/** 이 창고가 이 자원을 받는가 (분류) */
export function accepts(role: StorageRole, res: ResourceId): boolean {
  return !role.accepts || role.accepts.includes(categoryOf(res));
}

export function gatherOf(def: BuildingDef): GatherRole | undefined {
  return def.role.type === 'gather' ? def.role : undefined;
}

/**
 * 완공된 건물의 일자리: 노동 종류·최대 인원·처음 인원 (없으면 일자리 없음).
 * 채집 거점 = 배정 인원(b.assigned), 창고 = 운반 일꾼(b.assigned, 처음엔 role.haulers)
 */
export function jobOf(def: BuildingDef): { kind: LaborKind; max: number; initial: number; role: 'gather' | 'haul' } | undefined {
  const r = storageOf(def) ?? def.role;
  if (r.type === 'gather') return { kind: def.labor ?? 'heavy', max: r.maxWorkers, initial: 0, role: 'gather' };
  if (r.type === 'ferry') return { kind: def.labor ?? 'row', max: r.maxWorkers, initial: 1, role: 'gather' };
  if (r.type === 'storage' && r.haulers) return { kind: def.labor ?? 'haul', max: r.haulers, initial: r.haulers, role: 'haul' };
  return undefined;
}
