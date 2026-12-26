import type { System } from '../core/Game';
import type { GameState } from '../core/GameState';
import { CLASS_RULES, className, classEffect, type ClassId, type ClassRise } from '../data/classes';
import type { Household } from '../entities/Household';
import type { FactionController } from './FactionController';

/** 상민 조건 한 줄 (가구 패널 체크리스트) */
export interface RiseItem { id: string; label: string; ok: boolean; have?: number; need?: number; addons?: string[] }

/**
 * 신분 (data/classes CLASS_RULES). 가구 단위.
 * - 하루 한 번 판정: 오를 신분(rise)마다 조건을 보고, 모두 만족한 채 promoteDays가 지나면 오른다 (알림).
 * - 오른 신분이 조건을 잃으면 graceDays 동안 경고(유예) — 그동안 되찾지 못하면 from[0]으로 내려간다.
 * - 양반은 판정하지 않는다. 중인은 데이터만 있고 enabled false.
 * 땅 넓이·부속 건물은 main이 LandSystem·AddonSystem으로 잇는다.
 */
export class ClassSystem implements System {
  readonly name = 'classes';
  private lastDay = -1;
  /** 가구 자작지 넓이 합 (㎡) */
  landOf: (h: Household) => number = () => 0;
  /** 가구 부지에 이 중 하나가 완공되어 있는가 */
  hasAddon: (h: Household, ids: string[]) => boolean = () => false;
  /** 알림 (main: 화면 알림) */
  notify: (msg: string, kind: 'up' | 'warn' | 'down') => void = () => {};
  /** 신분이 바뀜 (main: 노동·징집 정리) */
  onChange: (h: Household, from: ClassId, to: ClassId) => void = () => {};

  constructor(private state: GameState, private faction: FactionController, private nameOf: (h: Household) => string) {}

  cls(h: Household): ClassId { return h.class ?? CLASS_RULES.commonerStart; }

  /** 이 가구가 노리는 다음 신분 (없으면 null) */
  target(h: Household): { to: ClassId; rule: ClassRise } | null {
    const c = this.cls(h);
    for (const [to, rule] of Object.entries(CLASS_RULES.rise) as [ClassId, ClassRise][]) {
      if (rule.enabled && rule.from.includes(c)) return { to, rule };
    }
    return null;
  }

  /** 지금 신분을 지키는 규칙 (오른 신분이면 그 규칙) */
  private keepRule(h: Household): ClassRise | null {
    const r = CLASS_RULES.rise[this.cls(h)];
    return r && r.enabled ? r : null;
  }

  /** 최소 자작지 (수정자 class.<신분>.minLand) */
  minLand(to: ClassId, rule: ClassRise) { return this.faction.apply(`class.${to}.minLand`, rule.minLand); }

  items(h: Household, to: ClassId, rule: ClassRise): RiseItem[] {
    const land = this.landOf(h), need = this.minLand(to, rule);
    const out: RiseItem[] = [{ id: 'land', label: '자작지', ok: land >= need - 1e-6, have: Math.round(land), need }];
    for (const a of rule.addons) out.push({ id: a.id, label: a.label, ok: this.hasAddon(h, a.any), addons: a.any });
    return out;
  }

  /** 가구 패널: 다음 신분 조건 · 진행 */
  status(h: Household): { cls: ClassId; to?: ClassId; items: RiseItem[]; ready: boolean; daysLeft?: number; grace?: { daysLeft: number; reason: string } } {
    const cls = this.cls(h);
    const keep = this.keepRule(h);
    const grace = h.rise?.graceUntil !== undefined ? { daysLeft: Math.max(0, h.rise.graceUntil - this.state.time), reason: h.rise.reason ?? '조건을 잃음' } : undefined;
    if (keep) {
      const items = this.items(h, cls, keep);
      return { cls, items, ready: items.every((i) => i.ok), grace };
    }
    const t = this.target(h);
    if (!t) return { cls, items: [], ready: false };
    const items = this.items(h, t.to, t.rule);
    const ready = items.every((i) => i.ok);
    const daysLeft = ready && h.rise?.since !== undefined ? Math.max(0, t.rule.promoteDays - (this.state.time - h.rise.since)) : undefined;
    return { cls, to: t.to, items, ready, daysLeft };
  }

  update(_dt: number): void {
    const day = Math.floor(this.state.time / CLASS_RULES.checkDays);
    if (day === this.lastDay) return;
    if (this.lastDay < 0) { this.lastDay = day; return; }
    this.lastDay = day;
    this.checkAll();
  }

  /** 판정 즉시 (디버그·하루 한 번) */
  checkAll() { for (const h of this.state.households) this.check(h); }

  check(h: Household) {
    const t = this.state.time;
    const cls = this.cls(h);
    if (cls === 'gentry') return;
    // 1) 지금 신분 유지 조건 (상민 등)
    const keep = this.keepRule(h);
    if (keep) {
      const items = this.items(h, cls, keep);
      const lost = items.filter((i) => !i.ok);
      if (!lost.length) {
        if (h.rise?.graceUntil !== undefined) { h.rise = undefined; this.notify(`${this.nameOf(h)} — ${className(cls)} 조건을 되찾았습니다`, 'up'); }
      } else if (h.rise?.graceUntil === undefined) {
        const reason = lost.map((i) => i.label).join(' · ') + ' 없음';
        h.rise = { graceUntil: t + this.faction.apply(`class.${cls}.graceDays`, keep.graceDays), reason };
        this.notify(`${this.nameOf(h)} — ${className(cls)} 조건을 잃었습니다 (${reason}). ${Math.round(keep.graceDays)}일 안에 되찾지 못하면 ${className(keep.from[0])}으로 내려갑니다`, 'warn');
      } else if (t >= h.rise.graceUntil) {
        this.setClass(h, keep.from[0]);
        this.notify(`${this.nameOf(h)}이(가) ${className(keep.from[0])}으로 내려갔습니다`, 'down');
      }
      if (this.cls(h) === cls) return;
    }
    // 2) 다음 신분
    const tg = this.target(h);
    if (!tg) return;
    const ok = this.items(h, tg.to, tg.rule).every((i) => i.ok);
    if (!ok) { if (h.rise?.since !== undefined) h.rise = undefined; return; }
    if (h.rise?.since === undefined) { h.rise = { since: t }; return; }
    if (t - h.rise.since >= this.faction.apply(`class.${tg.to}.promoteDays`, tg.rule.promoteDays) - 1e-6) {
      this.setClass(h, tg.to);
      this.notify(`${this.nameOf(h)}이(가) ${className(tg.to)}이 되었습니다`, 'up');
    }
  }

  /** 신분 바꾸기 (판정·디버그) */
  setClass(h: Household, to: ClassId) {
    const from = this.cls(h);
    h.class = to;
    h.rise = undefined;
    if (from !== to) this.onChange(h, from, to);
  }

  /** 디버그: 유예·승급 기다림을 건너뛴다 (다음 판정에서 바로) */
  skipWaits() {
    for (const h of this.state.households) {
      if (h.rise?.graceUntil !== undefined) h.rise.graceUntil = this.state.time - 1e-3;
      if (h.rise?.since !== undefined) h.rise.since = -1e9;
    }
  }

  /** 만족도 보정: 기준(expectation) · 더하기 · 서운함 */
  adjust(h: Household, s: number): number {
    const c = this.cls(h), e = classEffect(c);
    const exp = this.faction.apply(`class.${c}.expectation`, e.expectation);
    let out = 1 - (1 - s) * exp + this.faction.apply(`class.${c}.satisfaction`, e.satisfaction);
    const g = h.grudge;
    if (g) {
      if (this.state.time >= g.until) h.grudge = undefined;
      else out -= g.amount * (1 - (this.state.time - g.from) / Math.max(1e-6, g.until - g.from));
    }
    return Math.max(0, Math.min(1, out));
  }

  birthMul(h: Household) { const c = this.cls(h); return this.faction.apply(`class.${c}.birth`, classEffect(c).birth); }
  taxRate(h: Household) { const c = this.cls(h); return Math.max(0, Math.min(1, this.faction.apply('tax.harvest', this.faction.apply(`class.${c}.tax`, classEffect(c).tax)))); }

  /** HUD: 신분별 가구 수·인구 */
  census(): { cls: ClassId; households: number; people: number }[] {
    const m = new Map<ClassId, { households: number; people: number }>();
    for (const h of this.state.households) {
      const c = this.cls(h), r = m.get(c) ?? { households: 0, people: 0 };
      r.households++; r.people += h.members.length;
      m.set(c, r);
    }
    return [...m].map(([cls, r]) => ({ cls, ...r }));
  }

  reset() { this.lastDay = -1; }
}
