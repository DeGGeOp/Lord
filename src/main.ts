import './ui/hanji.css';
import { Game } from './core/Game';
import { Terrain } from './world/Terrain';
import { generateNature } from './world/NatureGen';
import { createRenderer } from './render/Renderer';
import { setupScene } from './render/SceneSetup';
import { buildTerrainMesh, buildWater } from './render/TerrainMesh';
import { NatureMesh } from './render/NatureMesh';
import { CameraController } from './render/CameraController';
import { HUD } from './ui/HUD';
import { createHelp, DebugOverlay, showTitleCard } from './ui/Overlays';
import { RESOURCES } from './data/resources';

const SEED = Number(new URLSearchParams(location.search).get('seed')) || 20261219;

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

const game = new Game();
const terrain = new Terrain({ seed: SEED, size: 480, cell: 2 });
const nature = generateNature(terrain);

const renderer = createRenderer(app);
const rig = setupScene(SEED, terrain.half);
rig.scene.add(buildTerrainMesh(terrain));
rig.scene.add(buildWater(terrain));
rig.scene.add(new NatureMesh(terrain, nature).group);

const cam = new CameraController(terrain, renderer.domElement);

const hud = new HUD(ui, RESOURCES);
const help = createHelp(ui);
const debug = new DebugOverlay(ui);

const setSpeed = (s: number) => { game.speed = s; hud.setSpeed(s); };
hud.onSpeed = setSpeed;
let lastSpeed = 1;
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); if (game.speed) { lastSpeed = game.speed; setSpeed(0); } else setSpeed(lastSpeed); }
  if (e.code === 'Digit1') setSpeed(1);
  if (e.code === 'Digit2') setSpeed(2);
  if (e.code === 'Digit3') setSpeed(3);
  if (e.code === 'KeyH') help.classList.toggle('hidden');
  if (e.code === 'F3') { e.preventDefault(); debug.el.classList.toggle('hidden'); }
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

game.addFrameUpdater({
  frame(dt) {
    cam.update(dt);
    rig.follow(cam.target, cam.distance);
    renderer.render(rig.scene, cam.camera);
    const info = renderer.info.render;
    debug.update(dt, {
      '드로우콜': info.calls,
      '삼각형': info.triangles.toLocaleString(),
      '시드': SEED,
      '틱': game.tick,
      '지면': hover,
    });
  },
});

showTitleCard();
game.bus.emit('world:ready', { seed: SEED });
game.start();
