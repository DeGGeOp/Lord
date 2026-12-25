import type { BuildingDef } from './types';
import { START_CONDITIONS } from '../startConditions';

const def: BuildingDef = {
  id: 'gwana',
  name: '관아',
  description: '고을을 다스리는 본부. 게임 시작 시 하나가 주어진다.',
  footprint: [5, 3],
  stages: [
    { id: 'site',       work: 20, materials: {} },
    { id: 'foundation', work: 45, materials: { stone: 20 } },
    { id: 'plinth',     work: 15, materials: { stone: 12 } },
    { id: 'pillars',    work: 35, materials: { wood: 16 } },
    { id: 'frame',      work: 50, materials: { wood: 24 } },
    { id: 'rafters',    work: 30, materials: { wood: 14 } },
    { id: 'walls',      work: 40, materials: { clay: 16, straw: 6 } },
    { id: 'roof',       work: 60, materials: { clay: 10, tile: 40 } },
  ],
  role: { type: 'hq' },
  // 창고가 생기기 전까지 임시 창고 (오른쪽 마당 더미 — 저장량에 따라 커지고 작아진다)
  tempStore: START_CONDITIONS.gwanaStore,
  // 기와집은 데이터 수치에 1.1배 (메쉬 확대 아님)
  sizeScale: 1.1,
  // 기와 건물: 고급 창호 (머름 위 쌍창, 띠살 분합, 대청 뒤 바라지문)
  openingStyle: 'gentry',
  visual: {
    roof: 'paljak',
    // 관아: 겹처마(부연)에 막새
    eaves: { buyeon: true },
    pillarHeight: 3.1,
    pillarRadius: 0.165,
    foundation: { height: 0.9, margin: 1.0, material: 'stone' },
    // 어칸(가운데)을 넓게
    bayWidths: { front: [2.7, 2.7, 3.6, 2.7, 2.7] },
    // 어칸은 들어열개 분합문을 들어 올려 안쪽 대청이 보이게, 위에 현판
    openBays: { front: [2], style: 'liftedDoors', signboard: true },
    walls: {
      finish: 'plaster',
      front: ['window', 'tallDoor', 'tallDoor', 'tallDoor', 'window'],
      back: ['wall', 'window', 'window', 'window', 'wall'],
      left: ['wall', 'window', 'wall'],
      right: ['wall', 'window', 'wall'],
    },
    palette: { wood: 0x6b3f2e, beam: 0x5f7f6a },
  },
  // 가운데 세 칸 대청 + 정면 툇마루
  maru: { type: 'daecheong', bays: [1, 2, 3], toet: true },
  props: [
    { kind: 'paving', from: 'front', x: 0, z: 3.8, params: { w: 7.2, d: 4.2 } },
    { kind: 'flagPole', from: 'front', x: -4.8, z: 2.2 },
    { kind: 'flagPole', from: 'front', x: 4.8, z: 2.2, rot: 180 },
    // 시작 자원 더미 (관아 오른쪽 마당)
    { kind: 'logCrib', from: 'right', x: 1.6, z: -2.4, rot: 90, params: { len: 2.6, layers: 8 }, stock: 'wood' },
    { kind: 'stoneStack', from: 'right', x: 1.4, z: -0.2, rot: 90, stock: 'stone', params: { big: 9, mid: 12, small: 14 } },
    { kind: 'clayMound', from: 'right', x: 1.6, z: 2.0, params: { r: 1.2, n: 11, cover: 1 }, stock: 'clay' },
    { kind: 'strawStack', from: 'right', x: 3.9, z: -2.3, params: { r: 1.05, layers: 6 }, stock: 'straw' },
    { kind: 'tileStack', from: 'right', x: 3.6, z: -0.2, rot: 90, params: { len: 1.8, rows: 4 }, stock: 'tile' },
    { kind: 'sackPile', from: 'right', x: 3.7, z: 1.9, stock: 'rice' },
    { kind: 'fishRack', from: 'right', x: 5.8, z: -1.6, rot: 90, stock: 'fish', params: { len: 1.8, n: 7 } },
    { kind: 'meatRack', from: 'right', x: 5.8, z: 1.4, rot: 90, stock: 'meat', params: { len: 1.6, n: 4 } },
  ],
  buildable: false,
};

export default def;
