import { BUILDING_LOD } from '../data/renderLod';
import type { Podium } from '../entities/PodiumGeom';
import * as THREE from 'three';
import { Registry } from '../core/Registry';
import { buildingStages, pickVariant, resolveVariant, variantsOf, type BuildingDef } from '../data/buildings/types';
import { resName, type ResourceId } from '../data/resources';
import type { Ghost } from '../render/Ghost';
import type { Evaluation, Footprint, Occupancy } from '../systems/Occupancy';
import type { WorldLabels } from './WorldLabels';
import { localToWorld } from '../entities/BuildingLayout';
import { RoadLink, type LinkInfo } from '../systems/RoadLink';
import type { PlotFit } from '../systems/PlotSystem';
import { settings } from '../core/Settings';
import { ROTATION } from '../data/occupancy';
import { pointInPoly, wrapAngle } from '../core/geom';
import { hasWater } from '../world/waterSource';

const DEG = Math.PI / 180;
/** 화면에 보이는 각도 (북쪽 기준 시계 방향, 0~359°) */
export const showDeg = (rot: number) => ((Math.round(-rot / DEG) % 360) + 360) % 360;

export interface Placement {
  defId: string;
  variantId: string;
  seed: number;
  fp: Footprint;
  baseY: number;
  /** 부지 판정 (들어갈 부지 / 자동으로 만들 생산 부지) */
  fit?: PlotFit;
  /** (광산) 깎인 벽 높이 */
  wall?: number;
  /** 높은 기단 (비탈) */
  podium?: Podium;
}

/**
 * 건물 배치 모드.
 * - 고스트를 띄울 때 가중치에 따라 변형을 무작위로 고른다
 * - R / Shift+R: 설정한 단위만큼 시계 / 반시계 회전. R을 누른 채 마우스를 좌우로 → 자유 회전 (놓으면 단위로 스냅, Alt면 그대로)
 * - 부지 안이면 정면(길 쪽)으로, 길 근처면 출입구가 길을 보게 자동으로 돈다 (직접 돌리면 그 자리에서는 유지)
 * - Tab 변형 바꾸기, Esc / 우클릭 취소, 좌클릭 짓기 (Shift를 누르고 있으면 계속 짓기)
 */
export class PlacementTool {
  active = false;
  private def: BuildingDef | null = null;
  private variantId = '';
  private seed = 1;
  private rot = 0;
  private at: { x: number; z: number } | null = null;
  last: { fp: Footprint; ev: Evaluation; fit?: PlotFit } | null = null;
  /** R로 직접 돌렸는가 (아니면 부지 정면 쪽으로 입구를 자동으로 돌린다) */
  private manualRot = false;
  /** 자동 회전 맥락 (부지 id / 길 간선) — 바뀌면 직접 돌린 표시를 푼다 */
  private ctx = '';
  /** R을 누른 채 끌기 */
  private hold: { x0: number; rot0: number; dragged: boolean; ccw: boolean } | null = null;
  private px = 0;
  /** 부지 규칙 (main이 PlotSystem에 잇는다) */
  plotFit: ((fp: Footprint) => PlotFit) | null = null;
  /** 이 자리 부지 id와 그 부지에서 입구가 길을 향하는 회전 (부지 밖이면 0) */
  plotRot: ((x: number, z: number, fp: Footprint) => { plot: number; rot: number }) | null = null;
  /** 길 정렬: 이 자리에서 출입구가 길을 보는 각도와 그 길 (없으면 null) */
  roadRot: ((x: number, z: number, fp: Footprint) => { edge: number; rot: number } | null) | null = null;
  /** 강가 건물: 출입구가 가장 가까운 물을 보는 회전 (없으면 null) */
  riverRot: ((x: number, z: number, fp: Footprint) => number | null) | null = null;
  /** 강가 건물: 부두를 놓을 수 있는가 (안 되면 까닭) · 고스트 부두 미리보기 */
  riverCheck: ((fp: Footprint, ok: boolean) => string) | null = null;
  /** 광산: 마당 앞이 산 아래를 보는 회전 (산비탈이 아니면 null) */
  mineRot: ((x: number, z: number, fp: Footprint) => number | null) | null = null;
  /** 광산: 이 자리 광맥 종류(변형) — 광맥 밖이면 null */
  mineVariant: ((x: number, z: number, fp: Footprint) => string | null) | null = null;
  /** 광산: 광맥 안·광맥당 광산 수 (안 되면 까닭) */
  mineCheck: ((fp: Footprint) => string) | null = null;
  /** 건물별 추가 조건 (관아 가까이 · 관아당 개수 등 — main) → 안 되면 까닭 */
  extraCheck: ((def: BuildingDef, fp: Footprint) => string | null) | null = null;
  /** 자동 생산 부지 미리보기 */
  onFit: (fit: PlotFit | null) => void = () => {};
  onPlace: (p: Placement) => void = () => {};
  onChange: (active: boolean) => void = () => {};

  /** 입구 앞에서 본 길 연결 (RoadLink.probe) */
  linkProbe: ((x: number, z: number) => LinkInfo) | null = null;
  heightAt: (x: number, z: number) => number = () => 0;
  /** 건물별 덧붙임 안내 줄 (우물: 반경 안 가구 수·길까지 거리) */
  hint: ((fp: Footprint, fit?: PlotFit) => string) | null = null;
  private link: THREE.Line;
  /** 변형마다 지금 자리 부지에 맞는가 (안 맞는 변형은 흐리게 · Tab으로 고를 수 없다) */
  private fits = new Map<string, boolean>();
  /** 추천 자리에 띄운 고스트 (마우스를 움직이면 풀린다) — 라벨 문구 */
  private suggestNote = '';
  private suggestAt: { x: number; z: number } | null = null;

  constructor(private ghost: Ghost, private occ: Occupancy, private labels: WorldLabels) {
    this.link = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.5, gapSize: 0.3, depthTest: false, transparent: true }));
    this.link.renderOrder = 6;
    this.link.frustumCulled = false;
    ghost.group.add(this.link);
  }

  /** 입구 앞 길 연결 표시 → 라벨 문구 */
  private showLink(fp: Footprint): string {
    if (!this.linkProbe || this.def?.requiresRoad === false) { this.link.visible = false; return ''; }
    const e = fp.layout.entrance;
    const [dx, dz] = RoadLink.front(
      localToWorld(e.p[0] + e.n[0], e.p[1] + e.n[1], fp.x, fp.z, fp.rot),
      localToWorld(e.p[0] + e.n[0] * 2, e.p[1] + e.n[1] * 2, fp.x, fp.z, fp.rot),
      (x, z) => fp.core.some((p) => pointInPoly(x, z, p)));
    const info = this.linkProbe(dx, dz);
    if (!info.near) { this.link.visible = false; return ' · <i class="nolink">길 없음</i>'; }
    const y = (x: number, z: number) => this.heightAt(x, z) + 0.3;
    this.link.geometry.setFromPoints([new THREE.Vector3(dx, y(dx, dz), dz), new THREE.Vector3(info.near[0], y(info.near[0], info.near[1]), info.near[1])]);
    this.link.computeLineDistances();
    (this.link.material as THREE.LineDashedMaterial).color.set(info.connected ? 0x9be08a : 0xe8a060);
    this.link.visible = true;
    return info.connected ? ' · 길과 연결됨' : ` · <i class="nolink">길과 연결되지 않음 (${info.dist.toFixed(0)}m)</i>`;
  }

  start(defId: string) {
    this.def = Registry.building(defId);
    this.manualRot = false;
    this.ctx = '';
    this.hold = null;
    this.newRoll();
    this.active = true;
    this.onChange(true);
    this.refresh();
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    this.ghost.hide();
    this.labels.remove('ghost');
    this.last = null;
    this.onFit(null);
    this.onChange(false);
  }

  private newRoll() {
    if (!this.def) return;
    this.seed = 1 + Math.floor(Math.random() * BUILDING_LOD.looks);
    this.variantId = pickVariant(this.def, Math.random()).id;
  }

  /** true면 처리한 키 */
  key(e: KeyboardEvent): boolean {
    if (!this.active || !this.def) return false;
    if (e.code === 'KeyR') {
      e.preventDefault();
      if (!e.repeat && !this.hold) this.hold = { x0: this.px, rot0: this.rot, dragged: false, ccw: e.shiftKey };
      return true;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (this.def.structure === 'mine') return true;
      const list = variantsOf(this.def);
      const i = list.findIndex((v) => v.id === this.variantId);
      // 부지에 안 맞는 변형은 건너뛴다 (다 안 맞으면 차례대로)
      const okAny = list.some((v) => this.fits.get(v.id) !== false);
      for (let k = 1; k <= list.length; k++) {
        const v = list[(i + (e.shiftKey ? list.length - k : k)) % list.length];
        if (!okAny || this.fits.get(v.id) !== false) { this.variantId = v.id; break; }
      }
      this.refresh();
      return true;
    }
    if (e.code === 'Escape') {
      this.cancel();
      return true;
    }
    return false;
  }

  /** 설정 단위 (라디안, 0 = 자유) */
  private get unit() { return settings.rotStep * DEG; }

  /** 키를 놓음: R을 끌지 않았으면 한 단위, 끌었으면 단위로 스냅 (Alt면 그대로) */
  keyup(e: KeyboardEvent): boolean {
    if (!this.active || e.code !== 'KeyR' || !this.hold) return false;
    const h = this.hold;
    this.hold = null;
    const u = this.unit;
    if (!h.dragged) {
      const step = u || ROTATION.freeKeyStep * DEG;
      // 시계 = 위에서 볼 때 각이 줄어드는 쪽. 단위 격자에 맞춘다
      const k = Math.round(this.rot / step) + (h.ccw ? 1 : -1);
      this.rot = wrapAngle(u ? k * step : this.rot + (h.ccw ? step : -step));
    } else if (u && !e.altKey) this.rot = wrapAngle(Math.round(this.rot / u) * u);
    this.manualRot = true;
    this.refresh();
    return true;
  }

  /** 화면 좌표 (R 끌기 회전) */
  pointer(clientX: number) {
    this.px = clientX;
    if (!this.active || !this.hold) return;
    const dx = clientX - this.hold.x0;
    if (Math.abs(dx) > 2) this.hold.dragged = true;
    if (!this.hold.dragged) return;
    this.rot = wrapAngle(this.hold.rot0 - dx * ROTATION.dragPerPx * DEG);
    this.manualRot = true;
    this.refresh();
  }

  get angle() { return this.rot; }
  /** 지금 고스트의 변형 id */
  get variant() { return this.variantId; }

  move(p: THREE.Vector3 | null) {
    if (!this.active) return;
    const at = p ? { x: Math.round(p.x * 2) / 2, z: Math.round(p.z * 2) / 2 } : null;
    // 추천 자리 고스트: 마우스를 조금 움직여서는 풀리지 않는다 (화면 밖에서 들어온 첫 움직임 무시)
    if (this.suggestAt && at && Math.hypot(at.x - this.suggestAt.x, at.z - this.suggestAt.z) < 3) return;
    this.suggestAt = null;
    this.suggestNote = '';
    this.at = at;
    this.refresh();
  }

  /** 추천 자리에 고스트를 띄운다 (안채를 놓은 뒤 사랑채 — 옮기거나 돌리거나 Esc로 나중에) */
  suggest(x: number, z: number, rot: number, note: string) {
    if (!this.active) return;
    this.at = { x, z };
    this.suggestAt = { x, z };
    this.rot = rot;
    this.manualRot = true;
    this.suggestNote = note;
    this.refresh();
  }

  /** 변형 하나의 자재 합 · 수용 인원 (고스트 라벨) */
  private costLine(): string {
    if (!this.def) return '';
    const v = resolveVariant(this.def, this.variantId);
    const tot: Partial<Record<ResourceId, number>> = {};
    for (const st of buildingStages(this.def, this.variantId)) for (const [k, n] of Object.entries(st.materials) as [ResourceId, number][]) tot[k] = (tot[k] ?? 0) + n;
    const mats = Object.entries(tot).map(([k, n]) => `${resName(k)} ${n}`).join(' · ');
    const cap = this.def.role?.type === 'housing' ? `수용 ${v.capacity ?? this.def.role.capacity}명 · ` : '';
    return `<span>${cap}자재 ${mats}</span>`;
  }

  click(shift: boolean) {
    if (!this.active || !this.def || !this.last) return;
    if (!this.last.ev.ok) return;
    this.onPlace({ defId: this.def.id, variantId: this.variantId, seed: this.seed, fp: this.last.fp, baseY: this.last.ev.baseY, fit: this.last.fit, wall: this.last.ev.wall, podium: this.last.ev.podium });
    if (shift) {
      this.newRoll();
      this.refresh();
    } else this.cancel();
  }

  private refresh() {
    if (!this.active || !this.def) return;
    this.ghost.setModel(this.def, this.variantId, this.seed);
    if (!this.at) { this.ghost.hide(); return; }
    let fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
    // 자동 회전: 부지 안이면 정면(길 쪽), 아니면 가까운 길을 보게 — 그 맥락에서 R로 직접 돌리면 유지
    const mine = this.def.structure === 'mine';
    if (mine) {
      // 광산: 발밑 광맥 종류가 곧 변형 (Tab 없음) · 마당 앞이 산 아래를 보게 (R로 돌리면 그 자리에서 유지)
      const vv = this.mineVariant?.(this.at.x, this.at.z, fp) ?? null;
      if (vv && vv !== this.variantId) {
        this.variantId = vv;
        this.ghost.setModel(this.def, this.variantId, this.seed);
        fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
      }
    }
    if (!this.hold?.dragged && mine) {
      const want = this.mineRot?.(this.at.x, this.at.z, fp) ?? null;
      const ctx = want !== null ? `m${Math.round(this.at.x / 6)},${Math.round(this.at.z / 6)}` : '';
      if (ctx !== this.ctx) { this.ctx = ctx; this.manualRot = false; }
      if (want !== null && !this.manualRot && Math.abs(wrapAngle(want - this.rot)) > 1e-4) {
        this.rot = want;
        fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
      }
    } else if (!this.hold?.dragged && this.def.riverside) {
      // 강가 건물: 부두가 가장 가까운 물 쪽을 보게 (R로 돌리면 그 자리에서 유지)
      const want = this.riverRot?.(this.at.x, this.at.z, fp) ?? null;
      const ctx = want !== null ? `w${Math.round(this.at.x / 6)},${Math.round(this.at.z / 6)}` : '';
      if (ctx !== this.ctx) { this.ctx = ctx; this.manualRot = false; }
      if (want !== null && !this.manualRot && Math.abs(wrapAngle(want - this.rot)) > 1e-4) {
        this.rot = want;
        fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
      }
    } else if (!this.hold?.dragged) {
      const pr = this.plotRot?.(this.at.x, this.at.z, fp);
      const rr = !pr?.plot && settings.roadSnap ? this.roadRot?.(this.at.x, this.at.z, fp) ?? null : null;
      const ctx = pr?.plot ? `p${pr.plot}` : rr ? `r${rr.edge}` : '';
      if (ctx !== this.ctx) { this.ctx = ctx; this.manualRot = false; }
      const want = pr?.plot ? pr.rot : rr?.rot;
      if (want !== undefined && !this.manualRot && Math.abs(wrapAngle(want - this.rot)) > 1e-4) {
        this.rot = want;
        fp = this.occ.footprint(this.def, this.variantId, this.seed, this.at.x, this.at.z, this.rot);
      }
    }
    let ev = this.occ.evaluate(fp, -1, { podium: true });
    const fit = this.plotFit ? this.plotFit(fp) : undefined;
    if (ev.ok && fit && !fit.ok) ev = { ...ev, ok: false, reason: fit.reason };
    // 우물: 물이 나오는 자리인가 (지금은 늘 참 — 나중에 수맥)
    if (ev.ok && this.def.needsWater && !hasWater(fp.x, fp.z)) ev = { ...ev, ok: false, reason: '물이 나오지 않는 자리' };
    if (mine && this.mineCheck) {
      // 광맥 밖이면 그 까닭이 먼저 (산비탈·깎기 높이보다)
      const why = this.mineCheck(fp);
      if (why) ev = { ...ev, ok: false, reason: why };
    }
    if (ev.ok && this.extraCheck) {
      const why = this.extraCheck(this.def, fp);
      if (why) ev = { ...ev, ok: false, reason: why };
    }
    // 길 연결이 꼭 있어야 하는 건물 (def.roadMandatory — 서당·연무장)
    if (ev.ok && this.def.roadMandatory && this.linkProbe) {
      const e = fp.layout.entrance;
      const [dx, dz] = RoadLink.front(
        localToWorld(e.p[0] + e.n[0], e.p[1] + e.n[1], fp.x, fp.z, fp.rot),
        localToWorld(e.p[0] + e.n[0] * 2, e.p[1] + e.n[1] * 2, fp.x, fp.z, fp.rot),
        (x, z) => fp.core.some((p) => pointInPoly(x, z, p)));
      if (!this.linkProbe(dx, dz).connected) ev = { ...ev, ok: false, reason: '길과 연결해야 지을 수 있음' };
    }
    if (this.def.riverside && this.riverCheck) {
      const why = this.riverCheck(fp, ev.ok);
      if (why && ev.ok) ev = { ...ev, ok: false, reason: why };
    }
    // 변형마다 부지에 맞는지 (여러 변형 + 부지 안일 때만)
    this.fits.clear();
    const variants = variantsOf(this.def);
    if (variants.length > 1 && this.plotFit && fit?.plot) {
      for (const vv of variants) {
        if (vv.id === this.variantId) { this.fits.set(vv.id, fit.ok); continue; }
        const f2 = this.occ.footprint(this.def, vv.id, this.seed, this.at.x, this.at.z, this.rot);
        this.fits.set(vv.id, this.plotFit(f2).ok);
      }
    }
    this.onFit(ev.ok && fit?.auto ? fit : null);
    this.last = { fp, ev, fit };
    this.ghost.update(fp, ev);
    const v = resolveVariant(this.def, this.variantId);
    const many = variantsOf(this.def).length > 1 && !mine;
    const vlist = many && this.fits.size
      ? `<span class="vlist">${variants.map((x) => `<i class="${x.id === v.id ? 'on' : this.fits.get(x.id) === false ? 'off' : ''}">${x.name}</i>`).join('')}</span>` : '';
    const html = `<b>${mine ? v.name : this.def.name}${many ? ` · ${v.name}` : ''}</b>`
      + (this.suggestNote ? `<span class="suggest">${this.suggestNote}</span>` : '')
      + this.costLine() + (ev.podium ? `<span class="suggest">높은 기단 ${ev.podium.h.toFixed(1)}m · 석재 +${ev.podium.stone}</span>` : '') + vlist
      + `<span>${ev.ok ? (fit?.auto ? `클릭해서 짓기 · ${fit.autoType === 'public' ? '공공' : '생산'} 부지 자동` : '클릭해서 짓기') : ev.reason}${this.showLink(fp)}${many ? ' · Tab 변형' : ''} · R 회전 · Esc 취소</span>`
      + (this.hint ? this.hint(fp, fit) : '')
      + `<span class="ang">${showDeg(this.rot)}°${settings.rotStep ? '' : ' 자유'}${this.ctx && !this.manualRot ? (this.ctx[0] === 'p' ? ' · 부지 정면' : this.ctx[0] === 'w' ? ' · 물 쪽' : this.ctx[0] === 'm' ? ' · 산 아래 쪽' : ' · 길 정렬') : ''}</span>`;
    const pos = new THREE.Vector3(fp.x, ev.baseY + 6, fp.z);
    this.labels.set('ghost', html, ev.ok ? 'ghost' : 'ghost bad', () => pos);
  }
}
