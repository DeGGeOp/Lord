import { Registry } from '../core/Registry';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import type { DebugCrewSystem } from '../systems/DebugCrewSystem';

/** 개발자 도구: 건설 배속, 가상 인부, 자재 공급, 단계 건너뛰기, 건물 생성 */
export class ConstructionDebug {
  readonly el: HTMLDivElement;
  private stageBox: HTMLDivElement;
  private crewEl: HTMLElement;
  private selInfo: HTMLElement;
  onSpawn: (defId: string) => void = () => {};
  onReset: () => void = () => {};
  private sel: BuildingState | undefined;

  constructor(root: HTMLElement, private construction: ConstructionSystem, crew: DebugCrewSystem) {
    this.el = document.createElement('div');
    this.el.className = 'dbg hanji';
    const defs = Registry.buildings();
    this.el.innerHTML = `
      <div class="dbg-title">개발자 도구 <span class="muted">F4</span></div>
      <div class="dbg-row"><span>건설 배속</span>
        <span class="seg" data-g="speed">
          <button class="btn on" data-v="1">1×</button><button class="btn" data-v="5">5×</button><button class="btn" data-v="20">20×</button>
        </span></div>
      <div class="dbg-row"><span>가상 인부</span>
        <span class="seg"><button class="btn" data-crew="-1">−</button><b data-crewv>3</b><button class="btn" data-crew="1">+</button></span></div>
      <label class="dbg-row chk"><span>자재 자동 공급</span><input type="checkbox" id="dbg-supply" checked></label>
      <div class="dbg-sec">건물 짓기</div>
      <div class="dbg-grid">${defs.map((d) => `<button class="btn" data-spawn="${d.id}">${d.name}</button>`).join('')}</div>
      <div class="dbg-sec">선택한 건물 <span class="muted" data-selinfo>— 없음</span></div>
      <div class="dbg-grid stages" data-stages></div>
      <div class="dbg-grid"><button class="btn" data-act="restart">처음부터</button><button class="btn" data-act="delete">허물기</button></div>
      <div class="dbg-grid"><button class="btn" data-act="reset">전체 초기화</button></div>
    `;
    root.appendChild(this.el);
    this.stageBox = this.el.querySelector('[data-stages]')!;
    this.crewEl = this.el.querySelector('[data-crewv]')!;
    this.selInfo = this.el.querySelector('[data-selinfo]')!;

    this.el.querySelectorAll<HTMLButtonElement>('[data-g="speed"] button').forEach((b) =>
      b.addEventListener('click', () => {
        crew.speed = Number(b.dataset.v);
        this.el.querySelectorAll('[data-g="speed"] button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    this.el.querySelectorAll<HTMLButtonElement>('[data-crew]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!this.sel) return;
        this.sel.crew = Math.max(0, Math.min(12, this.sel.crew + Number(b.dataset.crew)));
        this.refresh();
      }));
    this.el.querySelector<HTMLInputElement>('#dbg-supply')!.addEventListener('change', (e) => {
      crew.autoSupply = (e.target as HTMLInputElement).checked;
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-spawn]').forEach((b) =>
      b.addEventListener('click', () => this.onSpawn(b.dataset.spawn!)));
    this.el.querySelector('[data-act="restart"]')!.addEventListener('click', () => {
      if (this.sel) construction.skipTo(this.sel, 0);
    });
    this.el.querySelector('[data-act="delete"]')!.addEventListener('click', () => {
      if (this.sel) construction.remove(this.sel.uid);
    });
    this.el.querySelector('[data-act="reset"]')!.addEventListener('click', () => this.onReset());
    this.refresh();
  }

  setSelected(b: BuildingState | undefined) {
    this.sel = b;
    this.refresh();
  }

  private refresh() {
    const b = this.sel;
    this.crewEl.textContent = b ? String(b.crew) : '-';
    if (!b) {
      this.selInfo.textContent = '— 건물을 클릭하세요';
      this.stageBox.innerHTML = '';
      return;
    }
    const def = Registry.building(b.defId);
    this.selInfo.textContent = `— ${def.name}`;
    const ids = [...def.stages.map((s) => s.id), 'complete' as const];
    this.stageBox.innerHTML = ids.map((id, i) =>
      `<button class="btn" data-skip="${i}" title="${STAGE_INFO[id].desc}">${i + 1}. ${STAGE_INFO[id].name}</button>`).join('');
    this.stageBox.querySelectorAll<HTMLButtonElement>('[data-skip]').forEach((btn) =>
      btn.addEventListener('click', () => { if (this.sel) this.construction.skipTo(this.sel, Number(btn.dataset.skip)); }));
  }
}
