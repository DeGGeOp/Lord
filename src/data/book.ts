import { keyGroups, keyName } from '../core/Keys';
import { BRIDGES } from './bridges';
import { BUILDING_TAGS, MENU_ORDER, hasTag, menuTag } from './buildingTags';
import { jobOf, storageOf, type BuildingDef, type ClassRule } from './buildings/types';
import { CLASSES, CLASS_RULES, className } from './classes';
import { MOUSE, type KeyId } from './keys';
import { LABOR, type LaborKind, type LaborRule } from './labor';
import { MILITARY } from './military';
import { OFFICES } from './offices';
import { PICKS } from './pickMenu';
import { PLOT_TYPES, plotType } from './plots';
import { CATEGORY_NAME, HOUSEHOLD_GOODS, PACKAGING, RESOURCES, type ResourceDef, type ResourceId } from './resources';
import { unitDef } from './units';

/**
 * 사전 — 글을 따로 쓰지 않고 건물·자원·일·신분·글쇠 정의에서 만든다. 새 건물이나 자원은 저절로 들어간다.
 * 그림·창은 ui/BookPanel. 링크(links)는 다른 항목의 id.
 */
export type BookTab = 'building' | 'resource' | 'job' | 'class' | 'keys';
export const BOOK_TABS: { id: BookTab; name: string; icon: string }[] = [
  { id: 'building', name: '건물', icon: 'build' }, { id: 'resource', name: '자원', icon: 'wood' }, { id: 'job', name: '일', icon: 'd_job' },
  { id: 'class', name: '신분', icon: 'd_class' }, { id: 'keys', name: '조작법', icon: 'd_keys' },
];
type Mats = Partial<Record<ResourceId, number>>;
export interface BookEntry {
  id: string; tab: BookTab; group: string; name: string; icon: string;
  /** 건물 카드 그림의 건물 id */
  card?: string;
  text: string;
  /** 한 줄씩: 이름 · 값 */
  rows: [string, string][];
  mats?: { per: string; list: Mats };
  links?: { label: string; ids: string[] }[];
  /** 글쇠 · 하는 일 */
  keys?: [string, string][];
  /** 필요한 연구 id (이름은 창이 붙인다) */
  tech?: string;
}

const who = (r: LaborRule | ClassRule) => {
  const c = (r as ClassRule).class, cls = c ? `${[c].flat().map((x) => (x === 'yangin' ? '양인' : className(x))).join('·')} ` : '';
  return cls + (r.age === 'adult' ? (r.sex ? `성인 ${r.sex === 'm' ? '남자' : '여자'}` : '성인 남녀') : r.age === 'child' ? (r.sex ? `${r.sex === 'm' ? '남자' : '여자'}아이` : '아이') : '누구나');
};
const whoAll = (l: readonly (LaborRule | ClassRule)[]) => {
  const t = l.map(who);
  return t.includes('성인 남자') && t.includes('성인 여자') ? ['성인 남녀', ...t.filter((x) => x !== '성인 남자' && x !== '성인 여자')].join(', ') : t.join(', ');
};
const pct = (v: number) => `${Math.round(v * 100)}%`;
const sum = (d: BuildingDef): Mats => {
  const m: Mats = {};
  for (const s of d.stages) for (const [k, v] of Object.entries(s.materials) as [ResourceId, number][]) m[k] = (m[k] ?? 0) + v;
  return m;
};
/** 그 건물이 내는 자원 */
const outputOf = (d: BuildingDef): ResourceId[] => (d.role.type === 'gather' ? (d.role.node === 'ore' ? RESOURCES.filter((r) => r.id.startsWith('ore_')).map((r) => r.id) : [d.role.output]) : d.role.type === 'production' ? [d.role.output] : []);
const has = <T>(l: T[]) => l.length > 0;

function building(d: BuildingDef, all: readonly BuildingDef[]): BookEntry {
  const r = d.role, st = storageOf(d), job = jobOf(d), rows: [string, string][] = [], v = d.variants ?? [];
  const caps = r.type === 'housing' ? [r.capacity, ...v.map((x) => x.capacity ?? r.capacity)] : [];
  if (has(caps)) { const a = Math.min(...caps), b = Math.max(...caps); if (b > 0) rows.push(['사는 사람', a === b ? `${b}명까지` : `${a}~${b}명까지`]); }
  if (st) rows.push(['쌓는 양', `${st.capacity}${st.accepts ? ` · ${st.accepts.map((c) => CATEGORY_NAME[c]).join(', ')}만` : ''}`]);
  if (r.type === 'well') rows.push(['물 긷는 거리', `둘레 ${r.radius}m`]);
  if (job) rows.push(['일꾼', `${job.max}명까지`]);
  if (d.attendance) rows.push(['배우는 사람', `${whoAll(d.attendance.eligible)} · ${d.attendance.maxStudents}명 · 둘레 ${d.attendance.radius}m`]);
  if (d.teacher) rows.push(['훈장', whoAll(d.teacher.eligible)]);
  if (d.training) rows.push(['훈련', `${unitDef(d.training.unit).name} · 한 번에 ${d.training.maxTrainees}명`]);
  if (d.allowedPlots?.length) rows.push(['짓는 곳', d.allowedPlots.map((p) => plotType(p).name).join(', ')]);
  if (d.nearBuilding) rows.push(['자리', `${d.nearBuilding.label}에서 ${d.nearBuilding.maxDist}m 안 · 하나에 ${d.nearBuilding.perParent}곳까지`]);
  if (d.roadMandatory) rows.push(['길', '이어져 있어야 지을 수 있다']);
  if (v.length > 1) rows.push(['모양', v.map((x) => x.name).join(', ')]);
  const parts = all.filter((x) => x.annexOf === d.id).map((x) => `building:${x.id}`);
  return {
    id: `building:${d.id}`, tab: 'building', group: hasTag(d, 'addon') ? '집 안 부속 건물' : d.annexOf ? BUILDING_TAGS.find((t) => t.id === 'military')!.name : menuTag(d).name,
    name: d.name, icon: menuTag(d).icon, card: d.id, text: d.description, rows, mats: { per: '', list: sum(d) },
    links: [
      { label: '나오는 자원', ids: outputOf(d).map((x) => `resource:${x}`) }, { label: '하는 일', ids: job ? [`job:${job.kind}`] : [] },
      { label: '딸린 건물', ids: parts }, { label: '딸린 곳', ids: d.annexOf ? [`building:${d.annexOf}`] : [] },
    ],
  };
}

/** 사전의 모든 항목 (갈래·묶음 차례대로) */
export function bookEntries(all: readonly BuildingDef[]): BookEntry[] {
  const shown = all.filter((d) => d.role.type !== 'den');
  const rank = (d: BuildingDef) => { const k = MENU_ORDER.indexOf(d.id); return (hasTag(d, 'addon') ? 1000 : 0) + (k < 0 ? MENU_ORDER.length : k); };
  const order = [...BUILDING_TAGS.map((t) => t.name), '집 안 부속 건물'];
  const builds: BookEntry[] = [
    ...[...shown].sort((a, b) => rank(a) - rank(b)).map((d) => building(d, shown)),
    ...PICKS.filter((p) => p.id.startsWith('fort:') && p.id !== 'fort:demolish').map((p): BookEntry => ({ id: p.id, tab: 'building', group: '군사', name: p.name, icon: p.icon, text: p.text, rows: [], mats: p.mats && { per: p.per ?? '', list: p.mats }, tech: p.tech })),
    // 부지 · 비탈 · 길 (도구로 놓는 것 — 고치고 허무는 도구는 빼고)
    ...PICKS.filter((p) => /^(plot|earth|road):/.test(p.id) && !/:(demolish|upgrade)$/.test(p.id)).map((p): BookEntry => ({ id: p.id, tab: 'building', group: BUILDING_TAGS.find((t) => t.id === p.tag)!.name, name: p.name, icon: p.icon, text: p.text, rows: [] })),
    ...BRIDGES.map((b): BookEntry => ({
      id: `bridge:${b.id}`, tab: 'building', group: '다리와 나루', name: b.name, icon: 't_bridge', text: b.desc, mats: { per: '길이 1m마다', list: b.perM }, tech: b.tech,
      rows: [['물 너비', `${b.maxLen}m까지`], ['물 깊이', `${b.minDepth ? `${b.minDepth}~` : ''}${b.maxDepth}m${b.minDepth ? '' : '까지'}`], ['건너는 것', ['사람', b.cart && '수레', b.army && '군대'].filter(Boolean).join(' · ')], ...(b.floodShut ? [['큰물', '건널 수 없다'] as [string, string]] : [])],
    })),
  ];
  const buildings = order.flatMap((g) => builds.filter((e) => e.group === g));

  const goods = shown.map((d) => ({ d, out: outputOf(d), use: sum(d) }));
  const resources: BookEntry[] = [
    ...RESOURCES.map((r: ResourceDef): BookEntry => {
      const id = r.id as ResourceId, by = (sex: 'Male' | 'Female') => ({ jige: '지게', head: '머리에 이고', arms: '안고' })[r[`carry${sex}`]];
      return {
        id: `resource:${id}`, tab: 'resource', group: CATEGORY_NAME[r.category], name: r.name, icon: id, text: `얻는 곳: ${r.source}`,
        rows: [['쓰는 곳', r.use], ['나르는 양', `한 번에 ${r.carry} · 남자 ${by('Male')}, 여자 ${by('Female')}`], ...(r.packaging ? [['쌓는 모양', `${PACKAGING[r.packaging].name} (${PACKAGING[r.packaging].desc})`] as [string, string]] : [])],
        links: [{ label: '나오는 건물', ids: goods.filter((g) => g.out.includes(id)).map((g) => `building:${g.d.id}`) }, { label: '자재로 드는 건물', ids: goods.filter((g) => (g.use[id] ?? 0) >= 0.5 && !hasTag(g.d, 'addon')).map((g) => `building:${g.d.id}`) }],
      };
    }).sort((a, b) => a.group.localeCompare(b.group)),
    ...HOUSEHOLD_GOODS.map((r): BookEntry => ({ id: `resource:${r.id}`, tab: 'resource', group: '집에서 쓰는 것', name: r.name, icon: r.id, text: `얻는 곳: ${r.source}`, rows: [['쓰는 곳', r.use]], links: [{ label: '나오는 건물', ids: shown.filter((d) => d.role.type === 'well').map((d) => `building:${d.id}`) }] })),
  ];

  const school = shown.find((d) => d.attendance), yard = shown.find((d) => d.training), M = MILITARY;
  const jobs: BookEntry[] = [
    ...(Object.entries(LABOR.kinds) as [LaborKind, (typeof LABOR.kinds)[LaborKind]][]).map(([k, j]): BookEntry => {
      const fields = PLOT_TYPES.filter((p) => p.labor === k).map((p) => p.name);
      return {
        id: `job:${k}`, tab: 'job', group: '일손', name: j.name, icon: 'd_job', text: `할 수 있는 사람: ${whoAll(j.who)}`,
        rows: has(fields) ? [['일하는 곳', fields.join(', ')]] : [], links: [{ label: '일하는 건물', ids: shown.filter((d) => jobOf(d)?.kind === k).map((d) => `building:${d.id}`) }],
      };
    }),
    ...(school ? [
      { id: 'job:teacher', tab: 'job', group: '배움과 군사', name: '훈장', icon: 'know', text: '서당에서 글을 가르친다.', rows: [['자격', whoAll(school.teacher?.eligible ?? [])]], links: [{ label: '일하는 건물', ids: [`building:${school.id}`] }] } as BookEntry,
      { id: 'job:student', tab: 'job', group: '배움과 군사', name: '학생', icon: 'know', text: '서당에 다니며 학식을 쌓는다.', rows: [['자격', whoAll(school.attendance!.eligible)], ['정원', `서당마다 ${school.attendance!.maxStudents}명`]], links: [{ label: '배우는 건물', ids: [`building:${school.id}`] }] } as BookEntry,
    ] : []),
    ...(yard ? [
      { id: 'job:soldier', tab: 'job', group: '배움과 군사', name: unitDef(yard.training!.unit).name, icon: 'c_military', text: '연무장에서 훈련을 마치고 고을을 지킨다.', rows: [['자격', whoAll(M.conscription[yard.training!.unit].who)], ['훈련', `${M.train.days}일 (교관이 없으면 ${M.train.days / M.train.noInstructor}일)`], ['먹는 양', `하루 식량 ${M.cost.upkeep}`]], links: [{ label: '훈련하는 건물', ids: [`building:${yard.id}`] }] } as BookEntry,
      { id: 'job:instructor', tab: 'job', group: '배움과 군사', name: '교관', icon: 'c_military', text: '훈련을 지휘한다.', rows: [['자격', whoAll(M.instructor.who)]], links: [{ label: '일하는 건물', ids: [`building:${yard.id}`] }] } as BookEntry,
    ] : []),
    ...OFFICES.map((o): BookEntry => ({
      id: `job:${o.id}`, tab: 'job', group: '관직', name: o.name, icon: 'c_public', text: `${o.desc}.`,
      rows: [['자격', `${o.classes.map(className).join('·')}${o.exam ? ' · 잡과에 붙은 사람' : ''}`], ['자리', o.ready ? `${o.slots}명` : '아직 준비 중'],
        ...(o.effects.taxLeak ? [['하는 일', `세금이 새는 몫 −${pct(o.effects.taxLeak)}, 세금이 들어오는 빠르기 +${pct(o.effects.taxSpeed ?? 0)}, 이주 +${pct(o.effects.immigration ?? 0)}, 관아 창고 +${o.effects.store ?? 0} (한 사람마다)`] as [string, string]] : [])],
      links: [{ label: '일하는 건물', ids: [`building:${o.building}`] }, { label: '신분', ids: o.classes.map((c) => `class:${c}`) }],
    })),
  ];

  const classes = CLASSES.filter((c) => c.id !== 'unassigned').map((c): BookEntry => {
    const e = CLASS_RULES.effects[c.id], up = CLASS_RULES.rise[c.id], rows: [string, string][] = [['자기 땅', e.ownsLand ? '가질 수 있다' : '신분으로는 없다 (받으면 상민이 되는 조건에 든다)'], ['수확에서 내는 세금', e.tax ? pct(e.tax) : '없음']];
    if (e.satisfaction) rows.push(['만족도', `+${pct(e.satisfaction)}`]);
    if (e.birth !== 1) rows.push(['아이 낳기', `${e.birth}배`]);
    if (c.id === CLASS_RULES.commonerStart) rows.push(['되는 길', '새로 온 백성은 여기서 시작한다']);
    if (c.id === 'gentry') rows.push(['되는 길', '양반가 부지에 안채를 지으면 이주해 온다']);
    if (c.id === 'jungin') rows.push(['되는 길', '서당을 마친 사람이 잡과에 붙으면 그 집이 중인이 된다']);
    if (up?.enabled) rows.push(['되는 길', `자기 땅 ${up.minLand}㎡ 이상, ${up.addons.map((a) => a.label).join(', ')}를 갖추고 ${up.promoteDays}일`], ['잃는 때', `조건이 모자란 채 ${up.graceDays}일이 지나면 ${className(up.from[0])}으로`]);
    if (CLASS_RULES.hereditary.includes(c.id)) rows.push(['대물림', '갈라져 나간 집도 같은 신분']);
    return {
      id: `class:${c.id}`, tab: 'class', group: '신분', name: c.name, icon: 'd_class', text: `${c.desc}.`, rows,
      links: [{ label: '맡는 관직', ids: OFFICES.filter((o) => o.classes.includes(c.id)).map((o) => `job:${o.id}`) }, { label: '갖출 건물', ids: [...new Set(up?.addons.flatMap((a) => a.any) ?? [])].map((a) => `building:${a}`).filter((x) => buildings.some((b) => b.id === x)) }],
    };
  });

  const keys: BookEntry[] = [
    { id: 'keys:마우스', tab: 'keys', group: '조작법', name: '마우스', icon: 'd_keys', text: '', rows: [], keys: MOUSE },
    ...keyGroups().filter((g) => g.name !== '개발').map((g): BookEntry => ({ id: `keys:${g.name}`, tab: 'keys', group: '조작법', name: g.name, icon: 'd_keys', text: '', rows: [], keys: g.keys.map((k) => [keyName(k.id as KeyId), k.name]) })),
  ];
  return [...buildings, ...resources, ...jobs, ...classes, ...keys];
}

/** 찾기에 쓰는 글: 풀어 쓴 자모로 견주어, 글자를 다 치기 전에도 맞는다 ('채ㅅ' → 채석장) */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export const spell = (s: string) => s.replace(/\s+/g, '').toLowerCase().replace(/[ㄱ-ㅎ]/g, (c) => { const i = CHO.indexOf(c); return i < 0 ? '' : String.fromCharCode(0x1100 + i); }).normalize('NFD');
/** 찾기: 이름이 맞는 것 먼저, 그다음 설명이 맞는 것 */
export function findEntries(list: readonly BookEntry[], q: string): BookEntry[] {
  const k = spell(q);
  if (!k) return [];
  const score = (e: BookEntry) => { const n = spell(e.name); return n.startsWith(k) ? 0 : n.includes(k) ? 1 : spell(e.text + e.rows.flat().join(' ') + (e.keys ?? []).flat().join(' ')).includes(k) ? 2 : 9; };
  return list.map((e) => ({ e, s: score(e) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s).map((x) => x.e);
}
