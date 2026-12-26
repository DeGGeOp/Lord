import { VERSION } from '../core/version';
import { confirmDialog, dialog, settingsDialog, slotDialog, type SlotTools } from './Dialog';

export interface LobbyHooks {
  onNew(): void;
  onLoad(slot: string): void;
  regionName(id?: string): string;
  tools: SlotTools;
}

/**
 * 로비 화면: 가운데 위 큰 제목 + 세로 메뉴. 뒤의 3D 마을 위에
 * 가운데 세로 띠 흐림(가운데가 가장 흐리고 바깥으로 갈수록 선명) + 옅은 한지 막 + 가장자리 어둡게.
 */
export class Lobby {
  readonly el: HTMLElement;
  private busy = false;

  constructor(private hooks: LobbyHooks) {
    const el = document.createElement('div');
    el.className = 'lobby';
    el.innerHTML = `
      <div class="lobby-blur strong"></div>
      <div class="lobby-blur soft"></div>
      <div class="lobby-film"></div>
      <div class="lobby-vignette"></div>
      <div class="lobby-center">
        <h1 class="lobby-title">상량</h1>
        <nav class="lobby-menu"></nav>
      </div>
      <div class="lobby-version">버전 ${VERSION}</div>`;
    const menu = el.querySelector('.lobby-menu') as HTMLElement;
    const items: { label: string; act: () => void; disabled?: boolean; hint?: string }[] = [
      { label: '새 게임', act: () => this.hooks.onNew() },
      { label: '게임 불러오기', act: () => slotDialog('load', (s) => this.hooks.onLoad(s), this.hooks.regionName, this.hooks.tools) },
      { label: '설정', act: () => settingsDialog() },
      { label: '게임 종료', act: () => quit() },
    ];
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'lobby-item';
      b.innerHTML = `<span class="dot"></span><span class="txt">${it.label}</span>`;
      if (it.disabled) { b.disabled = true; if (it.hint) b.title = it.hint; }
      b.addEventListener('click', (e) => {
        if (this.busy || it.disabled) return;
        this.busy = true;
        inkBleed(b, e as MouseEvent);
        setTimeout(() => { this.busy = false; it.act(); }, 360);
      });
      menu.appendChild(b);
    }
    document.body.appendChild(el);
    this.el = el;
  }

  hide() { this.el.classList.add('gone'); }
  show() { this.el.classList.remove('gone'); }
}

/** 누른 자리에서 먹이 번지듯 퍼졌다 사라진다 */
function inkBleed(b: HTMLElement, e: MouseEvent) {
  const r = b.getBoundingClientRect();
  const s = document.createElement('span');
  s.className = 'ink';
  s.style.left = `${(e.clientX || r.left + r.width / 2) - r.left}px`;
  s.style.top = `${(e.clientY || r.top + r.height / 2) - r.top}px`;
  b.appendChild(s);
  setTimeout(() => s.remove(), 700);
}

/** 게임 종료: 확인 → 창 닫기 시도 → 안 닫히면 안내 (스크립트로 연 창이 아니면 브라우저가 막는다) */
export function quit() {
  confirmDialog('게임 종료', '게임을 종료할까요?', '종료', () => {
    window.close();
    setTimeout(() => {
      if (!window.closed) dialog({ title: '게임 종료', body: '<p class="dlg-note">탭을 닫아 종료해 주세요</p>', buttons: [{ label: '닫기', primary: true }] });
    }, 250);
  });
}
