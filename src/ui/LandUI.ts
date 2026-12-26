import { Registry } from '../core/Registry';
import { CLASS_RULES, className, classEffect, type ClassId } from '../data/classes';
import { ADDON_GROUPS, type AddonEffect, type PlotAddonDef } from '../data/plotAddons';
import { RESOURCES, type ResourceId } from '../data/resources';
import { CROP } from '../data/land';
import type { Household } from '../entities/Household';
import type { PlotState } from '../entities/Plot';
import type { ClassSystem } from '../systems/ClassSystem';
import type { LandSystem } from '../systems/LandSystem';
import type { AddonSystem } from '../systems/AddonSystem';

/**
 * 신분·땅·부속 건물 패널 조각 (PlotPanel이 붙인다).
 * 버튼은 data-act로 PlotPanel.onAct에 간다:
 * - 'jump' v=land|addon:<id>  상민 조건 체크리스트에서 알맞은 도구로
 * - 'give' / 'cut'            땅 나눠 주기 (4점 · 한 줄 자르기)
 * - 'revoke' v=<조각 id>      땅 회수
 * - 'addon' v=<부속 id>       부속 건물 짓기
 */
const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<ResourceId, string>;
export const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const pct = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
const CROP_NAME = { paddy: '벼', dryfield: '보리·조' } as const;

export function classBadge(c: ClassId) {
  return `<span class="cls-badge" style="--cls:${hex(classEffect(c).color)}">${className(c)}</span>`;
}

export interface LandUI { land: LandSystem; classes: ClassSystem; addons: AddonSystem; household: (id: number) => Household | undefined; name: (h: Household) => string; /** 땅 상태 줄 (화전 땅심·돌단 공사) */ fieldNote?: (f: PlotState) => string }

/** 가구: 신분 배지 · 상민이 되려면 · 유예 · 자작지 · 곳간 · 세금 · 일손 */
export function householdHtml(u: LandUI, h: Household): string {
  const st = u.classes.status(h);
  const eff = classEffect(st.cls);
  let check = '';
  if (st.items.length) {
    const head = st.to ? `${className(st.to)}이 되려면` : `${className(st.cls)} 신분을 지키려면`;
    const rows = st.items.map((it) => {
      const jump = it.ok ? '' : it.id === 'land'
        ? '<button class="btn small" data-act="jump" data-v="land">땅 받기</button>'
        : `<button class="btn small" data-act="jump" data-v="addon:${it.addons?.[0] ?? ''}">짓기</button>`;
      const val = it.id === 'land' ? ` ${it.have}/${it.need}㎡` : '';
      return `<li class="chk ${it.ok ? 'ok' : ''}"><i>${it.ok ? '✔' : '·'}</i>${it.label}${val} ${jump}</li>`;
    }).join('');
    const rule = st.to ? CLASS_RULES.rise[st.to] : undefined;
    const when = st.to && st.ready ? `<div class="bp-sub">조건을 모두 갖춤 · ${st.daysLeft !== undefined ? `${st.daysLeft.toFixed(1)}일 뒤 ${className(st.to)}` : '내일부터 셈'} (${rule?.promoteDays ?? 0}일 유지)</div>` : '';
    check = `<div class="bp-row"><span>${head}</span><span></span></div><ul class="pp-list chk-list">${rows}</ul>${when}`;
  }
  const grace = st.grace ? `<div class="bp-sub bp-full cls-grace">유예 ${st.grace.daysLeft.toFixed(1)}일 남음 · ${st.grace.reason} — 되찾지 못하면 천민으로</div>` : '';
  const ps = u.land.parcelsOf(h.id);
  const pRows = ps.map((p) => {
    const f = u.land.progress(u.land.parcelNeed(p), p.grow);
    return `<li>${Math.round(p.area)}㎡ · ${CROP_NAME[p.kind]} · ${u.land.stageName(f)} ${Math.round(f * 100)}% · 다음 수확 약 ${u.land.expected(p, h).toFixed(1)} <button class="btn small" data-act="revoke" data-v="${p.id}">회수</button></li>`;
  }).join('');
  const cap = u.addons.granaryCap(h);
  const store = Object.entries(h.store ?? {}).filter(([, v]) => (v ?? 0) > 0.05).map(([k, v]) => `${resName[k as ResourceId]} ${(v ?? 0).toFixed(1)}`).join(' · ') || '비었음';
  const hand = u.land.hands(h);
  const tax = u.classes.taxRate(h);
  return `
    <div class="bp-row"><span>신분</span><span>${classBadge(st.cls)} <span class="muted">만족 ${pct(eff.satisfaction)} · 출산 ×${eff.birth} · 세금 ${Math.round(tax * 100)}%</span></span></div>
    ${grace}
    ${check}
    <div class="bp-row"><span>자작지</span><span>${ps.length ? `${ps.length}곳 · ${Math.round(u.land.landOf(h))}㎡` : '<i class="muted">없음 — 논·밭 부지에서 [땅 나눠 주기]</i>'}</span></div>
    ${ps.length ? `<ul class="pp-list">${pRows}</ul>` : ''}
    <div class="bp-row"><span>가구 곳간</span><span>${store} <span class="muted">(쌀 ${Math.round(h.store?.rice ?? 0)}/${Math.round(cap)})</span></span></div>
    <div class="bp-row"><span>세금</span><span>낸 것 ${(h.taxPaid ?? 0).toFixed(1)} · 나를 것 ${u.land.taxWaiting(h).toFixed(1)}</span></div>
    ${ps.length ? `<div class="bp-row"><span>자작지 일손</span><span>${hand.working}/${hand.able}명 일구는 중${hand.away ? ` · ${hand.away}명은 나라 일` : ''}</span></div>` : ''}`;
}

/** 논·밭 부지: 나라 땅 · 나눠 준 조각 */
export function fieldHtml(u: LandUI, f: PlotState): string {
  const ps = u.land.parcelsIn(f.id);
  const g = u.land.progress(u.land.fieldNeed(f), u.land.fieldGrown(f));
  const rows = ps.map((p) => {
    const h = u.household(p.owner);
    return `<li><i class="swatch" style="background:${hex(u.land.colorOf(p.owner))}"></i>${h ? u.name(h) : '(떠난 가구)'} ${h ? classBadge(h.class ?? 'cheonmin') : ''} · ${Math.round(p.area)}㎡ <button class="btn small" data-act="revoke" data-v="${p.id}">회수</button></li>`;
  }).join('');
  return `${u.fieldNote?.(f) ?? ''}
    <div class="bp-row"><span>나라 땅</span><span>${Math.round(u.land.stateArea(f))}㎡ · ${u.land.stageName(g)} ${Math.round(g * 100)}% · 수확은 식량 창고로</span></div>
    <div class="bar"><i style="width:${g * 100}%"></i></div>
    <div class="bp-row"><span>자작지</span><span>${ps.length}곳 <button class="btn" data-act="give">땅 나눠 주기</button> <button class="btn" data-act="cut">한 줄 자르기</button></span></div>
    ${ps.length ? `<ul class="pp-list">${rows}</ul>` : ''}
    <div class="bp-sub">작물: ${CROP_NAME[u.land.kindOf(f)]} · ㎡당 ${(CROP.perM2[u.land.kindOf(f)] * u.land.soilOf(f)).toFixed(3).replace(/0$/, '')} · 나눠 준 땅은 그 집 식구가 일구고 그 집 곳간에 쌓인다 (세금은 식량 창고로)</div>`;
}

function effectText(e: AddonEffect): string {
  switch (e.kind) {
    case 'satisfaction': return `만족 ${pct(e.value)}`;
    case 'variety': return `식단 ${pct(e.value)}`;
    case 'produce': return `${resName[e.res]} 하루 ${e.perDay}`;
    case 'granary': return `곳간 ${e.capacity}`;
    case 'farmSpeed': return `자작지 일 ×${e.value}`;
    case 'farmYield': return `수확 ×${e.value}${e.researchValue ? ` (연구 뒤 ×${e.researchValue})` : ''}`;
    case 'riceSaving': return `쌀 ×${e.value}`;
    case 'capacity': return `인원 +${e.value}`;
    case 'neighbor': return `이웃 만족 ${pct(e.value)}`;
    case 'rest': return '쉼 자리';
  }
}

/** [부속 건물] 탭: 이 부지 종류에 지을 수 있는 것 · 효과 · 재료 · 신분 조건 · 지은 수 */
export function addonTabHtml(u: LandUI, p: PlotState): string {
  const list = u.addons.forPlot(p);
  const groups = (Object.keys(ADDON_GROUPS) as (keyof typeof ADDON_GROUPS)[]).map((g) => {
    const items = list.filter((a) => a.group === g);
    if (!items.length) return '';
    return `<div class="bp-row pp-sub"><span>${ADDON_GROUPS[g]}</span><span></span></div><ul class="pp-list addon-list">${items.map((a) => addonRow(u, p, a)).join('')}</ul>`;
  }).join('');
  return `${groups}<div class="bp-sub">부지 안에만 지을 수 있다. 같은 것을 여럿 지어도 효과는 한 번 (텃밭·닭장 생산은 더한다).</div>`;
}

function addonRow(u: LandUI, p: PlotState, a: PlotAddonDef) {
  const def = Registry.building(a.id);
  const mats: Partial<Record<string, number>> = {};
  for (const s of def.stages) for (const [k, v] of Object.entries(s.materials)) mats[k] = (mats[k] ?? 0) + (v ?? 0);
  const cost = Object.entries(mats).map(([k, v]) => `${resName[k as ResourceId] ?? k} ${v}`).join(' · ') || '재료 없음';
  const n = u.addons.count(p.id, a.id), max = a.max ?? 1, done = u.addons.inPlot(p.id).filter((b) => Registry.building(b.defId).addon === a.id).length;
  const full = n >= max;
  return `<li><b>${a.name}</b>${a.classNote ? ` <span class="cls-note">${a.classNote}</span>` : ''} <span class="muted">${a.effects.map(effectText).join(' · ') || '장식'}</span>
    <div class="bp-sub">${a.desc} · ${cost}${n ? ` · ${done}/${n} 완공` : ''}</div>
    <button class="btn small" data-act="addon" data-v="${a.id}" ${full ? `disabled title="부지마다 ${max}곳까지"` : ''}>${full ? '다 지음' : '짓기'}</button></li>`;
}
