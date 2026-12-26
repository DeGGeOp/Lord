import type { BuildingDef } from '../data/buildings/types';
import { BUILDING_TAGS, hasTag, menuTag } from '../data/buildingTags';
import { RES_BY_ID, type ResourceId } from '../data/resources';
import { isShown, setShown } from './visibility';

/** 건물 막대: 아래 도구 막대의 '건물' 단추 → 갈래별 건물 목록. 누르면 배치 도구가 켜진다 */
export class BuildBar {
  readonly el: HTMLDivElement;
  readonly toggleBtn: HTMLButtonElement;
  onPick: (id: string) => void = () => {};

  constructor(root: HTMLElement, bars: HTMLElement, defs: readonly BuildingDef[]) {
    const wrap = document.createElement('div');
    wrap.className = 'roadbar hanji';
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.className = 'btn'; this.toggleBtn.textContent = '건물'; this.toggleBtn.title = '집·일터·창고·우물·서당·연무장 짓기';
    this.toggleBtn.dataset.build = '1';
    wrap.appendChild(this.toggleBtn);
    bars.prepend(wrap);
    this.el = document.createElement('div');
    this.el.className = 'roadbar fortbar buildbar hanji hidden';
    root.appendChild(this.el);
    const can = defs.filter((d) => d.buildable && !d.annexOf && !hasTag(d, 'addon') && d.role.type !== 'hq');
    this.el.innerHTML = BUILDING_TAGS.map((t) => {
      const l = can.filter((d) => menuTag(d).id === t.id);
      return l.length ? `<span class="bb-group"><span class="muted">${t.name}</span>${l.map((d) => `<button class="btn" data-b="${d.id}" title="${tip(d)}">${d.name}</button>`).join('')}</span>` : '';
    }).join('');
    this.toggleBtn.addEventListener('click', () => this.show(!this.open));
    this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-b]'); if (b) this.onPick(b.dataset.b!); });
  }
  get open() { return isShown(this.el); }
  show(on: boolean) { setShown(this.el, on); this.toggleBtn.classList.toggle('on', on); }
  /** 배치 중인 건물 표시 */
  active: string | null = null;
  setActive(id: string | null) { this.active = id; this.el.querySelectorAll<HTMLElement>('[data-b]').forEach((b) => b.classList.toggle('on', b.dataset.b === id)); }
}

/** 설명과 드는 자재 */
function tip(d: BuildingDef): string {
  const sum: Partial<Record<ResourceId, number>> = {};
  for (const s of d.stages) for (const [k, v] of Object.entries(s.materials)) sum[k as ResourceId] = (sum[k as ResourceId] ?? 0) + (v ?? 0);
  const mat = Object.entries(sum).filter(([, v]) => v > 0).map(([k, v]) => `${RES_BY_ID[k as ResourceId].name} ${Math.round(v)}`).join(' · ');
  return `${d.description}${mat ? ` — ${mat}` : ''}`.replace(/"/g, '');
}
