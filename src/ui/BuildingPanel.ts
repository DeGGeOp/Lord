import { Registry } from '../core/Registry';
import { bufferOf, resolveVariant } from '../data/buildings/types';
import { RESOURCES, type ResourceId } from '../data/resources';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<ResourceId, string>;
const STATUS: Record<BuildingState['status'], string> = { building: '건설 중', stalled: '자재 부족', complete: '완공' };

/** 건물을 클릭하면 뜨는 정보 패널 */
export class BuildingPanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private acc = 0;
  onClose: () => void = () => {};

  constructor(root: HTMLElement, private construction: ConstructionSystem) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    root.appendChild(this.el);
  }

  show(b: BuildingState | undefined) {
    this.el.classList.toggle('hidden', !b);
    this.acc = 1;
  }

  update(dt: number, b: BuildingState | undefined) {
    if (!b) { this.el.classList.add('hidden'); return; }
    this.acc += dt;
    if (this.acc < 0.12) return;
    this.acc = 0;
    const c = this.construction;
    const def = Registry.building(b.defId);
    const prog = c.progress(b);
    const frac = c.stageFraction(b);
    const req = c.required(b);
    const stageRows = [...def.stages.map((s) => s.id), 'complete' as const].map((id, i) => {
      const info = STAGE_INFO[id];
      const done = i < b.stageIndex || b.status === 'complete';
      const cur = i === b.stageIndex && b.status !== 'complete';
      const pct = cur ? `<span class="pct">${Math.floor(frac * 100)}%</span>` : '';
      return `<li class="${done ? 'done' : cur ? 'cur' : ''}"><span class="no">${i + 1}</span>${info.name}<span class="hj">${info.hanja}</span>${pct}</li>`;
    }).join('');
    const mats = Object.entries(req).map(([k, need]) => {
      const have = Math.min(need!, b.delivered[k as ResourceId] ?? 0);
      const ok = have >= need! - 1e-6;
      return `<span class="mat ${ok ? 'ok' : ''}">${resName[k as ResourceId]} <b>${Math.floor(have)}</b>/${need}</span>`;
    }).join('') || '<span class="muted">필요 없음</span>';
    const stage = c.stage(b);
    // 임시 저장 (채석장 헛간 등)
    const buf = bufferOf(def);
    let bufHtml = '';
    if (buf) {
      const amt = b.buffer?.[buf.resource] ?? 0;
      const full = amt >= buf.capacity - 1e-6;
      const workers = def.role.type === 'production' ? def.role.workers : 0;
      bufHtml = `
        <div class="bp-row"><span>임시 저장 (${resName[buf.resource]})</span><span>${Math.floor(amt)} / ${buf.capacity}${full ? ' · <b class="bp-full">가득 참</b>' : ''}</span></div>
        <div class="bar buf"><i style="width:${(amt / buf.capacity) * 100}%"></i></div>
        <div class="bp-row"><span>채석 인원</span><span>0 / ${workers}명</span></div>
        <div class="bp-row"><span>운반</span><span class="muted">${full ? '창고로 날라야 함 — ' : ''}일꾼이 아직 없음</span></div>
        <div class="bp-sub">창고와 달리 이 건물이 캔 ${resName[buf.resource]}만 잠깐 쌓아 둔다. 가득 차면 채석이 멈춘다.</div>`;
    }
    this.body.innerHTML = `
      <div class="bp-head">
        <span class="bp-name">${def.name}</span><span class="bp-hanja">${def.hanja ?? ''}</span>${def.variants ? `<span class="bp-var">${resolveVariant(def, b.variantId).name}</span>` : ''}
        <span class="bp-status s-${b.status}">${STATUS[b.status]}</span>
      </div>
      <div class="bp-desc">${def.description}</div>
      <div class="bp-row"><span>전체 진행</span><span>${Math.floor(prog * 100)}%</span></div>
      <div class="bar"><i style="width:${prog * 100}%"></i></div>
      <ol class="stages">${stageRows}</ol>
      ${stage ? `
        <div class="bp-sub">${STAGE_INFO[stage.id].desc}</div>
        <div class="bp-row"><span>필요 자재</span></div>
        <div class="mats">${mats}</div>
        <div class="bp-row"><span>노동</span><span>${b.stageWork.toFixed(1)} / ${stage.work}</span></div>
        <div class="bp-row"><span>투입 인원</span><span>${b.crew}명</span></div>` : `<div class="bp-sub">공사가 끝나 가동 중이다.</div>`}
      ${b.status === 'complete' ? bufHtml : ''}
    `;
  }
}
