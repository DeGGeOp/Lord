import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import type { EventBus } from '../core/EventBus';
import { Registry } from '../core/Registry';
import type { Modifier } from '../data/factions/types';
import TECH from '../data/research/tech';
import CIVIC from '../data/research/civic';
import { ERAS, ERA_UNLOCK, LIVE_KEYS, MECHANICS, type Effect, type EraId, type ResearchItem, type TreeId } from '../data/research/types';
import type { FactionController } from './FactionController';
import { emptyResearch, type ResearchState } from '../entities/Research';
export { emptyResearch, type ResearchState };

export function migrateResearch(raw: unknown): ResearchState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ResearchState>;
  const known = new Set([...TECH, ...CIVIC].map((i) => i.id));
  // 이름이 바뀐 항목 (예전 id → 지금 id)
  const RENAMED: Record<string, string> = { open_seodang: 'seodang_expand' };
  const re = (id: string) => RENAMED[id] ?? id;
  if (Array.isArray(r.done)) r.done = r.done.map(re);
  if (r.prog) r.prog = Object.fromEntries(Object.entries(r.prog).map(([k, v]) => [re(k), v]));
  if (r.cur) r.cur = { tech: r.cur.tech && re(r.cur.tech), civic: r.cur.civic && re(r.cur.civic) };
  return {
    pool: typeof r.pool === 'number' && isFinite(r.pool) ? Math.max(0, r.pool) : 0,
    split: typeof r.split === 'number' ? Math.max(0, Math.min(1, r.split)) : 0.5,
    cur: { tech: known.has(r.cur?.tech ?? '') ? r.cur!.tech : undefined, civic: known.has(r.cur?.civic ?? '') ? r.cur!.civic : undefined },
    prog: Object.fromEntries(Object.entries(r.prog ?? {}).filter(([k, v]) => known.has(k) && typeof v === 'number')),
    done: Array.isArray(r.done) ? r.done.filter((d) => known.has(d)) : [],
  };
}

export const TREES: Record<TreeId, ResearchItem[]> = { tech: TECH, civic: CIVIC };
export const TREE_NAME: Record<TreeId, string> = { tech: '기술', civic: '제도' };
const ALL = new Map<string, { item: ResearchItem; tree: TreeId }>([...TECH.map((i) => [i.id, { item: i, tree: 'tech' as TreeId }] as const), ...CIVIC.map((i) => [i.id, { item: i, tree: 'civic' as TreeId }] as const)]);

export type ItemStatus = 'done' | 'active' | 'available' | 'locked' | 'pending';

/** 이 효과가 지금 게임에서 실제로 나는가 */
export function effectLive(e: Effect): boolean {
  if (e.kind === 'modifier') return LIVE_KEYS.some((k) => e.key.startsWith(k));
  if (e.kind === 'unlockBuilding') return !!Registry.buildings().find((d) => d.id === e.building);
  return !!MECHANICS[e.mechanic]?.ready;
}

/**
 * 발전표: 서당의 학식을 받아 기술·제도 두 나무의 연구를 하나씩 진행한다.
 * - 하루 학식은 split 비율로 두 나무에 나눈다. 연구 중인 항목이 없는 나무의 몫은 pool에 쌓였다가 다음 항목이 먼저 쓴다.
 * - 마친 항목의 modifier 효과는 영구 수정자 → FactionController.extra (불러오면 done 목록에서 다시 만든다)
 */
export class ResearchSystem implements System {
  readonly name = 'research';
  private mods: Modifier[] = [];
  /** 하루 학식 추정 (SchoolSystem.dailyEstimate — main이 잇는다) */
  daily: () => number = () => 0;

  constructor(private state: GameState, private bus: EventBus, private faction: FactionController) {
    faction.extra = () => this.mods;
    this.rebuild();
  }

  get r() { return this.state.research; }
  item(id: string) { return ALL.get(id)?.item; }
  treeOf(id: string) { return ALL.get(id)?.tree; }

  /** 마친 항목에서 수정자를 다시 만든다 (불러오기·디버그) */
  rebuild() {
    this.mods = [];
    for (const id of this.r.done) for (const e of this.item(id)?.effects ?? []) if (e.kind === 'modifier') this.mods.push({ key: e.key, op: e.op, value: e.value });
  }

  cost(id: string): number {
    const it = this.item(id), tree = this.treeOf(id);
    if (!it || !tree) return Infinity;
    // 수정자 자체가 연구 비용을 바꾸므로 그 효과는 다른 항목에만
    return Math.max(1, Math.round(it.cost * this.faction.apply('research.cost', 1) * this.faction.apply(`research.cost.${tree}`, 1)));
  }

  /** 준비 중: 효과가 하나도 게임에 없음 */
  ready(it: ResearchItem) { return it.effects.some(effectLive); }

  eraOpen(tree: TreeId, era: EraId): boolean {
    const i = ERAS.findIndex((e) => e.id === era);
    if (i <= 0) return true;
    const prev = ERAS[i - 1].id;
    if (!this.eraOpen(tree, prev)) return false;
    const n = TREES[tree].filter((x) => x.era === prev && this.r.done.includes(x.id)).length;
    return n >= ERA_UNLOCK[tree][era];
  }
  eraNeed(tree: TreeId, era: EraId) {
    const i = ERAS.findIndex((e) => e.id === era);
    const prev = i > 0 ? ERAS[i - 1].id : era;
    return { need: ERA_UNLOCK[tree][era], have: TREES[tree].filter((x) => x.era === prev && this.r.done.includes(x.id)).length };
  }

  status(id: string): ItemStatus {
    const it = this.item(id)!, tree = this.treeOf(id)!;
    if (this.r.done.includes(id)) return 'done';
    if (!this.ready(it)) return 'pending';
    if (this.r.cur[tree] === id) return 'active';
    if (!this.eraOpen(tree, it.era)) return 'locked';
    if ((it.requires ?? []).every((q) => this.r.done.includes(q))) return 'available';
    return 'locked';
  }

  /** 연구 고르기 (같은 나무의 다른 항목은 진행을 그대로 두고 멈춘다) */
  select(id: string): string | null {
    const tree = this.treeOf(id);
    if (!tree) return '없는 항목';
    const s = this.status(id);
    if (s === 'pending') return '준비 중인 항목';
    if (s === 'done') return '이미 마침';
    if (s === 'locked') return '아직 열리지 않음';
    this.r.cur[tree] = id;
    return null;
  }

  /** 하루 학식 중 이 나무 몫 (다른 나무가 쉬면 전부) */
  share(tree: TreeId): number {
    const other: TreeId = tree === 'tech' ? 'civic' : 'tech';
    if (!this.r.cur[tree]) return 0;
    if (!this.r.cur[other]) return 1;
    return tree === 'tech' ? this.r.split : 1 - this.r.split;
  }

  /** 남은 날 추정 */
  etaDays(id: string): number {
    const tree = this.treeOf(id)!;
    const left = Math.max(0, this.cost(id) - (this.r.prog[id] ?? 0));
    const sh = this.r.cur[tree] === id ? this.share(tree) : tree === 'tech' ? this.r.split : 1 - this.r.split;
    const d = this.daily() * sh;
    return d > 1e-6 ? left / d : Infinity;
  }

  /** 학식이 들어온다 (SchoolSystem.onKnowledge) */
  gain(k: number) {
    this.r.pool += k;
  }

  update(_dt: number): void {
    const r = this.r;
    if (r.pool <= 1e-9) return;
    const trees: TreeId[] = ['tech', 'civic'];
    const active = trees.filter((t) => r.cur[t]);
    if (!active.length) return;
    const total = r.pool;
    for (const t of active) {
      const id = r.cur[t]!;
      const amt = total * this.share(t);
      const need = this.cost(id) - (r.prog[id] ?? 0);
      const use = Math.min(amt, Math.max(0, need));
      r.prog[id] = (r.prog[id] ?? 0) + use;
      r.pool -= use;
      if ((r.prog[id] ?? 0) >= this.cost(id) - 1e-6) this.complete(id);
    }
    if (r.pool < 1e-9) r.pool = 0;
  }

  complete(id: string, silent = false) {
    const it = this.item(id), tree = this.treeOf(id);
    if (!it || !tree || this.r.done.includes(id)) return;
    this.r.done.push(id);
    delete this.r.prog[id];
    if (this.r.cur[tree] === id) this.r.cur[tree] = undefined;
    this.rebuild();
    if (!silent) this.bus.emit('research:completed', { tree, id, name: it.name });
  }

  /** 디버그 */
  completeAll() { for (const t of ['tech', 'civic'] as TreeId[]) for (const it of TREES[t]) if (this.ready(it)) this.complete(it.id, true); }
  reset() { this.state.research = emptyResearch(); this.rebuild(); }
}
