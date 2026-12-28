import { AUTO_QUALITY as A } from '../data/display';

/** 자동 화질의 한 단계 */
export interface QualityStep { pixelRatio: number; shadow: number; veryFar: number }

/** 이 화면에서 쓸 단계들 (좋은 것부터): 픽셀 비율 → 그림자 → 아주 먼 모양의 거리 차례로 하나씩 낮춘다 */
export function qualitySteps(devicePixelRatio: number): QualityStep[] {
  const top = Math.min(devicePixelRatio, A.pixelRatio[0]), pr = [top, ...A.pixelRatio.filter((r) => r < top)];
  const out = pr.map((pixelRatio) => ({ pixelRatio, shadow: A.shadow[0], veryFar: A.veryFar[0] }));
  const add = (o: Partial<QualityStep>) => out.push({ ...out[out.length - 1], ...o });
  for (const shadow of A.shadow.slice(1)) add({ shadow });
  for (const veryFar of A.veryFar.slice(1)) add({ veryFar });
  return out;
}

/**
 * 자동 화질: 장과 장 사이 시간을 보고 단계를 하나씩 오르내린다. 시계는 밖에서 받는다.
 *  · 3초 평균이 20ms를 넘고, 셈·화면 준비가 아니라 그리기가 까닭일 때만 낮춘다
 *  · 20초 동안 여유로우면 하나 올려 본다. 느려지면 되돌리고 그 단계는 다시 올리지 않는다
 *  · 1분에 두 번 넘게 바꾸지 않는다. 올리기는 지난 1분에 바꾼 적이 없을 때만 (되돌릴 한 번을 남겨 둔다)
 *  · 끝까지 낮춰도 빨라지지 않으면 화질 탓이 아니다 → 처음으로 되돌리고 그만둔다 (30Hz로 묶인 화면·절전)
 */
export class AutoQuality {
  /** 지금 단계 (0 = 가장 좋음) */
  level: number;
  /** 더 올리지 않을 단계들과 그 단계에서 낮춘 횟수 */
  private drops = new Map<number, number>();
  private changes: number[] = [];
  private triedAt = -Infinity;
  /** 처음 낮출 때의 평균 (ms) */
  private before = 0;
  private given = false;
  private rest = 0;
  private t = 0; private sum = 0; private busy = 0; private n = 0;
  private calm = 0;
  private prev = 0;

  constructor(level: number, private count: () => number, private onChange: (level: number) => void) { this.level = Math.max(0, level); }

  /** 재는 것을 처음부터 다시 (탭으로 돌아옴 · 재는 동안 · 화면이 바뀜) */
  reset(rest: number = A.settle) { this.rest = rest; this.t = this.sum = this.busy = this.n = this.calm = 0; }

  /** 가장 좋은 단계부터 새로 찾는다 */
  restart() { this.level = 0; this.drops.clear(); this.changes = []; this.before = 0; this.given = false; this.triedAt = -Infinity; this.reset(); }

  /** 한 장: now(ms) · 앞 장과의 사이 gap(ms) · 그중 셈과 화면 준비 busy(ms) */
  frame(now: number, gap: number, busy: number) {
    const last = this.count() - 1;
    if (this.level > last) this.set(now, last);
    // 탭 전환·불러오기 같은 한 번의 긴 멈춤은 화질 탓이 아니다 (늘 이만큼 느리면 센다)
    const lone = gap > A.skip && this.prev <= A.skip;
    this.prev = gap;
    if (lone) return;
    if (this.rest > 0) { this.rest -= gap; return; }
    this.t += gap; this.sum += gap; this.busy += busy; this.n++;
    if (this.t < A.window) return;
    const avg = this.sum / this.n, work = this.busy / this.n, span = this.t;
    this.t = this.sum = this.busy = this.n = 0;
    this.changes = this.changes.filter((at) => now - at < 60000);

    if (avg > A.slow) {
      this.calm = 0;
      if (this.given || work > avg * A.busy || this.changes.length >= A.perMinute) return;
      if (this.level === last) {
        if (this.before && avg > this.before * A.gain) { this.given = true; this.set(now, 0); }
        return;
      }
      if (!this.before || !this.level) this.before = avg;
      const n = (this.drops.get(this.level) ?? 0) + 1;
      // 올려 본 지 얼마 안 되어 느려졌으면 바로, 아니면 두 번째에 그 단계를 닫는다
      this.drops.set(this.level, now - this.triedAt < 60000 ? A.close : n);
      this.set(now, this.level + 1);
    } else if (avg <= A.ease) {
      this.calm += span;
      if (this.calm < A.raiseAfter || !this.level || this.changes.length || (this.drops.get(this.level - 1) ?? 0) >= A.close) return;
      this.triedAt = now;
      this.set(now, this.level - 1);
    } else this.calm = 0;
  }

  private set(now: number, level: number) {
    this.level = level;
    this.changes.push(now);
    this.reset();
    this.onChange(level);
  }
}
