/**
 * 타입 안전 이벤트 버스. 시스템끼리 직접 참조하지 않고 이벤트로만 소통한다.
 * 새 이벤트는 GameEvents 인터페이스에 키를 추가하면 된다.
 */
export interface GameEvents {
  'game:tick': { dt: number; tick: number };
  'world:ready': { seed: number };
  'camera:moved': { x: number; z: number };
  'building:placed': { uid: number; defId: string };
  'building:removed': { uid: number };
  'construction:stageStarted': { uid: number; stage: string };
  'construction:stageCompleted': { uid: number; stage: string };
  'construction:stalled': { uid: number; missing: Partial<Record<string, number>> };
  'construction:completed': { uid: number; defId: string };
  'school:graduated': { uid: number; unit: number };
  /** 큰물이 들고 남 (until = 끝나는 날, 0 = 물이 빠짐) */
  'water:flood': { until: number };
  /** 막힘 조언 (systems/AdviceSystem) */
  'advice': { id: string; title: string; text: string; urgent: boolean };
  'research:completed': { tree: 'tech' | 'civic'; id: string; name: string };
  'military:trained': { uid: number; unit: number };
  'military:disbanded': { unit: number };
  'combat:started': { a: number; b: number };
  'combat:damage': { unit?: number; target: number; amount: number };
  /** 찌르기·베기·쏘기 시작 (소리) */
  'combat:swing': { unit: number };
  'combat:fell': { unit: number; injured: boolean };
  'combat:wounded': { unit: number };
  'combat:rallied': { squad: number };
  'combat:collapsed': { uid: number; defId: string };
  'combat:repair': { uid: number };
  'construction:repaired': { uid: number };
  'alarm:raised': { count: number };
  'alarm:cleared': Record<string, never>;
  'combat:looted': { squad: number };
  'bandit:den': { uid: number };
  'bandit:raid': { squad: number; target: number; count: number };
  'bandit:returned': { squad: number; loot: Partial<Record<string, number>> };
  'bandit:destroyed': { back: Partial<Record<string, number>> };
  'waegu:arrive': { men: number; x: number; z: number };
  'waegu:landed': { squads: number[]; target?: number };
  'waegu:left': { loot: Partial<Record<string, number>>; men: number; back: number };
  'combat:plunder': { squad: number; building: number; res: string; amount: number };
  'combat:morale': { squad: number; delta: number };
  'combat:routed': { squad: number };
  'combat:ended': { a: number; b: number; winner?: number };
  'construction:skipped': { uid: number; stageIndex: number };
  'workArea:changed': { uid: number; center: [number, number]; radius: number };
  /** 노드 남은 양이 바뀜 (채집) */
  'node:changed': { id: number; amount: number };
  /** 나무 상태가 바뀜 (쓰러짐 fell / 가지치기 cut / 토막 집어 감 take / 그루터기 stump / 치워짐 gone / 자람 grow) */
  'tree:changed': { id: number; what: 'fell' | 'cut' | 'take' | 'stump' | 'gone' | 'grow' };
  /** 채석 구덩이가 생기거나 바뀌거나 없어짐 */
  'pit:changed': { uid: number };
  /** 도끼·곡괭이가 맞음 (입자) */
  'work:hit': { x: number; y: number; z: number; kind: 'wood' | 'stone' };
  'faction:changed': { id: string | undefined };
  /** 길 모양이 바뀜 (놓기·철거·올리기) — 렌더·연결 판정 다시 */
  'roads:changed': { edges: number[] };
  /** 다리가 놓이거나 없어지거나 모양이 바뀜 */
  'bridges:changed': { ids: number[] };
  /** 다리 공사가 다음 공정으로 */
  'bridge:stage': { id: number };
  /** 다리를 건널 수 없게 됨 (떠내려감·무너짐·탐·걷음·끊음). gone = 이미 떼어 낸 몫 0~1 */
  'bridge:down': { id: number; why: import('../data/bridgeWear').BridgeDown; gone: number };
  /** 낡아서 수레가 못 건너게 됨 */
  'bridge:worn': { id: number };
  /** 다리에 불이 붙음 */
  'bridge:fire': { id: number };
  /** 나룻배를 빼앗김 · 되찾음 (faction 없으면 이 고을) */
  'ferry:taken': { uid: number; faction?: string };
  /** 다른 세력의 군사가 임시 다리를 놓기 시작함 */
  'war:temp': { faction: string };
  /** 다리 철 알림: 곧 큰물 (걷어 둘 섶다리) · 가을 (다시 놓을 섶다리) */
  'bridge:season': { what: 'stow' | 'relay'; ids: number[] };
  /** 부지가 생기거나 바뀌거나 없어짐 */
  'plots:changed': { id: number };
  /** 담장 구간 공정이 진행됨 (겉모습 갱신) */
  'wall:progress': { plot: number };
  'household:born': { household: number; unit: number };
  'household:arrived': { household: number };
  /** 움막 가구가 새 집으로 옮겼다 (from = 비운 임시 거처 부지) */
  'household:moved': { household: number; from: number };
  /** 성벽 공정·파손이 바뀜 (seg 없으면 줄 전체) — 겉모습·점유 */
  'fort:progress': { line: number; seg?: number };
  /** 성벽 모양이 바뀜 (새로 짓기·허물기·개축) */
  'fort:changed': { line: number };
  /** 축대·땅 깎기·계단식 논밭 (id 0 = 모두) */
  'earth:changed': { id: number };
  'swidden:changed': { id: number };
  'earth:progress': { id: number };
  'fort:breach': { line: number; seg?: number; gate?: number };
  'fort:gate': { line: number; gate: number; open: boolean };
  /** 성벽 위 돌 던지기 · 투석기 · 불화살 (그림·소리) */
  'siege:missile': { kind: 'stone' | 'boulder' | 'fire' | 'arrow'; ax: number; ay: number; az: number; bx: number; by: number; bz: number };
  'siege:hit': { kind: 'ram' | 'boulder' | 'push' | 'burn'; x: number; y: number; z: number };
  'siege:engine': { id: number; what: 'made' | 'wreck' | 'down' | 'up' };
  'siege:phase': { camp: number; phase: string };
  /** 지형 높이가 바뀜 (길 평탄화) */
  /** look: 높이는 그대로이고 흙빛만 바뀜 */
  'terrain:changed': { x0: number; z0: number; x1: number; z1: number; look?: boolean };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<any>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => h(payload));
  }
}
