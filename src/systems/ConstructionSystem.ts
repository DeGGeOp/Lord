import type { System } from '../core/Game';
import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { Registry } from '../core/Registry';
import { buildingStages, type BuildingDef, type StageDef } from '../data/buildings/types';
import type { ResourceId } from '../data/resources';
import { defaultWorkArea, type BuildingState } from '../entities/Building';
import { LABOR } from '../data/labor';

type Materials = Partial<Record<ResourceId, number>>;

/**
 * 건설 로직. 렌더와 무관하다.
 *
 * 규칙
 * - 단계마다 필요 노동량(work)과 자재(materials)가 있다.
 * - 노동은 반입된 자재 비율만큼만 투입된다. 자재가 30%면 노동도 30%에서 멈춘다.
 * - 노동과 자재가 모두 채워지면 다음 단계로 넘어간다. 마지막 단계 뒤는 완공.
 * - 누가 노동·자재를 넣는지(일꾼, 가상 인부, AI)는 이 시스템이 모른다.
 */
export class ConstructionSystem implements System {
  readonly name = 'construction';
  /** 단계별 자재 요구량에 곱하는 계수 (팩션 수정자 연결 지점) */
  costMultiplier = 1;

  constructor(private state: GameState, private bus: EventBus) {}

  update(_dt: number): void {}

  def(b: BuildingState): BuildingDef {
    return Registry.building(b.defId);
  }

  /** 변형(마루 목재 등)까지 반영한 공정표 */
  stages(b: BuildingState): StageDef[] {
    const st = buildingStages(this.def(b), b.variantId), p = b.podium;
    if (!p) return st;
    // 높은 기단: 기단 쌓기에 돌과 품이 더 든다
    return st.map((s) => (s.id === 'foundation' ? { ...s, work: s.work + p.work, materials: { ...s.materials, stone: (s.materials.stone ?? 0) + p.stone } } : s));
  }

  stage(b: BuildingState): StageDef | null {
    if (b.repair) return { id: 'repair', work: b.repair.work, materials: b.repair.materials };
    return this.stages(b)[b.stageIndex] ?? null;
  }
  /** 수리가 끝나면 (main: 내구도 채우기) · 수리 중 진행 (내구도를 조금씩) */
  onRepaired: (b: BuildingState) => void = () => {};
  onRepairProgress: (b: BuildingState, frac: number) => void = () => {};

  isComplete(b: BuildingState): boolean {
    return b.stageIndex >= this.stages(b).length;
  }

  /** 현재 단계에 필요한 자재 (수정자 적용 후, 정수) */
  required(b: BuildingState): Materials {
    const st = this.stage(b);
    if (!st) return {};
    const out: Materials = {};
    for (const [k, v] of Object.entries(st.materials) as [ResourceId, number][]) {
      out[k] = Math.max(1, Math.round(v * this.costMultiplier));
    }
    return out;
  }

  /** 아직 반입되지 않은 자재 */
  missing(b: BuildingState): Materials {
    const req = this.required(b);
    const out: Materials = {};
    for (const [k, v] of Object.entries(req) as [ResourceId, number][]) {
      const m = v - (b.delivered[k] ?? 0);
      if (m > 1e-6) out[k] = m;
    }
    return out;
  }

  /** 반입 자재 비율 0~1 (가장 부족한 자재 기준) */
  materialRatio(b: BuildingState): number {
    const req = this.required(b);
    let r = 1;
    for (const [k, v] of Object.entries(req) as [ResourceId, number][]) {
      // missing()과 같은 여유: 백만분의 1만큼 모자란 것은 다 찬 것으로 본다 (아니면 공사가 영영 멈춘다)
      const d = b.delivered[k] ?? 0;
      r = Math.min(r, v - d <= 1e-6 ? 1 : d / v);
    }
    return r;
  }

  /** 현재 단계 진행률 0~1 */
  stageFraction(b: BuildingState): number {
    const st = this.stage(b);
    return st ? Math.min(1, b.stageWork / st.work) : 1;
  }

  /** 전체 진행률 0~1 (노동량 가중) */
  progress(b: BuildingState): number {
    const stages = this.stages(b);
    const total = stages.reduce((a, s) => a + s.work, 0);
    let done = 0;
    stages.forEach((s, i) => {
      if (i < b.stageIndex) done += s.work;
      else if (i === b.stageIndex) done += Math.min(b.stageWork, s.work);
    });
    return total ? done / total : 1;
  }

  /** 현장에 쌓여 있는 (반입됐지만 아직 안 쓴) 자재 */
  siteStock(b: BuildingState): Materials {
    const req = this.required(b);
    const f = this.stageFraction(b);
    const out: Materials = {};
    for (const [k, v] of Object.entries(req) as [ResourceId, number][]) {
      const left = (b.delivered[k] ?? 0) - v * f;
      if (left > 1e-3) out[k] = left;
    }
    return out;
  }

  /** 자재 반입. 실제로 받은 양을 돌려준다. */
  deliver(b: BuildingState, res: ResourceId, qty: number): number {
    if (this.isComplete(b) && !b.repair) return 0;
    const need = this.missing(b)[res] ?? 0;
    const take = Math.min(need, qty);
    if (take > 0) b.delivered[res] = (b.delivered[res] ?? 0) + take;
    return take;
  }

  /** 노동 투입. 실제로 들어간 노동량을 돌려준다. */
  applyWork(b: BuildingState, amount: number, dt: number): number {
    const st = this.stage(b);
    if (!st) return 0;
    const cap = st.work * this.materialRatio(b);
    const add = Math.max(0, Math.min(amount, cap - b.stageWork));
    b.stageWork += add;

    const blocked = add < amount - 1e-9 && cap < st.work - 1e-9;
    b.stallTime = blocked ? b.stallTime + dt : 0;
    if (b.repair) {
      // 수리: 완공 상태는 그대로 (기능은 내구도만큼), 다 되면 내구도를 채운다
      this.onRepairProgress(b, Math.min(1, b.stageWork / st.work));
      if (b.stageWork >= st.work - 1e-9 && this.materialRatio(b) >= 1 - 1e-9) {
        b.repair = undefined; b.stageWork = 0; b.delivered = {}; b.stallTime = 0;
        this.onRepaired(b);
        this.bus.emit('construction:repaired', { uid: b.uid });
      }
      return add;
    }
    const wasStalled = b.status === 'stalled';
    b.status = b.stallTime > 1.2 ? 'stalled' : 'building';
    if (b.status === 'stalled' && !wasStalled) {
      this.bus.emit('construction:stalled', { uid: b.uid, missing: this.missing(b) });
    }

    if (b.stageWork >= st.work - 1e-9 && this.materialRatio(b) >= 1 - 1e-9) this.advance(b);
    return add;
  }

  private advance(b: BuildingState) {
    const stages = this.stages(b);
    const done = stages[b.stageIndex];
    b.stageIndex++;
    b.stageWork = 0;
    b.delivered = {};
    b.stallTime = 0;
    this.bus.emit('construction:stageCompleted', { uid: b.uid, stage: done.id });
    if (b.stageIndex >= stages.length) {
      b.status = 'complete';
      this.bus.emit('construction:completed', { uid: b.uid, defId: b.defId });
    } else {
      b.status = 'building';
      this.bus.emit('construction:stageStarted', { uid: b.uid, stage: stages[b.stageIndex].id });
    }
  }

  /** 개발자 옵션: 특정 단계 시작 시점으로 바로 이동 (index = stages.length 이면 완공) */
  skipTo(b: BuildingState, index: number) {
    const n = this.stages(b).length;
    b.stageIndex = Math.max(0, Math.min(index, n));
    b.stageWork = 0;
    b.delivered = {};
    b.stallTime = 0;
    b.status = b.stageIndex >= n ? 'complete' : 'building';
    this.bus.emit('construction:skipped', { uid: b.uid, stageIndex: b.stageIndex });
  }

  /**
   * 개발자 옵션: 전체 진행도(노동량 기준 0~1)로 맞춘다. 자재는 그 단계 몫을 모두 반입한 것으로 둔다.
   */
  setProgress(b: BuildingState, p: number) {
    const stages = this.stages(b);
    const total = stages.reduce((a, s) => a + s.work, 0);
    let left = Math.max(0, Math.min(1, p)) * total;
    let i = 0;
    while (i < stages.length && left >= stages[i].work - 1e-9) { left -= stages[i].work; i++; }
    b.stageIndex = i;
    b.stageWork = i < stages.length ? left : 0;
    b.delivered = i < stages.length ? { ...this.required(b) } : {};
    b.stallTime = 0;
    b.status = i >= stages.length ? 'complete' : 'building';
  }

  /** 새 건설 현장 만들기 */
  create(defId: string, x: number, z: number, rot: number, baseY: number,
    opts: { owner?: string; variantId?: string; seed?: number } = {}): BuildingState {
    const uid = this.state.newUid();
    const b: BuildingState = {
      uid, defId, owner: opts.owner ?? 'player', x, z, rot, baseY,
      stageIndex: 0, stageWork: 0, delivered: {}, workers: [], crew: LABOR.build.defaultCrew,
      status: 'building', stallTime: 0,
      variantId: opts.variantId, seed: opts.seed ?? uid,
      workArea: defaultWorkArea(defId, x, z),
    };
    this.state.buildings.push(b);
    this.bus.emit('building:placed', { uid: b.uid, defId });
    return b;
  }

  building(uid: number) { return this.state.building(uid); }

  /** 철거로 사라진 자원 (main이 장부에 잇는다) */
  onLost: (res: ResourceId, amt: number, uid: number) => void = () => {};

  remove(uid: number) {
    const i = this.state.buildings.findIndex((b) => b.uid === uid);
    if (i >= 0) {
      // 철거: 쌓여 있던 자원은 사라진다 (장부 −)
      const b = this.state.buildings[i];
      for (const bag of [b.store, b.buffer, b.surplus]) for (const [r, v] of Object.entries(bag ?? {})) if ((v ?? 0) > 0) this.onLost(r as ResourceId, v!, uid);
      this.state.buildings.splice(i, 1);
      this.bus.emit('building:removed', { uid });
    }
  }
}
