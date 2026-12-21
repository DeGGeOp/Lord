import { TIPS } from '../data/tips';

/** 불러오기 화면: 한지 바탕에 지역 이름, 진행 막대, 짧은 도움말. 단계마다 그림을 한 번 그리게 기다린다 */
export class Loading {
  private el: HTMLElement;
  private bar: HTMLElement;
  private label: HTMLElement;

  constructor(title: string, sub: string) {
    const el = document.createElement('div');
    el.className = 'loading hanji';
    const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
    el.innerHTML = `
      <div class="loading-title">${title}</div>
      <div class="loading-sub">${sub}</div>
      <div class="loading-track"><div class="loading-bar"></div></div>
      <div class="loading-label"></div>
      <div class="loading-tip">${tip}</div>`;
    document.body.appendChild(el);
    this.el = el;
    this.bar = el.querySelector('.loading-bar') as HTMLElement;
    this.label = el.querySelector('.loading-label') as HTMLElement;
  }

  /** 진행 (0~1)과 지금 하는 일 — 화면이 바뀐 것을 그린 뒤 돌아온다 */
  async step(p: number, what: string): Promise<void> {
    this.bar.style.width = `${Math.round(p * 100)}%`;
    this.label.textContent = what;
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }

  done() {
    this.bar.style.width = '100%';
    this.el.classList.add('fade');
    setTimeout(() => this.el.remove(), 600);
  }
}
