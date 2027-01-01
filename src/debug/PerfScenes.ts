import type * as THREE from 'three';
import type { Game } from '../core/Game';
import type { GameState } from '../core/GameState';
import { frameLog } from '../core/FrameLog';
import { copyText } from '../ui/ErrorBanner';
import { PERF, PERF_RUN, type PerfSceneId } from '../data/perfScenes';
import type { BuildingState } from '../entities/Building';

/** 성능 시험 장면과 재기 (?perf=1 로 열 때만 읽는다 — main이 필요한 것만 건넨다) */
export interface PerfHost {
  game: Game; state: GameState; renderer: THREE.WebGLRenderer;
  /** 자리를 찾아 다 지은 건물을 놓는다 (못 놓으면 없음) */
  place(defId: string, x: number, z: number, seed: number): BuildingState | null | undefined;
  /** 곧은 길 한 토막 (못 놓으면 거짓) */
  road(ax: number, az: number, bx: number, bz: number): boolean;
  /** 집에 가구를 들인다 */
  settle(b: BuildingState): void;
  /** 일꾼을 채운다 */
  staff(b: BuildingState): void;
  /** 석축 읍성을 세우고 att명이 치고 def명이 지킨다 */
  siege(att: number, def: number): string;
  /** 고을 안에 다리와 나루를 여럿 놓고 사람과 수레가 오가게 한다 */
  crossings(): string;
  view(x: number, z: number, distance: number): void;
  maxZoom: number;
  clear(): void;
}
export interface PerfResult { scene: string; speed: number; fps: number; min: number; p95: number; slow: number; jam: number; worst: number; frames: number; sim: number; frame: number; draw: number; calls: number; tris: number; heap: number; geo: number; tex: number; units: number; buildings: number; soldiers: number }
/** 표 머리에 적는 이 컴퓨터의 형편 */
export type PerfInfo = Record<string, string>;
type Host = Pick<PerfHost, 'game' | 'state' | 'renderer'>;

const r1 = (v: number) => Math.round(v * 10) / 10;
/** sec초 동안 화면을 그리며 잰다 */
export async function measure({ game, renderer, state }: Host, name: string, sec: number): Promise<PerfResult> {
  const times: number[] = [], prof = (game.prof = { sim: 0, frame: 0, draw: 0 }), was = renderer.render, info = renderer.info;
  let calls = 0, tris = 0;
  // 그림자를 그리는 장이 더 무겁다 → 가장 많이 그린 장을 적는다
  renderer.render = (...a) => { const t = performance.now(); was.apply(renderer, a); prof.draw += performance.now() - t; if (info.render.calls > calls) { calls = info.render.calls; tris = info.render.triangles; } };
  let last = 0; const t0 = performance.now();
  await new Promise<void>((done) => {
    const f = (t: number) => { if (last) times.push(t - last); last = t; if (performance.now() - t0 < sec * 1000) requestAnimationFrame(f); else done(); };
    requestAnimationFrame(f);
  });
  renderer.render = was; game.prof = undefined;
  const n = Math.max(1, times.length), s = [...times].sort((a, b) => b - a), sum = times.reduce((a, b) => a + b, 0), over = (ms: number) => times.filter((t) => t > ms).length;
  const slow = s.slice(0, Math.max(1, Math.ceil(n * 0.01)));
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    scene: name, speed: game.speed, fps: r1((n * 1000) / sum), min: r1(1000 / (slow.reduce((a, b) => a + b, 0) / slow.length)), p95: r1(s[Math.floor(n * 0.05)] ?? 0),
    slow: over(PERF_RUN.slow), jam: over(PERF_RUN.jam), worst: r1(s[0] ?? 0), frames: n,
    sim: r1(prof.sim / n), frame: r1((prof.frame - prof.draw) / n), draw: r1(prof.draw / n),
    calls, tris, heap: Math.round((mem?.usedJSHeapSize ?? 0) / 1e6), geo: info.memory.geometries, tex: info.memory.textures,
    units: state.units.length, buildings: state.buildings.length, soldiers: state.units.filter((u) => u.soldier).length,
  };
}

const COLS: [string, (r: PerfResult) => string][] = [
  ['장면', (r) => r.scene], ['배속', (r) => `${r.speed}`], ['평균 FPS', (r) => `${r.fps}`], ['최소 FPS', (r) => `${r.min}`],
  [`${PERF_RUN.slow}ms 넘은 장`, (r) => `${r.slow}/${r.frames}`], [`${PERF_RUN.jam}ms 넘은 장`, (r) => `${r.jam}`], ['가장 긴 장', (r) => `${r.worst}ms`],
  ['셈', (r) => `${r.sim}ms`], ['화면 준비', (r) => `${r.frame}ms`], ['그리기', (r) => `${r.draw}ms`], ['그리기 호출', (r) => `${r.calls}`], ['삼각형', (r) => `${Math.round(r.tris / 1e4)}만`], ['메모리', (r) => (r.heap ? `${r.heap}MB` : '-')],
];
/** 잰 값을 표로 띄운다. [표 복사]는 컴퓨터 형편까지 함께 */
export class PerfTable {
  private box = document.createElement('div');
  private rows: PerfResult[] = [];
  constructor(el: HTMLElement, private info: () => PerfInfo) { this.box.className = 'hanji perf-box'; el.append(this.box); }
  text() {
    const row = (c: string[]) => `| ${c.join(' | ')} |`;
    return [...Object.entries(this.info()).map(([k, v]) => `${k}: ${v}`), '', row(COLS.map((c) => c[0])), row(COLS.map(() => '---')), ...this.rows.map((r) => row(COLS.map((c) => c[1](r))))].join('\n');
  }
  show(note: string, rows: PerfResult[], done = false) {
    this.rows = rows;
    const cell = (tag: string, c: string[]) => `<tr>${c.map((v) => `<${tag}>${v}</${tag}>`).join('')}</tr>`;
    this.box.innerHTML = `<h3>성능 재기</h3><p class="perf-info">${Object.entries(this.info()).map(([k, v]) => `<b>${k}</b> ${v}`).join(' · ')}</p><p>${note}</p><table>${cell('th', COLS.map((c) => c[0]))}${rows.map((r) => cell('td', COLS.map((c) => c[1](r)))).join('')}</table>`;
    if (!done) return;
    const foot = document.createElement('div'), box = document.createElement('textarea'), btn = (t: string, on: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = t; b.onclick = () => on(b); foot.append(b); };
    foot.className = 'perf-foot'; box.hidden = true; box.readOnly = true;
    btn('표 복사', (b) => void copyText(this.text(), b, box)); btn('닫기', () => this.box.remove());
    this.box.append(foot, box);
  }
}
/** 지금 마을을 그 자리에서 잰다 (F3) */
export async function measureHere(h: Host, el: HTMLElement, info: () => PerfInfo) {
  const T = new PerfTable(el, info), r = await measure(h, '지금 마을', PERF_RUN.hereSec);
  T.show(`건물 ${r.buildings}채 · 사람 ${r.units}명`, [r], true); return r;
}

export class PerfScenes {
  constructor(private h: PerfHost) {}

  build(id: PerfSceneId): string {
    const S = PERF.scenes[id], h = this.h;
    h.clear();
    let made = 0, seed = 1, note = '';
    const pop = () => h.state.units.filter((u) => u.household != null).length;
    if (S.siege) note = h.siege(S.siege.att, S.siege.def);
    if (S.cross) note = h.crossings();
    // 바둑판 길: 집 두 줄마다 하나
    const R = Math.ceil(Math.sqrt(S.buildings / 2) / 2) * PERF.road.step, L = PERF.road.piece;
    for (let z = -R; z <= R; z += PERF.road.step) for (let x = -R; x < R; x += L) h.road(x, z, x + L, z);
    for (const x of [-R, 0, R]) for (let z = -R; z < R; z += PERF.road.step) h.road(x, z, x, z + PERF.road.step);
    // 가운데에서 바깥으로 돌며 놓는다: 사람이 찰 때까지 집, 나머지는 일터
    const works = PERF.works; let w = 0;
    for (let r = 0; r <= PERF.spread && made < S.buildings; r += PERF.gap) {
      const n = Math.max(1, Math.floor((Math.PI * 2 * r) / PERF.gap));
      for (let k = 0; k < n && made < S.buildings; k++) {
        const a = (k / n) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
        const work = pop() >= S.people || (made % 5 === 4);
        const b = h.place(work ? works[w % works.length] : 'choga_house', x, z, seed++);
        if (!b) continue;
        made++;
        if (work) { w++; h.staff(b); } else h.settle(b);
      }
    }
    h.view(0, 0, S.view === 'max' ? h.maxZoom : S.view);
    return `${S.name}: 건물 ${made} 사람 ${pop()} ${note}`;
  }

  measure(name: string, sec: number) { return measure(this.h, name, sec); }

  /** 장면 전부를 차례로 재서 화면에 표로 (장면마다 PERF_RUN.speeds) */
  async run(el: HTMLElement, info: () => PerfInfo): Promise<PerfResult[]> {
    const out: PerfResult[] = [], T = new PerfTable(el, info), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const id of Object.keys(PERF.scenes) as PerfSceneId[]) {
      const S = PERF.scenes[id];
      T.show(`${S.name} 장면을 세우는 중`, out);
      await wait(60);
      frameLog.pause(3); this.build(id);
      for (const speed of PERF_RUN.speeds) {
        this.h.game.speed = speed;
        T.show(`${S.name} ${speed}배속 재는 중 (${out.length + 1}/${Object.keys(PERF.scenes).length * PERF_RUN.speeds.length})`, out);
        await wait(PERF.warmSec * 1000);
        out.push(await this.measure(S.name, PERF.measureSec));
      }
    }
    this.h.game.speed = 1;
    T.show('다 쟀습니다. [표 복사]를 눌러 그대로 알려 주시면 됩니다.', out, true);
    return out;
  }
}
