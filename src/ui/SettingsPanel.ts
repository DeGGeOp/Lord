import { JUNGIN_RULES, type JunginRule } from '../data/education';
import { onSettings, setSetting, settings } from '../core/Settings';
import type { GameState } from '../core/GameState';
import { ROTATION } from '../data/occupancy';
import { LABOR, buildRuleOf, type BuildLaborRule } from '../data/labor';

/**
 * 설정 창 (상단 HUD '설정' 버튼)
 * - 사용자 설정: 회전 단위, 길 정렬 스냅 (localStorage)
 * - 게임 규칙: 건설 노동 (세이브 파일에 저장, 바꾸면 바로 적용 — 다음 배정 확인 때 현장 일꾼이 할 일을 다시 고른다)
 */
export class SettingsPanel {
  readonly el: HTMLDivElement;

  constructor(root: HTMLElement, button: HTMLElement, private state: GameState) {
    this.el = document.createElement('div');
    this.el.className = 'settings hanji hidden';
    root.appendChild(this.el);
    button.addEventListener('click', () => { this.render(); this.el.classList.toggle('hidden'); });
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
      if (t) setSetting('rotStep', Number(t.dataset.step));
      const r = (e.target as HTMLElement).closest<HTMLElement>('[data-rule]');
      if (r) { this.state.rules.buildLabor = buildRuleOf(r.dataset.rule); this.render(); }
      const j = (e.target as HTMLElement).closest<HTMLElement>('[data-jrule]');
      if (j) { this.state.rules.junginRule = j.dataset.jrule === 'graduate' ? 'graduate' : 'exam'; this.render(); }
    });
    this.el.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.snap !== undefined) setSetting('roadSnap', t.checked);
      if (t.dataset.badges !== undefined) setSetting('workerBadgesAlways', t.checked);
      if (t.dataset.mute !== undefined) setSetting('sfxMute', !t.checked);
    });
    this.el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.vol !== undefined) { settings.sfxVolume = Number(t.value) / 100; setSetting('sfxVolume', settings.sfxVolume); }
    });
    onSettings(() => { if (!this.el.contains(document.activeElement) || (document.activeElement as HTMLElement).dataset.vol === undefined) this.render(); });
    this.render();
  }

  private render() {
    const steps = ROTATION.steps.map((d) => `<button class="btn ${settings.rotStep === d ? 'on' : ''}" data-step="${d}">${d ? `${d}°` : '자유'}</button>`).join('');
    const cur = this.state.rules.buildLabor;
    const rules = (Object.keys(LABOR.build.rules) as BuildLaborRule[]).map((k) =>
      `<button class="btn ${cur === k ? 'on' : ''}" data-rule="${k}">${LABOR.build.rules[k].name}</button>`).join('');
    const jcur = this.state.rules.junginRule ?? 'exam';
    const jr = (Object.keys(JUNGIN_RULES) as JunginRule[]).map((k) => `<button class="btn ${jcur === k ? 'on' : ''}" data-jrule="${k}">${JUNGIN_RULES[k].name}</button>`).join('');
    this.el.innerHTML = `
      <div class="dbg-title">설정</div>
      <div class="set-row"><span>회전 단위</span><span class="seg">${steps}</span></div>
      <div class="set-hint">R / Shift+R 한 번에 이만큼. R을 누른 채 마우스 좌우 = 자유 회전 (놓으면 단위로 맞춤, Alt는 그대로)</div>
      <label class="set-row chk"><span>길 방향 자동 정렬</span><input type="checkbox" data-snap ${settings.roadSnap ? 'checked' : ''}></label>
      <div class="set-hint">길 근처에서 건물 출입구가 길을 보게 돌린다</div>
      <label class="set-row chk"><span>일꾼 머리 아이콘 항상 보이기</span><input type="checkbox" data-badges ${settings.workerBadgesAlways ? 'checked' : ''}></label>
      <div class="set-hint">끄면 인원이 모자란 생산 건물 위에만 머리 아이콘 줄이 뜬다 (누르면 그 건물 패널)</div>
      <label class="set-row chk"><span>효과음</span><input type="checkbox" data-mute ${settings.sfxMute ? '' : 'checked'}></label>
      <div class="set-row"><span>효과음 크기</span><input type="range" min="0" max="100" step="5" data-vol value="${Math.round(settings.sfxVolume * 100)}" style="width:9em"></div>
      <div class="set-hint">찌르기·막기·맞기·북·발소리·함성 (모두 코드로 만든 소리). 소리는 화면을 처음 누를 때 켜진다</div>
      <div class="dbg-title">게임 규칙 <span class="muted">(저장 파일에 함께 저장)</span></div>
      <div class="set-row"><span>건설 노동</span><span class="seg" data-rules>${rules}</span></div>
      <div class="set-hint">${LABOR.build.rules[cur].desc}. 자격이 안 되는 단계에서는 자재를 나른다.</div>
      <div class="set-row"><span>중인 승급 방식</span><span class="seg">${jr}</span></div>
      <div class="set-hint">${JUNGIN_RULES[jcur].desc}</div>`;
  }
}
