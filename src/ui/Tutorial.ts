import { keyName } from '../core/Keys';
import type { KeyId } from '../data/keys';
import { TUTORIAL, type TutorialStep } from '../data/tutorial';
import { setShown } from './visibility';

const fill = (s: string) => s.replace(/\{글쇠:(\w+)\}/g, (_, id: string) => `<kbd>${keyName(id as KeyId)}</kbd>`);

/** 길잡이 말풍선: 지금 걸음의 글을 보이고, 눌러야 할 단추를 은은하게 깜빡인다. 몇 번째 걸음인지는 저장 파일에 남는다 */
export class Tutorial {
  readonly el: HTMLElement;
  private i = -1;
  private base: Record<string, number> = {};
  private acc = 0;
  private cheer = 0;
  private lit: Element | null = null;

  constructor(root: HTMLElement, private facts: (name: string) => number, private onStep: (i: number | undefined) => void, private onQuit: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'tut hanji hidden';
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-tut]')?.dataset.tut;
      if (a === 'next') this.go(this.i + 1); else if (a === 'quit') { this.stop(); this.onQuit(); }
    });
  }

  get on() { return this.i >= 0; }
  get step() { return this.i; }

  /** i번째 걸음부터 (끝을 넘으면 마침 글) */
  go(i: number) {
    this.i = i; this.cheer = 0;
    const s = TUTORIAL.steps[i];
    this.onStep(i > TUTORIAL.steps.length ? undefined : i);
    if (i > TUTORIAL.steps.length) { this.stop(); this.onQuit(); return; }
    this.base = Object.fromEntries((s?.want ?? []).map(([k]) => [k, s.more ? this.facts(k) : 0]));
    const t = s ?? TUTORIAL.end;
    this.el.innerHTML = `<div class="tut-head"><b>${t.title}</b><span class="muted">${s ? `길잡이 ${i + 1} / ${TUTORIAL.steps.length}` : '길잡이 마침'}</span></div><p>${fill(t.text)}</p>`
      + `<div class="tut-foot">${s ? '<button class="btn" data-tut="quit">그만 보기</button><button class="btn" data-tut="next">건너뛰기</button>' : '<button class="btn on" data-tut="next">닫기</button>'}</div>`;
    setShown(this.el, true);
    this.light(s);
  }

  stop() { this.i = -1; this.light(undefined); setShown(this.el, false); this.onStep(undefined); }

  frame(dt: number) {
    if (!this.on || (this.acc += dt) < TUTORIAL.check) return;
    const s = TUTORIAL.steps[this.i], step = this.acc;
    this.acc = 0;
    if (!s) return;
    if (this.cheer > 0) { if ((this.cheer -= step) <= 0) this.go(this.i + 1); return; }
    this.light(s);
    if (!s.want.every(([k, n]) => this.facts(k) - (this.base[k] ?? 0) >= n)) return;
    this.cheer = TUTORIAL.cheer;
    this.light(undefined);
    this.el.querySelector('p')!.innerHTML = '<b class="tut-ok">잘했습니다</b>';
  }

  /** 보이는 첫 단추만 깜빡인다 */
  private light(s: TutorialStep | undefined) {
    let to: Element | null = null;
    for (const q of s?.point ?? []) { const e = document.querySelector<HTMLElement>(q); if (e && e.offsetParent) { to = e; break; } }
    if (to === this.lit && (!to || to.classList.contains('tut-blink'))) return;
    this.lit?.classList.remove('tut-blink');
    to?.classList.add('tut-blink');
    // 선택 창에서 옆으로 밀려 안 보이는 카드면 보이게 넘긴다
    if (to?.closest('.pk-items')) to.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    this.lit = to;
  }
}
