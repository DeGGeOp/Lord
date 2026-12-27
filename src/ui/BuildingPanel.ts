import type { FactionController } from '../systems/FactionController';
import { Registry } from '../core/Registry';
import { bufferOf, gatherOf, resolveVariant, storageOf } from '../data/buildings/types';
import { CATEGORY_NAME, PACKAGING, PACKAGING_ORDER, packagingOf, RES_BY_ID, RESOURCES, type ResourceId } from '../data/resources';
import { STAGE_INFO } from '../data/stages';
import type { BuildingState } from '../entities/Building';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import type { GatherStatus, GatherSystem } from '../systems/GatherSystem';
import type { PitSystem } from '../systems/PitSystem';
import { pitDepleted, PIT_DONE } from '../entities/Pit';
import { FOREST } from '../data/forestry';
import { ORES, veinBand } from '../data/ores';
import type { Stockpile } from '../systems/Stockpile';
import type { LaborSystem } from '../systems/Labor';
import { laborClick, laborHtml } from './LaborUI';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<ResourceId, string>;
const STATUS: Record<BuildingState['status'], string> = { building: '건설 중', stalled: '자재 부족', complete: '완공' };
const WORK_NAME: Partial<Record<ResourceId, string>> = { stone: '채석', wood: '벌목', clay: '흙 파기', meat: '사냥', fish: '낚시', ore_copper: '채광', ore_iron: '채광', ore_gold: '채광' };
const GATHER_STATUS = (s: GatherStatus, work: string) => ({
  none: '<span class="muted">일꾼을 배정하세요</span>',
  working: `${work} 중`,
  hauling: '운반 중',
  full: '<b class="bp-full">대기: 가득 참</b>',
  storeFull: '<b class="bp-full">대기: 창고 가득 참</b>',
  noNode: '<b class="bp-full">대기: 나무 없음</b>',
  noPit: '<b class="bp-full">대기: 구덩이 없음</b>',
  pitBuild: '구덩이 공사 중',
  pitWood: '<b class="bp-full">대기: 계단 목재 부족</b>',
  depleted: '<b class="bp-full">대기: 구덩이 고갈</b>',
  noSoil: '<b class="bp-full">대기: 채취 구역의 흙이 다했음</b>',
  noGame: '<b class="bp-full">대기: 사냥할 짐승이 없음</b>',
  noFish: '<b class="bp-full">대기: 이 구역에 물고기가 없음</b>',
  veinOut: '<b class="bp-full">광맥 고갈</b>',
  noVein: '<b class="bp-full">광맥 없음</b>',
}[s]);

/** 건물을 클릭하면 뜨는 정보 패널 */
export class BuildingPanel {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private acc = 0;
  onClose: () => void = () => {};
  private uid = -1;
  /** 배정할 사람 목록을 연 상태 */
  private pick = { picking: false };
  private lastHtml = '';
  /** 우물 정보 (main이 WaterSystem으로 잇는다) */
  wellInfo: ((b: BuildingState) => { radius: number; users: number; spots: number; busy: number; queue: number; road: number }) | null = null;

  constructor(root: HTMLElement, private construction: ConstructionSystem, private gather: GatherSystem, private stock: Stockpile, private labor: LaborSystem, private cmd: FactionController) {
    this.el = document.createElement('div');
    this.el.className = 'bpanel hanji hidden';
    this.el.innerHTML = `<span class="close" title="닫기 (Esc)">✕</span><div class="body"></div>`;
    this.body = this.el.querySelector('.body')!;
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose());
    // 본문은 0.12초마다 다시 그려지므로 버튼 이벤트는 위임 + pointerdown으로 받는다
    this.body.addEventListener('pointerdown', (e) => {
      const job = this.labor.jobForUid(this.uid);
      if (laborClick(e, this.labor, this.cmd, job, this.pick)) this.acc = 1;
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'area') this.onEditArea(this.uid);
      if (act === 'pit') this.onPlacePit(this.uid);
      const fz = (e.target as HTMLElement).closest<HTMLElement>('[data-fishz]')?.dataset.fishz;
      if (fz !== undefined) { this.cmd.setFishZone(this.uid, Number(fz)); this.acc = 1; }
      const pr = (e.target as HTMLElement).closest<HTMLElement>('[data-prio]')?.dataset.prio;
      if (pr) { this.cmd.setPriority(this.uid, pr === 'normal' ? undefined : pr as 'high' | 'low'); this.acc = 1; }
      const xe = (e.target as HTMLElement).closest<HTMLElement>('[data-x-act]');
      if (xe && this.onExtra) { this.onExtra(xe.dataset, this.uid); this.acc = 1; }
    });
    root.appendChild(this.el);
  }

  show(b: BuildingState | undefined) {
    if (b?.uid !== this.uid) this.pick.picking = false;
    this.el.classList.toggle('hidden', !b);
    this.acc = 1;
  }

  /** 시설별 덧붙임 칸 (서당 훈장·학생, 연무장 훈련생 — main이 잇는다) · 그 안 단추 (data-x-act) */
  extra: ((b: BuildingState) => string) | null = null;
  onExtra: ((d: DOMStringMap, uid: number) => void) | null = null;

  /** 채석 구덩이 (main이 넣는다) */
  pits: PitSystem | null = null;
  /** 벌목 구역 설정 / 구덩이 놓기 버튼 */
  onEditArea: (uid: number) => void = () => {};
  onPlacePit: (uid: number) => void = () => {};

  /**
   * 창고 패널: 전체 사용량 큰 막대 + 자원마다 아이콘·이름·눈금 5칸 막대·"약 n" (10 단위 반올림, 10 미만은 "조금").
   * 자재 창고는 포장 종류별로 묶는다 (포대·궤짝·묶음), 식량 창고는 그대로 나열. 정확한 수는 HUD 툴팁.
   */
  private storeGlance(b: BuildingState, sr: NonNullable<ReturnType<typeof storageOf>>, used: number): string {
    const approx = (v: number) => (v < 0.5 ? '없음' : v < 10 ? '조금' : `약 ${Math.round(v / 10) * 10}`);
    const row = (id: ResourceId) => {
      const amt = b.store?.[id] ?? 0;
      const cap = this.stock.capOf(b, id);
      const f = cap > 0 ? amt / cap : 0;
      const n = amt < 0.5 ? 0 : Math.max(1, Math.min(5, Math.round(f * 5)));
      const seg = Array.from({ length: 5 }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('');
      return `<div class="st-row"><span class="st-ic">${RES_BY_ID[id].icon}</span><span class="st-nm">${resName[id]}</span><span class="st-seg">${seg}</span><small class="${amt < 0.5 ? 'muted' : ''}">${approx(amt)}</small></div>`;
    };
    const pct = Math.round((used / sr.capacity) * 10) * 10;
    const head = `
      <div class="st-total"><span>전체 사용량</span><b>${used < 0.5 ? '비어 있음' : `전체의 약 ${Math.max(pct, 10)}%`}</b></div>
      <div class="bar st-big"><i style="width:${Math.min(100, (used / sr.capacity) * 100)}%"></i></div>`;
    const ids = (Object.keys(sr.caps ?? {}) as ResourceId[]).filter((id) => id !== 'coin' || (b.store?.coin ?? 0) >= 1);
    let body = '';
    if (sr.accepts?.includes('material')) {
      for (const pk of PACKAGING_ORDER) {
        const list = ids.filter((id) => packagingOf(id) === pk);
        if (!list.length) continue;
        body += `<div class="st-grp"><span>${PACKAGING[pk].name}</span><small>${PACKAGING[pk].desc}</small></div>${list.map(row).join('')}`;
      }
      const rest = ids.filter((id) => !packagingOf(id));
      if (rest.length) body += rest.map(row).join('');
    } else body = ids.map(row).join('');
    return `${head}${sr.accepts ? `<div class="bp-sub">${sr.accepts.map((c) => CATEGORY_NAME[c]).join('·')}만 받는다 · 정확한 수는 화면 위 자원 줄 툴팁</div>` : ''}<div class="st-list">${body}</div>`;
  }

  private lumberRows(b: BuildingState, g: NonNullable<ReturnType<typeof gatherOf>>, st: GatherStatus) {
    const wa = b.workArea ?? { center: [b.x, b.z], radius: g.workArea?.defaultRadius ?? 25 };
    const far = Math.hypot(wa.center[0] - b.x, wa.center[1] - b.z) - wa.radius > FOREST.area.farDist;
    const n = this.gather.nodesIn(b, g).length;
    return `
        <div class="bp-row"><span>벌목 구역</span><span>반경 ${Math.round(wa.radius)}m · 벨 나무 ${n}그루</span></div>
        ${far ? '<div class="bp-sub bp-full">구역이 벌목장에서 멀어서 운반 시간이 깁니다.</div>' : ''}
        ${st === 'noNode' ? '<div class="bp-sub bp-full">벌목 구역에 나무가 없음 — 구역을 옮기거나 넓히세요.</div>' : ''}
        <div class="bp-row"><span></span><span><button class="btn" data-act="area">벌목 구역 설정</button></span></div>`;
  }

  private soilRows(b: BuildingState, g: NonNullable<ReturnType<typeof gatherOf>>, st: GatherStatus) {
    const wa = b.workArea ?? { center: [b.x, b.z], radius: g.workArea?.defaultRadius ?? 16 };
    const far = Math.hypot(wa.center[0] - b.x, wa.center[1] - b.z) - wa.radius > FOREST.area.farDist;
    const s = this.gather.soilInfo(b, g);
    return `
        <div class="bp-row"><span>구역</span><span>반경 ${Math.round(wa.radius)}m · 팔 수 있는 칸 ${s.cells}${s.bad ? ` · 제외 ${s.bad}` : ''}</span></div>
        <div class="bp-row"><span>남은 흙</span><span>${Math.floor(s.left)} · 판 칸 ${s.dug}</span></div>
        ${far ? '<div class="bp-sub bp-full">구역이 흙채취장에서 멀어서 운반 시간이 깁니다.</div>' : ''}
        ${st === 'noSoil' || !s.cells ? '<div class="bp-sub bp-full">채취 구역의 흙이 다했음 — 구역을 옮기거나 넓히세요.</div>' : ''}
        <div class="bp-row"><span></span><span><button class="btn" data-act="area">채취 구역 설정</button></span></div>`;
  }

  private huntRows(b: BuildingState, g: NonNullable<ReturnType<typeof gatherOf>>, st: GatherStatus) {
    const wa = b.workArea ?? { center: [b.x, b.z], radius: g.workArea?.defaultRadius ?? 45 };
    const zs = this.gather.huntZones(b, g);
    const rows = zs.map((z) => {
      const n = Object.values(z.pop).reduce((a, p) => a + (p.extinctAt !== undefined ? 0 : Math.floor(p.n)), 0);
      const c = Object.values(z.pop).reduce((a, p) => a + p.cap, 0);
      return `<div class="bp-row"><span>· ${z.name}</span><span>짐승 ${n}/${c}</span></div>`;
    }).join('');
    return `
        <div class="bp-row"><span>사냥 구역</span><span>반경 ${Math.round(wa.radius)}m · 짐승 구역 ${zs.length}곳</span></div>
        ${rows}
        ${st === 'noGame' || !zs.length ? '<div class="bp-sub bp-full">가까운 짐승 구역에 잡을 짐승이 없음 — 구역을 옮기거나 시간이 지나 다시 늘기를 기다리세요.</div>' : ''}
        <div class="bp-sub">짐승 수는 '동물' 오버레이로 본다. 맞힐 때만 그 구역 짐승이 한 마리 준다.</div>
        <div class="bp-row"><span></span><span><button class="btn" data-act="area">사냥 구역 설정</button></span></div>`;
  }

  private fishRows(b: BuildingState, st: GatherStatus) {
    const z = this.gather.fishZone(b);
    if (!z) return '<div class="bp-sub bp-full">닿는 강 구간이 없음</div>';
    let n = 0, cap = 0, dead = 0;
    for (const p of Object.values(z.pop)) { cap += p.cap; if (p.extinctAt !== undefined) dead++; else n += Math.floor(p.n); }
    const ratio = cap > 0 ? n / cap : 0;
    const all = dead === Object.keys(z.pop).length;
    const col = all ? '#8a8a8a' : ratio >= 0.66 ? '#3d8a3a' : ratio >= 0.4 ? '#b59a1c' : ratio >= 0.2 ? '#c8702a' : '#b8362a';
    const day = z.taken.reduce((a, t) => a + t[2], 0);
    const choices = this.gather.fishChoices(b);
    const btns = choices.map((c) => `<button class="btn${c.id === z.id ? ' on' : ''}" data-fishz="${c.id}">${c.name}</button>`).join(' ');
    return `
        <div class="bp-row"><span>낚시 구역</span><span>${z.name} · <b style="color:${col}">물고기 ${n}/${cap}</b>${all ? ' · 멸종' : ''}</span></div>
        <div class="bp-row"><span>최근 하루</span><span>이 구간에서 ${day}마리 잡힘</span></div>
        ${st === 'noFish' ? '<div class="bp-sub bp-full">이 구간에 잡을 물고기가 없음 — 이웃 구간으로 바꾸거나 다시 늘기를 기다리세요.</div>' : ''}
        ${choices.length > 1 ? `<div class="bp-row"><span>구간 바꾸기</span><span>${btns}</span></div>` : ''}
        <div class="bp-sub">물고기 수는 '물고기' 오버레이로 본다. 걸려 올라올 때만 그 구간 물고기가 한 마리 준다.</div>`;
  }

  /** 광산: 광맥 종류·남은 매장량 (막대 + 숫자) · 최근 하루 채광량 · 광부마다 상태 */
  private mineRows(b: BuildingState, st: GatherStatus) {
    const v = b.mine ? this.gather.veinOf(b.mine.vein) : undefined;
    if (!v) return `<div class="bp-sub bp-full">이 광산의 광맥을 찾을 수 없습니다.</div>`;
    const o = ORES[v.ore];
    const day = Math.floor(this.gather.now());
    const today = b.mine?.day && b.mine.day[0] === day ? b.mine.day[1] : 0;
    const yday = b.mine?.day && b.mine.day[0] === day - 1 ? b.mine.day[1] : b.mine?.last ?? 0;
    const ws = this.gather.minersOf(b.uid);
    const rows = ws.map((w, i) => `<span class="mstat ${w.cls}">${i + 1}. ${w.text}</span>`).join('');
    return `
        <div class="bp-row"><span>광맥</span><span><b style="color:#${o.overlay.toString(16).padStart(6, '0')}">${o.icon}</b> ${o.name} 광맥 · ${veinBand(v.left, v.max)}</span></div>
        <div class="bp-row"><span>남은 매장량</span><span>${Math.floor(v.left)} / ${v.max}</span></div>
        <div class="bar"><i style="width:${(v.left / Math.max(1, v.max)) * 100}%"></i></div>
        <div class="bp-row"><span>채광량</span><span>오늘 ${Math.floor(today)} · 어제 ${Math.floor(yday)}</span></div>
        ${ws.length ? `<div class="bp-row"><span>광부</span><span class="mstats">${rows}</span></div>` : ''}
        ${st === 'veinOut' ? '<div class="bp-sub bp-full">광맥 고갈 — 다시 생기지 않습니다. 광부를 풀어 다른 일에 쓰세요.</div>' : ''}`;
  }

  private pitRows(b: BuildingState, st: GatherStatus) {
    const p = this.pits?.of(b);
    if (!p) return `
        <div class="bp-sub bp-full">채석 구덩이를 지어야 합니다.</div>
        <div class="bp-row"><span></span><span><button class="btn" data-act="pit">구덩이 놓기</button></span></div>`;
    const P = this.pits!;
    const done = p.stage >= PIT_DONE;
    const pst = !done ? `건설 중 · ${P.stageName(p)} ${Math.floor(P.progress(p) * 100)}%` : pitDepleted(p) ? '<b class="bp-full">고갈</b>' : '채굴 중';
    const left = Math.max(0, p.reserve - p.mined);
    return `
        <div class="bp-row"><span>채석 구덩이</span><span>${pst}</span></div>
        <div class="bp-row"><span>남은 매장량</span><span>${Math.floor(left)} / ${p.reserve} · 깊이 ${P.depthOf(p).toFixed(1)}m</span></div>
        <div class="bar"><i style="width:${(left / p.reserve) * 100}%"></i></div>
        ${st === 'depleted' ? '<div class="bp-sub bp-full">구덩이 고갈 — 새 구덩이를 놓으세요.</div>' : ''}
        ${st === 'pitWood' ? '<div class="bp-sub bp-full">발판 계단에 목재가 필요합니다 (창고).</div>' : ''}
        <div class="bp-row"><span></span><span><button class="btn" data-act="pit">구덩이 다시 놓기</button></span></div>`;
  }

  /** 길 연결 (main이 RoadLink로 채운다): 연결 여부·효율 배율 */
  roadInfo: (b: BuildingState) => { connected: boolean; cut?: boolean; efficiency: number; required: boolean } = () => ({ connected: true, efficiency: 1, required: false });

  /** 운반 우선순위 (높음/보통/낮음) — 건설 현장·생산 건물 */
  private prioRow(b: BuildingState) {
    const p = b.priority ?? 'normal';
    const btn = (id: string, t: string) => `<button class="btn${p === id ? ' on' : ''}" data-prio="${id}">${t}</button>`;
    return `<div class="bp-row"><span>운반 우선순위</span><span class="seg">${btn('high', '높음')}${btn('normal', '보통')}${btn('low', '낮음')}</span></div>`;
  }

  /** 다른 세력 거점 (도적 산채): 볼 수만 있는 줄들 (main이 잇는다) */
  denInfo: ((b: BuildingState) => string) | null = null;
  /** 나루: 배·줄·사공 형편 (systems/FerrySystem) */
  ferryInfo: ((b: BuildingState) => string) | null = null;
  /** 내구도 (systems/CombatSystem): 비율 · 수리 중 진행 */
  hpInfo: (b: BuildingState) => { ratio: number; hp: number; max: number; repair: number | null; eff: number } | null = () => null;
  private hpRow(b: BuildingState) {
    const h = this.hpInfo(b);
    if (!h || b.status !== 'complete') return '';
    const bar = `<span class="bar hp"><i style="width:${Math.round(h.ratio * 100)}%"></i></span>`;
    const tail = h.ratio >= 1 ? '' : `<div class="bp-row"><span>부서짐</span><span>기능 ${Math.round(h.eff * 100)}% · ${h.repair != null ? `<b>수리 중 ${Math.round(h.repair * 100)}%</b>` : '적이 물러나면 수리'}</span></div>`;
    return `<div class="bp-row"><span>내구도</span><span>${bar} ${Math.round(h.hp)}/${Math.round(h.max)}</span></div>${tail}`;
  }

  private roadRow(b: BuildingState) {
    const r = this.roadInfo(b);
    if (!r.required) return '';
    return r.connected
      ? `<div class="bp-row"><span>길</span><span>연결됨</span></div>`
      : `<div class="bp-row"><span>길</span><span class="bp-full">${r.cut ? '물에 끊김 (다리나 나루 필요)' : '연결되지 않음'} · 일꾼 맨땅 속도 · 효율 ${Math.round(r.efficiency * 100)}%</span></div>`;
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
      return `<li class="${done ? 'done' : cur ? 'cur' : ''}"><span class="no">${i + 1}</span>${info.name}${pct}</li>`;
    }).join('');
    const mats = Object.entries(req).map(([k, need]) => {
      const have = Math.min(need!, b.delivered[k as ResourceId] ?? 0);
      const ok = have >= need! - 1e-6;
      return `<span class="mat ${ok ? 'ok' : ''}">${resName[k as ResourceId]} <b>${Math.floor(have)}</b>/${need}</span>`;
    }).join('') || '<span class="muted">필요 없음</span>';
    const stage = c.stage(b);
    // 임시 저장 (채석장 헛간 등)
    const buf = bufferOf(def, b.variantId);
    let bufHtml = '';
    const g = gatherOf(def);
    if (buf) {
      const amt = b.buffer?.[buf.resource] ?? 0;
      const full = amt >= buf.capacity - 1e-6;
      const haulers = this.stock.stores().reduce((a, s) => a + this.labor.countAt('haul', s.uid), 0);
      const storeFull = full && !this.stock.anySpace(buf.resource);
      bufHtml = `
        <div class="bp-row"><span>임시 저장 (${resName[buf.resource]})</span><span>${Math.floor(amt)} / ${buf.capacity}${full ? ` · <b class="bp-full">${storeFull ? '보관할 곳이 없음' : '저장 공간 가득 참'}</b>` : ''}</span></div>
        <div class="bar buf"><i style="width:${(amt / buf.capacity) * 100}%"></i></div>`;
      if (g) {
        const st = this.gather.statusOf(b.uid);
        const job = this.labor.jobForBuilding(b);
        bufHtml += `
        ${job ? laborHtml(this.labor, job, this.pick.picking, `${WORK_NAME[g.output] ?? '채집'} 인원`) : ''}
        ${g.node === 'tree' ? this.lumberRows(b, g, st) : g.node === 'soil' ? this.soilRows(b, g, st) : g.node === 'game' ? this.huntRows(b, g, st) : g.node === 'fish' ? this.fishRows(b, st) : g.node === 'ore' ? this.mineRows(b, st) : this.pitRows(b, st)}
        <div class="bp-row"><span>상태</span><span>${GATHER_STATUS(st, WORK_NAME[g.output] ?? '채집')}</span></div>`;
      }
      bufHtml += `
        <div class="bp-row"><span>운반</span><span class="${haulers ? '' : 'muted'}">${haulers ? `창고 운반 일꾼 ${haulers}명이 창고로 나름` : '창고가 없어 나를 수 없음'}</span></div>
        ${this.prioRow(b)}
        <div class="bp-sub">창고와 달리 이 건물 일꾼이 캔 ${resName[buf.resource]}만 잠깐 쌓아 둔다. 가득 차면 일꾼이 멈추고, 창고로 나르면 다시 나간다.</div>`;
    }
    if (def.role.type === 'ferry' && this.ferryInfo) {
      const job = b.status === 'complete' ? this.labor.jobForBuilding(b) : null;
      bufHtml = (job ? laborHtml(this.labor, job, this.pick.picking, '사공') : '') + this.ferryInfo(b);
    }
    if (def.role.type === 'den' && this.denInfo) bufHtml = this.denInfo(b);
    if (def.role.type === 'well' && b.status === 'complete' && this.wellInfo) {
      const w = this.wellInfo(b);
      bufHtml = `
        <div class="bp-row"><span>${b.plot != null ? '집안 우물' : '공용 우물'}</span><span>반경 ${Math.round(w.radius)}m · 쓰는 집 ${w.users}가구</span></div>
        <div class="bp-row"><span>물 긷는 자리</span><span>${w.busy} / ${w.spots}${w.queue ? ` · 차례 기다림 ${w.queue}명` : ''}</span></div>
        ${b.plot == null && w.road > 8 ? `<div class="bp-sub">공용 우물은 길에서 가까울수록 좋다 (가장 가까운 길 ${Math.round(w.road)}m)</div>` : ''}`;
    }
    const sr = storageOf(def);
    if (sr && b.status === 'complete') {
      const items = Object.entries(b.store ?? {}).filter(([, v]) => (v ?? 0) >= 1);
      const used = items.reduce((t, [, v]) => t + (v ?? 0), 0);
      const temp = def.role.type !== 'storage';
      // 진짜 창고(자재·식량): 한눈에 보는 대략적인 보관량 (정확한 수는 HUD 툴팁)
      if (!temp) {
        bufHtml = this.storeGlance(b, sr, used) + (() => { const job = this.labor.jobForBuilding(b); return job ? laborHtml(this.labor, job, this.pick.picking, '운반 일꾼') : ''; })();
      } else bufHtml = `
        <div class="bp-row"><span>${temp ? '임시 창고' : '저장'}</span><span>${Math.floor(used)} / ${sr.capacity}</span></div>
        <div class="bar buf"><i style="width:${(used / sr.capacity) * 100}%"></i></div>
        ${temp ? `<div class="bp-sub">${(() => {
          const mat = this.stock.hasRealStore('material'), food = this.stock.hasRealStore('food');
          if (mat && food) return '창고가 생겨 더는 받지 않음 — 남은 자원은 꺼내 쓴다';
          if (mat) return '자재 창고가 생겨 자재는 더 받지 않음 — 식량은 식량 창고를 짓기 전까지 여기에 둔다';
          if (food) return '식량 창고가 생겨 식량은 더 받지 않음 — 자재는 자재 창고를 짓기 전까지 여기에 둔다';
          return '창고를 짓기 전까지 자원을 여기에 둔다';
        })()}</div>` : sr.accepts ? `<div class="bp-sub">${sr.accepts.map((c) => CATEGORY_NAME[c]).join('·')}만 받는다</div>` : ''}
        <div class="mats">${items.map(([k, v]) => { const cap = this.stock.capOf(b, k as ResourceId); return `<span class="mat ${v! >= cap - 1e-6 ? '' : 'ok'}">${resName[k as ResourceId]} <b>${Math.floor(v!)}</b>/${cap}</span>`; }).join('') || '<span class="muted">비어 있음</span>'}</div>
        ${(() => { const job = this.labor.jobForBuilding(b); return job ? laborHtml(this.labor, job, this.pick.picking, '운반 일꾼') : ''; })()}`;
    }
    const html = `
      <div class="bp-head">
        <span class="bp-name">${def.name}</span>${def.variants ? `<span class="bp-var">${resolveVariant(def, b.variantId).name}</span>` : ''}
        <span class="bp-status s-${b.status}">${STATUS[b.status]}</span>
      </div>
      <div class="bp-desc">${def.description}</div>
      ${this.hpRow(b)}
      ${this.roadRow(b)}
      <div class="bp-row"><span>전체 진행</span><span>${Math.floor(prog * 100)}%</span></div>
      <div class="bar"><i style="width:${prog * 100}%"></i></div>
      <ol class="stages">${stageRows}</ol>
      ${stage ? `
        <div class="bp-sub">${STAGE_INFO[stage.id].desc}</div>
        <div class="bp-row"><span>필요 자재</span></div>
        <div class="mats">${mats}</div>
        <div class="bp-row"><span>노동</span><span>${b.stageWork.toFixed(1)} / ${stage.work}</span></div>
        ${this.prioRow(b)}
        ${(() => { const job = this.labor.jobForBuilding(b); return job ? laborHtml(this.labor, job, this.pick.picking, '현장 인원') : ''; })()}` : `<div class="bp-sub">공사가 끝나 가동 중이다.</div>`}
      ${b.status === 'complete' ? bufHtml : ''}
      ${this.extra ? this.extra(b) : ''}
    `;
    // 바뀐 게 있을 때만 다시 그린다 (버튼이 계속 갈아 끼워지면 누르기·hover가 끊긴다)
    if (html !== this.lastHtml) { this.body.innerHTML = html; this.lastHtml = html; }
  }
}
