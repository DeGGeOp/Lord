import { LAYOUT } from '../data/layout';

/** 가운데 16:9 틀: 게임 화면의 창과 단추가 모두 이 안에 놓인다. 빈 곳의 클릭은 땅으로 지나간다 */
export class UiFrame {
  readonly el = document.createElement('div');
  /** 설정의 '창과 글자 크기' */
  private user = 1;

  constructor(root: HTMLElement) {
    this.el.className = 'ui-frame passthrough';
    root.appendChild(this.el);
    window.addEventListener('resize', () => this.fit());
    this.fit();
  }

  setUser(k: number) { if (k !== this.user) { this.user = k; this.fit(); } }

  /** 창 크기 → 배율들 (css 변수) */
  private fit() {
    const [W, H] = LAYOUT.base, T = LAYOUT.top, k = Math.min(innerWidth / W, innerHeight / H), fw = Math.round(W * k), fh = Math.round(H * k), s = k * this.user;
    // 위쪽 두 상자는 글자를 키우면 먼저 자원 칸 사이를 좁히고, 그래도 모자라면 덜 키운다
    const top = Math.min(s, fw / (T.side * 2 + T.gap + T.date + T.barMin)), bar = Math.min(T.bar, fw / top - T.side * 2 - T.gap - T.date);
    const set = (n: string, v: string | number) => document.documentElement.style.setProperty(n, String(v));
    set('--fw', `${fw}px`); set('--fh', `${fh}px`);
    set('--s', s); set('--st', top); set('--bar-w', `${Math.floor(bar)}px`);
    set('--ui', Math.max(1, LAYOUT.panel * s));
  }
}
