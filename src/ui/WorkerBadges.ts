import * as THREE from 'three';
import { Registry } from '../core/Registry';
import type { GameState } from '../core/GameState';
import { settings } from '../core/Settings';
import { jobOf } from '../data/buildings/types';
import type { Job, LaborSystem } from '../systems/Labor';
import { HEAD_SVG } from './WorkerSlots';
import type { WorldLabels } from './WorldLabels';

/**
 * 건물 위 작은 머리 아이콘 줄 (배정 인원 / 최대) — 생산 건물(채집 거점 등)만.
 * 기본은 인원이 모자란 건물(목표보다 적거나 한 명도 없음)에만, 설정 '항상 보이기'면 모두.
 * 누르면 그 건물 패널이 열린다. 내용은 인원이 바뀔 때만 바뀐다 (WorldLabels.set이 같은 HTML이면 건드리지 않음).
 */
export class WorkerBadges {
  private acc = 1;
  private shown = new Set<number>();

  constructor(
    private labels: WorldLabels,
    private labor: LaborSystem,
    private state: GameState,
    private topOf: (uid: number) => THREE.Vector3 | null,
  ) {}

  update(dt: number) {
    if ((this.acc += dt) < 0.3) return;
    this.acc = 0;
    const keep = new Set<number>();
    for (const b of this.state.buildings) {
      if (b.status !== 'complete') continue;
      const j = jobOf(Registry.building(b.defId));
      if (!j || j.role !== 'gather') continue;
      const job = this.labor.jobForBuilding(b);
      if (!job) continue;
      const slots = this.labor.slots(job);
      const short = slots.length < job.want || slots.length === 0;
      if (!short && !settings.workerBadgesAlways) continue;
      keep.add(b.uid);
      this.labels.set(`wb${b.uid}`, this.html(job, slots, b.uid), `wbadge hanji${short ? ' short' : ''}`, () => this.topOf(b.uid) ?? new THREE.Vector3(b.x, b.baseY + 4, b.z));
    }
    for (const uid of this.shown) if (!keep.has(uid)) this.labels.remove(`wb${uid}`);
    this.shown = keep;
  }

  private html(job: Job, slots: { arriving: boolean }[], uid: number) {
    let s = '';
    for (let i = 0; i < job.max; i++) s += `<i class="${slots[i] ? (slots[i].arriving ? 'arrive' : 'on') : ''}">${HEAD_SVG}</i>`;
    return `<span data-open="${uid}" title="${job.name} 일꾼 ${slots.length}/${job.max}명 — 눌러서 패널 열기" style="display:flex;gap:1px">${s}</span>`;
  }

  clear() { for (const uid of this.shown) this.labels.remove(`wb${uid}`); this.shown.clear(); }
}
