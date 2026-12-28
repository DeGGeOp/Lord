import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTO_QUALITY, DISPLAY } from '../src/data/display';
import { BUILDING_LOD } from '../src/data/renderLod';
import { AutoQuality, qualitySteps } from '../src/core/AutoQuality';

/** 가짜 컴퓨터: 단계마다 한 장에 걸리는 시간. sec초 돌리고 [초, 단계]를 적는다 */
function run(cost: (level: number, t: number) => number, sec: number, o: { start?: number; busy?: number; dpr?: number } = {}) {
  const steps = qualitySteps(o.dpr ?? 2), log: [number, number][] = [];
  let t = 0;
  const q = new AutoQuality(o.start ?? 0, () => steps.length, (n) => log.push([Math.round(t / 1000), n]));
  while (t < sec * 1000) { const gap = cost(q.level, t / 1000); t += gap; q.frame(t, gap, o.busy ?? 5); }
  return { q, log, steps };
}
const perMinute = (log: [number, number][]) => Math.max(0, ...log.map(([a]) => log.filter(([b]) => b >= a && b < a + 60).length));

describe('자동 화질', () => {
  it('가장 좋은 단계는 화질 높음과 같다', () => {
    const { pixelRatio, shadow } = DISPLAY.quality.high;
    expect(qualitySteps(2)[0]).toEqual({ pixelRatio, shadow, veryFar: BUILDING_LOD.veryFar });
    expect(AUTO_QUALITY.veryFar[0]).toBe(BUILDING_LOD.veryFar);
  });
  it('픽셀 비율 → 그림자 → 먼 모양 차례로 낮춘다', () => {
    expect(qualitySteps(2).map((s) => [s.pixelRatio, s.shadow, s.veryFar])).toEqual([[2, 2048, 200], [1.5, 2048, 200], [1.25, 2048, 200], [1, 2048, 200], [1, 1024, 200], [1, 1024, 130]]);
    expect(qualitySteps(1).map((s) => s.pixelRatio)).toEqual([1, 1, 1]);
    expect(qualitySteps(1.5).map((s) => s.pixelRatio)).toEqual([1.5, 1.25, 1, 1, 1]);
    expect(qualitySteps(3)[0].pixelRatio).toBe(2);
  });
  it('빠른 컴퓨터는 그대로 둔다', () => { expect(run(() => 16.7, 600).log).toEqual([]); });
  it('느리면 4초 안팎에 한 단계 낮추고, 빨라지면 거기서 멈춘다', () => {
    const { q, log } = run((l) => (l >= 1 ? 16.7 : 30), 20);
    expect(q.level).toBe(1); expect(log[0][0]).toBeLessThanOrEqual(5);
  });
  it('셈이 느린 것이면 낮추지 않는다', () => { expect(run(() => 40, 300, { busy: 30 }).log).toEqual([]); });
  it('올려 봤다가 느려지면 되돌리고 다시는 안 올린다', () => {
    const { q, log } = run((l) => (l >= 2 ? 16.7 : 28), 1800, { start: 3 });
    expect(q.level).toBe(2); expect(log.map((v) => v[1])).toEqual([2, 1, 2]);
  });
  it('1분에 두 번 넘게 바꾸지 않는다', () => {
    const { log } = run((l) => (l >= 5 ? 16.7 : 50 - l * 5), 900);
    expect(log.length).toBeGreaterThan(3); expect(perMinute(log)).toBeLessThanOrEqual(2);
  });
  it('줌을 오래 되풀이해도 오르락내리락하지 않는다', () => {
    // 1분 동안 멀리(느림), 1분 동안 가까이(빠름)를 한 시간
    const { log } = run((l, t) => (Math.floor(t / 60) % 2 ? 16.7 : l >= 2 ? 16.7 : 30), 3600);
    expect(perMinute(log)).toBeLessThanOrEqual(2);
    expect(log.filter(([t]) => t > 900)).toEqual([]);
  });
  it('끝까지 낮춰도 빨라지지 않으면 처음 화질로 되돌리고 그만둔다', () => {
    const { q, log } = run(() => 33.3, 3600);
    expect(q.level).toBe(0); expect(log.filter(([t]) => t > 300)).toEqual([]);
  });
  it('늘 아주 느린 컴퓨터도 낮춘다', () => { expect(run((l) => (l >= 1 ? 16.7 : 700), 60).q.level).toBe(1); });
  it('한 번의 긴 멈춤은 세지 않는다', () => { let n = 0; expect(run(() => (++n % 300 === 0 ? 2000 : 16.7), 300).log).toEqual([]); });
});

describe('화질 설정', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const loaded = async (raw: string | null) => { vi.resetModules(); vi.stubGlobal('localStorage', { getItem: () => raw, setItem() {} }); return (await import('../src/core/Settings')).settings.quality; };
  it('처음 하는 사람은 자동, 저장된 설정은 그대로', async () => {
    expect(await loaded(null)).toBe('auto');
    expect(await loaded('{"quality":"high"}')).toBe('high');
    expect(await loaded('{"quality":"low"}')).toBe('low');
    expect(await loaded('{"uiScale":1}')).toBe('high');
  });
});
