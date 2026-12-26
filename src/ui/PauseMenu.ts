import { closeTopDialog, confirmDialog, dialog, dialogOpen, settingsDialog, slotDialog, type Dialog, type SlotTools } from './Dialog';

export interface PauseHooks {
  /** 열릴 때·닫힐 때 (게임 멈춤·다시 흐름) */
  onOpen(): void;
  onClose(): void;
  /** 칸에 저장. 실패면 까닭 글 */
  onSave(slot: string): Promise<string | null>;
  tools: SlotTools;
  onLoad(slot: string): void;
  onLobby(): void;
  /** 마지막 저장 뒤 진행이 있는가 */
  dirty(): boolean;
  regionName(id?: string): string;
}

/** 게임 안 Esc 메뉴: 계속하기 / 저장 / 불러오기 / 설정 / 로비로 나가기 */
export class PauseMenu {
  private d: Dialog | null = null;

  constructor(private hooks: PauseHooks) {}

  get isOpen() { return !!this.d; }

  /** Esc: 위에 뜬 상자부터 닫고, 없으면 메뉴를 열고 닫는다 */
  toggle() {
    if (this.d) closeTopDialog(); else this.open();
  }

  open() {
    if (this.d) return;
    this.hooks.onOpen();
    const body = document.createElement('div');
    body.className = 'pause-menu';
    const H = this.hooks;
    const items: [string, () => void][] = [
      ['계속하기', () => this.close()],
      ['저장', () => slotDialog('save', (s) => {
        void H.onSave(s).then((why) => dialog({ title: '저장', body: `<p class="dlg-note">${why ?? '저장했습니다'}</p>`, buttons: [{ label: '닫기', primary: true }] }));
      }, H.regionName, H.tools)],
      ['불러오기', () => slotDialog('load', (s) => {
        const go = () => { this.close(); H.onLoad(s); };
        if (H.dirty()) confirmDialog('불러오기', '저장하지 않은 진행이 사라집니다. 불러올까요?', '불러오기', go); else go();
      }, H.regionName, H.tools)],
      ['설정', () => settingsDialog()],
      ['로비로 나가기', () => {
        if (H.dirty()) confirmDialog('로비로 나가기', '저장하지 않은 진행이 사라집니다. 나갈까요?', '나가기', () => H.onLobby());
        else H.onLobby();
      }],
    ];
    for (const [label, act] of items) {
      const b = document.createElement('button');
      b.className = 'pause-item';
      b.textContent = label;
      if (label === '저장') b.dataset.act = 'save';
      b.addEventListener('click', act);
      body.appendChild(b);
    }
    this.d = dialog({ title: '멈춤', body, buttons: [], onClose: () => { if (this.d) { this.d = null; this.hooks.onClose(); } } });
  }

  close() {
    // 위에 뜬 상자도 함께 닫는다 (멈춤 상자가 닫히면 onClose가 this.d를 비운다)
    while (this.d && dialogOpen()) closeTopDialog();
  }
}
