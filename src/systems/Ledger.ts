import type { GameState } from '../core/GameState';
import { ECONOMY } from '../data/economy';
import { RESOURCES, type ResourceId } from '../data/resources';

/** 장부 한 줄: 경제 안으로 들어오거나(생산 +) 밖으로 나간(소비 −) 자원 */
export interface LedgerEntry { t: number; res: ResourceId; amt: number; uid: number; why: string }

/**
 * 자원 장부.
 * - 경제 밖에서 들어오는 것(생산·시작 자원·자동 공급)과 밖으로 나가는 것(건설 소비·길 공사·잃음)만 적는다.
 *   창고 ↔ 임시 저장 ↔ 지고 가는 짐 ↔ 현장 남은 자재 사이 이동은 합계가 그대로이므로 적지 않는다.
 * - 검사: 기준 + 누적 흐름 = 지금 총량(창고 + 임시 저장 + 짐 + 현장 남은 자재) 이어야 한다. 어긋나면 콘솔 경고 (디버그 모드).
 * - HUD 하루 증감·툴팁(어느 건물에서 얼마나 생산·소비하는지)은 최근 하루치(ECONOMY.ledgerWindow) 기록으로 낸다.
 * 저장하지 않는다 — 불러오면 그때 총량을 새 기준으로 삼는다.
 */
export class Ledger {
  private base = new Map<ResourceId, number>();
  private flow = new Map<ResourceId, number>();
  recent: LedgerEntry[] = [];
  /** 디버그 모드: 매 틱 검사 */
  checking = false;
  warnings = 0;
  lastDiff = new Map<ResourceId, number>();

  constructor(private state: GameState) {}

  produce(res: ResourceId, amt: number, uid: number, why: string) { this.add(res, amt, uid, why); }
  consume(res: ResourceId, amt: number, uid: number, why: string) { this.add(res, -amt, uid, why); }

  private add(res: ResourceId, amt: number, uid: number, why: string) {
    if (!(Math.abs(amt) > 1e-9)) return;
    this.flow.set(res, (this.flow.get(res) ?? 0) + amt);
    const t = this.state.time;
    const last = this.recent[this.recent.length - 1];
    // 같은 순간 같은 곳은 한 줄로 (기록이 너무 많아지지 않게)
    if (last && last.res === res && last.uid === uid && last.why === why && t - last.t < 0.002 && Math.sign(last.amt) === Math.sign(amt)) last.amt += amt;
    else this.recent.push({ t, res, amt, uid, why });
  }

  private prune() {
    const cut = this.state.time - ECONOMY.ledgerWindow;
    let i = 0;
    while (i < this.recent.length && this.recent[i].t < cut) i++;
    if (i) this.recent.splice(0, i);
  }

  /** 최근 하루 순증감 */
  dayDelta(res: ResourceId): { produced: number; consumed: number } {
    this.prune();
    let p = 0, c = 0;
    for (const e of this.recent) if (e.res === res) { if (e.amt > 0) p += e.amt; else c -= e.amt; }
    return { produced: p, consumed: c };
  }

  /** 최근 하루, 건물(uid)·까닭별 */
  breakdown(res: ResourceId): { uid: number; why: string; amt: number }[] {
    this.prune();
    const m = new Map<string, { uid: number; why: string; amt: number }>();
    for (const e of this.recent) {
      if (e.res !== res) continue;
      const k = `${e.uid}|${e.why}|${e.amt > 0 ? '+' : '-'}`;
      const r = m.get(k) ?? { uid: e.uid, why: e.why, amt: 0 };
      r.amt += e.amt;
      m.set(k, r);
    }
    return [...m.values()].sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
  }

  /** 지금 총량을 새 기준으로 (불러오기·시험 장면·개발자 도구로 값을 바꾼 뒤) */
  rebase(total: (r: ResourceId) => number) {
    for (const r of RESOURCES) { this.base.set(r.id, total(r.id)); this.flow.set(r.id, 0); }
    this.recent = [];
  }

  /** 기준 + 흐름과 실제 총량 비교. 어긋난 자원 목록 */
  check(total: (r: ResourceId) => number): ResourceId[] {
    const bad: ResourceId[] = [];
    for (const r of RESOURCES) {
      const want = (this.base.get(r.id) ?? 0) + (this.flow.get(r.id) ?? 0);
      const d = total(r.id) - want;
      this.lastDiff.set(r.id, d);
      if (Math.abs(d) > ECONOMY.ledgerTolerance) bad.push(r.id);
    }
    return bad;
  }
}
