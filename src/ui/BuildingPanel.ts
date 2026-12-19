import { Registry } from '../core/Registry';
import { bufferOf, gatherOf, resolveVariant } from '../data/buildings/types';
import { RESOURCES, type ResourceId } from '../data/resources';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import type { GatherStatus, GatherSystem } from '../systems/GatherSystem';
import type { Stockpile } from '../systems/Stockpile';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<ResourceId, string>;
const STATUS: Record<BuildingState['status'], string> = { building: '건설 중', stalled: '자재 부족', complete: '완공' };
const NODE_NAME = { rock: '바위', tree: '나무' } as const;
const WORK_NAME: Partial<Record<ResourceId, string>> = { stone: '채석', wood: '벌목' };
const GATHER_STATUS = (s: GatherStatus, node: string) => ({
  none: '<span class="muted">일꾼을 배정하세요</span>',
  working: '채집 중',
  full: '<b class="bp-full">대기: 가득 참</b>',
  noNode: `<b class="bp-full">대기: ${node} 없음</b>`,
}[s]);

/** 건물을 클릭하면 뜨는 정보 패널 */
export class BuildingPanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private acc = 0;
  onClose: () => void = () => {};
  /** 채집 인원 +/- (건물 uid, 증감) */
  onAssign: (uid: number, delta: number) => void = () => {};
  private uid = -1;
  private lastHtml = '';

  constructor(root: HTMLElement, private construction: ConstructionSystem, private gather: GatherSystem, private stock: Stockpile) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    // 본문은 0.12초마다 다시 그려지므로 버튼 이벤트는 위임 + pointerdown으로 받는다
    this.body.addEventListener('pointerdown', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-assign]');
      if (!t) return;
      e.preventDefault();
      this.onAssign(this.uid, Number(t.dataset.assign));
      this.acc = 1;
    });
    root.appendChild(this.el);
  }

  show(b: BuildingState | undefined) {
    this.el.classList.toggle('hidden', !b);
    this.acc = 1;
  }

  /** 길 연결 (main이 RoadLink로 채운다): 연결 여부·효율 배율 */
  roadInfo: (b: BuildingState) => { connected: boolean; efficiency: number; required: boolean } = () => ({ connected: true, efficiency: 1, required: false });

  private roadRow(b: BuildingState) {
    const r = this.roadInfo(b);
    if (!r.required) return '';
    return r.connected
      ? `<div class="bp-row"><span>길</span><span>연결됨</span></div>`
      : `<div class="bp-row"><span>길</span><span class="bp-full">연결되지 않음 · 일꾼 맨땅 속도 · 효율 ${Math.round(r.efficiency * 100)}%</span></div>`;
  }

  update(dt: number, b: BuildingState | undefined) {
    if (!b) { this.el.classList.add('hidden'); return; }
    this.acc += dt;
    if (this.acc < 0.12) return;
    this.acc = 0;
    this.uid = b.uid;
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
    const g = gatherOf(def);
    if (buf) {
      const amt = b.buffer?.[buf.resource] ?? 0;
      const full = amt >= buf.capacity - 1e-6;
      const haulers = this.stock.stores().reduce((a, s) => {
        const r = Registry.building(s.defId).role;
        return a + (r.type === 'storage' ? r.haulers ?? 0 : 0);
      }, 0);
      bufHtml = `
        <div class="bp-row"><span>임시 저장 (${resName[buf.resource]})</span><span>${Math.floor(amt)} / ${buf.capacity}${full ? ' · <b class="bp-full">저장 공간 가득 참</b>' : ''}</span></div>
        <div class="bar buf"><i style="width:${(amt / buf.capacity) * 100}%"></i></div>`;
      if (g) {
        const n = b.assigned ?? 0;
        const st = this.gather.statusOf(b.uid);
        const node = NODE_NAME[g.node];
        bufHtml += `
        <div class="bp-row"><span>${WORK_NAME[g.output] ?? '채집'} 인원</span><span class="seg">
          <button class="btn" data-assign="-1" ${n <= 0 ? 'disabled' : ''}>−</button><b>${n} / ${g.maxWorkers}명</b><button class="btn" data-assign="1" ${n >= g.maxWorkers ? 'disabled' : ''}>+</button></span></div>
        <div class="bp-row"><span>채집 구역</span><span>반경 ${Math.round(b.workArea?.radius ?? g.workArea.defaultRadius)}m · ${node} ${this.gather.nodesIn(b, g).length}개</span></div>
        <div class="bp-row"><span>상태</span><span>${GATHER_STATUS(st, node)}</span></div>
        ${st === 'noNode' ? `<div class="bp-sub bp-full">채집 구역에 ${node}가 없음 — 일꾼이 건물 앞에서 기다린다.</div>` : ''}`;
      }
      bufHtml += `
        <div class="bp-row"><span>운반</span><span class="${haulers ? '' : 'muted'}">${haulers ? `창고 운반 일꾼 ${haulers}명이 창고로 나름` : '창고가 없어 나를 수 없음'}</span></div>
        <div class="bp-sub">창고와 달리 이 건물 일꾼이 캔 ${resName[buf.resource]}만 잠깐 쌓아 둔다. 가득 차면 일꾼이 멈추고, 창고로 나르면 다시 나간다.</div>`;
    }
    if (def.role.type === 'storage' && b.status === 'complete') {
      const items = Object.entries(b.store ?? {}).filter(([, v]) => (v ?? 0) >= 1);
      const used = items.reduce((t, [, v]) => t + (v ?? 0), 0);
      bufHtml = `
        <div class="bp-row"><span>저장</span><span>${Math.floor(used)} / ${def.role.capacity}</span></div>
        <div class="bar buf"><i style="width:${(used / def.role.capacity) * 100}%"></i></div>
        <div class="mats">${items.map(([k, v]) => `<span class="mat ok">${resName[k as ResourceId]} <b>${Math.floor(v!)}</b></span>`).join('') || '<span class="muted">비어 있음</span>'}</div>
        <div class="bp-row"><span>운반 일꾼</span><span>${def.role.haulers ?? 0}명</span></div>`;
    }
    const html = `
      <div class="bp-head">
        <span class="bp-name">${def.name}</span><span class="bp-hanja">${def.hanja ?? ''}</span>${def.variants ? `<span class="bp-var">${resolveVariant(def, b.variantId).name}</span>` : ''}
        <span class="bp-status s-${b.status}">${STATUS[b.status]}</span>
      </div>
      <div class="bp-desc">${def.description}</div>
      ${this.roadRow(b)}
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
    // 바뀐 게 있을 때만 다시 그린다 (버튼이 계속 갈아 끼워지면 누르기·hover가 끊긴다)
    if (html !== this.lastHtml) { this.body.innerHTML = html; this.lastHtml = html; }
  }
}
