import { onSettings, setSetting, settings } from '../core/Settings';
import { ROTATION } from '../data/occupancy';

/** 설정 창 (상단 HUD '설정' 버튼): 회전 단위, 길 정렬 스냅 — 사용자 설정(localStorage)에 저장 */
export class SettingsPanel {
  readonly el: HTMLDivElement;

  constructor(root: HTMLElement, button: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'settings hanji hidden';
    root.appendChild(this.el);
    button.addEventListener('click', () => this.el.classList.toggle('hidden'));
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
      if (t) setSetting('rotStep', Number(t.dataset.step));
    });
    this.el.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.snap !== undefined) setSetting('roadSnap', t.checked);
    });
    onSettings(() => this.render());
    this.render();
  }

  private render() {
    const steps = ROTATION.steps.map((d) => `<button class="btn ${settings.rotStep === d ? 'on' : ''}" data-step="${d}">${d ? `${d}°` : '자유'}</button>`).join('');
    this.el.innerHTML = `
      <div class="dbg-title">설정</div>
      <div class="set-row"><span>회전 단위</span><span class="seg">${steps}</span></div>
      <div class="set-hint">R / Shift+R 한 번에 이만큼. R을 누른 채 마우스 좌우 = 자유 회전 (놓으면 단위로 맞춤, Alt는 그대로)</div>
      <label class="set-row chk"><span>길 방향 자동 정렬</span><input type="checkbox" data-snap ${settings.roadSnap ? 'checked' : ''}></label>
      <div class="set-hint">길 근처에서 건물 출입구가 길을 보게 돌린다</div>`;
  }
}
