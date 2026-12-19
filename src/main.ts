import './ui/hanji.css';

import { Game } from './core/Game';
import { GameState } from './core/GameState';
import { Registry } from './core/Registry';
import { siteSize } from './data/buildings/types';
import { Terrain } from './world/Terrain';
import { generateNature } from './world/NatureGen';
import { createRenderer } from './render/Renderer';
import { setupScene } from './render/SceneSetup';
import { buildTerrainMesh, buildWater } from './render/TerrainMesh';
import { NatureMesh } from './render/NatureMesh';
import { CameraController } from './render/CameraController';
import { BuildingRenderer } from './render/BuildingRenderer';
import { ConstructionSystem } from './systems/ConstructionSystem';
import { DebugCrewSystem } from './systems/DebugCrewSystem';
import { HUD } from './ui/HUD';
import { createHelp, DebugOverlay, showTitleCard } from './ui/Overlays';
import { BuildingPanel } from './ui/BuildingPanel';
import { ConstructionDebug } from './ui/ConstructionDebug';
import { WorldLabels } from './ui/WorldLabels';
import { RESOURCES } from './data/resources';

const SEED = Number(new URLSearchParams(location.search).get('seed')) || 20261219;

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

// ── 월드 ─────────────────────────────
const game = new Game();
const state = new GameState(SEED);
const terrain = new Terrain({ seed: SEED, size: 480, cell: 2 });
const nature = generateNature(terrain);

// ── 시스템 ───────────────────────────
const construction = new ConstructionSystem(state, game.bus);
const crew = new DebugCrewSystem(state, construction);
game.addSystem(construction);
game.addSystem(crew);

// ── 렌더 ─────────────────────────────
const renderer = createRenderer(app);
const rig = setupScene(SEED, terrain.half);
rig.scene.add(buildTerrainMesh(terrain));
rig.scene.add(buildWater(terrain));
rig.scene.add(new NatureMesh(terrain, nature).group);
const cam = new CameraController(terrain, renderer.domElement);

const labels = new WorldLabels(ui);
const buildings = new BuildingRenderer(terrain, construction, labels);
rig.scene.add(buildings.group);

// ── UI ───────────────────────────────
const hud = new HUD(ui, RESOURCES);
const help = createHelp(ui);
const debug = new DebugOverlay(ui);
const panel = new BuildingPanel(ui, construction);
const dev = new ConstructionDebug(ui, construction, crew);

const select = (uid: number | null) => {
  buildings.select(uid, state.buildings);
  const b = uid != null ? state.building(uid) : undefined;
  panel.show(b);
  dev.setSelected(b);
};
panel.onClose = () => select(null);

game.bus.on('construction:completed', ({ uid }) => buildings.celebrate(uid));
game.bus.on('building:removed', ({ uid }) => { if (buildings.selected === uid) select(null); });

/** 2단계 임시 배치: 시작 지점 주변의 빈 자리를 찾아 터를 잡는다 (3단계에서 배치 UI로 대체) */
function spawn(defId: string): number | null {
  const def = Registry.building(defId);
  const { w, d } = siteSize(def);
  const slots: [number, number][] = [[0, 0]];
  for (let r = 1; r <= 4; r++) {
    for (let k = 0; k < 8 * r; k++) {
      const a = (k / (8 * r)) * Math.PI * 2;
      slots.push([Math.cos(a) * r * 17, Math.sin(a) * r * 17]);
    }
  }
  for (const [x, z] of slots) {
    const overlap = state.buildings.some((o) => {
      const s = siteSize(Registry.building(o.defId));
      return Math.abs(o.x - x) < (s.w + w) / 2 + 1.5 && Math.abs(o.z - z) < (s.d + d) / 2 + 1.5;
    });
    if (overlap) continue;
    let sum = 0, n = 0, wet = false;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const px = x - w / 2 + (w * i) / 4, pz = z - d / 2 + (d * j) / 4;
      sum += terrain.heightAt(px, pz); n++;
      if (terrain.isWater(px, pz) || terrain.slopeAt(px, pz) > 0.35) wet = true;
    }
    if (wet) continue;
    const b = construction.create(defId, x, z, 0, sum / n);
    return b.uid;
  }
  return null;
}

dev.onSpawn = (id) => {
  const uid = spawn(id);
  if (uid != null) {
    const b = state.building(uid)!;
    cam.lookAt(b.x, b.z);
    select(uid);
  }
};
dev.onReset = () => {
  [...state.buildings].forEach((b) => construction.remove(b.uid));
  select(null);
};

// 시작: 초가집 한 채를 바로 짓기 시작
const first = spawn('choga_house');
cam.lookAt(0, 0);
cam.setView({ distance: 30, pitch: 0.6 }, true);
if (first != null) select(first);

// ── 입력 ─────────────────────────────
const setSpeed = (s: number) => { game.speed = s; hud.setSpeed(s); };
hud.onSpeed = setSpeed;
let lastSpeed = 1;
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space') { e.preventDefault(); if (game.speed) { lastSpeed = game.speed; setSpeed(0); } else setSpeed(lastSpeed); }
  if (e.code === 'Digit1') setSpeed(1);
  if (e.code === 'Digit2') setSpeed(2);
  if (e.code === 'Digit3') setSpeed(3);
  if (e.code === 'KeyH') help.classList.toggle('hidden');
  if (e.code === 'F3') { e.preventDefault(); debug.el.classList.toggle('hidden'); }
  if (e.code === 'F4') { e.preventDefault(); dev.el.classList.toggle('hidden'); }
  if (e.code === 'Escape') select(null);
});

let down: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 5) return;
  const p = cam.pickGround(e.clientX, e.clientY);
  select(p ? buildings.pick(p.x, p.z, state.buildings) : null);
});

const resize = () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  cam.resize(window.innerWidth, window.innerHeight);
};
window.addEventListener('resize', resize);
resize();

let hover = '-';
renderer.domElement.addEventListener('mousemove', (e) => {
  const p = cam.pickGround(e.clientX, e.clientY);
  hover = p
    ? `${p.x.toFixed(1)}, ${p.z.toFixed(1)} · 높이 ${terrain.heightAt(p.x, p.z).toFixed(1)} · 경사 ${terrain.slopeAt(p.x, p.z).toFixed(2)}${terrain.isWater(p.x, p.z) ? ' · 물' : ''}`
    : '-';
});

// ── 프레임 ───────────────────────────
game.addFrameUpdater({
  frame(dt) {
    cam.update(dt);
    rig.follow(cam.target, cam.distance);
    buildings.frame(dt, state.buildings);
    panel.update(dt, buildings.selected != null ? state.building(buildings.selected) : undefined);
    renderer.render(rig.scene, cam.camera);
    labels.update(dt, cam.camera, window.innerWidth, window.innerHeight);
    const info = renderer.info.render;
    const st = buildings.stats();
    debug.update(dt, {
      '드로우콜': info.calls,
      '삼각형': info.triangles.toLocaleString(),
      '건물': `${st.count}채 · 부재 ${st.parts.toLocaleString()} · 병합 ${st.baked}`,
      '틱': game.tick,
      '지면': hover,
    });
  },
});

showTitleCard();
game.bus.emit('world:ready', { seed: SEED });
game.start();

// 개발 중 콘솔에서 상태를 들여다볼 수 있게
Object.assign(window as object, { game, state, construction, crew });
