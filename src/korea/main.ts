import * as THREE from 'three';
import '../ui/hanji.css';
import '../ui/fonts.css';
import '../ui/lobby.css';
import './korea.css';
import { DAY } from '../data/daynight';
import { ECONOMY } from '../data/economy';
import { KOREA, VILLAGE_TRIAL } from '../data/koreaWorld';
import { KOREA_SIZES, type KoreaSize, REAL, TUNE_REF_DEN, tune, type TuneKey, WORLD_SIZES, WORLD_TUNE, worldSize } from '../data/worldSizes';
import { worldNodes } from '../world/NatureGen';
import { worldInfo } from './worldInfo';
import { tryVillage, tryVillages } from './villageTrial';
import { LAND_CURVE, LAND_RULES, SETTLE_ZONES } from '../data/settlements';
import { REGIONS } from '../data/regions';
import { CameraController } from '../render/CameraController';
import { PALETTE } from '../render/palette';
import { createRenderer } from '../render/Renderer';
import { buildSky } from '../render/SceneSetup';
import { Loading } from '../ui/Loading';
import { watchGlobalErrors } from '../ui/ErrorBanner';
import { KoreaTerrain, loadKorea, prepare, zoneRegion, type Pad } from './KoreaTerrain';
import { makeUniforms, seaMaterial, terrainMaterial } from './look';
import { NatureView } from './NatureView';
import { LAND_TRIAL } from '../data/world';
import { LandTrial, type LandTool } from './LandTrial';
import { Labels, markerMesh, Minimap, rangeMesh } from './Overlay';
import { findPlaces, findSites, buildableShare, flatAround, settleStats, siteInZone, sizeTable } from './places';
import { RiverView } from './RiverView';
import { TileTree } from './TileTree';
import { Villages } from './Villages';
import { Workers } from './Workers';

/** 한반도 지도 초안: 건물·백성 없이 지형·강·바다·숲·국경만 (개발자 도구 → 한반도 지도 초안, 주소 ?korea=100) */
watchGlobalErrors();
const t0 = performance.now();
const q = new URLSearchParams(location.search);
const sizeOf = (id: string | null) => KOREA_SIZES.find((s) => s.id === id) ?? KOREA_SIZES.find((s) => s.id === String(worldSize().den))!;
const loading = new Loading('한반도', '하나의 땅 · 지도 초안');
await loading.step(0.05, '지도 자료를 펴는 중');
const raw = await loadKorea();
const tData = performance.now() - t0;
const ui = document.getElementById('ui')!;
const renderer = createRenderer(document.getElementById('app')!);
renderer.info.autoReset = false;

const scene = new THREE.Scene();
scene.background = PALETTE.skyHorizon.clone();
const fog = new THREE.Fog(PALETTE.paper, 150, 900); scene.fog = fog;
const sky = buildSky(); scene.add(sky);
scene.add(new THREE.HemisphereLight(0xf1ead8, 0x7d7a66, 1.35));
const sun = new THREE.DirectionalLight(PALETTE.sun, 1.9);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.12;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();

const opts = { tint: false, border: true, villages: true, nature: true, fast: false, reshape: true, zones: false, trial: false, land: q.has('land') };
/** 지도 좌표로 그리는 것은 모두 이 안에 — 원점(origin)을 카메라 둘레로 옮겨 좌표가 커져도 떨리지 않게 */
const world = new THREE.Group(); scene.add(world);
const origin = new THREE.Vector3();

/** 지역 한 줄: 지을 수 있는 땅 비율(보정 전·후), 정착 지대, 시작 자리 둘레 평지(m²) */
interface LandRow { before: number; after: number; zones: { count: number; km2: number }; flatBefore: number; flat: number; site: string }
type World = ReturnType<typeof buildWorld>;
function buildWorld(size: KoreaSize) {
  const s0 = performance.now();
  const prep = prepare(raw, size.scale, opts.reshape), t = new KoreaTerrain(prep);
  prep.pads = findSites(t, raw);
  const places = findPlaces(t);
  prep.clear = places.filter((p) => p.kind === 'pass' || p.kind === 'ferry').map((p) => ({ x: p.x, z: p.z, r: 10 }));
  // 마을 놓기 시험: 집·밭 자리의 나무는 치우고 그린다
  const trials = opts.trial ? tryVillages(t, raw) : [];
  for (const q of trials) { for (const b of q.buildings) prep.clear.push({ x: q.x + b.x, z: q.z + b.z, r: b.id === 'gwana' ? 15 : 7 }); if (q.field) { const f = q.field.poly; prep.clear.push({ x: q.x + (f[0][0] + f[2][0]) / 2, z: q.z + (f[0][1] + f[2][1]) / 2, r: 12 }); } }
  const w = new Workers(prep, KOREA.tile.inflight), u = makeUniforms(prep, raw.v, raw.sdf);
  const mat = terrainMaterial(u), tiles = new TileTree(t, w, mat), nature = new NatureView(t, w), rivers = new RiverView(prep, u), range = rangeMesh(t), marks = markerMesh(places), 
    shown = trials.filter((q) => q.buildings.length), vill = opts.trial ? new Villages(t, shown.map((q) => ({ x: q.x, z: q.z, r: KOREA.siteR, y: t.heightAt(q.x, q.z) })), shown) : new Villages(t, prep.pads);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), seaMaterial(u));
  sea.renderOrder = 1; sea.frustumCulled = false; sea.receiveShadow = true;
  world.add(tiles.group, nature.group, rivers.group, range, marks, vill.group, sea); scene.add(vill.people.group);
  const labels = new Labels(t, raw.v, places, (x, z) => descend(x, z)), mini = new Minimap(t, (x, z) => { cam.ease = 5; cam.lookAt(x, z); });
  ui.append(labels.el, mini.el);
  return { size, trials, lab: null as LandTrial | null, land: null as LandRow[] | null, prep, t, w, u, mat, tiles, nature, rivers, range, marks, vill, sea, labels, mini, places, buildMs: performance.now() - s0,
    dispose() {
      closeLab(this); w.dispose(); tiles.dispose(); nature.dispose(); rivers.dispose(); vill.dispose();
      world.clear(); scene.remove(vill.people.group); labels.el.remove(); mini.el.remove();
      range.geometry.dispose(); sea.geometry.dispose(); mat.dispose(); u.uRegion.value.dispose(); u.uLines.value.dispose(); u.uSettle.value.dispose();
    } };
}
/** 땅 놓기 시험: 켤 때 만들고 끄면 버린다 */
function openLab() {
  if (W.lab) return;
  const l = (W.lab = new LandTrial(W.t, raw, W.tiles, W.nature));
  world.add(l.group); scene.add(l.people.group);
}
function closeLab(w: { lab: LandTrial | null; nature: NatureView }) { const l = w.lab; if (!l) return; l.dispose(); world.remove(l.group); scene.remove(l.people.group); w.lab = null; w.nature.reload(); }
// 카메라가 딛는 땅은 지금 세상을 따라간다 (크기를 바꿔도 카메라는 그대로)
let W!: World;
const ground = {
  get half() { return W ? W.t.halfX : 1e4; }, get halfZ() { return W ? W.t.halfZ : 1e4; },
  heightAt: (x: number, z: number) => (!W ? 0 : W.lab && cam.distance < 700 ? W.lab.terrain.heightAt(x, z) : W.t.heightAt(x, z)),
  raycast: (a: number, b: number, c: number, d: number, e: number, f: number) => (W.lab ? W.lab.terrain : W.t).raycast(a, b, c, d, e, f),
};
const cam = new CameraController(ground, renderer.domElement);
cam.edgeScroll = false;
const L = () => KOREA.realLength * W.t.km;

function setSize(size: KoreaSize) {
  const old = W, at = old ? [cam.target.x / old.t.km, cam.target.z / old.t.km, cam.goalDistance > L() * KOREA.map.from ? cam.goalDistance / old.t.km : 0] : null;
  if (old) old.dispose();
  W = buildWorld(size);
  cam.setMaxDistance(L() * KOREA.map.max);
  if (at) { cam.lookAt(at[0] * W.t.km, at[1] * W.t.km); cam.setView(at[2] ? { distance: at[2] * W.t.km } : {}, true); }
  history.replaceState(null, '', `?korea=${size.id}`);
  applyOpts(); drawPanel();
}
function applyOpts() { W.u.uTint.value = opts.tint ? 1 : 0; W.u.uBorder.value = opts.border ? 1 : 0; W.vill.enabled = opts.villages && !opts.land; if (opts.land) openLab(); else closeLab(W); W.nature.enabled = opts.nature; W.marks.visible = opts.border; W.u.uZones.value = opts.zones ? 1 : 0; W.labels.zones = opts.zones; cam.panSpeed = opts.fast ? KOREA.fast : 1; }
/** 지도에서 고른 곳으로 내려간다 */
function descend(x: number, z: number) { cam.ease = 2.6; cam.lookAt(x, z); cam.setView({ distance: KOREA.map.landDistance, pitch: 0.72 }); }
function gotoRegion(i: number, instant = false) { const s = W.prep.pads[i]; cam.ease = 3; cam.lookAt(s.x, s.z); cam.setView({ distance: 120, pitch: 0.7 }, instant); }
/** 전체 지도가 한눈에 드는 거리 (지도 남북 길이 × 값) */
const WHOLE = 1.52;
/** 전체 지도로 */
function wholeMap() { cam.ease = 3; cam.lookAt(0, L() * 0.015); cam.setView({ distance: L() * WHOLE }); }

// ── 화면 ──
const panel = document.createElement('div'); panel.className = 'korea-panel hanji'; ui.append(panel);
const hint = document.createElement('div'); hint.className = 'korea-hint hanji'; ui.append(hint);
let table: HTMLElement | null = null;
function drawPanel() {
  panel.innerHTML = `<h2>한반도 지도 초안</h2><div class="sub">건물과 사람 크기는 그대로, 땅만 줄였습니다</div>
    <h3>크기</h3><div class="row two">${KOREA_SIZES.map((s) => `<button data-size="${s.id}" class="${s.id === W.size.id ? 'on' : ''}">${s.name} 1/${s.id}</button>`).join('')}</div>
    <div class="row" style="grid-template-columns:1fr 1fr;margin-top:4px"><button data-table>넓이·거리 표</button><button data-map>전체 지도 (M)</button></div>
    <h3>지역으로 가기</h3><div class="row">${REGIONS.map((r, i) => `<button data-go="${i}">${r.name}</button>`).join('')}</div>
    ${W.lab ? labHtml() : ''}<h3>보기</h3>
    ${([['border', '국경'], ['tint', '지역 색'], ['nature', '숲과 바위'], ['villages', '지역마다 비교용 마을'], ['zones', '정착 지대 표시'], ['reshape', '지형 보정 (끄면 보정 전)'], ['trial', '관북·관동 마을 놓기 시험'], ['land', '땅 놓기 시험 (건물·길·백성)'], ['fast', '빠른 이동']] as const).map(([k, n]) => `<label><input type="checkbox" data-opt="${k}" ${opts[k] ? 'checked' : ''}>${n}</label>`).join('')}
    <h3>성능</h3><div class="perf"></div><div class="row" style="grid-template-columns:1fr 1fr;margin-top:5px"><button data-bench>성능 재기</button><button data-exit>게임으로</button></div>`;
  panel.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.addEventListener('click', () => void change(sizeOf(b.dataset.size!))));
  panel.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => b.addEventListener('click', () => gotoRegion(Number(b.dataset.go))));
  panel.querySelectorAll<HTMLInputElement>('[data-opt]').forEach((b) => b.addEventListener('change', () => { const k = b.dataset.opt as keyof typeof opts; opts[k] = b.checked; b.blur(); if (k === 'reshape') void remake('지형 보정', b.checked ? '켜는 중' : '끄는 중', W.size); else if (k === 'trial') void remake('마을 놓기 시험', b.checked ? '관북·관동 정착 지대' : '끄는 중', W.size).then(() => { if (table) toggleTable(); if (b.checked) trialTable(); }); else { applyOpts(); if (k === 'land') drawPanel(); } }));
  panel.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.tool as LandTool; W.lab!.pick(W.lab!.tool === k ? null : k); drawPanel(); }));
  panel.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => b.addEventListener('click', () => { W.lab!.speed = Number(b.dataset.speed); drawPanel(); }));
  panel.querySelector('[data-village]')?.addEventListener('click', () => { const r = W.lab!.village(cam.target.x, cam.target.z); W.lab!.why = r.fails.length ? `건물 ${r.built}채 · 못 놓은 것: ${r.fails[0]}` : ''; });
  panel.querySelector('[data-clear]')?.addEventListener('click', () => W.lab!.clear());
  panel.querySelector('[data-map]')!.addEventListener('click', wholeMap);
  panel.querySelector('[data-table]')!.addEventListener('click', toggleTable);
  panel.querySelector('[data-bench]')!.addEventListener('click', () => void bench());
  panel.querySelector('[data-exit]')!.addEventListener('click', () => { location.search = ''; });
}
const TOOLS: [LandTool, string][] = [['choga_house', '초가집'], ['gwana', '관아'], ['lumber_camp', '벌목장'], ['road', '길'], ['erase', '지우기']];
const labHtml = () => `<h3>땅 놓기 시험</h3><div class="row">${TOOLS.map(([k, n]) => `<button data-tool="${k}" class="${W.lab!.tool === k ? 'on' : ''}">${n}</button>`).join('')}<button data-clear>모두 지우기</button></div>
    <button data-village style="width:100%;margin-top:4px">보는 곳에 마을 하나 놓기</button>
    <div class="row" style="margin-top:4px">${LAND_TRIAL.speeds.map((v) => `<button data-speed="${v}" class="${W.lab!.speed === v ? 'on' : ''}">걷기 ${v}배</button>`).join('')}</div><div class="perf lab"></div>`;
async function change(s: KoreaSize) {
  if (s.id !== W.size.id) await remake('한반도', `${s.name} · 1/${s.id}`, s);
}
async function remake(title: string, sub: string, s: KoreaSize) {
  const l = new Loading(title, sub); await l.step(0.3, '땅을 다시 빚는 중');
  setSize(s); await l.step(0.8, '산과 강을 놓는 중'); l.done();
  if (table) { toggleTable(); toggleTable(); }
}
const n1 = (v: number, d = 1) => v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** 게임 속 걷는 시간 글: 하루 = DAY.length초 */
const walkText = (days: number) => (days < 1 ? `${n1(days * 24, 1)}시간` : `${n1(days, 1)}일`);
const tableOf = (s: KoreaSize, sites?: Pad[]) => {
  const r = sizeTable(raw.v, REGIONS.map((x) => x.name), s.scale, ECONOMY.walkSpeed, DAY.length, sites);
  let lo = 1e9, hi = -1e9; for (let k = 0; k < raw.reg.length; k++) if (raw.reg[k] && raw.reg[k] < 10) { const x = k % raw.v.w; if (x < lo) lo = x; if (x > hi) hi = x; }
  r.ew = (hi - lo) * s.scale; return r;
};
/** 지금 크기의 지을 수 있는 땅: 보정 전과 후, 정착 지대, 시작 자리 둘레 평지 */
function landReport(): LandRow[] {
  return (W.land ??= (() => {
    const one = (on: boolean) => { const t = new KoreaTerrain(prepare(raw, W.size.scale, on)); return { share: buildableShare(t, raw.v), t }; };
    const a = one(false), b = one(true), pb = findSites(b.t, raw), z = settleStats(b.t);
    return raw.v.ids.map((_, i) => ({ before: a.share[i], after: b.share[i], zones: z[i], flatBefore: flatAround(a.t, pb[i].x, pb[i].z, KOREA.growR), flat: flatAround(b.t, pb[i].x, pb[i].z, KOREA.growR), site: SETTLE_ZONES[b.t.zoneAt(pb[i].x, pb[i].z) - 1]?.name ?? '' }));
  })());
}
function toggleTable() {
  if (table) { table.remove(); table = null; return; }
  const el = document.createElement('div'); el.className = 'korea-table hanji'; table = el;
  const T = KOREA_SIZES.map((s) => tableOf(s)), now = tableOf(W.size, W.prep.pads);
  const land = landReport();
  el.innerHTML = `<div style="float:right"><button data-x>닫기</button></div><h3>크기 견주기</h3>
    <table><tr><th></th>${KOREA_SIZES.map((s) => `<th>${s.name} 1/${s.id}</th>`).join('')}</tr>
    ${[['남북 길이', T.map((r) => `${n1(r.ns)} km`)], ['동서 길이 (섬까지)', T.map((r) => `${n1(r.ew)} km`)], ['땅 넓이', T.map((r) => `${n1(r.land)} km²`)], ['지금 게임 지도의', T.map((r) => `${n1(r.vsGame, 0)}배`)], ['Manor Lords 지도의', T.map((r) => `${n1(r.vsML)}배`)]].map(([a, b]) => `<tr><td>${a as string}</td>${(b as string[]).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}
    ${REGIONS.map((g, i) => `<tr><td>${g.name}</td>${T.map((r) => `<td>${n1(r.regions[i].km2, 2)} km² <span class="note">(게임 지도 ${n1(r.regions[i].vsGame)}장)</span></td>`).join('')}</tr>`).join('')}</table>
    <h3>${W.size.name} (1/${W.size.id}): 지역 가운데 사이를 걷는 시간</h3>
    <table><tr><th></th>${REGIONS.map((r) => `<th>${r.name}</th>`).join('')}</tr>${REGIONS.map((r, i) => `<tr><td>${r.name}</td>${now.walks[i].map((c, j) => `<td>${i === j ? '·' : walkText(c.days)}</td>`).join('')}</tr>`).join('')}</table>
    <h3>${W.size.name} (1/${W.size.id}): 초가집을 지을 수 있는 땅과 정착 지대</h3>
    <table><tr><th></th><th>보정 전</th><th>보정 후</th><th>지을 수 있는 땅</th><th>정착 지대</th><th>지대 넓이</th><th>시작 자리</th><th>둘레 ${KOREA.growR}m 평지 (전 → 후)</th></tr>
    ${land.map((r, i) => `<tr><td>${REGIONS[i].name}</td><td>${n1(r.before * 100, 0)}%</td><td><b>${n1(r.after * 100, 0)}%</b></td><td>${n1(r.after * now.regions[i].km2, 2)} km²</td><td>${r.zones.count}곳</td><td>${n1(r.zones.km2, 2)} km²</td><td>${r.site}</td><td>${n1(r.flatBefore / 1e4)} → ${n1(r.flat / 1e4)} ha</td></tr>`).join('')}</table>
    <h3>크기에 맞춰 바뀌는 값 (1/${TUNE_REF_DEN} 기준 배율)</h3>
    <table><tr><th></th>${WORLD_SIZES.map((s) => `<th>${s.name} 1/${s.den}</th>`).join('')}</tr>${(Object.keys(WORLD_TUNE) as TuneKey[]).map((k) => `<tr><td>${WORLD_TUNE[k].name}</td>${WORLD_SIZES.map((s) => `<td>${WORLD_TUNE[k].by === 'none' ? '그대로' : `×${n1(tune(s, k), 2)}`}</td>`).join('')}</tr>`).join('')}</table>
    <div class="note">걷는 빠르기 초당 ${ECONOMY.walkSpeed}m, 하루 ${DAY.length / 60}분(1배속), 길이 굽는 만큼 ${KOREA.detour}배. 제주는 뱃길 없이 거리만 셌습니다. Manor Lords 지도는 개발자가 말한 약 ${KOREA.compare.manorLords}km²로 어림했습니다.</div>`;
  el.querySelector('[data-x]')!.addEventListener('click', toggleTable);
  ui.append(el);
}
/** 마을 놓기 시험 결과: 줄을 누르면 그 마을로 */
function trialTable() {
  const el = document.createElement('div'); el.className = 'korea-table hanji'; table = el;
  const T = W.trials, ok = T.filter((q) => !q.fails.length).length;
  el.innerHTML = `<div style="float:right"><button data-x>닫기</button></div><h3>마을 놓기 시험: ${T.length}곳 가운데 ${ok}곳 성공</h3>
    <table><tr><th>지대 (누르면 가기)</th><th>초가집</th><th>밭 비탈</th><th>벌목장까지</th><th>높은 기단</th><th>더 지을 자리</th><th>결과</th></tr>
    ${T.map((q, i) => `<tr><td><button data-t="${i}">${REGIONS[q.region - 1].name} ${q.name}</button></td><td>${q.buildings.filter((b) => b.id === 'choga_house').length}채</td><td>${q.field ? n1(q.field.slope, 2) : '-'}</td><td>${q.campDist ? `${n1(q.campDist, 0)} m` : '-'}</td><td>${q.buildings.filter((b) => b.podium).length || '-'}</td><td>${q.room}채</td><td>${q.fails.join(' / ') || '모두 놓음'}</td></tr>`).join('')}</table>
    <div class="note">관아 1 · 초가집 ${VILLAGE_TRIAL.houses} · 밭 ${VILLAGE_TRIAL.field.join('×')}m · 벌목장 1. 시작 터를 고르지 않은 땅에, 지금 게임의 배치 규칙(경사·물·겹침·걸어서 닿기)으로 놓았습니다. 더 지을 자리: 관아 둘레 ${VILLAGE_TRIAL.growR}m 안에 더 들어가는 초가집 수.</div>`;
  el.querySelector('[data-x]')!.addEventListener('click', toggleTable);
  el.querySelectorAll<HTMLElement>('[data-t]').forEach((b) => b.addEventListener('click', () => { const q = T[Number(b.dataset.t)]; if (table) toggleTable(); descend(q.x, q.z); }));
  ui.append(el);
}
window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') wholeMap(); if (e.code === 'Escape') { if (table) toggleTable(); else if (W.lab?.tool) { W.lab.pick(null); drawPanel(); } } if (e.code === 'KeyR' && W.lab?.tool) { W.lab.turn(Math.PI / 12); moved = true; } });

// 지도 보기에서 누른 곳으로 내려가기 (끌기와 구별)
let down: [number, number] | null = null;
renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0) down = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('mouseup', (e) => {
  if (e.button || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  if (W.lab?.tool && W.u.uMap.value < 0.4) { const p = cam.pickGround(e.clientX, e.clientY); if (p) W.lab.click(p.x, p.z); return; }
  if (W.u.uMap.value < 0.4) return;
  const p = cam.pickGround(e.clientX, e.clientY); if (p) descend(p.x, p.z);
});
/** 미리보기는 한 프레임에 한 번만 */
let moved = false; const at = [0, 0];
renderer.domElement.addEventListener('mousemove', (e) => { at[0] = e.clientX; at[1] = e.clientY; moved = true; });
window.addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.resize(innerWidth, innerHeight); });

// ── 프레임 ──
const abs = new THREE.Vector3(), ray = new THREE.Vector3();
let last = performance.now(), fps = 60, cpu = 0, hud = 0, firstReady = 0, hintKey = '';
function frame(dt: number) {
  const c0 = performance.now(), M = KOREA.map;
  const mapT = THREE.MathUtils.smoothstep(cam.distance, L() * M.from, L() * M.to);
  cam.mapBlend = mapT; cam.zoomSpeed = 1 + 1.6 * THREE.MathUtils.smoothstep(cam.distance, 60, 500);
  cam.update(dt);
  const c = cam.camera; abs.copy(c.position);
  if (Math.hypot(abs.x - origin.x, abs.z - origin.z) > KOREA.originStep) { origin.set(Math.round(abs.x), 0, Math.round(abs.z)); world.position.set(-origin.x, 0, -origin.z); }
  c.position.sub(origin); cam.offset.copy(origin);
  const d = cam.distance;
  c.near = THREE.MathUtils.clamp((abs.y - Math.max(0, W.t.heightAt(abs.x, abs.z))) * 0.12, 0.4, 400); c.far = Math.max(6000, d * 3.5 + 4000); c.updateProjectionMatrix(); c.updateMatrixWorld();
  W.u.uOrigin.value.set(origin.x, origin.z); W.u.uMap.value = mapT; W.u.uPx.value = (2 * Math.tan((c.fov * Math.PI) / 360)) / innerHeight;
  fog.near = d * 1.1 + 60 + mapT * 1e6; fog.far = d * 2.8 + 750 + mapT * 2e6;
  sky.position.set(c.position.x, 0, c.position.z); sky.visible = mapT < 1; sky.scale.setScalar(Math.max(1, (c.far * 0.9) / 4000));
  const sw = c.far * 2.2; W.sea.scale.set(sw, 1, sw); W.sea.position.set(abs.x, 0, abs.z);
  (W.range.material as THREE.MeshBasicMaterial).opacity = mapT; W.range.visible = mapT > 0.01;
  // 그림자는 보는 곳 둘레만
  const ext = THREE.MathUtils.clamp(d * 1.1, 40, 220), sc = sun.shadow.camera; sun.castShadow = d < 700;
  if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 800; sc.updateProjectionMatrix(); }
  const tx = (ext * 2) / 2048, sx = Math.round(cam.target.x / tx) * tx - origin.x, sz = Math.round(cam.target.z / tx) * tx - origin.z;
  sun.target.position.set(sx, cam.target.y, sz); sun.position.copy(sunDir).multiplyScalar(300).add(sun.target.position);
  W.tiles.splitK = KOREA.tile.splitK + (KOREA.tile.splitMapK - KOREA.tile.splitK) * mapT;
  W.tiles.update(abs); W.nature.update(abs); W.vill.update(dt, abs, c, origin); W.w.pump();
  if (W.lab) { if (moved && W.lab.tool) { const p = cam.pickGround(at[0], at[1]); if (p) W.lab.hover(p.x, p.z); } moved = false; W.lab.update(dt, abs, cam.target, c, origin); }
  renderer.info.reset(); renderer.render(scene, c);
  W.labels.update(c, origin, d, fog.far * (mapT > 0.5 ? 1e6 : 0.6));
  cpu += (performance.now() - c0 - cpu) * 0.1;
  if (!firstReady && W.tiles.ready && W.w.pending === 0) firstReady = performance.now() - t0;
  hud += dt;
  if (hud > 0.4) {
    hud = 0;
    const view = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): [number, number] => {
      ray.set(a, b, 0.5).unproject(c).sub(c.position).normalize();
      const k = ray.y < -0.02 ? Math.min(-c.position.y / ray.y, d * 4) : d * 4; return [abs.x + ray.x * k, abs.z + ray.z * k];
    });
    W.mini.draw(cam.target, view);
    const s = stats();
    panel.querySelector('.perf')!.textContent = `초당 ${s.fps}장 · 계산 ${s.cpuMs}ms\n그리기 묶음 ${s.calls} · 삼각형 ${n1(s.tris / 1e4, 0)}만\n지형 타일 ${s.shown}/${s.kept} · 나무 ${n1(s.trees, 0)}\n메모리 ${s.heapMB}MB · 처음 불러오기 ${n1(s.loadMs / 1000)}초`;
    const box = panel.querySelector('.lab');
    if (box && W.lab) { const m = W.lab.memory; box.textContent = `건물 ${W.lab.built.size} · 길 ${W.lab.roads.roads.edges.length} · 백성 ${W.lab.folk.length}\n땅 자료 ${n1(m.total)}MB · 걷기 셈 ${n1(W.lab.ms, 2)}ms`; }
    const h = W.lab?.tool && mapT < 0.4 ? W.lab.why || (W.lab.tool === 'road' ? '누른 곳에서 누른 곳까지 길을 냅니다 · Esc 그만' : W.lab.tool === 'erase' ? '지울 건물이나 길을 누르세요 · Esc 그만' : '누르면 놓습니다 · R 돌리기 · Esc 그만') : W.lab?.why ? W.lab.why : mapT > 0.4 ? '지도에서 원하는 곳을 누르면 내려갑니다' : `${regionName()} · WASD 이동 · 휠 확대·축소 · Q·E 회전`;
    if (h !== hintKey) hint.textContent = hintKey = h;
  }
}
const regionName = () => { const r = W.t.regionAt(cam.target.x, cam.target.z); return r === 0 ? '바다' : r === 10 ? '국경 너머' : REGIONS[r - 1].name; };
function stats() {
  const i = renderer.info.render, mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return { fps: Math.round(fps), cpuMs: Math.round(cpu * 10) / 10, calls: i.calls, tris: i.triangles, ...W.tiles.stats, tileMB: Math.round(W.tiles.memoryMB), trees: W.nature.instances, heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : 0, loadMs: Math.round(firstReady), dataMs: Math.round(tData), buildMs: Math.round(W.buildMs), pending: W.w.pending, geos: renderer.info.memory.geometries };
}
/** 성능 재기: 고를 수 있는 크기마다 × 가까이·중간·지도 — 지금 이 컴퓨터에서 */
async function bench() {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), out: string[] = [], back = W.size;
  for (const s of KOREA_SIZES.filter((k) => WORLD_SIZES.some((w) => String(w.den) === k.id))) {
    setSize(s);
    for (const [n, dist] of [['가까이', 90], ['중간', 700], ['지도', L() * WHOLE]] as [string, number][]) {
      gotoRegion(3, true); cam.setView({ distance: dist }, true); if (n === '지도') { cam.lookAt(0, 0); cam.setView({}, true); }
      for (let k = 0; k < 40 && (k < 4 || W.w.pending); k++) await wait(250);
      frames = 0; const a = performance.now(); await wait(2000);
      const st = stats(); out.push(`<tr><td>${s.name} ${n}</td><td>${Math.round((frames * 1000) / (performance.now() - a))}</td><td>${st.cpuMs}</td><td>${st.calls}</td><td>${n1(st.tris / 1e4, 0)}만</td><td>${st.heapMB}</td></tr>`);
    }
  }
  setSize(back); if (table) toggleTable();
  const el = document.createElement('div'); el.className = 'korea-table hanji'; table = el;
  el.innerHTML = `<div style="float:right"><button data-x>닫기</button></div><h3>이 컴퓨터에서 잰 성능</h3><table><tr><th></th><th>초당 장</th><th>계산 ms</th><th>그리기 묶음</th><th>삼각형</th><th>메모리 MB</th></tr>${out.join('')}</table>`;
  el.querySelector('[data-x]')!.addEventListener('click', toggleTable); ui.append(el);
}
let frames = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.25); last = now; frames++;
  if (dt > 0) fps += (1 / dt - fps) * 0.08;
  frame(dt);
}

await loading.step(0.3, '산과 강을 빚는 중');
setSize(sizeOf(q.get('korea')));
cam.resize(innerWidth, innerHeight);
await loading.step(0.7, '바다를 채우는 중');
cam.lookAt(0, L() * 0.015); cam.setView({ distance: L() * WHOLE, yaw: 0, pitch: 0.75 }, true);
// 새 게임 화면에서 지역을 고르고 왔으면 그 지역의 시작 자리로
const home = REGIONS.findIndex((r) => r.id === q.get('region')); if (home >= 0) gotoRegion(home, true);
requestAnimationFrame(loop);
for (let k = 0; k < 200 && !W.tiles.ready; k++) await new Promise((r) => setTimeout(r, 30));
loading.done();
Object.assign(window, { korea: { worldNodes, WORLD_SIZES, REAL, worldInfo, get W() { return W; }, cam, stats, setSize: (id: string) => setSize(sizeOf(id)), buildableShare, landReport, findSites, siteInZone, tryVillages, tryVillage, flatAround, settleStats, zoneRegion, prepare, KoreaTerrain, LAND_RULES, LAND_CURVE, SETTLE_ZONES, gotoRegion, descend, wholeMap, opts, applyOpts, origin, KOREA, tableOf, KOREA_SIZES, raw, REGIONS, THREE, renderer, bench } });
