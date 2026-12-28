import { FRAME_LOG, SYSTEM_NAMES } from '../data/perfScenes';

/** 멈칫한 한 장: 언제 · 얼마나 · 무엇이 (오래 걸린 차례) */
export interface Hitch { at: string; ms: number; ticks: number; parts: [string, number][] }
interface Slot { name: string; ms: number }

/**
 * 끊김 기록: 한 장마다 셈(시스템)과 화면 준비(조각)가 쓴 시간을 모아 두었다가,
 * 장과 장 사이가 FRAME_LOG.over ms를 넘으면 무엇이 오래 걸렸는지 이름으로 남긴다 (최근 keep개).
 * 재는 데는 조각마다 시계를 한 번 볼 뿐이라 늘 켜 둔다.
 */
class FrameLog {
  readonly list: Hitch[] = [];
  private slots = new Map<string, Slot>();
  private t = 0;
  private ticks = 0;
  private skip = 0;
  /** 앞 장: 걸린 시간 · 그중 그리기가 아닌 일 (ms, 자동 화질이 본다) */
  gap = 0;
  busy = 0;

  /** 새 장: gap = 앞 장 시작에서 지금까지 (ms) */
  begin(gap: number) {
    this.gap = gap; this.busy = 0;
    for (const s of this.slots.values()) if (s.name !== '그리기') this.busy += s.ms;
    if (gap > FRAME_LOG.over && this.skip <= 0 && document.visibilityState === 'visible') this.note(gap);
    if (this.skip > 0) this.skip--;
    for (const s of this.slots.values()) s.ms = 0;
    this.ticks = 0;
    this.t = performance.now();
  }
  /** 앞 표시부터 지금까지를 이 이름에 더한다 */
  mark(name: string) {
    const t = performance.now(), s = this.slots.get(name);
    if (s) s.ms += t - this.t; else this.slots.set(name, { name, ms: t - this.t });
    this.t = t;
  }
  tick() { this.ticks++; }
  /** 다음 몇 장은 남기지 않는다 (탭으로 돌아옴·장면 세우기) */
  pause(frames: number) { this.skip = Math.max(this.skip, frames); }

  private note(gap: number) {
    const parts: [string, number][] = []; let sum = 0;
    for (const s of this.slots.values()) { sum += s.ms; if (s.ms >= FRAME_LOG.part) parts.push([SYSTEM_NAMES[s.name] ?? s.name, Math.round(s.ms)]); }
    // 셈·화면 준비가 아닌 시간: 그래픽카드를 기다림, 메모리 정리, 다른 프로그램
    if (gap - sum >= FRAME_LOG.part) parts.push(['그 밖 (그래픽카드·메모리 정리)', Math.round(gap - sum)]);
    parts.sort((a, b) => b[1] - a[1]);
    this.list.push({ at: new Date().toTimeString().slice(0, 8), ms: Math.round(gap), ticks: this.ticks, parts: parts.slice(0, FRAME_LOG.top) });
    if (this.list.length > FRAME_LOG.keep) this.list.shift();
  }
  /** 글로 (새 것부터) */
  lines(n = FRAME_LOG.keep): string[] {
    return this.list.slice(-n).reverse().map((h) => `${h.at} ${h.ms}ms (${h.ticks}틱) ${h.parts.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  }
}
export const frameLog = new FrameLog();
