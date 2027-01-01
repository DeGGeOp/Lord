import { JUNGIN_RULES, type JunginRule } from '../data/education';
import { setSetting, settings } from '../core/Settings';
import type { FactionController } from '../systems/FactionController';
import type { GameState } from '../core/GameState';
import { DISPLAY, type QualityId } from '../data/display';
import { keyGroups, keyName } from '../core/Keys';
import type { KeyId } from '../data/keys';
import { setShown, isShown } from './visibility';
import { ROTATION } from '../data/occupancy';
import { LABOR, buildRuleOf, type BuildLaborRule } from '../data/labor';

/** 게임 규칙을 바꿀 수 있는 판 (로비에서는 없다) */
let game: GameState | null = null, orders: FactionController | null = null;

/** 단축키 목록 (조작법 창과 설정이 같이 쓴다) */
export const keyTable = () => keyGroups().filter((g) => g.name !== '개발').map((g) =>
  `<div class="key-group">${g.name}</div>${g.keys.map((k) => `<div class="key-row"><kbd>${keyName(k.id as KeyId)}</kbd><span>${k.name}</span></div>`).join('')}`).join('');

/**
 * 설정 내용 — 로비, 멈춤 메뉴, 게임 화면 '설정' 단추가 모두 이것을 쓴다.
 * - 사용자 설정: localStorage (core/Settings), 바꾸면 바로 적용
 * - 게임 규칙: 저장 파일에 함께 (판이 있을 때만)
 */
export function settingsView(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'set-body';
  const seg = (k: string, list: [string | number, string][], cur: string | number) =>
    `<span class="seg">${list.map(([v, n]) => `<button class="btn ${v === cur ? 'on' : ''}" data-set="${k}" data-v="${v}">${n}</button>`).join('')}</span>`;
  const row = (name: string, ctl: string, hint = '') => `<div class="set-row"><span>${name}</span>${ctl}</div>${hint ? `<div class="set-hint">${hint}</div>` : ''}`;
  const chk = (name: string, k: string, on: boolean, hint = '') => `<label class="set-row chk"><span>${name}</span><input type="checkbox" data-chk="${k}" ${on ? 'checked' : ''}></label>${hint ? `<div class="set-hint">${hint}</div>` : ''}`;
  const range = (k: string, min: number, max: number, step: number, v: number, text: string) => `<span class="seg"><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-range="${k}"><i data-out="${k}">${text}</i></span>`;
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const render = () => {
    const [cmin, cmax, cstep] = DISPLAY.camSpeed;
    let h = `<div class="dbg-title">화면</div>`
      + row('그래픽 품질', seg('quality', (Object.keys(DISPLAY.quality) as QualityId[]).map((q) => [q, DISPLAY.quality[q].name]), settings.quality), '자동은 느려지면 조금 낮추고 여유가 생기면 다시 올린다. 낮음은 그림자를 그리지 않는다')
      + row('창과 글자 크기', seg('uiScale', DISPLAY.uiScale.map((v) => [v, pct(v)]), settings.uiScale))
      + row('로비 배경', seg('lobbyBg', [['ink', '한반도 수묵화'], ['village', '조선 마을']], settings.lobbyBg))
      + chk('로비 배경 움직임 끄기', 'lobbyStill', settings.lobbyStill, '한반도 수묵화의 정지 그림을 대신 보여 준다')
      + `<div class="dbg-title">카메라</div>`
      + row('이동 빠르기', range('camSpeed', cmin, cmax, cstep, settings.camSpeed, pct(settings.camSpeed)))
      + chk('화면 가장자리로 이동', 'edgeScroll', settings.edgeScroll)
      + `<div class="dbg-title">짓기</div>`
      + row('회전 단위', seg('rotStep', ROTATION.steps.map((d) => [d, d ? `${d}°` : '자유']), settings.rotStep), `${keyName('rotate')}을 한 번 누를 때 도는 각. 누른 채 마우스를 움직이면 자유롭게 돈다`)
      + chk('길 방향 자동 정렬', 'roadSnap', settings.roadSnap, '길 근처에서 건물 문이 길을 보게 돌린다')
      + chk('일꾼 머리 아이콘 항상 보이기', 'workerBadgesAlways', settings.workerBadgesAlways, '끄면 일꾼이 모자란 건물 위에만 뜬다')
      + `<div class="dbg-title">도움</div>`
      + chk('길잡이', 'tutorial', settings.tutorial, game ? '켜면 처음부터 다시 보여 준다' : '새 게임을 시작할 때 기본 조작을 하나씩 알려 준다')
      + `<div class="dbg-title">소리</div>`
      + chk('효과음', 'sound', !settings.sfxMute)
      + row('효과음 크기', range('sfxVolume', 0, 1, 0.05, settings.sfxVolume, pct(settings.sfxVolume)));
    if (game) {
      const cur = game.rules.buildLabor, jcur = game.rules.junginRule ?? 'exam';
      h += `<div class="dbg-title">게임 규칙 <span class="muted">(저장 파일에 함께 저장)</span></div>`
        + row('건설 노동', seg('rule', (Object.keys(LABOR.build.rules) as BuildLaborRule[]).map((k) => [k, LABOR.build.rules[k].name]), cur), `${LABOR.build.rules[cur].desc}. 자격이 안 되는 단계에서는 자재를 나른다`)
        + row('중인 승급 방식', seg('jrule', (Object.keys(JUNGIN_RULES) as JunginRule[]).map((k) => [k, JUNGIN_RULES[k].name]), jcur), JUNGIN_RULES[jcur].desc);
    }
    h += `<div class="dbg-title">단축키</div><div class="keys">${keyTable()}</div>`;
    const top = el.scrollTop;
    el.innerHTML = h;
    el.scrollTop = top;
  };

  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-set]');
    if (!t) return;
    const v = t.dataset.v!;
    switch (t.dataset.set) {
      case 'quality': settings.lobbyTier = undefined; if (v !== settings.quality) settings.autoLevel = 0; setSetting('quality', v as QualityId); break;   // 로비 단계도 다시 찾는다
      case 'lobbyBg': setSetting('lobbyBg', v === 'village' ? 'village' : 'ink'); break;
      case 'uiScale': setSetting('uiScale', Number(v)); break;
      case 'rotStep': setSetting('rotStep', Number(v)); break;
      case 'rule': orders?.setRule('buildLabor', buildRuleOf(v)); break;
      case 'jrule': orders?.setRule('junginRule', v === 'graduate' ? 'graduate' : 'exam'); break;
    }
    render();
  });
  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.chk;
    if (k === 'sound') setSetting('sfxMute', !t.checked);
    else if (k === 'lobbyStill') { settings.lobbyTier = undefined; setSetting(k, t.checked); }   // 다시 켜면 단계도 새로 찾는다
    else if (k === 'edgeScroll' || k === 'roadSnap' || k === 'workerBadgesAlways' || k === 'tutorial') setSetting(k, t.checked);
  });
  el.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement, k = t.dataset.range;
    if (k !== 'camSpeed' && k !== 'sfxVolume') return;
    setSetting(k, Number(t.value));
    el.querySelector(`[data-out="${k}"]`)!.textContent = pct(Number(t.value));
  });
  render();
  return el;
}

/** 게임 화면의 설정 창 (상단 '설정' 단추) */
export class SettingsPanel {
  readonly el: HTMLDivElement;

  constructor(root: HTMLElement, state: GameState, cmd: FactionController) {
    game = state; orders = cmd;
    this.el = document.createElement('div');
    this.el.className = 'settings hanji hidden';
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.close')) this.toggle(false); });
  }

  /** 열리고 닫힐 때 (둥근 단추 표시) */
  onShow: (on: boolean) => void = () => {};
  get open() { return isShown(this.el); }
  toggle(on = !this.open) {
    if (on) {
      this.el.innerHTML = '<span class="close" title="닫기 (Esc)">✕</span>';
      this.el.appendChild(settingsView());
    }
    setShown(this.el, on);
    this.onShow(on);
  }
}
