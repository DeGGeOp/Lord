import { setSimRng, simRandom, simRngState } from './core/simRng';
import type { TownView } from './korea/TownView';
import type { CrossView } from './korea/CrossView';
import { EARTH_RULES, SWIDDEN } from './data/earthworks';
import { emptyEarth } from './entities/Earthwork';
import type { Podium } from './entities/PodiumGeom';
import { EarthworkRenderer } from './render/EarthworkRenderer';
import { SwiddenFx } from './render/SwiddenFx';
import { EarthCrew } from './systems/EarthCrew';
import { EarthworkSystem } from './systems/EarthworkSystem';
import { SwiddenSystem, frontOf, isSwidden } from './systems/SwiddenSystem';
import { EarthTool, type EarthMode } from './ui/EarthTool';
import { GENTRY } from './data/gentry';
import { MAP } from './data/map';
import { bootParams, isLobby, lobbyKind, perfMode, reboot } from './core/Boot';
import { PathWarm } from './systems/PathWarm';
import { frameLog } from './core/FrameLog';
import { AutoQuality, qualitySteps } from './core/AutoQuality';
import { gpuName } from './core/perfProbe';
import { VERSION } from './core/version';
import { TOOL_RULE } from './data/fidget';
import './ui/fonts.css';
import './ui/hanji.css';
import './ui/lobby.css';
import './korea/korea.css';
import { LOBBY } from './data/lobby';
import { Lobby } from './ui/Lobby';
import { bootSlot, loadBroken, lobbyHooks, NEW_SETTINGS, regionName, showLoadError, slotTools, startNew } from './ui/SaveMenu';
import { RegionSelect } from './ui/RegionSelect';
import { DEFAULT_REGION, REGIONS, region } from './data/regions';
import { UNITS } from './data/units';
import { START_CONDITIONS } from './data/startConditions';
import { EDUCATION } from './data/education';
import { callName } from './data/names';
import { officeDef } from './data/offices';
import { isChild } from './systems/People';
import { Loading } from './ui/Loading';
import { PauseMenu } from './ui/PauseMenu';
import { confirmDialog, dialog, dialogOpen } from './ui/Dialog';
import { SAVES } from './data/save';
import { worldSize } from './data/worldSizes';
import { clearLive, exportSlot, importFile, LEGACY_SLOT, listSlots, nextAutoSlot, readSlot, setPending, slotName, takePending, writeSlot } from './core/SaveSlots';
import { Campaign } from './campaign/Campaign';
import { CampaignMap } from './ui/CampaignMap';
import { createCampaign, foodNeed, foodOf, housingOf, stepRegion } from './campaign/sim';
import { adjacent as adjacentRegion, armyAt, findPath, hallSite, setCoarseWorld } from './campaign/geo';
import { crossList, tripDays, woodFor } from './campaign/cross';
import { crossNotes } from './campaign/bridges';
import type { ArmyView } from './korea/ArmyView';
import { KOREA } from './data/koreaWorld';
import type { KoreaScene } from './korea/KoreaScene';
import type { OpenWorld } from './korea/OpenWorld';
import { regionsOf, rel, enemiesOf } from './campaign/diplomacy';
import { autoResolve, headcount } from './campaign/battle';
import type { AbsBuilding, Army, CampaignState, LiveForce, RegionSim, Res, WallSim } from './campaign/types';
import { SIEGE_WAR } from './data/siegeWar';
import { walled, wallMul, wallText } from './campaign/walls';
import { assailOf, burnRaid, defSide, engineList, foodDaysOf, insideDays, odds, oddsReady, sortie } from './campaign/siege';
import { ARMY, BATTLE, CAMPAIGN, OCCUPY } from './data/campaign';
import { DEFAULT_SETTINGS, type CampaignSettings } from './data/ai/difficulty';
import { idbDel, idbGet, idbSet } from './core/idb';
import { jo } from './core/josa';
import { initSlots, dateText, SLOTS } from './core/SaveSlots';


import { Game } from './core/Game';
import { GameState } from './core/GameState';
import { Registry } from './core/Registry';
import { accepts, bufferOf, gatherOf, pickVariant, storageOf, variantsOf } from './data/buildings/types';
import { CameraGuard } from './render/CameraGuard';
import { BUILDING_LOD } from './data/renderLod';
import { PERF_BUDGET } from './data/perfBudget';
import { DEBUG_VIEWS } from './data/debugViews';
import { jointCheck, jointSum } from './render/hanok/jointCheck';
import { generateHanok, RIDGE_GAP_TOL } from './render/hanok/HanokGenerator';
import type { RoofGrain } from './render/hanok/types';
import { getLayout, rectToWorld, validateDoorMaru, type Rect } from './entities/BuildingLayout';
import { migrateBuilding, type BuildingState } from './entities/Building';
import { Terrain } from './world/Terrain';
import { traitsOf } from './data/regionTraits';
import { generateNature } from './world/NatureGen';
import { generateHabitats } from './world/HabitatGen';
import { generateVeins } from './world/VeinGen';
import type { VeinState } from './entities/Vein';
import { VeinOverlay } from './ui/VeinOverlay';
import { VeinCues } from './render/VeinCues';
import { MineSystem } from './systems/MineSystem';
import { MineView } from './render/MineView';
import { MINE } from './data/mine';
import { ORES, ORE_ORDER, VEIN, veinBand } from './data/ores';
import { mineDims } from './entities/MineGeom';
import { EcologySystem } from './systems/EcologySystem';
import { AnimalRenderer } from './render/AnimalRenderer';
import { DockRenderer } from './render/DockRenderer';
import { dockFor, onDeck, type Dock } from './entities/DockGeom';
import { FishRipples } from './render/FishRipples';
import { FishingView } from './render/FishingView';
import { EcoOverlay } from './ui/EcoOverlay';
import { WaterOverlay } from './ui/WaterOverlay';
import { FloodSystem } from './systems/FloodSystem';
import { Waterways } from './world/Waterways';
import { createRenderer } from './render/Renderer';
import { setupScene } from './render/SceneSetup';
import { TerrainChunks, buildWater } from './render/TerrainMesh';
import * as THREE from 'three';
import { RoadNetwork } from './systems/RoadNetwork';
import { Pathfinder } from './systems/Pathfinder';
import { ColliderSystem } from './systems/ColliderSystem';
import { Mover } from './systems/Movement';
import { trafficTest } from './systems/BridgeTrafficTest';
import { BridgeTraffic } from './systems/BridgeTraffic';
import { CROSSINGS } from './data/crossings';
import { RoadLink } from './systems/RoadLink';
import { CartSystem } from './systems/CartSystem';
import { SpeedTest } from './systems/SpeedTest';
import { BridgeScene } from './systems/BridgeScene';
import { FRAME } from './data/frame';
import { ShaderWarm } from './render/ShaderWarm';
import { BRIDGE_SCENE } from './data/bridgeScene';
import { RoadJoinTest } from './systems/RoadJoinTest';
import { shapeOf, PlotSystem } from './systems/PlotSystem';
import { WallSystem } from './systems/WallSystem';
import { WallRenderer } from './render/WallRenderer';
import { PlotRenderer } from './render/PlotRenderer';
import { PlotEditor, PlotOptions, PlotTool } from './ui/PlotTool';
import { FieldRenderer } from './render/FieldRenderer';
import type { PlotTypeId } from './data/plots';
import type { PlotState } from './entities/Plot';
import { JOIN_TEST } from './data/roadJoinTest';
import { RoadRenderer } from './render/RoadRenderer';
import { VehicleRenderer } from './render/VehicleRenderer';
import { RoadTool, type RoadMode } from './ui/RoadTool';
import { BridgePicker, BridgeTool, type BridgeMode } from './ui/BridgeTool';
import { BridgePanel, DOWN_TEXT, matList, stopText } from './ui/BridgePanel';
import { bridgeParts, finished } from './entities/BridgeGeom';
import { BridgeSystem } from './systems/BridgeSystem';
import { BridgeWear } from './systems/BridgeWear';
import { BridgeWar } from './systems/BridgeWar';
import { warTest } from './systems/BridgeWarTest';
import { BridgeCrew } from './systems/BridgeCrew';
import { BRIDGE_RULES, bridgeDef } from './data/bridges';
import { bridgeTest, bridgeWorkTest, layBridge, liftBridge, seasonTest } from './systems/BridgeTest';
import { BridgeRenderer } from './render/BridgeRenderer';
import { DriftRenderer } from './render/DriftRenderer';
import { FerryRenderer } from './render/FerryRenderer';
import { FerrySystem } from './systems/FerrySystem';
import { ferrySpots, ferryTest } from './systems/FerryTest';
import { FerryTool } from './ui/FerryTool';
import type { BoatId } from './data/ferries';
import { ROAD_RULES, roadGrade } from './data/roads';
import { WATERWAYS } from './data/waterways';
import { edgeWidth, nearestOnPoly, segIntersect, type RoadState } from './entities/Road';
import { FORT_DEFENSE, FORT_RULES, fortDef, type FortId } from './data/walls';
import type { FortLine } from './entities/Fort';
import { emptyForts } from './entities/Fort';
import { FortSystem, fortProfile } from './systems/FortSystem';
import { SiegeSystem } from './systems/SiegeSystem';
import { SiegeRenderer } from './render/SiegeRenderer';
import { SiegePanel } from './ui/SiegePanel';
import { emptySiege } from './entities/Siege';
import type { SquadState } from './entities/Squad';
import { ENGINES, SIEGE, type EngineId } from './data/siege';
import { WallTopSystem } from './systems/WallTopSystem';
import { FortCrew } from './systems/FortCrew';
import { FortRenderer } from './render/FortRenderer';
import { LitterView } from './render/LitterView';
import { FortOptions, FortPanel, FortTool, type FortMode } from './ui/FortTool';
import { localToWorld } from './entities/BuildingLayout';
import { NatureMesh } from './render/NatureMesh';
import { PitSystem } from './systems/PitSystem';
import { PitRenderer } from './render/PitRenderer';
import { WaterRenderer } from './render/people/WaterRenderer';
import { WATER } from './data/water';
import { WaterSystem } from './systems/WaterSystem';
import { AdviceSystem } from './systems/AdviceSystem';
import { FoodSystem } from './systems/FoodSystem';
import { FOOD, FOOD_KINDS } from './data/food';
import { AreaTool } from './ui/AreaTool';
import { PitTool, type PitDraft } from './ui/PitTool';
import { doorPoint } from './systems/Stockpile';
import { pitCorners, pitW, PIT_DONE } from './entities/Pit';
import { PIT } from './data/quarryPit';
import { CLAY } from './data/clayPit';
import { FOREST } from './data/forestry';
import { ForestSystem } from './systems/Forest';
import { present, standing, type ResourceNode } from './entities/ResourceNode';
import { CameraController } from './render/CameraController';
import { ShadowPass } from './render/ShadowPass';
import { BuildingRenderer } from './render/BuildingRenderer';
import { ConstructionSystem } from './systems/ConstructionSystem';
import { DebugCrewSystem } from './systems/DebugCrewSystem';
import { LABOR } from './data/labor';
import { DAY, clockText, isNight } from './data/daynight';
import { COLLIDE } from './data/colliders';
import { WORLD } from './data/world';
import { pagedTest } from './systems/PagedTest';
import { fordPaths, fordShapes } from './systems/WaterTest';
import { DoorAnimator } from './render/DoorAnimator';
import { ColliderDebugView } from './render/ColliderDebugView';
import type { UnitStateData } from './entities/Unit';
import { isWorker, LaborSystem } from './systems/Labor';
import { BuildCrewSystem } from './systems/BuildCrewSystem';
import { FarmSystem } from './systems/FarmSystem';
import { jobOf } from './data/buildings/types';
import { FactionController, type PitPlan } from './systems/FactionController';
import { GatherSystem } from './systems/GatherSystem';
import { HaulSystem } from './systems/HaulSystem';
import { Stockpile } from './systems/Stockpile';
import { PeopleView, galleryLooks, showMaxAmt, type Motion } from './render/people/PeopleView';
import { weaponCheck } from './render/people/weapons';
import { WeaponGallery } from './ui/WeaponGallery';
import { Sound } from './audio/Sound';
import { CombatSounds } from './audio/CombatSounds';
import { ArrowFx } from './render/ArrowFx';
import { onSettings, setSetting, settings as userSettings } from './core/Settings';
import type { ResourceId } from './data/resources';
import { VillagerSystem } from './systems/VillagerSystem';
import { newPerson } from './systems/People';
import { speciesOf } from './data/species';
import { HUNT } from './data/hunting';
import { AreaRing } from './render/AreaRing';
import { Occupancy, type Footprint } from './systems/Occupancy';
import { Ghost } from './render/Ghost';
import type { Placement } from './ui/PlacementTool';
import { PlacementTool } from './ui/PlacementTool';
import { mulberry32 } from './core/rng';
import { SchoolSystem } from './systems/SchoolSystem';
import { ExamSystem } from './systems/ExamSystem';
import { OfficeSystem } from './systems/OfficeSystem';
import { ResearchSystem, emptyResearch } from './systems/ResearchSystem';
import { MilitarySystem } from './systems/MilitarySystem';
import { DamageView } from './render/DamageView';
import { AlarmSystem } from './systems/AlarmSystem';
import { BanditSystem } from './systems/BanditSystem';
import { BANDITS } from './data/ai/bandits';
import { WaeguSystem } from './systems/WaeguSystem';
import { WAEGU, THREATS_DEFAULT } from './data/ai/waegu';
import { WaeguShipFx } from './render/WaeguShipFx';
import { COMBAT, hostile } from './data/combat';
import { BRIDGE_WAR } from './data/bridgeWar';
import { CombatSystem } from './systems/CombatSystem';
import { ClassSystem } from './systems/ClassSystem';
import { LandSystem } from './systems/LandSystem';
import { AddonSystem } from './systems/AddonSystem';
import { SEASON_LOOK, addonDef } from './data/plotAddons';
import { LandTool } from './ui/LandTool';
import { LandRenderer } from './render/LandRenderer';
import { classBadge } from './ui/LandUI';
import { CLASS_RULES } from './data/classes';
import { LAND as LAND_RULES } from './data/land';
import { ResearchPanel } from './ui/ResearchPanel';
import { SquadInput } from './ui/SquadInput';
import { DutyPanels } from './ui/DutyPanels';
import { errorReport, reportFailure, safe, setErrorHooks, watchGlobalErrors } from './ui/ErrorBanner';
import { recordCalls } from './core/CommandLog';
import { HUD } from './ui/HUD';
import { isKey } from './core/Keys';
import { DISPLAY } from './data/display';
import { UiFrame } from './ui/frame';
import { calendarText, seasonOf } from './data/calendar';
import { Tutorial } from './ui/Tutorial';
import { PickWindow } from './ui/PickWindow';
import { DockBar } from './ui/DockBar';
import { HoverTip } from './ui/HoverTip';
import type { DockId } from './data/pickMenu';
import type { BookTab } from './data/book';
import { Notices } from './ui/Notices';
import { BookPanel } from './ui/BookPanel';
import { DebugOverlay, showTitleCard } from './ui/Overlays';
import { BuildingPanel } from './ui/BuildingPanel';
import { ConstructionDebug } from './ui/ConstructionDebug';
import { WorkerBadges } from './ui/WorkerBadges';
import { WorldLabels } from './ui/WorldLabels';
import { UpkeepSystem } from './systems/UpkeepSystem';
import { HouseholdSystem } from './systems/HouseholdSystem';
import { PlotPanel } from './ui/PlotPanel';
import { SettingsPanel } from './ui/SettingsPanel';
import { migrateSave, saveProblem, serialize as packState, type SaveData } from './core/Save';
import { migrateHouseholds, type Household } from './entities/Household';
import { PLOT_RULES, WALL_RULES, plotType, wallDef } from './data/plots';
import { area as polyAreaOf, bboxOf, centroid, distToEdges, offsetPoly, pointInPoly, polyInside, polysOverlap, samplesIn, type P2 } from './core/geom';
import { OccDebugView } from './render/OccDebugView';
import { ROTATION } from './data/occupancy';
import { isLegacyShape, subPerimeter } from './entities/Plot';
import { CATEGORY_NAME, categoryOf, RESOURCES, RES_BY_ID } from './data/resources';

/** 로비: 고정 시드·작은 맵의 배경 마을 (data/lobby) — 메뉴에서 새 게임·불러오기를 고르면 다시 세운다 */
watchGlobalErrors();
// 저장 칸: IndexedDB에서 한 번 읽어 둔다 (예전 localStorage 칸은 옮긴다)
await initSlots();
const IN_LOBBY = isLobby();
if (IN_LOBBY) document.body.classList.add('in-lobby');
const SEED = IN_LOBBY ? LOBBY.seed : (bootParams().seed || 20261219);
/** 한반도 한 장의 축소 분모 (로비 배경 마을은 작은 제 땅을 쓴다 → 0) */
const OPEN = IN_LOBBY ? 0 : bootParams().open ?? worldSize().den;
const REGION = region(bootParams().region);
/** 지역의 성격 (동물·물고기·나무 배율) */
const LAND = IN_LOBBY ? undefined : REGION.land;
const loading = new Loading(IN_LOBBY ? '상량' : REGION.name, IN_LOBBY ? '조선 후기 · 마을 짓기' : bootParams().action === 'load' ? '불러오는 중' : `시드 ${SEED}`);
await loading.step(0.05, '땅을 고르는 중');

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;
/** 창과 단추는 가운데 16:9 틀 안에 (화면을 다 덮는 것과 땅 위 이름표는 ui에 바로) */
const uiFrame = new UiFrame(ui), frame = uiFrame.el;

// ── 월드 ─────────────────────────────
const game = new Game();
const state = new GameState(SEED);
setSimRng(SEED);
// 새 게임: 처음 며칠은 배고픔 벌칙 없음 (첫 창고를 짓기 전)
state.foodGrace = state.time + FOOD.graceDays;
const world = OPEN ? await (await import('./korea/OpenWorld')).openWorld(OPEN, REGION.id, SEED, bootParams().padFill) : null;
if (world) setCoarseWorld(world);
const terrain: Terrain = world?.terrain ?? new Terrain({ seed: SEED, size: LOBBY.map, cell: MAP.cell });
if (world) { state.open = OPEN; state.padFill = !!bootParams().padFill; }
state.mapSize = terrain.size;
await loading.step(0.3, '숲과 바위를 놓는 중');
/** 새 게임 설정 (지역 선택 화면 → 다시 세운 뒤 팔도를 만들 때) */
/**
 * 시작 자리: 물가 가까운 넓은 평지 후보를 차례로 — 둘레에 숲·바위가 넉넉하면 그 자리 (예전 지형은 맵 가운데).
 * 후보끼리는 떨어져 있게 고른다. 모두 모자라면 첫 후보.
 */
let START: [number, number] = [0, 0];
let made: ReturnType<typeof generateNature> | null = null;
if (world) {
  // 지역의 시작 자리(data/settlements 지대에서 고른 터)와 그 둘레 타일의 나무·바위
  START = world.home.hall;
  made = world.nodes();
} else made = generateNature(terrain);
const nature = made;
state.nodes = nature;
// 광맥 (data/ores): 시드·지형·시작 자리로 늘 같게 — 예전 세이브도 불러올 때 이것을 쓴다
const makeVeins = () => (IN_LOBBY ? [] : generateVeins(terrain, START, REGION.oreBonus));
state.veins = makeVeins();
await loading.step(0.55, '마을 자리를 그리는 중');

// ── 시스템 ───────────────────────────
const construction = new ConstructionSystem(state, game.bus);
const stock = new Stockpile(state);
const faction = new FactionController(state, game.bus);
const crew = new DebugCrewSystem();
// 노동: 모든 배정은 자격(data/labor + 수정자)을 거친다 — 일꾼은 가구 주민 중에서
const labor = new LaborSystem(state, faction, construction);
const buildCrew = new BuildCrewSystem(state, construction, labor, stock, crew);
const farms = new FarmSystem(state, labor);
const gather = new GatherSystem(state, game.bus, faction);
const haul = new HaulSystem(state, stock, construction);
// 자원: 생산은 장부에 적고, 운반은 예약을 거친다 (systems/Stockpile)
haul.sitePoint = (b) => buildCrew.site(b)?.pile ?? [b.x, b.z];
haul.deliverSite = (b, res, amt) => buildCrew.deliverSite(b, res, amt);
haul.autoSupply = () => crew.autoSupply;
construction.onLost = (res, amt, uid) => stock.ledger.consume(res, amt, uid, '철거');
gather.produce = (b, res, amt) => stock.produceTo(b, res, amt, '생산');
gather.storeSpace = (res) => stock.anySpace(res);
// 흙채취: 지형을 파 내리고, 길·건물·부지(제 부지 빼고)·담장·나무·구덩이 가까운 칸은 파지 않는다
gather.terrain = terrain;
const nodeThere = (id: number) => { const n = state.node(id); return !!n && present(n); };
gather.blocked = (x, z, b) => occupancy.blockedNear(x, z, CLAY.yard, ['core', 'eave', 'clear'], (sh) => sh.owner !== b.uid) || occupancy.blockedNear(x, z, CLAY.keepOff, ['core', 'eave', 'clear', 'road', 'wall', 'plot', 'node'], (sh) => (sh.kind === 'plot' && sh.owner === b.plot) || (sh.kind === 'node' && !nodeThere(sh.owner)));
labor.onDropCarry = (u) => stock.returnCarry(u, (b, res, amt) => buildCrew.deliverSite(b, res, amt));
// 자원 장부 검사: 개발 빌드·?debug 주소·개발자 도구에서 켠다
stock.ledger.checking = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
const occupancy = new Occupancy(terrain, nature);
// 길·이동: 경로 예산을 먼저 채우고(이동), 나머지 시스템이 walk()로 움직인다
const roadNet = new RoadNetwork(state, terrain, occupancy, game.bus);
const pathfinder = new Pathfinder(terrain, occupancy, roadNet);
/** 물 정보 (한반도 지도에서만) · 여름 큰물 */
const waterways = world ? new Waterways(world.t) : null;
const flood = waterways ? new FloodSystem(state, game.bus, waterways, pathfinder) : null;
if (flood) flood.seed = () => state.campaign?.seed ?? state.seed;
/** 우리 고을 안에 여울이 있는가 (큰물 알림을 띄울지) */
const nearFords = !!world?.t.p.fords.some((f) => world.inside(world.region, f.x, f.z));
const mover = new Mover(state, roadNet, pathfinder);
mover.deck = (x, z) => terrain.deckAt(x, z)?.speed ?? 1;
/** 새 게임은 작은 강을 여울과 다리로만 건넌다. 예전 저장은 좁은 강을 어디서나 */
function setFordsOnly(on: boolean) {
  state.fordsOnly = on;
  if (!world || world.terrain.fordsOnly === on) return;
  world.terrain.fordsOnly = waterways!.fordsOnly = on;
  pathfinder.refreshTerrain();
}
mover.wade = (x, z) => { if (!terrain.isWater(x, z)) return 0; const k = terrain.wadeKind(x, z); return !k || (k === 2 && waterways?.flood) ? (deckAt(x, z) !== null ? 4 : 3) : k; };
/** 못 건너는 물을 헤엄치는 사람: 건널 길이 전혀 없는 적의 군사(systems/BridgeWar가 정한다), 그리고 집과 끊긴 채 오래 기다린 사람 */
mover.swims = (u, waited) => {
  if (u.vehicle) return false;
  if (u.faction && u.faction !== 'player') { const s = u.soldier && state.squads.find((q) => q.id === u.soldier!.squad); return !s || !!s.swim; }
  if (waited < CROSSINGS.deep.patience || waterways?.flood) return false;
  const h = state.households.find((q) => q.id === u.household), g = state.buildings.find((b) => b.defId === 'gwana'), home = (h && land.homeOf(h)) ?? (g && [g.x, g.z] as [number, number]);
  return !!home && !pathfinder.byLand([u.x, u.z], home, 'foot');
};
let bankSaid = -Infinity;
mover.onBank = (u) => {
  if (u.faction || u.debug || state.time - bankSaid < DAY.length / 2) return;
  bankSaid = state.time;
  toast(`강에 막혀 건너지 못하는 ${u.vehicle ? '수레가' : '사람이'} 있음 — 여울이나 <b>다리, 나루</b>가 있어야 건넘`);
};
/** 일터가 물 건너라 못 가는 일꾼은 놓아주고 갈 수 있는 사람을 쓴다 */
let strandT = 0;
function strandTick(dt: number) {
  if ((strandT += dt) < 2) return;
  strandT = 0;
  for (const u of state.units) if (mover.strandedFor(u.id) > CROSSINGS.deep.giveUp * 2 && isWorker(u) && !labor.onCall(u)) labor.release(u);
}
/** 고을 둘레 밖의 화면용 나무: 건물·길이 놓이면 치운다 */
let clearTrees: ((b: { x0: number; z0: number; x1: number; z1: number }) => void) | null = null;
occupancy.onDirty = (b) => { pathfinder.invalidateRect(b); clearTrees?.(b); };
// 건물 충돌체: 부재가 나타나면 켜진다 → 길찾기 래스터(막힘·문 통로), 이동 끝 밀어내기, 바닥 높이
const colliders = new ColliderSystem(state, occupancy);
colliders.onDirty = (b) => pathfinder.invalidateRect(b);
pathfinder.colliders = colliders;
mover.colliders = colliders;
// 벌목: 그루터기 충돌체 / 채석 구덩이: 공정·깊이·벽·계단 충돌체·바닥
const forest = new ForestSystem(state, game.bus, colliders);
const pits = new PitSystem(state, game.bus, stock, colliders, occupancy);
gather.pits = pits;
pits.heightAt = (x, z) => terrain.heightAt(x, z);
gather.occ = occupancy;
const link = new RoadLink(state, roadNet, occupancy);
const carts = new CartSystem(state, stock);
const speedTest = new SpeedTest(state, terrain, roadNet);
const joinTest = new RoadJoinTest(state, roadNet, terrain, game.bus, (x, z) => occupancy.ownerOf(occupancy.cellOf(x, z)) > 0);
gather.efficiency = (uid) => { const b = state.building(uid); return link.efficiency(uid) * (b ? combat.condition(b) : 1); };
gather.effOf = (u, b) => { const j = jobOf(Registry.building(b.defId)); return j ? Math.max(0.2, labor.efficiency(u, j.kind)) : 1; };
labor.enabled = (j) => j.role !== 'haul' || haul.enabled;
mover.useRoads = (u) => link.unitUsesRoads(u);
// 길 설치 비용: 창고에서 바로 뺀다 (기본 0)
roadNet.canPay = (m) => Object.entries(m).every(([k, v]) => stock.availableTotal(k as ResourceId) >= (v ?? 0));
roadNet.pay = (m) => { for (const [k, v] of Object.entries(m)) stock.withdraw(k as ResourceId, v ?? 0, -1, '길 공사'); };
roadNet.refund = (m) => {
  for (const [k, v] of Object.entries(m)) {
    let left = v ?? 0;
    for (const b of stock.stores()) { if (left <= 0) break; left -= stock.deposit(b, k as ResourceId, left); }
    stock.ledger.produce(k as ResourceId, (v ?? 0) - left, -1, '길 철거');
  }
};
game.addSystem(forest);
game.addSystem(pits);
game.addSystem(colliders.sync);
game.addSystem(mover);
game.addSystem(construction);
// 광산: '산 깎기' 단계에 맞춰 지형을 몇 번에 나눠 깎는다 (바뀐 청크만)
const mines = new MineSystem(state, game.bus, terrain, construction);
game.addSystem(mines);
game.addSystem(crew);
game.addSystem(labor);
game.addSystem(buildCrew);
game.addSystem(gather);
game.addSystem(haul);
game.addSystem(farms);
game.addSystem(carts);
game.addSystem(speedTest);
game.addSystem(joinTest);
const villagers = new VillagerSystem(state);
villagers.heightAt = (x, z) => terrain.heightAt(x, z);
game.addSystem(villagers);

// ── 렌더 ─────────────────────────────
const renderer = createRenderer(app);
const rig = setupScene(SEED, terrain.homeHalf, !world);
if (IN_LOBBY) rig.sun.shadow.mapSize.set(LOBBY.shadowMap, LOBBY.shadowMap);
// 땅·물: 지역 지도는 청크 메시와 수면 한 장, 한반도 한 장은 타일·강·바다 (korea/KoreaScene)
const terrainMesh = world ? null : new TerrainChunks(terrain);
const water = world ? null : buildWater(terrain);
if (terrainMesh && water) rig.scene.add(terrainMesh.group, water);
/** 장면의 0이 놓인 지도 자리 = 고을 원점 */
const koreaAt = new THREE.Vector3(world?.home.ox ?? 0, 0, world?.home.oz ?? 0);
/** 다른 고을들 (한반도 한 장) */
let towns: TownView | null = null;
/** 땅 위를 걷는 부대 */
let armyView: ArmyView | null = null;
const AV = world ? (await import('./korea/ArmyView')).ArmyView : null!;
const TV = world ? (await import('./korea/TownView')).TownView : null!;
/** 남의 땅의 다리와 나루 */
let crossView: CrossView | null = null;
const CV = world ? (await import('./korea/CrossView')).CrossView : null!, CL = world ? (await import('./korea/CrossLink')).CrossLink : null!;
const korea = world ? new (await import('./korea/KoreaScene')).KoreaScene(world.raw, world.land, { go: (x, z) => { const id = world.regionId(world.t.regionAt(x, z)) ?? 'jeju'; if (cp) campaignMap.open(id); else descend(x - world.home.ox, z - world.home.oz); }, look: (x, z) => { cam.ease = 5; cam.lookAt(x - world.home.ox, z - world.home.oz); } }, 150) : null;
if (korea) rig.scene.add(korea.group);
const natureMesh = new NatureMesh(terrain, nature);
rig.scene.add(natureMesh.group);
game.bus.on('node:changed', ({ id, amount }) => natureMesh.setAmount(id, amount));
game.bus.on('tree:changed', ({ id }) => { const n = state.node(id); if (n) natureMesh.refresh(n); });
// 채석 구덩이: 지형·물에 구멍 + 벽·바닥·계단·말뚝
const pitView = new PitRenderer(state, pits, terrain, game.bus);
rig.scene.add(pitView.group);
for (const m of korea ? [korea.mat, korea.sea.material as THREE.Material] : [terrainMesh!.material, water!.material as THREE.Material]) pitView.holes.patch(m);
const people = new PeopleView(terrain, state);
rig.scene.add(people.group);
const cam: CameraController = new CameraController(world ? world.ground(() => !!cam && cam.distance > 700) : terrain, renderer.domElement);
// 소리 (코드 합성, 처음 입력 때 켜짐) · 화살
const sound = new Sound();
sound.setVolume(userSettings.sfxVolume, userSettings.sfxMute);
onSettings(() => sound.setVolume(userSettings.sfxVolume, userSettings.sfxMute));
const arrowFx = new ArrowFx();
rig.scene.add(arrowFx.mesh);
const waeguShip = new WaeguShipFx();
rig.scene.add(waeguShip.group);
const combatSounds = new CombatSounds(state, game.bus, sound, arrowFx, (x, z) => terrain.heightAt(x, z));
cam.guard = new CameraGuard(state, (uid) => { const m = buildings.visual(uid)?.model; return m && m.ridge.y + 0.5; });
cam.setMaxDistance(korea ? korea.length * KOREA.map.max : terrain.size * MAP.camera.maxDistanceK);
if (korea && world) setupOpenView(korea, world);
/** 화면 설정 적용 (data/display) — 바꾸면 바로 */
/** 자동 화질: 느려지면 한 단계씩 낮춘다 (core/AutoQuality). 찾은 단계는 설정에 남긴다 */
const autoSteps = () => qualitySteps(window.devicePixelRatio);
const autoQuality = new AutoQuality(userSettings.autoLevel, () => autoSteps().length, (n) => setSetting('autoLevel', n));
const autoOn = () => userSettings.quality === 'auto' && !IN_LOBBY && !perfMode();   // 성능 시험은 늘 같은 화질로
/** 지금 화질 값 */
const quality = () => { const l = autoSteps(); return autoOn() ? l[Math.min(autoQuality.level, l.length - 1)] : { ...DISPLAY.quality[userSettings.quality], veryFar: BUILDING_LOD.veryFar }; };
let qualityWas = userSettings.quality;
let applyFar: (m: number) => void = () => {};
const applyDisplay = () => {
  // 설정에서 '자동'을 다시 고르면 가장 좋은 단계부터 새로 찾는다
  if (qualityWas !== userSettings.quality) { qualityWas = userSettings.quality; autoQuality.restart(); }
  const q = quality();
  cam.panSpeed = MAP.camera.panSpeed * userSettings.camSpeed;
  cam.edgeScroll = userSettings.edgeScroll;
  uiFrame.setUser(userSettings.uiScale);
  const pr = Math.min(window.devicePixelRatio, q.pixelRatio);
  if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
  const sh = rig.sun.shadow, size = IN_LOBBY ? Math.min(LOBBY.shadowMap, q.shadow) : q.shadow;
  if (size && sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
  applyFar(q.veryFar);
};
onSettings(applyDisplay);
const roadView = new RoadRenderer(terrain, roadNet);
rig.scene.add(roadView.group);
const vehicles = new VehicleRenderer(terrain, state, people);
rig.scene.add(vehicles.group);

const labels = new WorldLabels(ui);
ui.appendChild(frame);   // 이름표 위에
const buildings = new BuildingRenderer(terrain, construction, labels);
buildings.camPos = cam.camera.position;
applyFar = (m) => { buildings.veryFar = m; };
applyDisplay();
buildings.camera = cam.camera;
const shadows = new ShadowPass(renderer, rig.scene, rig.sun);
shadows.casters.push(buildings.far);
buildings.noStore = (res) => !stock.anySpace(res);
rig.scene.add(buildings.group);
// 건설 일꾼: 비계 높이·다음 부재 자리는 렌더 모델에서, 부재가 나타나면 옆 일꾼이 마무리
buildCrew.upcoming = (b, n) => {
  const v = buildings.visual(b.uid);
  return v ? v.upcoming(n).map((p) => { v.group.localToWorld(p); return [p.x, p.y, p.z] as [number, number, number]; }) : [];
};
buildCrew.heightAt = (x, z) => terrain.heightAt(x, z);
buildCrew.partBoxes = (b) => buildings.visual(b.uid)?.shownBoxes() ?? [];
// 손망치를 허리에 차는 사람: 망치를 쓸 수 있는 노동(data/fidget TOOL_RULE)의 현장 일꾼
people.malletStage = (u) => {
  const b = state.building(u.home);
  const kind = b && b.status !== 'complete' ? labor.stageKind(b) : null;
  return !!kind && Object.values(TOOL_RULE[kind] ?? {}).includes('mallet');
};
// 발 높이: 올라선 단(기단·마루·댓돌·방바닥·계단) — 충돌체 바닥 (부재가 나타나야 오른다)
people.standY = (u, x, z, ground) => (bridgeCrew.has(u.id) ? bridgeCrew.footY(x, z) : null) ?? ferries.footY(u.id, x, z) ?? fortY(u, x, z) ?? deckAt(x, z) ?? swimY(x, z) ?? colliders.floorAt(x, z, pits.groundAt(x, z, ground));
/** 깊은 물에서는 헤엄친다: 어깨가 물 위로 나온다 */
const swimY = (x: number, z: number) => (terrain.isWater(x, z) && mover.wade(x, z) === 3 ? Math.max(terrain.groundAt(x, z), terrain.waterY(x, z) + terrain.waterRise(x, z) - CROSSINGS.deep.float) : null);
// 도끼·곡괭이가 맞는 순간: 나뭇조각 / 돌가루 · 나무가 땅에 닿음: 먼지
game.bus.on('work:hit', ({ x, y, z, kind }) => people.renderer.dust.burst(x, y, z, kind));
natureMesh.onLand = (x, y, z) => { for (let i = 0; i < 3; i++) people.renderer.dust.burst(x + (Math.random() - 0.5), y + 0.2, z + (Math.random() - 0.5), 'dust', 2); };
// 문짝 여닫기 · 지붕 감추기 (그리기만)
const doors = new DoorAnimator(state, colliders, buildings);
people.pushOf = doors.pushOf;
shadows.casters.push(people.renderer);
colliders.idsOf = (b) => {
  const v = buildings.visual(b.uid);
  return v ? { ver: v.colVer, ids: () => v.colliderIds() } : null;
};
colliders.focus = () => [cam.target.x, cam.target.z];
const ghost = new Ghost(terrain, occupancy);
rig.scene.add(ghost.group);
const placer = new PlacementTool(ghost, occupancy, labels);
placer.linkProbe = (x, z) => link.probe(x, z);
placer.heightAt = (x, z) => terrain.heightAt(x, z);
const roadTool = new RoadTool(faction, roadNet, roadView, terrain, labels, rig.scene);
// ── 둥근 단추 다섯과 선택 창 (data/pickMenu) ─────────────
const tip = new HoverTip(frame);
const pickWin = new PickWindow(frame, Registry.buildings(), tip);
const dock = new DockBar(frame, tip);
/** 도구가 켜지고 꺼질 때 선택 창을 한 줄로 접고 다시 펼친다 (kind: 도구 이름 = 항목 id의 앞쪽) */
const using = (kind: string) => (v: string | null) => {
  if (v) pickWin.setActive(`${kind}:${v}`); else if (pickWin.active?.startsWith(`${kind}:`)) pickWin.setActive(null);
};
roadTool.onChange = using('road');

// ── 다리 (data/bridges) ─────────────────────────────
const bridges = new BridgeSystem(state, terrain, roadNet, occupancy, game.bus);
bridges.onDecks = (list, rects) => pathfinder.setBridges(list, rects);
bridges.canPay = (m) => crew.autoSupply || roadNet.canPay(m);
bridges.take = (m) => {
  if (crew.autoSupply) return true;
  if (!roadNet.canPay(m)) return false;
  for (const [k, v] of Object.entries(m) as [ResourceId, number][]) stock.withdraw(k, v, -1, '다리 공사');
  return true;
};
bridges.speed = () => crew.speed * crew.workRate;
bridges.flooded = () => !!waterways?.flood;
bridges.winter = () => seasonOf(state.time) === 3;
bridges.apply = (k, v) => faction.apply(k, v);
bridges.busy = (S) => state.units.some((u) => !u.fallen && S.on(u.x, u.z));
mover.refuge = (u) => bridges.refuge(u.x, u.z, !!u.vehicle);
bridges.refund = (m, x, z) => { for (const [k, v] of Object.entries(m) as [ResourceId, number][]) { const b = v > 0 ? stock.nearestSpace(x, z, k) : null; if (b) stock.ledger.produce(k, stock.deposit(b, k, v), b.uid, '다리 헐기'); } };
if (world) bridges.fordDist = (x, z) => world.t.p.fords.reduce((m, f) => { const dx = x + world.home.ox - f.x, dz = z + world.home.oz - f.z; return Math.min(m, Math.hypot(dx, dz) - WATERWAYS.ford.half); }, Infinity);
const bridgeView = new BridgeRenderer(bridges, terrain);
rig.scene.add(bridgeView.group);
game.bus.on('bridges:changed', ({ ids }) => {
  bridgeView.changed(ids);
  traffic.sync(); link.crossingChanged();
  for (const id of ids) { const s = bridges.shape(id); if (s) roadView.terrainChanged(Math.min(s.a[0], s.b[0]) - 3, Math.min(s.a[1], s.b[1]) - 3, Math.max(s.a[0], s.b[0]) + 3, Math.max(s.a[1], s.b[1]) + 3); }
});
// 한 줄 다리에서 수레가 비켜 주기
const traffic = new BridgeTraffic(state, bridges);
traffic.free = (x, z) => !terrain.isWater(x, z) && terrain.slopeAt(x, z) < 0.6 && !colliders.blockedAt(x, z, 0.5);
mover.traffic = traffic;
game.addSystem(traffic);
game.addSystem({ name: 'strand', update: strandTick });
// ── 나루 (data/ferries) ─────────────────────────────
const ferries = new FerrySystem(state, terrain, bridges);
ferries.onOpen = () => { pathfinder.invalidate(); link.crossingChanged(); };
link.boats = () => ferries.links();
link.byLand = (a, b) => pathfinder.nearLand(a, b, 'cart');
link.bridgeOpen = (id) => { const b = bridges.get(id); return !!b && bridges.open(b); };
ferries.flooded = () => !!waterways?.flood;
ferries.forget = (id) => mover.forget(id);
ferries.blocked = (x, z) => colliders.blockedAt(x, z, 0.3);
ferries.site = (id, x, z, [fx, fz]) => {
  const def = Registry.building(id), rot = Math.atan2(fx, fz), fp = occupancy.footprint(def, undefined, 1, x, z, rot), ev = occupancy.evaluate(fp);
  return ev.ok && !plots.plots.some((p) => pointInPoly(x, z, p.poly)) ? { fp, baseY: ev.baseY } : null;
};
pathfinder.boats = () => ferries.links();
mover.ferry = ferries;
labor.onCall = (u) => { const b = u.role === 'gather' && u.home != null ? state.building(u.home) : undefined; return !!b?.ferry; };
colliders.onBoat = (id) => ferries.aboard(id);
people.ridingOf = (id) => ferries.riding(id);
people.startOf = (u) => {
  const n = mover.pathOf(u.id)?.find((q) => Math.hypot(q[0] - u.x, q[1] - u.z) > 0.5); if (n) return Math.atan2(n[0] - u.x, n[1] - u.z);
  const b = bridges.at(u.x, u.z), S = b && bridges.shape(b.id); return S ? Math.atan2(S.dir[0], S.dir[1]) : 0;
};
people.cartY = (id, x, z, g) => ferries.footY(id, x, z) ?? g;
game.addSystem(ferries);
/** 나루 짓기 (faction.buildFerry가 부른다) — 움막은 건물로, 선착장과 배는 그 건물의 공정을 따라 만들어진다 */
function buildFerry(boat: BoatId, a: P2, b: P2): number | string {
  const p = ferries.exact(boat, a, b);
  if (typeof p === 'string' || !p.ok || !p.hut) return typeof p === 'string' ? p : p.why;
  const S = p.shape!, x = build(FerrySystem.defOf(boat), p.hut.fp.layout.variant.id, 1 + Math.floor(simRandom() * BUILDING_LOD.looks), p.hut.fp, p.hut.baseY);
  x.ferry = { a: [...S.a], b: [...S.b], s: 0 };
  // 선착장 앞 나무를 치운다
  clearNature(S.ends.map((e) => ({ x0: e.at[0] - 1.5, x1: e.at[0] + 1.5, z0: e.at[1] - 1.5, z1: e.at[1] + 1.5 })));
  return x.uid;
}
/** 나루 헐기: 다 지은 나루는 다리처럼 자재 일부를 되찾는다 */
function removeFerry(uid: number): boolean {
  const b = state.building(uid);
  if (!b?.ferry) return false;
  if (b.status === 'complete') {
    const back: Partial<Record<ResourceId, number>> = {};
    for (const s of construction.stages(b)) for (const [k, v] of Object.entries(s.materials) as [ResourceId, number][]) back[k] = (back[k] ?? 0) + v;
    for (const k of Object.keys(back) as ResourceId[]) back[k] = Math.floor(back[k]! * BRIDGE_RULES.refund);
    bridges.refund(back, b.x, b.z);
  }
  construction.remove(uid);
  return true;
}
/** 팔도 셈의 다리·나루 ↔ 다스리는 고을의 실제 다리·나루 */
const crossLink = world ? new CL(world, bridges, ferries, (boat, a, b) => { const id = buildFerry(boat, a, b); if (typeof id === 'string') return id; const f = state.building(id)!; construction.skipTo(f, 99); return f; }) : null;
const ferryView = new FerryRenderer(ferries, terrain);
rig.scene.add(ferryView.group);
ferryView.fraction = (b) => construction.stageFraction(b);
const ferryTool = new FerryTool(faction, ferries, ferryView, ghost, terrain, labels);
ferryTool.onBuilt = (uid) => select(uid);
ferryTool.onChange = (b) => using('building')(b && FerrySystem.defOf(b));
const bridgePicker = new BridgePicker(bridges, tip);
pickWin.addOptions(bridgePicker.el);
const bridgeTool = new BridgeTool(faction, bridges, bridgeView, bridgePicker, terrain, labels);
roadTool.bridges = { sys: bridges, view: bridgeView, picker: bridgePicker };
bridgePicker.onPick = (id) => { if (bridgeTool.active) bridgeTool.pick(id); else roadTool.pickBridge(id); };
bridgePicker.onSnap = () => { bridgeTool.refreshIfOn(); roadTool.refreshIfOn(); };
bridgePicker.onBuild = () => { if (bridgeTool.active) bridgeTool.confirm(); else roadTool.confirm(); };
bridgeTool.onChange = using('bridge');
placer.onChange = (on) => { if (on) pickWin.setActive(`building:${placer.defId}`, placer.defId ? Registry.building(placer.defId).name : ''); else using('building')(null); if (!on && veinAuto) { setVeinOverlay(false); veinAuto = false; } if (!on) { docks.preview(null, false); if (waterAuto && !fishSelected()) { setEcoOverlay('water', false); waterAuto = false; } } if (on) { dropTools('place'); } };

// ── 부지 ─────────────────────────────
const plots = new PlotSystem(state, terrain, occupancy, roadNet, game.bus);
labor.plots = () => plots.plots;
farms.plots = () => plots.plots;
plots.allowedOf = (id) => Registry.building(id).allowedPlots;
bridges.blockWater = (x, z) => (state.buildings.some((b) => { const d = dockOf(b); return !!d && onDeck(d, x, z, 3); }) ? '부두와 겹침' : ferries.near(x, z) ? '나루와 겹침' : null);
roadNet.blockAt = (x, z) => (plots.plotAt(x, z) ? '부지와 겹침' : null);
plots.joined = (e) => link.joined(e);
plots.linkVer = () => link.ver;
link.plotLinked = (b) => { const p = plots.plot(b.plot); return !!p && plots.connected(p); };
const plotView = new PlotRenderer(terrain, plots);
rig.scene.add(plotView.group);
const fieldView = new FieldRenderer(terrain, plots);
rig.scene.add(fieldView.group);
const walls = new WallSystem(plots, crew, stock, game.bus);
/** 대문 겸 사랑채: 앞면 가운데(기단 앞 끝) 월드 좌표와 기단 폭 */
function gateFront(fp: Footprint): { x: number; z: number; w: number } {
  const L = fp.layout;
  const xs = L.foundation.map((q) => q[0]), zs = L.foundation.map((q) => q[1]);
  const gx = L.gate ? (L.gate.x0 + L.gate.x1) / 2 : L.entrance.p[0];
  const [x, z] = localToWorld(gx, Math.max(...zs), fp.x, fp.z, fp.rot);
  return { x, z, w: Math.max(...xs) - Math.min(...xs) };
}
plots.gateCheck = (p, fp) => {
  if (p.wall.type === 'none') return '담장을 정해야 대문 겸 사랑채를 지음';
  if (state.buildings.some((b) => b.plot === p.id && b.defId === fp.def.id && getLayout(fp.def, b.variantId, b.seed ?? 1).gate)) return '이 부지에는 이미 대문 겸 사랑채가 있음';
  const g = gateFront(fp);
  const sp = walls.gateSpot(p, g.x, g.z);
  if (!sp.ok) return '길에 닿은 부지 가장자리에만 (대문 겸 사랑채)';
  if (sp.d > 2.2) return '앞면을 길 쪽 담장 자리에 붙여야 함 (대문 겸 사랑채)';
  return null;
};
walls.roadNear = (x, z) => !!roadNet.nearest(x, z, PLOT_RULES.frontGap + PLOT_RULES.touchRoad);
game.addSystem(walls);
const wallView = new WallRenderer(terrain, plots, walls);
rig.scene.add(wallView.group);
game.bus.on('wall:progress', ({ plot }) => { wallView.changed(); syncWalls(plot); });
/** 지어진 담장 구간(문 제외)을 점유·길찾기에 — 시작한 구간부터 막는다 */
function syncWalls(id: number) {
  const p = plots.plot(id);
  if (!p || p.wall.type === 'none') { occupancy.clearWalls(id); return; }
  const w = walls.path(p);
  const lines = p.wall.segs.filter((g) => !g.gate && (g.stage > 0 || g.work > 0)).map((g) => subPerimeter(w.pts, w.acc, g.s0, g.s1));
  occupancy.setWalls(id, lines, wallDef(p.wall.type).thickness / 2);
}
const homes = new HouseholdSystem(state, plots, walls, faction, game.bus);
game.addSystem(homes);
// 물: 가구 물독 · 물 긷기 (집안 우물 먼저, 반경 안 공용 우물) · 물 부족 만족도
const waterSys = new WaterSystem(state, labor, faction, colliders);
waterSys.daySpeed = () => villagers.daySpeed;
waterSys.plotPoly = (id) => plots.plot(id)?.poly;
waterSys.houseOf = (h) => { const p = plots.plot(h.plot); return p ? homes.houses(p)[0] : undefined; };
homes.waterFactor = (h) => waterSys.factor(h);
game.addSystem(waterSys);
const foodSys = new FoodSystem(state, stock, faction);
homes.foodFactor = (h) => foodSys.factor(h);
homes.varietyFactor = (h) => foodSys.variety(h);
game.addSystem(foodSys);
// 물: 우물 수면·걸어 둔 두레박·물독·빈 그릇은 사람 그림과 같은 묶음으로
const waterArt = new WaterRenderer(state, terrain, waterSys, construction);
people.renderer.extra = (push, cam) => waterArt.draw(push, cam);
people.jarOf = (hh) => { const h = state.household(hh); return h ? waterSys.jar(h) : undefined; };
// 모든 움직임이 끝난 뒤: 충돌체 밖으로 밀기 · 사람끼리 떼기 · 좁은 문 번갈아
game.addSystem(colliders.post);
// 생태: 서식 구역 (숲·산 짐승 · 강 구간 물고기) · 개체 수
const ecoCap = (id: string) => faction.apply(`eco.cap.${id}`, 1) * (LAND?.animals[id] ?? LAND?.fish[id] ?? 1) * (LAND && speciesOf(id).habitat === 'land' ? traitsOf(REGION.id).game : 1);
state.habitats = generateHabitats(terrain, nature, ecoCap);
const eco = new EcologySystem(state, faction);
game.addSystem(eco);
// 자원 장부 검사 (디버그): 기준 + 생산 − 소비 = 창고 + 임시 저장 + 짐 + 현장 남은 자재
let ledgerWarnAt = -1e9;
game.addSystem({
  name: 'ledger',
  update() {
    if (!stock.ledger.checking) return;
    const bad = stock.checkLedger();
    if (!bad.length) return;
    stock.ledger.warnings++;
    if (state.time - ledgerWarnAt > 0.02) {
      ledgerWarnAt = state.time;
      console.warn(`[자원 장부] 합계가 맞지 않음: ${bad.map((r) => `${r} ${(stock.ledger.lastDiff.get(r) ?? 0).toFixed(2)}`).join(', ')} — 기준을 다시 잡음`);
    }
    stock.rebase();
  },
});
// 시작 자원: 처음 완공된 창고에 한 번 (data/economy startStock)
const startStock = ({ uid }: { uid: number }) => {
  if (state.startGiven) return;
  const b = state.building(uid);
  if (b && b.status === 'complete' && Registry.building(b.defId).role.type === 'storage') { state.startGiven = true; stock.giveStart(b); }
};
game.bus.on('construction:completed', startStock);
// 개발자 '바로 완공'도 처음 창고면 시작 자원을 준다
game.bus.on('construction:skipped', startStock);
// 하루: 밤에는 집으로 (가구 일꾼은 일을 놓는다), 담장 안쪽은 기대는 자리
villagers.colliders = colliders;
labor.rest = () => DAY.workersRest && isNight(state.clock);
villagers.fenceRests = (u) => {
  const h = u.household != null ? state.households.find((q) => q.id === u.household) : undefined;
  const p = h ? plots.plot(h.plot) : undefined;
  if (!p || p.wall.type === 'none') return [];
  const w = walls.path(p);
  const out: import('./systems/ColliderSystem').WRest[] = [];
  const off = COLLIDE.bodyR + wallDef(p.wall.type).thickness / 2 + 0.06;
  // 둘레의 안쪽: 다각형 무게중심 쪽
  let cx = 0, cz = 0; for (const q of p.poly) { cx += q[0]; cz += q[1]; } cx /= p.poly.length; cz /= p.poly.length;
  for (const g of p.wall.segs) {
    if (g.gate || g.stage < wallDef(p.wall.type).stages.length) continue;
    const line = subPerimeter(w.pts, w.acc, g.s0, g.s1);
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < 1.6) continue;
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if ((cx - mx) * nx + (cz - mz) * nz < 0) { nx = -nx; nz = -nz; }
      for (let t = 1.5; t < L - 0.7; t += 3) {
        const px = ax + ((bx - ax) * t) / L + nx * off, pz = az + ((bz - az) * t) / L + nz * off;
        out.push({ kind: 'lean', id: '', uid: -p.id, key: `f${p.id}:${g.s0.toFixed(1)}:${i}:${t}`, x: px, z: pz, bx: -nx, bz: -nz, ax: px + nx * 0.5, az: pz + nz * 0.5, y: terrain.heightAt(px, pz) });
      }
    }
  }
  return out;
};
/** 담장 종류 정하기 (패널) — 담장 자리의 나무·바위를 치운다 */
function setWall(p: PlotState, type: import('./data/plots').WallId): string | null {
  const why = walls.setWall(p, type);
  if (why || type === 'none') return why;
  const w = walls.path(p);
  for (const n of nature) {
    if (!present(n)) continue;
    for (let i = 0; i < w.pts.length; i++) {
      const [ax, az] = w.pts[i], [bx, bz] = w.pts[(i + 1) % w.pts.length];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((n.x - ax) * dx + (n.z - az) * dz) / L2));
      if (Math.hypot(ax + dx * t - n.x, az + dz * t - n.z) < 1 + 0.6 * n.scale) { clearNode(n); break; }
    }
  }
  return null;
}
/** 담장 공사가 자재 부족으로 멈춘 부지 위에 표시 */
const wallStallKeys = new Set<string>();
let wallStallAcc = 0;
function updateWallStall(dt: number) {
  if ((wallStallAcc += dt) < 0.5) return;
  wallStallAcc = 0;
  const now = new Set<string>();
  for (const p of plots.plots) {
    if (p.wall.type === 'none' || walls.complete(p)) continue;
    const miss = walls.stalled(p);
    if (!miss) continue;
    const k = `wallStall${p.id}`;
    now.add(k);
    const [x, z] = PlotRenderer.center(p);
    const pos = new THREE.Vector3(x, terrain.heightAt(x, z) + 3, z);
    const names = Object.keys(miss).map((r) => RESOURCES.find((q) => q.id === r)?.name ?? r).join('·');
    labels.set(k, `<b>담장 공사 멈춤</b><span>${names} 부족</span>`, 'warn', () => pos);
  }
  for (const k of wallStallKeys) if (!now.has(k)) labels.remove(k);
  wallStallKeys.clear();
  for (const k of now) wallStallKeys.add(k);
}
const plotTool = new PlotTool(faction, roadNet, plots, plotView, terrain, labels, rig.scene);
const plotOpts = new PlotOptions(tip);
pickWin.addOptions(plotOpts.el);
plotOpts.onSplit = (on) => plotTool.setSplit(on);
plotOpts.onMode = (m) => plotTool.setMode(m);
plotOpts.onFollow = (on) => plotTool.setFollow(on);
plotTool.onMode = () => plotOpts.setMode(plotTool.mode, plotTool.follow);
plotOpts.setMode(plotTool.mode, plotTool.follow);
/** 화면 1픽셀이 (x, z)에서 몇 m인가 (스냅 반경) */
const metersPerPx = (x: number, z: number) => {
  const y = terrain.heightAt(x, z);
  const a = new THREE.Vector3(x, y, z).project(cam.camera), b = new THREE.Vector3(x + 1, y, z).project(cam.camera);
  const c = new THREE.Vector3(x, y, z + 1).project(cam.camera);
  const W = renderer.domElement.clientWidth / 2, H = renderer.domElement.clientHeight / 2;
  const px = Math.max(Math.hypot((b.x - a.x) * W, (b.y - a.y) * H), Math.hypot((c.x - a.x) * W, (c.y - a.y) * H));
  return px > 1e-6 ? 1 / px : 1;
};
plotTool.metersPerPx = metersPerPx;
/** 고른 부지 고치기 (핸들 끌기) */
const plotEdit = new PlotEditor(faction, plots, plotView, terrain, labels);
plotEdit.onEdit = (id) => { const p = plots.plot(id); if (p) walls.reshape(p); };
plotEdit.metersPerPx = metersPerPx;
plotOpts.onWidth = (w) => plotTool.setSplitWidth(w);
plotTool.onSplit = (w) => plotOpts.setWidth(w);
plotTool.onChange = (t) => { plotOpts.show(!!t); using('plot')(t); };
cam.wheelHook = (dy) => earthTool.wheel(dy) || plotTool.wheel(dy);
/** 오버레이: 부지마다 종류·넓이 */
function plotLabels() {
  for (const k of plotLabelKeys) labels.remove(k);
  plotLabelKeys.clear();
  if (!plotView.overlayOn) return;
  for (const p of plots.plots) {
    const [x, z] = PlotRenderer.center(p);
    const pos = new THREE.Vector3(x, terrain.heightAt(x, z) + 1.5, z);
    const k = `plotA${p.id}`;
    labels.set(k, `<b>${plotTypeName(p)}</b><span>${Math.round(p.area)}㎡${plots.connected(p) ? '' : ' · 길 없음'}</span>`, 'ghost', () => pos);
    plotLabelKeys.add(k);
  }
}
const plotLabelKeys = new Set<string>();
const plotTypeName = (p: PlotState) => plotType(p.type).name.replace(' 부지', '');
game.bus.on('plots:changed', ({ id }) => {
  // 이웃 부지와 맞댄 변이 달라진 담장 (한 줄만 짓기)
  walls.plotsChanged();
  plotView.changed(id); wallView.changed(); fieldView.changed(); link.invalidate(); plotLabels();
  // 논·밭 자리의 나무·바위는 치운다
  for (const p of plots.plots) {
    if ((id && p.id !== id) || !plotType(p.type).field) continue;
    if (isSwidden(p) && p.swid?.s !== 'ok') continue; // 화전: 불이 지나가며 치운다
    for (const n of nature) if (present(n) && pointInPoly(n.x, n.z, p.poly)) clearNode(n);
  }
  if (id) syncWalls(id);
  else { for (const p of plots.plots) syncWalls(p.id); }
});
placer.plotFit = (fp) => plots.fit(fp);
placer.onFit = (fit) => { if (fit?.auto) plotView.showDrafts([{ poly: fit.auto.poly, ok: true }]); else if (!plotTool.active) plotView.hideDrafts(); };
placer.plotRot = (x, z, fp) => {
  const p = plots.plotAt(x, z);
  if (!p) return { plot: 0, rot: 0 };
  const [fx, fz] = plots.frontDir(p);
  const n = fp.layout.entrance.n;
  // 입구(로컬 n)가 부지 정면 쪽을 보는 각
  return { plot: p.id, rot: Math.atan2(fx, fz) - Math.atan2(n[0], n[1]) };
};
// 길 정렬: 건물 가운데에서 가장 가까운 길이 (입구 앞 거리 + roadSnapDist) 안이면 입구가 그 길을 보게
placer.roadRot = (x, z, fp) => {
  const e = fp.layout.entrance;
  const reach = Math.hypot(e.p[0], e.p[1]) + ROTATION.roadSnapDist;
  const r = roadNet.nearest(x, z, reach);
  if (!r) return null;
  const dx = r.x - x, dz = r.z - z;
  if (Math.hypot(dx, dz) < 0.5) return null;
  return { edge: r.edge.id, rot: Math.atan2(dx, dz) - Math.atan2(e.n[0], e.n[1]) };
};
/** 건물을 감싸는 부지를 만든다 (처음 집·예전 세이브) */
function plotAround(b: BuildingState, type: PlotTypeId): PlotState {
  const fp = occupancy.footprint(Registry.building(b.defId), b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot);
  const p = plots.create(type, plots.autoShape(fp), true);
  b.plot = p.id; plots.tidy();
  return p;
}

// 지형이 바뀌면 (길 아래 평탄화) 메시·길찾기·길 띠를 다시
game.bus.on('terrain:changed', ({ x0, z0, x1, z1, look }) => {
  terrainMesh?.changed(x0, z0, x1, z1);
  plotView.terrainChanged(x0, z0, x1, z1);
  if (korea && world) korea.tiles.changed(x0 + world.home.ox, z0 + world.home.oz, x1 + world.home.ox, z1 + world.home.oz);
  if (look) return;
  pathfinder.refreshTerrain(x0, z0, x1, z1);
  roadView.terrainChanged(x0, z0, x1, z1);
  fortView.terrainChanged(x0, z0, x1, z1);
  if (plots.plots.some((p) => plotType(p.type).field && p.poly.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1))) fieldView.changed();
  // 광맥 단서 바위: 바뀐 범위에 걸친 광맥이 있으면 높이를 다시 맞춘다
  if (state.veins.some((v) => v.cx + 40 > x0 && v.cx - 40 < x1 && v.cz + 40 > z0 && v.cz - 40 < z1)) cueDirty = true;
});
game.bus.on('roads:changed', ({ edges }) => {
  roadView.changed();
  walls.roadsChanged();
  // 길을 따르는 부지 변: 새 길 모양으로 갱신 (길이 없어졌으면 그 모양으로 고정)
  for (const id of plots.roadsChanged()) { const p = plots.plot(id); if (p) walls.reshape(p); }
  plotView.changed();
  plotLabels();
  // 새 길 자리의 나무·바위를 치운다
  for (const id of edges) {
    const e = roadNet.edge(id);
    if (!e) continue;
    if (e.bridge === undefined) fortRoad(e);
    const r = edgeWidth(e) / 2 + 0.8;
    for (const n of nature) {
      if (!present(n)) continue;
      if (nearestOnPoly(e.pts, n.x, n.z).d < r + 0.6 * n.scale) clearNode(n);
    }
  }
});

/** 선택한 채집 건물의 채집 구역 */
const selArea = new AreaRing(terrain, 0xe9d68a);
rig.scene.add(selArea.group);
function showSelArea() {
  const b = buildings.selected != null ? state.building(buildings.selected) : undefined;
  const g = b && gatherOf(Registry.building(b.defId));
  if (!b || !g || g.node === 'rock' || areaTool?.active) { selArea.hide(); return; }
  const wa = b.workArea ?? { center: [b.x, b.z] as [number, number], radius: g.workArea?.defaultRadius ?? 25 };
  selArea.show(wa.center[0], wa.center[1], wa.radius, gather.nodesIn(b, g));
  if (g.node === 'soil') selArea.cells(soilMarks(b, wa.center, wa.radius, true));
}
let nodeDirty = false;
game.bus.on('workArea:changed', showSelArea);
game.bus.on('node:changed', () => { nodeDirty = true; });
game.bus.on('tree:changed', () => { nodeDirty = true; });

// ── UI ───────────────────────────────
// HUD 자원 줄: 식량(쌀·생선·고기)은 '식량' 한 칸으로 합친다 (첫 식량 자리에)
const HUD_FOOD = { id: 'food', name: '식량' };
// 광석 세 가지(구리·철·금)도 한 칸 '광석'으로 묶는다 (툴팁에 종류별)
const ORE_KINDS = ORE_ORDER.map((o) => ORES[o].resource);
const HUD_ORE = { id: 'ore', name: '광석' };
const HUD_RES = RESOURCES.flatMap((r) => (FOOD_KINDS.includes(r.id) ? (r.id === RESOURCES.find((q) => FOOD_KINDS.includes(q.id))!.id ? [HUD_FOOD] : [])
  : ORE_KINDS.includes(r.id) ? (r.id === RESOURCES.find((q) => ORE_KINDS.includes(q.id))!.id ? [HUD_ORE] : []) : [r]));
const hud = new HUD(frame, HUD_RES, tip);
// 생태 그림: 보이는 동물 · 물결 · 오버레이 (동물 · 물고기 단추)
const animals = new AnimalRenderer(terrain, () => state.nodes, (id) => eco.zone(id));
animals.blocked = (x, z) => occupancy.blockedNear(x, z, 1.2, ['core', 'eave', 'clear', 'wall']) || colliders.blockedAt(x, z, 0.5);
rig.scene.add(animals.group);
// 사냥: 사냥꾼이 쫓는 한 마리만 보인다 (GatherSystem ↔ AnimalRenderer)
gather.eco = eco;
gather.game = {
  target: (h) => animals.target(h),
  spawn: (h, zone, sp, x, z) => animals.spawn(h, zone, sp, x, z),
  hit: (h) => animals.hit(h),
  miss: (h, x, z) => animals.miss(h, x, z),
  remove: (h, now) => animals.remove(h, now),
  bodyAt: (h) => animals.bodyAt(h),
  shoot: (u, t, hit) => {
    // 활 높이 (무릎 꿇은 사냥꾼 가슴 앞) → 짐승 몸통
    const a = Math.atan2(t.x - u.x, t.z - u.z);
    const from = new THREE.Vector3(u.x + Math.sin(a) * 0.5, terrain.heightAt(u.x, u.z) + 1.0, u.z + Math.cos(a) * 0.5);
    const to = new THREE.Vector3(t.x, terrain.heightAt(t.x, t.z) + 0.45 * (speciesOf(t.sp).scale ?? 1), t.z);
    animals.shoot(from, to, HUNT.arrowSpeed, hit);
  },
};
// 낚시터 부두: 건물 자리·회전에서 계산 (저장 안 함) · 공정에 맞춰 말뚝 → 가로대 → 널빤지 → 나룻배
const dockCache = new Map<number, { k: string; d: Dock | null }>();
const dockOf = (b: BuildingState): Dock | null => {
  const def = Registry.building(b.defId);
  if (!def.riverside) return null;
  const k = `${b.x},${b.z},${b.rot},${b.variantId},${b.seed}`;
  const c = dockCache.get(b.uid);
  if (c && c.k === k) return c.d;
  const d = dockFor(occupancy.footprint(def, b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot), terrain).dock;
  dockCache.set(b.uid, { k, d });
  return d;
};
/** 이 점이 완공된 부두 위면 널빤지 높이 */
const deckAt = (x: number, z: number): number | null => {
  for (const b of state.buildings) {
    if (b.status !== 'complete' || !Registry.building(b.defId).riverside) continue;
    const d = dockOf(b);
    if (d && onDeck(d, x, z, 0.3)) return d.deckY;
  }
  return null;
};
const docks = new DockRenderer(terrain, dockOf, (b) => Registry.building(b.defId), (b) => construction.stageFraction(b));
rig.scene.add(docks.group);
// 강가 건물 배치: 출입구가 가장 가까운 물을 보게 돌리고, 부두를 놓을 수 있어야 한다 (고스트 부두 · 물고기 오버레이)
placer.riverRot = (x, z, fp) => {
  let best = Infinity, bx = 0, bz = 0;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    for (let s = 2; s < Math.min(best, 32); s += 0.5) if (terrain.isWater(x + dx * s, z + dz * s)) { best = s; bx = dx; bz = dz; break; }
  }
  if (!Number.isFinite(best)) return null;
  const n = fp.layout.entrance.n;
  return Math.atan2(bx, bz) - Math.atan2(n[0], n[1]);
};
let waterAuto = false;
placer.riverCheck = (fp, ok) => {
  if (!ecoView.on.water) { setEcoOverlay('water', true); waterAuto = true; }
  const r = dockFor(fp, terrain);
  docks.preview(r.dock, ok && !!r.dock);
  return r.reason;
};
const ripples = new FishRipples(terrain, eco);
ferryView.onWake = (x, z, size) => { if (Math.hypot(x - cam.target.x, z - cam.target.z) < 90) ripples.ring(x, z, size); };
rig.scene.add(ripples.group);
// 낚시: 부두·낚시 자리 (GatherSystem) · 낚싯대·줄·찌 (FishingView)
gather.dockOf = dockOf;
const spotOf = (u: UnitStateData) => { const b = state.building(u.home); const d = b ? dockOf(b) : null; return d && u.spot !== undefined ? d.spots[u.spot] : undefined; };
people.fishSpot = (b, spot) => { const d = dockOf(b); return d && spot !== undefined ? d.spots[spot] : undefined; };
const fishing = new FishingView((id) => people.bodyOf(id), (u) => !!spotOf(u)?.sit, (x, z) => terrain.waterY(x, z));
fishing.ripple = (x, z, s) => ripples.ring(x, z, s);
rig.scene.add(fishing.group);
const isFisher = (u: UnitStateData) => { if (u.role !== 'gather') return false; const b = state.building(u.home); return !!b && Registry.building(b.defId).riverside === true; };
const ecoView = new EcoOverlay(terrain, eco, labels, ui);
rig.scene.add(ecoView.group);
let ecoAuto = false;
// 물길: 강 종류·깊이·물살·여울 보기, 여름 큰물 (한반도 지도)
const waterView = korea && waterways ? new WaterOverlay(waterways, korea.u, labels, ui, uiFrame.mid, koreaAt) : null;
if (korea && waterView) korea.group.add(waterView.group);
else pickWin.hideItem('view:river');
game.bus.on('water:flood', ({ until }) => {
  if (IN_LOBBY || !nearFords) return;
  toast(until ? `<b>큰물</b>이 졌습니다 — 여울을 건널 수 없습니다 (약 ${Math.max(1, Math.round(until - state.time))}일)` : '물이 빠져 <b>여울</b>을 다시 건널 수 있습니다', 6);
});
const setEcoOverlay = (k: 'land' | 'water', on: boolean) => { pickWin.setOn(k === 'land' ? 'view:land' : 'view:fish', on); ecoView.set(k, on); };
// 광맥: 오버레이 (단추 · 광산 고스트가 뜨면 저절로) + 산 표면 단서 바위
const veinView = new VeinOverlay(terrain, () => state.veins, labels, ui);
rig.scene.add(veinView.group);
const veinCues = new VeinCues(terrain);
rig.scene.add(veinCues.group);
veinCues.build(state.veins);
let veinAuto = false;
const setVeinOverlay = (on: boolean) => { pickWin.setOn('view:vein', on); veinView.set(on); };
let cueDirty = false;
const isMine = (b: BuildingState) => Registry.building(b.defId).structure === 'mine';
veinView.minesOn = (v) => state.buildings.filter((b) => isMine(b) && b.mine?.vein === v.id).length;
// 단서 바위는 광산 마당·바위벽 자리에는 두지 않는다
veinCues.blocked = (x, z) => state.buildings.some((b) => isMine(b) && Math.hypot(x - b.x, z - b.z) < 14 && occupancy.footprint(Registry.building(b.defId), b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot).core.some((p) => pointInPoly(x, z, p)));
/** 이 점의 광맥 */
const veinAt = (x: number, z: number) => state.veins.find((v) => Math.abs(x - v.cx) < 40 && Math.abs(z - v.cz) < 40 && pointInPoly(x, z, v.poly));
/** 광산 갱구 자리 (월드) — 광맥 판정은 여기로 */
const portalOf = (fp: { x: number; z: number; rot: number }) => localToWorld(MINE.portal.x, mineDims().wallZ, fp.x, fp.z, fp.rot);
placer.mineVariant = (_x, _z, fp) => { const [px, pz] = portalOf(fp); return (veinAt(px, pz) ?? veinAt(fp.x, fp.z))?.ore ?? null; };
// 마당 앞(+Z)이 산 아래를 보게: 지형 기울기 반대쪽
placer.mineRot = (x, z, fp) => {
  const e = 3, gx = (terrain.heightAt(x + e, z) - terrain.heightAt(x - e, z)) / (2 * e), gz = (terrain.heightAt(x, z + e) - terrain.heightAt(x, z - e)) / (2 * e);
  if (Math.hypot(gx, gz) < MINE.minSlope * 0.5) return null;
  const n = fp.layout.entrance.n;
  return Math.atan2(-gx, -gz) - Math.atan2(n[0], n[1]);
};
placer.mineCheck = (fp) => {
  // 광산 고스트를 띄우면 광맥 오버레이를 저절로 켠다 (닫으면 끈다)
  if (!veinView.on) { setVeinOverlay(true); veinAuto = true; }
  const [px, pz] = portalOf(fp);
  const v = veinAt(px, pz);
  if (!v) return '광맥 위 산비탈에 지어야 합니다';
  if (v.left <= 1e-6) return '고갈된 광맥';
  if (veinView.minesOn(v) >= VEIN.minesPerVein) return `이 광맥에는 이미 광산이 ${VEIN.minesPerVein}곳 있음`;
  return '';
};
// 광산 꾸밈: 밤 등불 · 광맥 고갈 표시 · 갱구 먼지
const mineView = new MineView(labels, (id) => state.vein(id));
rig.scene.add(mineView.group);
mineView.dust = (x, y, z, m) => people.renderer.dust.burst(x, y, z, 'dust', m);
gather.mineDust = (b) => mineView.dustAt(b);
const settingsPanel = new SettingsPanel(frame, state, faction);
const book = new BookPanel(frame, Registry.buildings());
const debug = new DebugOverlay(ui);
const panel = new BuildingPanel(frame, construction, gather, stock, labor, faction);
panel.roadInfo = (b) => ({ connected: link.info(b).connected, cut: link.info(b).cut, efficiency: link.efficiency(b.uid), required: Registry.building(b.defId).requiresRoad !== false });
const dev = new ConstructionDebug(ui, construction, crew);
debug.el.classList.toggle('hidden', !userSettings.showDebug);
dev.el.classList.toggle('hidden', !userSettings.showDev);
panel.pits = pits;

// ── 서당 · 학식 · 발전표 / 연무장 · 포졸 · 부대 ───────────
const school = new SchoolSystem(state, game.bus, faction);
const research = new ResearchSystem(state, game.bus, faction);
const military = new MilitarySystem(state, game.bus, faction, stock);
school.onKnowledge = (k) => research.gain(k);
research.daily = () => school.dailyEstimate();
school.busyElsewhere = (u) => military.reserved(u);
military.busyElsewhere = (u) => school.enrolled(u.id);
labor.reserved = (u) => !!state.alarm || offices.reserved(u) || u.duty === 'exam' || u.wounded != null || !!u.fallen || military.reserved(u);
school.blocked = military.blocked = (u) => colliders.blockedAt(u.x, u.z, 0.3);
military.onRelease = (u) => { labor.release(u); };
military.classOf = (u) => state.households.find((h) => h.id === u.household)?.class ?? 'unassigned';
// 부속 건물 (지휘청 → 무기고 → 대기소): 마당 위 자리에 차례로 현장을 연다
military.spawn = (defId, x, z, rot, baseY) => {
  const def = Registry.building(defId);
  const seed = 1 + Math.floor(simRandom() * BUILDING_LOD.looks);
  const variantId = pickVariant(def, mulberry32(seed)()).id;
  const fp = occupancy.footprint(def, variantId, seed, x, z, rot);
  return build(defId, variantId, seed, fp, baseY);
};
military.wall = (id, type) => { const p = plots.plot(id); if (p) setWall(p, type as import('./data/plots').WallId); };
military.demolish = (uid) => construction.remove(uid);
// 발전표 수정자가 닿는 곳
buildCrew.speed = (b) => { const st = construction.stage(b)?.id; return faction.apply('build.speed', 1) * (st ? faction.apply(`build.speed.${st}`, 1) : 1); };
farms.speed = () => faction.apply('farm.speed', 1);
stock.capScale = (b) => { const r = storageOf(Registry.building(b.defId)); return r?.accepts?.length === 1 && r.accepts[0] === 'food' ? faction.apply('storage.capacity.food', 1) : 1; };
carts.capMul = () => faction.apply('cart.capacity', 1);
game.addSystem(school);
game.addSystem(research);
game.addSystem(military);
const combat = new CombatSystem(state, game.bus, faction);
const damageView = new DamageView((uid) => buildings.visual(uid), (b) => combat.hpRatio(b), (x, z) => terrain.heightAt(x, z));
combat.military = military;
combat.heightAt = (x, z) => terrain.heightAt(x, z);
combat.isWater = (x, z) => terrain.isWater(x, z);
military.combatControls = (u) => combat.controls(u);
// 전사: 가구에서 빠지고 가구 패널에 기록이 남는다 (몸은 잠시 뒤 땅으로 가라앉아 사라진다)
combat.onDeath = (u, cause) => {
  const h = state.households.find((x) => x.id === u.household);
  if (h) {
    (h.deaths ??= []).push({ name: u.given ?? '이름 없음', day: Math.floor(state.time), cause });
    h.members = h.members.filter((id) => id !== u.id);
    h.couples = h.couples.filter((c) => c.m !== u.id && c.f !== u.id);
    toast(`<b>${h.surname}씨네 ${callName(u.given ?? '')}</b>가 ${cause === '노환' ? '나이가 들어 세상을 떠났습니다' : `${cause === '습격' ? '적에게 해를 입어' : '싸우다'} 죽었습니다`}`, 4.5);
  }
  for (const o of state.units) if (o.spouse === u.id) o.spouse = undefined;
  u.spouse = undefined;
  labor.release(u);
  u.household = undefined;
  u.unitType = undefined; u.soldier = undefined;
};
combat.onRecover = (u) => { military.rejoin(u); };
// 수리: 건설 일꾼이 자재를 나르고 일하는 만큼 내구도가 차오른다
construction.onRepairProgress = (b, k) => { if (b.repair) b.hp = Math.min(combat.maxHp(b), b.repair.from + (combat.maxHp(b) - b.repair.from) * k); };
construction.onRepaired = (b) => { b.hp = undefined; toast(`<b>${Registry.building(b.defId).name}</b> 수리를 마쳤습니다`, 3); };
combat.onCollapse = (b) => { if (!b.faction) toast(`<b>${Registry.building(b.defId).name}</b>이(가) 무너졌습니다`, 4); construction.remove(b.uid); };
game.bus.on('combat:wounded', ({ unit }) => { const u = state.unit(unit); if (u?.household != null) toast(`${pname(u)}가 다쳐 집에서 쉽니다`, 3.5); });
game.bus.on('combat:routed', ({ squad }) => { const s = state.squads.find((q) => q.id === squad); toast(s?.faction ? '적 부대가 <b>무너져 달아납니다</b>' : '우리 부대가 <b>무너져 달아납니다</b>', 3.5); });
game.bus.on('combat:rallied', ({ squad }) => { const s = state.squads.find((q) => q.id === squad); if (!s?.faction) toast('달아나던 부대가 다시 모였습니다', 3); });
game.addSystem(combat);
// ── 성벽 (data/walls · systems/FortSystem) ─────────────
const forts = new FortSystem(state, terrain, occupancy, game.bus);
forts.halls = () => state.buildings.filter((b) => b.defId === 'gwana' && b.status === 'complete').map((b) => ({ x: b.x, z: b.z, faction: b.faction }));
forts.roads = () => roadNet.roads.edges.map((e) => ({ pts: e.pts, w: roadGrade(e.grade).width }));
forts.plotAt = (x, z) => !!plots.plotAt(x, z);
forts.apply = (k, v) => faction.apply(k, v);
forts.speed = (type) => crew.speed * crew.workRate * faction.apply(`fort.speed.${type}`, 1);
forts.crewCount = () => {
  const adults = state.units.filter((u) => u.household != null && !isChild(u) && !u.soldier && !u.fallen).length;
  return Math.max(FORT_RULES.minCrew, Math.min(FORT_RULES.crew, Math.floor(adults / FORT_RULES.adultsPerCrew))) * faction.apply('fort.crew', 1);
};
forts.take = (mat) => {
  if (crew.autoSupply) return true;
  const list = Object.entries(mat) as [ResourceId, number][];
  if (list.some(([r, v]) => stock.availableTotal(r) < v - 1e-6)) return false;
  for (const [r, v] of list) stock.withdraw(r, v, -1, '성벽 공사');
  return true;
};
game.addSystem(forts);
const fortView = new FortRenderer(terrain, forts);
rig.scene.add(fortView.group);
const researched = (tech?: string) => !tech || state.research.done.includes(tech);
fortView.liftLevel = () => (researched('crane') ? 2 : researched('pulley') ? 1 : 0);
game.bus.on('fort:progress', ({ line, seg }) => { if (seg != null && seg >= 0) fortView.changed(line, seg); else fortView.partsChanged(line); });
game.bus.on('fort:changed', ({ line }) => { fortView.changed(line); fortClear(line); walls.plotsChanged(); });
/** 성벽·치·해자 자리의 나무·바위를 치운다 */
function fortClear(id: number) {
  const l = forts.line(id);
  if (!l) return;
  const B = forts.geo(l).box, w = fortDef(l.type).baseW / 2, out = l.moat ? forts.moatSpan(l).b + 1 : l.parts.some((p) => p.kind === 'chi') || l.gates.some((g) => g.ong != null) ? w + 11 : w + 1.5;
  for (const n of nature) {
    if (!present(n) || n.x < B.x0 || n.x > B.x1 || n.z < B.z0 || n.z > B.z1) continue;
    const q = forts.nearest(l, n.x, n.z);
    if (q.u < out + 0.6 * n.scale && q.u > -w - 1.5 - 0.6 * n.scale && q.d < Math.max(out, w + 1.5) + n.scale) clearNode(n);
  }
}
/** 새 길이 성벽을 지나면 그 자리에 성문을 낸다 */
function fortRoad(e: { pts: [number, number][] }) {
  for (const l of [...forts.lines]) {
    if (l.faction) continue;
    const g = forts.geo(l);
    for (let i = 0; i + 1 < e.pts.length; i++) {
      const [a, b] = [e.pts[i], e.pts[i + 1]];
      if (Math.max(a[0], b[0]) < g.box.x0 || Math.min(a[0], b[0]) > g.box.x1 || Math.max(a[1], b[1]) < g.box.z0 || Math.min(a[1], b[1]) > g.box.z1) continue;
      for (let k = 0; k + 1 < g.pts.length; k++) {
        const h = segIntersect(a[0], a[1], b[0], b[1], g.pts[k][0], g.pts[k][1], g.pts[k + 1][0], g.pts[k + 1][1]);
        if (!h) continue;
        const s = (k + h[1]) * g.step;
        if (l.gates.some((q) => Math.abs(forts.delta(l, q.s, s)) < q.w / 2 + 1)) continue;
        const err = faction.addFortPart(l.id, 'gate', s);
        if (!err) toast('길이 성벽을 지나는 곳에 <b>성문</b>을 냅니다', 3);
        k += 8;
      }
    }
  }
}
faction.fort = {
  build: (plan, type, f) => {
    const id = forts.commit(plan, type, { faction: f });
    if (!f) toast(`<b>${fortDef(type).name}</b> ${plan.len.toFixed(0)}m 공사를 시작합니다 — 인부 ${Math.round(forts.crewCount())}명, 약 ${Math.max(1, Math.round(plan.days))}일`, 4.5);
    return id;
  },
  upgrade: (id, type) => (researched(fortDef(type).tech) ? forts.upgrade(id, type) : '아직 연구하지 않음'),
  add: (id, what, s) => {
    const l = forts.line(id);
    if (!l) return '성벽 없음';
    if (what === 'gate') return forts.addGate(id, s);
    if (what === 'ongseong') { const g = l.gates.map((q) => ({ q, d: Math.abs(forts.delta(l, q.s, s)) })).sort((a, b) => a.d - b.d)[0]; return g && g.d < 8 ? forts.addOngseong(id, g.q.id) : '성문을 클릭'; }
    if (what === 'moat') return forts.addMoat(id, false);
    if (what === 'stakes') return forts.addMoat(id, true);
    if (what === 'nokgak') return forts.addNokgak(id);
    return forts.addPart(id, what, s);
  },
  gate: (id, g, mode) => forts.setGate(id, g, mode),
  demolish: (id) => {
    const l = forts.line(id);
    if (!l) return;
    // 지은 몫의 자재 절반을 되찾는다
    if (!crew.autoSupply && !l.faction) {
      const back: Partial<Record<ResourceId, number>> = {};
      for (const seg of l.segs) if (seg.gate == null) for (const [r, v] of Object.entries(fortDef(seg.type).mat) as [ResourceId, number][]) back[r] = (back[r] ?? 0) + v * (seg.s1 - seg.s0) * forts.progressOf(l, seg) * forts.hpRatio(l, seg) * 0.5;
      const m = forts.at(l, 0);
      for (const [r, v] of Object.entries(back) as [ResourceId, number][]) { const b = v >= 1 ? stock.nearestSpace(m.x, m.z, r) : null; if (b) stock.ledger.produce(r, stock.deposit(b, r, v), b.uid, '성벽 허물기'); }
    }
    forts.remove(id);
    toast('성벽을 허물었습니다', 3);
  },
  stones: (id) => {
    const l = forts.line(id), S = FORT_DEFENSE.stone;
    if (!l || fortDef(l.type).topW <= 0) return '올라설 수 있는 성벽에만';
    if ((l.stones ?? 0) >= S.max) return '돌무더기가 가득 참';
    const want = Math.min(20, (S.max - (l.stones ?? 0)) / S.perStone);
    const got = crew.autoSupply ? want : stock.withdraw('stone', Math.min(want, stock.availableTotal('stone')), -1, '던질 돌');
    if (got < 0.5) return '석재 부족';
    l.stones = Math.min(S.max, (l.stones ?? 0) + got * S.perStone);
    fortView.partsChanged(id);
    return `던질 돌 ${Math.round(got * S.perStone)}개를 성벽 위에 쌓았습니다`;
  },
  post: (squad, line, s) => {
    const q = state.squads.find((x) => x.id === squad), l = forts.line(line);
    return q && l ? wallTop.post(q, l, s) : '없음';
  },
};
// ── 성벽 위 (systems/WallTopSystem) ─────────────
const wallTop = new WallTopSystem(state, game.bus, forts, combat, military);
wallTop.groundAt = (x, z) => terrain.heightAt(x, z);
military.combatControls = (u) => wallTop.controls(u) || siege.controls(u) || bridgeWar.controls(u) || combat.controls(u);
combat.yOf = (u) => (u.wall || u.climb ? wallTop.yOf(u) : terrain.heightAt(u.x, u.z));
combat.layer = (a, b, reach) => {
  const k = forts.lines.length ? wallTop.layer(a, b, reach) : 'ground';
  // 깊은 물 건너편의 적은 창이 닿지 않으면 상대가 아니다 (다리로 돌아간다)
  return k === 'ground' && Math.hypot(a.x - b.x, a.z - b.z) > reach + COMBAT.reachSlack && bridgeWar.gap(a.x, a.z, b.x, b.z) ? 'no' : k;
};
combat.topStep = (u, e, keep, dist) => { const l = forts.line(u.wall?.f); if (!l || !e.wall) return; const d = forts.along(l, u.wall!.s, e.wall.s); if (d == null) return; wallTop.stepTop(u, forts.wrap(l, e.wall.s - Math.sign(d) * keep), u.wall!.u, dist, 0.05); };
combat.topPush = (e, by, p) => { const l = forts.line(e.wall?.f); if (!l || !e.wall || e.wall.c != null) return; const d = forts.nearest(l, by.x, by.z).s, a = forts.delta(l, d, e.wall.s); const s = forts.wrap(l, e.wall.s + (Math.sign(a) || 1) * p); if (forts.along(l, e.wall.s, s) != null) { e.wall.s = s; wallTop.place(e); } };
combat.barrier = (x0, z0, x1, z1) => (forts.lines.length > 0 && !!forts.crosses(x0, z0, x1, z1)) || bridgeWar.gap(x0, z0, x1, z1);
combat.hurtMul = (e) => (forts.lines.length ? wallTop.hurtMul(e) : 1);
combat.shelter = (u) => passShelter(u) * fortShelter(u) * bridgeWar.defense(u);
/** 고갯길 방어 (data/regionTraits): 지역 주인 쪽 병사가 고개 가까이에서 싸울 때 */
const passShelter = (u: UnitStateData) => {
  const T = traitsOf(cp?.c.active);
  if (T.passDefense <= 1 || !cp) return 1;
  const own = cp.c.regions[cp.c.active]?.owner ?? null, f = !u.faction || u.faction === 'player' ? cp.c.player : u.faction;
  const near = !!world?.land.places.some((p) => p.kind === 'pass' && Math.hypot(u.x + world.home.ox - p.x, u.z + world.home.oz - p.z) < T.passRange * 2);
  return f === own && near ? T.passDefense : 1;
};
const fortShelter = (u: UnitStateData) => { const f = u.faction === 'player' ? undefined : u.faction, e = forts.lines.length ? forts.eupseong(f) : undefined; return e && (u.wall?.f === e.id || forts.inside(e, u.x, u.z)) ? FORT_RULES.insideDefense : 1; };
// ── 공성 (data/siege · systems/SiegeSystem) ─────────────
const siege = new SiegeSystem(state, game.bus, forts, combat, military, wallTop);
siege.groundAt = (x, z) => terrain.heightAt(x, z);
siege.slopeAt = (x, z) => terrain.slopeAt(x, z);
siege.isWater = (x, z) => terrain.isWater(x, z);
siege.inBounds = (x, z) => terrain.inBounds(x, z, 6);
siege.trees = (x, z, r) => nature.filter((n) => n.kind === 'tree' && present(n) && n.state !== 'stump' && n.state !== 'sapling' && Math.abs(n.x - x) < r && Math.abs(n.z - z) < r && Math.hypot(n.x - x, n.z - z) < r);
siege.fell = (id) => { const n = nature[id]?.id === id ? nature[id] : nature.find((q) => q.id === id); if (!n || n.kind !== 'tree') return; n.state = 'stump'; n.amount = 0; n.logs = 0; n.cuts = undefined; n.grow = 0; game.bus.emit('tree:changed', { id, what: 'stump' }); people.renderer.dust.burst(n.x, terrain.heightAt(n.x, n.z) + 0.3, n.z, 'dust', 2); };
siege.hasTech = (f, tech) => (!f || f === 'player' ? researched(tech) : aiTech(f, tech));
/** AI 세력이 아는 연구 (팔도 세력 데이터 — 없으면 디버그 부대라 다 안다) */
let aiTech: (f: string, tech: string) => boolean = () => true; // 팔도 세력이면 attachCampaign이 잇는다
siege.thatched = (x, z, r) => state.buildings.filter((b) => b.status === 'complete' && Math.abs(b.x - x) < r && Math.abs(b.z - z) < r && Registry.building(b.defId).visual.roof === 'choga');
siege.goalOf = (l) => { const f = l.faction ?? undefined, own = state.buildings.filter((b) => (b.faction ?? undefined) === f && forts.inside(l, b.x, b.z)); return own.find((b) => b.defId === 'gwana') ?? own[0]; };
siege.notify = (msg, sec) => toast(msg, sec ?? 4);
siege.onLift = (c, why) => { if (c.raid || (c.auto && why !== '성벽이 사라짐')) for (const id of c.squads) { const q = state.squads.find((x) => x.id === id); if (q && !q.rout) { q.target = undefined; q.withdraw = true; } } if (c.faction && c.faction !== 'player') toast(`적이 <b>공성을 그만두었습니다</b> (${why})`, 4); };
siege.onEnter = (c) => toast(c.faction && c.faction !== 'player' ? '<b>성이 뚫렸습니다!</b> 적이 성안으로 들어옵니다' : '<b>성이 뚫렸습니다!</b> 우리 부대가 성안으로 들어갑니다', 5);
wallTop.ladders = (f) => siege.ladders(f);
wallTop.onPush = (id) => siege.pushed(id);
wallTop.engines = (f) => { const c = siege.camps.filter((q) => q.fort === f).map((q) => q.id); return siege.engines.filter((e) => c.includes(e.camp) && e.state !== 'wreck').map((e) => ({ id: e.id, x: e.x, z: e.z, ram: e.kind === 'dangcha' && e.state === 'act', wheels: e.kind !== 'bije', hit: (d: number, fire: number) => siege.hit(e, d, fire) })); };
combat.busy = (u) => siege.busy(u) || bridgeWar.benched(u) || ferries.aboard(u.id);
combat.cover = (u) => siege.cover(u);
faction.siege = {
  camp: (ids, line, s) => {
    const l = forts.line(line), sq = ids.map((id) => state.squads.find((q) => q.id === id)).filter((q): q is SquadState => !!q);
    if (!l || !sq.length) return null;
    const near = l.gates.map((g) => ({ g, d: Math.abs(forts.delta(l, g.s, s)) })).sort((a, b) => a.d - b.d)[0];
    const id = siege.startCamp(sq, l, s, {});
    const c = siege.camp(id ?? undefined);
    if (c && near && near.d < 5) c.gate = near.g.id;
    return id;
  },
  build: (c, k) => { const q = siege.camp(c); return q ? siege.order(q, k) : '진 없음'; },
  target: (c, s, gate) => { const q = siege.camp(c); if (q) { q.s = s; q.gate = gate; } },
  order: (c, o) => {
    const q = siege.camp(c);
    if (!q) return '진 없음';
    if (o === 'assault') return siege.assault(q);
    if (o === 'fire') { q.fire = !q.fire; return q.fire ? '총공격 때 불화살을 쏩니다' : '불화살을 쏘지 않습니다'; }
    siege.lift(q); return '진을 거두었습니다';
  },
  burn: (sq, e) => { const s = state.squads.find((q) => q.id === sq); return s ? siege.burn(s, e) : '부대 없음'; },
};
game.addSystem(siege);
game.addSystem(wallTop);
const siegeView = new SiegeRenderer(siege, forts, arrowFx);
siegeView.groundAt = (x, z) => terrain.heightAt(x, z);
siegeView.fires = () => {
  const out: { x: number; y: number; z: number; s: number }[] = [];
  for (const l of forts.lines) {
    if (!forts.burning(l)) continue;
    for (const g of l.gates) if (g.burn) { const p = forts.at(l, g.s), D = fortDef(forts.typeAt(l, g.s)), u = D.topW > 0 ? fortProfile(D).outTop - 1.1 : 0.1; for (const v of [-0.9, 0.1, 1]) out.push({ x: p.x + p.nx * u + p.tx * v, y: p.gy + 0.4 + Math.abs(v), z: p.z + p.nz * u + p.tz * v, s: 1 }); }
    for (const q of l.segs) if (q.burn) for (const k of [0.2, 0.5, 0.8]) { const p = forts.at(l, q.s0 + (q.s1 - q.s0) * k); out.push({ x: p.x, y: p.gy + 0.7 + k, z: p.z, s: 1.1 }); }
  }
  for (const b of bridges.list) if (b.burn) {
    const S = bridges.shape(b.id)!, r = Math.max(0.8, b.burn.p * S.len * 1.15), lo = Math.max(0, b.burn.s - r), hi = Math.min(S.len, b.burn.s + r), n = Math.max(2, Math.min(24, Math.round((hi - lo) / 1.3)));
    for (let k = 0; k <= n; k++) { const s = lo + ((hi - lo) * k) / n, v = (((k * 37) % 7) / 6 - 0.5) * S.hw * 1.6; out.push({ x: S.a[0] + S.dir[0] * s - S.dir[1] * v, y: S.top(s), z: S.a[1] + S.dir[1] * s + S.dir[0] * v, s: 0.65 + 0.5 * Math.min(1, b.burn.p * 2) }); }
  }
  for (const [x, z] of bridgeWar.torches) out.push({ x, y: terrain.heightAt(x, z) + 1.35, z, s: 0.26 });
  for (const uid of siege.roofs.keys()) { const b = state.building(uid); if (b) for (const [dx, dz] of [[-1, 0.4], [0.8, -0.5], [0, 0.9]]) out.push({ x: b.x + dx, y: terrain.heightAt(b.x, b.z) + 2.5, z: b.z + dz, s: 1.2 }); }
  return out;
};
rig.scene.add(siegeView.group);
game.bus.on('siege:missile', (m) => { siegeView.shoot(m); if (m.kind === 'fire') sound.play('bowRelease', m.ax, m.ay, m.az); if (m.kind === 'stone') sound.play('swing', m.ax, m.ay, m.az, 0.6); if (m.kind === 'boulder') sound.play('swing', m.ax, m.ay, m.az, 1.5, 0.6); });
game.bus.on('siege:hit', ({ kind, x, y, z }) => {
  const near = Math.hypot(x - cam.target.x, z - cam.target.z) < 110;
  if (kind === 'ram') { sound.play('ram', x, y, z); for (const l of forts.lines) for (const g of l.gates) { const p = forts.at(l, g.s); if (Math.hypot(p.x - x, p.z - z) < 4) fortView.hitGate(g.id); } if (near) people.renderer.dust.burst(x, y, z, 'dust', 1); }
  else if (kind === 'boulder') { sound.play('crash', x, y, z); if (near) people.renderer.dust.burst(x, y, z, 'dust', 4); }
  else if (kind === 'push') sound.play('crash', x, y, z, 0.6, 1.4);
  else sound.play('hitWood', x, y, z, 0.6);
});
game.bus.on('siege:engine', ({ id, what }) => { const e = siege.engine(id); if (!e) return; if (what === 'wreck') { sound.play('crash', e.x, terrain.heightAt(e.x, e.z) + 1, e.z); if (Math.hypot(e.x - cam.target.x, e.z - cam.target.z) < 110) people.renderer.dust.burst(e.x, terrain.heightAt(e.x, e.z) + 0.6, e.z, 'dust', 5); } });
game.bus.on('siege:phase', ({ camp, phase }) => { const c = siege.camp(camp); if (c && phase === 'prep' && c.faction && c.faction !== 'player') toast('적이 성벽 앞에 <b>진을 치고 공성 무기를 만들기</b> 시작했습니다', 5); if (c && phase === 'assault' && c.faction && c.faction !== 'player') toast('적의 <b>총공격</b>이 시작되었습니다', 4); });
game.bus.on('fort:breach', ({ line, gate }) => { const l = forts.line(line); if (l) toast(gate != null ? (l.faction ? '적의 <b>성문이 부서졌습니다</b>' : '<b>성문이 부서졌습니다!</b>') : l.faction ? '적의 성벽 한 구간이 <b>무너졌습니다</b>' : '성벽 한 구간이 <b>무너졌습니다!</b>', 5); });
/** 성벽 위·계단·해자 다리의 발 높이 */
const fortY = (u: UnitStateData, x: number, z: number): number | null => (u.wall || u.climb ? wallTop.yOf(u) : forts.bridgeY(x, z));
mover.redirect = (u, x, z) => forts.redirect(u.x, u.z, x, z);
mover.barrier = (x0, z0, x1, z1) => !!forts.crosses(x0, z0, x1, z1);
// 성벽 도구 · 공사 인부 (그림만)
const fortTool = new FortTool(forts, fortView, faction, terrain, labels);
fortTool.eye = () => cam.camera.position;
combatSounds.yOf = (u) => combat.yOf(u);
const fortOpts = new FortOptions();
pickWin.addOptions(fortOpts.el);
fortTool.unlocked = bridges.unlocked = researched;
const techName = (id: string) => research.item(id)?.name ?? id;
bridges.techName = techName;
fortOpts.onAuto = (on) => { fortTool.autoChi = on; };
fortTool.onChange = (m) => { fortOpts.set(m); using('fort')(m); };
const fortPanel = new FortPanel(frame, forts, faction, (msg) => toast(msg, 3.5));
fortPanel.unlocked = researched;
fortPanel.techName = techName;
fortPanel.onClose = () => selectFort(null);
function selectFort(id: number | null) { fortPanel.show(id); fortView.select(id); }
const fortCrew = new FortCrew(forts);
people.extra = () => (earthCrew.units.length || bridgeCrew.units.length ? [...fortCrew.units, ...earthCrew.units, ...bridgeCrew.units] : fortCrew.units);
fortCrew.onHit = (x, z, kind) => { if (Math.hypot(x - cam.target.x, z - cam.target.z) < 70) people.renderer.dust.burst(x, terrain.heightAt(x, z) + 0.15, z, kind, 1); };
// ── 비탈 다루기 (data/earthworks): 축대 · 땅 깎기 · 계단식 논밭 · 화전 ─────────────
const earth = new EarthworkSystem(state, terrain, occupancy, game.bus);
earth.crewCount = () => forts.crewCount();
earth.speed = () => crew.speed * crew.workRate;
earth.working = () => forts.working();
earth.plots = () => plots.plots.map((p) => ({ id: p.id, poly: p.poly as P2[], field: !!plotType(p.type).field }));
earth.take = (mat, why) => {
  if (crew.autoSupply) return true;
  const list = Object.entries(mat) as [ResourceId, number][];
  if (list.some(([r, v]) => stock.availableTotal(r) < v - 1e-6)) return false;
  for (const [r, v] of list) stock.withdraw(r, v, -1, why);
  return true;
};
earth.give = (r, v, at, why) => { const b = v > 0 ? stock.nearestSpace(at[0], at[1], r) : null; if (!b) return 0; const n = stock.deposit(b, r, v); stock.ledger.produce(r, n, b.uid, why); return n; };
earth.onClear = (w) => { for (const n of nature) if (present(n) && earth.touches(w, n.x, n.z)) clearNode(n); };
earth.onDone = (w) => { if (w.plot == null) toast(`<b>${EARTH_RULES[w.kind].name}</b>가 다 되었습니다 — 터 ${Math.round(w.area)}㎡`, 3.5); else { game.bus.emit('plots:changed', { id: w.plot }); toast('<b>계단식 논밭</b>이 다 되어 농사를 시작합니다', 3.5); } };
game.addSystem(earth);
const earthView = new EarthworkRenderer(earth);
rig.scene.add(earthView.group);
game.bus.on('earth:changed', () => { earthView.changed(); fieldView.changed(); });
game.bus.on('earth:progress', ({ id }) => { const w = earth.get(id); if (w) earthView.frame(w); });
roadNet.keepGround = (x, z) => earth.list.some((w) => w.benches.some((b) => pointInPoly(x, z, b.poly) || distToEdges(x, z, b.poly) < 2));
colliders.groundAt = (x, z) => terrain.heightAt(x, z);
faction.earth = {
  build: (plan) => {
    if (!plan.ok) return plan.reason;
    const w = earth.commit(plan);
    toast(`<b>${EARTH_RULES[w.kind].name}</b> 공사를 시작합니다 — ${plan.stone ? `석재 ${plan.stone} · ` : ''}약 ${Math.max(0.1, plan.days).toFixed(1)}일`, 4);
    return null;
  },
  demolish: (id) => earth.remove(id),
};
const earthTool = new EarthTool(earth, earthView, faction, terrain, labels);
earthTool.onChange = using('earth');
const earthCrew = new EarthCrew(earth, forts);
earthCrew.onHit = (x, z, kind) => fortCrew.onHit(x, z, kind);
// ── 다리 공사 (data/bridgeStages): 인부 수와 일하는 때는 성벽 공사와 같다 ──
bridges.crewCount = () => forts.crewCount();
bridges.working = () => forts.working();
game.addSystem(bridges);
const bridgeCrew = new BridgeCrew(bridges, forts, (x, z) => terrain.groundAt(x, z), (x, z) => (terrain.isWater(x, z, true) ? terrain.waterY(x, z) : -Infinity));
bridgeCrew.onHit = (x, z, kind) => fortCrew.onHit(x, z, kind);
bridgeCrew.onSplash = (x, z, size) => { if (Math.hypot(x - cam.target.x, z - cam.target.z) < 60) ripples.ring(x, z, size); };
people.wetOf = (id) => (bridgeCrew.has(id) ? bridgeCrew.wetOf(id) : 0);
bridgeView.liftLevel = fortView.liftLevel;
bridgeView.makeLift = (lv) => fortView.makeLift(lv);
bridgeView.onLand = (x, y, z, wet, what) => {
  if (Math.hypot(x - cam.target.x, z - cam.target.z) > 70) return;
  if (wet) { ripples.ring(x, z, 0.7); people.renderer.dust.burst(x, y + 0.1, z, 'water', 2); }
  else people.renderer.dust.burst(x, y + 0.1, z, what === 'wood' ? 'wood' : what === 'earth' ? 'clay' : 'stone', 1);
  sound.play(what === 'stone' ? 'crash' : 'hitWood', x, y, z, 0.35, what === 'stone' ? 1.5 : 1);
};
bridges.onDone = (b) => { if (!IN_LOBBY) toast(`<b>${bridgeDef(b.kind).name}</b>가 다 놓여 건널 수 있습니다`, 4); };
// ── 다리의 세월과 철 (data/bridgeWear) ──
const bridgeWear = new BridgeWear(state, bridges, waterways, game.bus);
game.addSystem(bridgeWear);
// ── 전쟁 때의 다리와 나루 (systems/BridgeWar · data/bridgeWar) ──
const bridgeWar = new BridgeWar(state, bridges, ferries, pathfinder, military, combat, game.bus);
bridgeWar.wade = mover.wade;
bridgeWar.blocked = (x, z) => colliders.blockedAt(x, z, 0.3);
bridgeWar.tech = (f, id) => (!f || f === PCOL ? researched(id) : f !== BANDITS.faction && f !== WAEGU.faction && aiTech(f, id));
/** 임시 다리에 쓰는 통나무: 출정군은 지고 온 것, 고을 안의 우리 부대는 창고, 고을 주인은 고을 것 */
bridgeWar.timber = (f, n, spend) => {
  const own = !f || f === PCOL, F: { wood?: number } | undefined = own ? cp?.c.siege?.force : cp?.c.live?.find((L) => L.owner === f), rs = !own && cp?.c.regions[cp.c.active].owner === f ? cp.c.regions[cp.c.active] : undefined;
  if (F) { if ((F.wood ?? 0) < n) return false; if (spend) F.wood = (F.wood ?? 0) - n; return true; }
  if (rs) { if ((rs.res.wood ?? 0) < n) return false; if (spend) rs.res.wood = (rs.res.wood ?? 0) - n; return true; }
  if (!own) return !cp?.c.factions[f!] && f !== BANDITS.faction && f !== WAEGU.faction;
  if (stock.availableTotal('wood') < n) return false;
  if (spend) stock.withdraw('wood', n, -1, '임시 다리');
  return true;
};
bridgeWar.say = (t) => { if (!IN_LOBBY) toast(t, 4); };
faction.war = { bridge: (sq, act, id) => bridgeWar.order(sq, act, id), lay: (sq, x, z) => bridgeWar.lay(sq, x, z), seize: (sq, uid) => bridgeWar.take(sq, uid), hide: (uid, side) => bridgeWar.hideBoat(uid, side) };
game.addSystem(bridgeWar);
game.bus.on('bridge:fire', ({ id }) => { const b = bridges.get(id), S = bridges.shape(id); if (!b || !S || IN_LOBBY) return; sound.play('bowRelease', S.a[0], S.water + 1, S.a[1], 0.7, 0.6); toast(`<b>${bridgeDef(b.kind).name}</b>에 불이 붙었습니다`, 4); });
game.bus.on('ferry:taken', ({ uid, faction: f }) => { const b = state.building(uid); if (!b || IN_LOBBY) return; toast(!f || f === PCOL ? '<b>나룻배를 되찾았습니다</b>' : '적이 <b>나루를 차지하고 배를 빼앗았습니다</b> — 병사를 보내 되찾아야 합니다', 6); });
game.bus.on('war:temp', () => { if (!IN_LOBBY) toast('적이 강가에서 <b>임시 다리</b>를 놓기 시작했습니다', 5); });
const drift = new DriftRenderer(terrain);
rig.scene.add(drift.group);
drift.onSplash = (x, y, z, heavy) => {
  if (Math.hypot(x - cam.target.x, z - cam.target.z) > 80) return;
  ripples.ring(x, z, heavy ? 1.1 : 0.7);
  people.renderer.dust.burst(x, y + 0.1, z, 'water', heavy ? 3 : 2);
  sound.play(heavy ? 'crash' : 'hitWood', x, y, z, 0.3, 0.9);
};
game.bus.on('bridge:down', ({ id, why, gone }) => {
  const b = bridges.get(id), S = bridges.shape(id);
  if (!b || !S || IN_LOBBY) return;
  const d = bridgeDef(b.kind), stone = !d.fire;
  if (why !== 'stow' && why !== 'cut' && gone < 0.5) { drift.spawn(S, finished(bridgeParts(S, id)), id + Math.floor(state.time * 10), stone, why === 'burn'); sound.play('crash', (S.a[0] + S.b[0]) / 2, S.water + 1, (S.a[1] + S.b[1]) / 2, 0.9, stone ? 0.8 : 1.1); }
  const keep = b.kept ? ` — 다시 쓸 자재: ${matList(b.kept)}` : '';
  toast(`<b>${d.name}</b>${why === 'stow' ? '를 걷어 두었습니다' : why === 'wash' ? '가 큰물에 떠내려갔습니다' : why === 'burn' ? '가 불타 무너졌습니다' : why === 'cut' ? '를 헐어 끊었습니다' : '가 무너졌습니다'}${keep}`, 6);
});
game.bus.on('bridge:worn', ({ id }) => { const b = bridges.get(id); if (b && !IN_LOBBY) toast(`<b>${bridgeDef(b.kind).name}</b>가 낡아 수레가 건너지 못합니다 — 고쳐야 합니다`, 6); });
game.bus.on('bridge:season', ({ what, ids }) => { if (!IN_LOBBY) toast(what === 'stow' ? `곧 여름 큰물 — <b>섶다리 ${ids.length}곳</b>을 걷어 두면 통나무를 챙길 수 있습니다 (다리를 눌러 [걷어 두기])` : `<b>섶다리를 다시 놓을 때</b>입니다 — ${ids.length}곳 (다리 자리를 눌러 [다시 놓기])`, 9); });
const bridgePanel = new BridgePanel(frame, bridges, faction, (msg) => toast(msg, 3.5));
bridgePanel.onClose = () => selectBridge(null);
bridgePanel.waiting = (id) => { const w = traffic.waiting(id); return w[0] + w[1]; };
bridgePanel.flooded = () => !!waterways?.flood;
bridgePanel.day = () => state.time;
/** 이 다리로 보낼 부대: 고른 부대, 없으면 하던 일이 없는 가까운 부대 */
const warSquads = (x: number, z: number): number[] => {
  const own = state.squads.filter((s) => (s.faction ?? PCOL) === PCOL && s.members.length && !s.rout && !s.wall), sel = own.filter((s) => squadUi.selected.has(s.id));
  if (sel.length) return sel.map((s) => s.id);
  const d = (s: SquadState) => { const c = military.centroid(s); return Math.hypot(c[0] - x, c[1] - z); };
  const free = own.filter((s) => !s.bridge && s.siege == null && !combat.isEngaged(s) && s.members.length >= 3).sort((p, q) => d(p) - d(q))[0];
  return free ? [free.id] : [];
};
bridgePanel.squads = (id) => { const S = bridges.shape(id); return S ? warSquads((S.a[0] + S.b[0]) / 2, (S.a[1] + S.b[1]) / 2) : []; };
bridgePanel.send = (id, act) => { const err = faction.warBridge(bridgePanel.squads(id), act, id); if (!err) toast(act === 'cut' ? '부대가 다리를 헐러 갑니다' : '부대가 다리를 태우러 갑니다', 3); return err; };
function selectBridge(id: number | null) { bridgePanel.show(id); bridgeView.mark(id, true); }
/** 큰물이 들면 물이 천천히 불어 오르고 빠진다 (그림만 — 강물·나룻배·배다리가 함께 오른다) */
function swellFrame(dt: number) {
  const goal = waterways?.flood ? 1 : 0;
  if (terrain.swell === goal) return;
  terrain.swell += Math.max(-dt, Math.min(dt, (goal - terrain.swell) * WATERWAYS.swell.sec)) / WATERWAYS.swell.sec;
  if (Math.abs(terrain.swell - goal) < 0.002) terrain.swell = goal;
  if (korea) { korea.u.uFlood.value = terrain.swell; korea.fords.flood(terrain.swell); }
}
/** 짓는 다리 위의 표시: 공정과 진행, 멈춘 까닭 */
const bridgeTags = new Set<string>();
let bridgeTagT = 0;
function bridgeTagFrame(dt: number) {
  if ((bridgeTagT += dt) < 0.3) return;
  bridgeTagT = 0;
  const now = new Set<string>();
  if (!IN_LOBBY) for (const b of bridges.list) {
    const S = bridges.shape(b.id);
    if (bridges.done(b) && !b.take && !b.fix || !S || cam.distance > 170 || Math.hypot((S.a[0] + S.b[0]) / 2 - cam.target.x, (S.a[1] + S.b[1]) / 2 - cam.target.z) > 120) continue;
    const q = bridges.status(b), key = `bridgework${b.id}`, why = stopText(q), name = bridgeDef(b.kind).name;
    const pos = new THREE.Vector3((S.a[0] + S.b[0]) / 2, Math.max(S.top(S.len / 2), S.water) + 2.4, (S.a[1] + S.b[1]) / 2);
    if (b.down) labels.set(key, `<b>${name}</b><span>${DOWN_TEXT[b.down.why]} · 눌러서 다시 놓기</span>`, b.down.why === 'stow' ? 'ghost' : 'ghost bad', () => pos);
    else labels.set(key, `<b>${name} ${q.job === 'build' ? '' : `${q.name} `}${Math.floor(q.total * 100)}%</b><span>${why || (q.job === 'build' ? `${q.name}${q.of > 1 ? ` ${q.placed}/${q.of}` : ''}` : q.job === 'fix' ? '건널 수 있음' : '건널 수 없음')}</span>`, q.stop === 'flood' || q.stop === 'mats' ? 'ghost bad' : 'ghost', () => pos);
    now.add(key);
  }
  // 한 줄 다리 앞에 비켜 선 수레
  if (!IN_LOBBY) for (const b of bridges.list) {
    const S = bridges.shape(b.id), w = traffic.waiting(b.id), key = `bridgewait${b.id}`;
    if (!S || !(w[0] + w[1]) || cam.distance > 170 || Math.hypot((S.a[0] + S.b[0]) / 2 - cam.target.x, (S.a[1] + S.b[1]) / 2 - cam.target.z) > 120) continue;
    const e = w[0] >= w[1] ? S.a : S.b, pos = new THREE.Vector3(e[0], terrain.heightAt(e[0], e[1]) + 3.4, e[1]);
    labels.set(key, `<b>한 줄 다리</b><span>수레 ${w[0] + w[1]}대가 비켜 기다림</span>`, 'ghost', () => pos);
    now.add(key);
  }
  for (const k of bridgeTags) if (!now.has(k)) labels.remove(k);
  bridgeTags.clear(); for (const k of now) bridgeTags.add(k);
}
// 큰물이 들면 물일이 멈춘 다리를 알린다
game.bus.on('water:flood', ({ until }) => { const n = until ? bridges.list.filter((b) => bridges.floodStop(b)).length : 0; if (n && !IN_LOBBY) toast(`큰물로 <b>다리 공사 ${n}곳</b>이 멈췄습니다. 물이 빠지면 이어서 합니다`, 5); });
// 가파른 논·밭 → 계단식 (연구 뒤) · 화전은 더 가파른 곳까지
plots.slopeCheck = (poly, type) => {
  if (type === 'hwajeon') { const g = earth.slopeOf(poly).g; return g > SWIDDEN.maxSlope ? { why: `화전도 못 일굴 만큼 가파름 (비탈 ${g.toFixed(2)})` } : {}; }
  if (type !== 'paddy' && type !== 'dryfield' || !earth.needsTerrace(poly, type)) return {};
  if (!researched(EARTH_RULES.paddy.tech)) return { why: `비탈이 가파름 — '${research.item(EARTH_RULES.paddy.tech)?.name}' 연구 뒤에 (지금은 화전)` };
  const p = earth.planField(poly);
  return p.ok ? { note: `계단식 ${p.benches.length}단 · 석재 ${p.stone} · 약 ${Math.max(0.1, p.days).toFixed(1)}일` } : { why: p.reason };
};
if (LAND) plots.minMul = (type) => traitsOf(REGION.id).plotMin[type] ?? 1;
plots.locked = (id) => !!earth.ofPlot(id);
plots.onCreate = (p) => {
  if (p.type !== 'paddy' && p.type !== 'dryfield' || !researched(EARTH_RULES.paddy.tech) || !earth.needsTerrace(p.poly as P2[], p.type)) return;
  const d = earth.planField(p.poly as P2[], p.id);
  if (d.ok) earth.commit(d, p.id);
};
// 부지를 없애면 돌단도 함께
game.bus.on('plots:changed', () => { for (const w of [...earth.list]) if (w.plot != null && !plots.plot(w.plot)) earth.remove(w.id, true); });
const swidden = new SwiddenSystem(state, game.bus);
swidden.trees = (p) => nature.reduce((a, n) => a + (n.kind === 'tree' && present(n) && pointInPoly(n.x, n.z, p.poly) ? 1 : 0), 0);
swidden.worked = (p) => (p.farmers ?? 0) > 0;
swidden.onFront = (p, k) => { const f = swidFront(p); for (const n of nature) if (present(n) && pointInPoly(n.x, n.z, p.poly) && f(n.x, n.z) <= k) clearNode(n); };
swidden.onReady = () => toast('<b>화전</b>을 다 태웠습니다 — 농사를 시작합니다', 3.5);
const swidFront = (p: PlotState) => { const s = earth.slopeOf(p.poly as P2[]); return frontOf(p.poly as P2[], s.ux, s.uz); };
game.addSystem(swidden);
const swidFx = new SwiddenFx(terrain, (p) => earth.slopeOf(p.poly as P2[]));
rig.scene.add(swidFx.group);
game.bus.on('swidden:changed', () => fieldView.changed());
fieldView.frontOf = swidFront;
fieldView.benchesOf = (p) => { const w = earth.ofPlot(p.id); return !w ? null : earth.done(w) ? w.benches.map((b) => b.poly) : []; };
/** 농사를 지을 수 있는 땅인가 (돌단이 다 되고 · 다 태운 뒤) */
const fieldReady = (p: PlotState) => { const w = earth.ofPlot(p.id); return (!w || earth.done(w)) && swidden.ready(p); };
labor.fieldReady = fieldReady;
/** 땅 상태 줄 (부지 패널) */
function fieldNote(p: PlotState): string {
  const w = earth.ofPlot(p.id), row = (a: string, b: string) => `<div class="bp-row"><span>${a}</span><span>${b}</span></div>`;
  if (w) {
    if (earth.done(w)) return row('계단식', `<b>${w.benches.length}단</b>`);
    const lack = earth.stalled.get(w.id);
    return row('돌단 공사', `<b>${Math.floor(earth.progress(w) * 100)}%</b>`) + `<div class="bp-sub">${lack ? `자재를 기다림 — ${(Object.entries(lack) as [ResourceId, number][]).map(([r, v]) => `${RESOURCES.find((q) => q.id === r)?.name ?? r} ${v}`).join(' · ')}` : '다 되면 농사를 짓는다'}</div>`;
  }
  if (!isSwidden(p) || !p.swid) return '';
  const s = p.swid;
  if (s.s !== 'ok') return row(s.s === 'cut' ? '나무 베어 말리기' : '태우기', `<b>${Math.floor(s.t * 100)}%</b>`);
  return row('땅심', `<b>${Math.round(s.fert * 100)}%</b>${s.fert < SWIDDEN.tired ? ' · 지친 땅' : ''}`) + '<div class="bp-sub">거둘 때마다 줄고, 일꾼을 빼 묵히면 돌아온다</div>';
}
const siegePanel = new SiegePanel(uiFrame.right, siege, forts, faction, (m) => toast(m, 3.5));
siegePanel.unlocked = researched;
siegePanel.techName = techName;
siegePanel.onLook = (x, z) => { cam.lookAt(x, z); cam.setView({ distance: 60 }); };
siegePanel.onBurn = (c) => {
  const e = siege.engines.filter((q) => q.camp === c.id && q.state !== 'wreck' && q.kind !== 'bije').sort((a, b) => (a.state === 'build' ? 1 : 0) - (b.state === 'build' ? 1 : 0))[0];
  if (!e) return '태울 만한 무기가 없음';
  const ids = [...squadUi.selected].filter((id) => state.squads.some((q) => q.id === id && !q.faction));
  if (!ids.length) return '먼저 부대를 고르세요';
  let err: string | null = null;
  for (const id of ids) err = faction.burnEngine(id, e.id) ?? err;
  return err;
};
const litterView = new LitterView(terrain);
rig.scene.add(litterView.group);
litterView.floor = (x, z) => (bridgeCrew.units.length ? bridgeCrew.footY(x, z) : null);
// ── 경보 · 대피 · 약탈 (적 AI 2단계) ─────────────
const alarm = new AlarmSystem(state, game.bus);
const WORK_ROLES = new Set(['gather', 'haul', 'build', 'farm', 'water']);
villagers.alarm = () => !!state.alarm;
villagers.shelters = () => state.buildings.filter((b) => COMBAT.alarm.shelters.includes(b.defId) && !b.faction).map((b) => b.uid);
villagers.hallCapacity = COMBAT.alarm.hallCapacity;
school.halt = () => !!state.alarm;
alarm.onRaise = () => {
  // 일하던 사람은 일을 놓고 (노동 배정은 경보가 풀릴 때까지 멈춤), 쉬던 사람도 곧장 피신
  for (const u of state.units) if (u.household != null && WORK_ROLES.has(u.role) && !u.fallen) labor.release(u);
  villagers.alarmRaised();
  toast(`<div class="toast-big">경보! 적이 마을에 들어왔습니다</div>백성이 집과 관아로 피신합니다`, 5);
};
alarm.onClear = () => {
  for (const u of state.units) if (u.household != null && !u.soldier) u.run = undefined;
  toast('적이 물러갔습니다 — 백성이 일터로 돌아갑니다', 4);
};
combat.loot = (b, res, amt) => { const got = stock.takeFrom(b, res, amt); if (got > 0) stock.ledger.consume(res, got, b.uid, '약탈'); return got; };
combat.onDropLoot = (u, res, amt) => {
  const dst = stock.nearestSpace(u.x, u.z, res);
  const put = dst ? stock.deposit(dst, res, amt) : 0;
  if (put > 0) stock.ledger.produce(res, put, dst!.uid, '되찾음');
};
const lootText = (got: Partial<Record<ResourceId, number>>) => Object.entries(got).filter(([, v]) => (v ?? 0) >= 0.5).map(([k, v]) => `${RES_BY_ID[k as ResourceId].name} ${Math.round(v!)}`).join(' · ');
combat.onPlunder = (_s, b, got) => { const t = lootText(got); if (t) toast(`적이 <b>${b ? Registry.building(b.defId).name : '창고'}</b>에서 ${t}을(를) 빼앗았습니다`, 4); };
combat.onCivilianHit = (u) => { if (WORK_ROLES.has(u.role)) labor.release(u); u.run = true; };
game.bus.on('combat:looted', ({ squad }) => { const s = state.squads.find((q) => q.id === squad); const t = s?.loot ? lootText(s.loot) : ''; if (t) toast(`약탈한 적이 물러났습니다 (가져간 것: ${t})`, 4); });
game.addSystem(alarm);
// ── 도적 무리 (적 AI 3단계) — 도적 세력은 FactionController 명령으로만 움직인다 ─────────────
military.bandPerson = () => ({ ...newPerson('migrant'), sex: 'm' as const });
faction.world = {
  placeCamp: (f, defId, x, z) => {
    const b = placeDone(defId, x, z, simRandom() * Math.PI * 2, 5000 + state.nextUid);
    if (!b) return null;
    b.faction = f;
    return b.uid;
  },
};
const bandits = new BanditSystem(state, game.bus, faction);
bandits.enabled = !IN_LOBBY;
bandits.mapHalf = terrain.homeHalf;
bandits.terrainOk = (x, z) => [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].every(([a, b]) => !terrain.isWater(x + a, z + b));
bandits.soldierCount = (x, z, r) => {
  let n = 0;
  for (const u of state.units) {
    if (!u.soldier || u.fallen || u.wounded != null || hostile(u.faction, 'player')) continue;
    if (x != null && z != null && r != null && Math.hypot(u.x - x, u.z - z) > r) continue;
    n++;
  }
  return n;
};
bandits.hpRatio = (b) => combat.hpRatio(b);
bandits.engaged = (id) => { const s = state.squads.find((q) => q.id === id); return !!s && combat.isEngaged(s); };
bandits.centroid = (id) => { const s = state.squads.find((q) => q.id === id); return s ? military.centroid(s) : [0, 0]; };
bandits.doorOf = (b) => {
  // 마을 쪽 벽 바로 바깥
  const g = state.buildings.find((q) => !q.faction && Registry.building(q.defId).role.type === 'hq');
  const [ex, ez] = combat.edgePoint(b, g?.x ?? 0, g?.z ?? 0);
  const dx = ex - b.x, dz = ez - b.z, d = Math.hypot(dx, dz) || 1;
  return [ex + (dx / d) * 3, ez + (dz / d) * 3];
};
bandits.giveBack = (res, amt) => {
  const g = state.buildings.find((q) => !q.faction && Registry.building(q.defId).role.type === 'hq');
  let left = amt;
  for (let k = 0; k < 6 && left > 1e-6; k++) {
    const dst = stock.nearestSpace(g?.x ?? 0, g?.z ?? 0, res);
    if (!dst) break;
    const put = stock.deposit(dst, res, left);
    if (put <= 0) break;
    stock.ledger.produce(res, put, dst.uid, '되찾음');
    left -= put;
  }
  return amt - left;
};
bandits.notify = (msg, sec) => toast(msg, sec ?? 4);
game.bus.on('combat:looted', ({ squad }) => bandits.returned(squad));
game.bus.on('bandit:raid', ({ count }) => toast(`<b>도적 ${count}명</b>이 산채를 나섰습니다`, 3.5));
game.bus.on('bandit:destroyed', ({ back }) => {
  const t = lootText(back as Partial<Record<ResourceId, number>>);
  toast(`<div class="toast-big">도적 산채를 부쉈습니다</div>${t ? `되찾은 것: ${t} · ` : ''}한동안 습격이 멈춥니다`, 6);
});
panel.ferryInfo = (b) => {
  if (!b.ferry || b.status !== 'complete') return '';
  const s = ferries.status(b), S = ferries.shape(b)!;
  const hid = b.ferry.hide !== undefined, lost = ferries.taken(b);
  return `<div class="bp-row"><span>${S.boat.name}</span><span>${s.aboard} / ${s.seats}명 탐${S.boat.cart ? ' · 달구지는 한 대' : ' · 달구지는 못 탐'}</span></div>
    <div class="bp-row"><span>기다리는 줄</span><span>움막 쪽 ${s.queue[0]} · 건너편 ${s.queue[1]}</span></div>
    <div class="bp-row"><span>상태</span><span class="${s.crew && !hid && !lost ? '' : 'bp-full'}">${s.state}</span></div>
    <div class="bp-row"><span>전쟁</span><span class="seg">${lost ? '<button class="btn small" data-x-act="ferry-take" title="병사를 보내 배를 되찾는다">배 되찾기</button>' : hid ? '<button class="btn small" data-x-act="ferry-show" title="다시 사람을 건네준다">다시 띄우기</button>' : '<button class="btn small" data-x-act="ferry-hide" title="적에게서 먼 쪽 물가에 배를 묶고 솔가지로 덮는다 — 아무도 쓰지 못한다">배 감추기</button>'}</span></div>
    <div class="bp-row"><span>건넨 사람</span><span>${s.carried}명 <button class="btn" data-x-act="ferry-del">나루 헐기</button></span></div>`;
};
panel.denInfo = (b) => {
  const d = bandits.den;
  if (!d || d.uid !== b.uid) return '';
  const loot = lootText(d.loot);
  return `<div class="bp-row"><span>세력</span><span>${BANDITS.name} · 다스릴 수 없음</span></div>
    <div class="bp-row"><span>도적</span><span>산채에 약 ${Math.floor(d.men)}명${d.raids.length ? ` · 습격 나감 ${d.raids.length}무리` : ''}</span></div>
    <div class="bp-row"><span>쌓인 약탈품</span><span>${loot || '없음'}</span></div>
    <div class="bp-sub">부대를 고르고 Ctrl+오른쪽 클릭으로 산채를 치면 부술 수 있다. 부수면 약탈품의 ${Math.round(BANDITS.den.returnFrac * 100)}%를 되찾는다.</div>`;
};
game.addSystem(bandits);
// 왜구: 바다가 닿는 지역에만 (data/land sea · island)
const waegu = new WaeguSystem(state, game.bus, faction);
waegu.enabled = !IN_LOBBY;
waegu.coastal = terrain.coastal;
waegu.mapHalf = terrain.homeHalf;
waegu.seaDepth = (x, z) => terrain.seaDepth(x, z);
waegu.isWater = (x, z) => terrain.isWater(x, z);
waegu.soldierCount = bandits.soldierCount;
waegu.engaged = bandits.engaged;
waegu.centroid = bandits.centroid;
waegu.notify = (msg, sec) => toast(msg, sec ?? 4);
game.bus.on('combat:looted', ({ squad }) => { waegu.board(squad); });
game.bus.on('waegu:landed', ({ target }) => {
  const b = target != null ? state.building(target) : undefined;
  toast(`<b>왜구</b>가 뭍에 올랐습니다${b ? ` — ${Registry.building(b.defId).name} 쪽으로` : ''}`, 4);
});
game.bus.on('waegu:left', ({ loot, men, back }) => {
  const t = lootText(loot as Partial<Record<ResourceId, number>>);
  toast(`<div class="toast-big">왜선이 물러갔습니다</div>${t ? `실어 간 것: ${t} · ` : '빼앗긴 것 없음 · '}돌아간 왜구 ${back}/${men}명`, 6);
});
game.addSystem(waegu);
const alarmBar = document.createElement('div');
alarmBar.className = 'alarm-bar';
uiFrame.mid.prepend(alarmBar);
let alarmKey = '';
function updateAlarmBar() {
  if (!state.alarm) { if (alarmKey) { alarmBar.classList.remove('on'); alarmKey = ''; } return; }
  let all = 0, safe = 0;
  for (const u of state.units) {
    if (u.household == null || u.soldier || u.fallen || u.debug) continue;
    all++;
    if (u.inside !== undefined) safe++;
  }
  const key = `${alarm.intruders}/${safe}/${all}`;
  if (key === alarmKey) return;
  alarmKey = key;
  alarmBar.classList.add('on');
  alarmBar.innerHTML = `<b>경보</b> · 마을 안의 적 ${alarm.intruders}명 · 피신 ${safe}/${all}명`;
}
// ── 신분 · 땅 · 부지 부속 건물 ─────────────────
const addons = new AddonSystem(state);
addons.researched = (id) => state.research.done.includes(id);
const classes = new ClassSystem(state, faction, (h) => `${h.surname}씨네`);
const land = new LandSystem(state, stock, faction, labor);
classes.landOf = (h) => land.landOf(h);
classes.hasAddon = (h, ids) => addons.has(h, ids);
classes.notify = (msg, kind) => toast(`<b>${msg}</b>`, kind === 'up' ? 4 : 5);
// 천민으로 내려가도 이미 훈련을 마친 포졸은 그대로 (훈련 중이던 사람만 자격을 다시 본다 — MilitarySystem이 매번 본다)
classes.onChange = () => {};
land.night = () => isNight(state.clock);
land.halt = () => !!state.alarm;
land.notify = (msg) => toast(msg, 4);
land.taxRate = (h) => classes.taxRate(h);
land.granaryCap = (h) => addons.granaryCap(h);
land.granaryBuilding = (h) => addons.granaryBuilding(h);
land.farmSpeedOf = (h) => addons.totals(h).farmSpeed;
land.farmYieldOf = (h) => addons.totals(h).farmYield;
farms.points = (p) => land.statePoints(p);
farms.onWork = (p, w) => land.fieldWork(p, w);
homes.adjust = (h, v) => classes.adjust(h, v) + addons.satisfaction(h) + fortSatisfaction(h);
/** 읍성 안 가구 만족도 · 읍성민 동원 (공사하는 동안) */
function fortSatisfaction(h: Household): number {
  let v = 0;
  const e = forts.eupseong();
  if (e) { const p = plots.plot(h.plot); if (p) { const [x, z] = PlotRenderer.center(p); if (forts.inside(e, x, z)) v += FORT_RULES.insideSatisfaction; } }
  if (forts.sites.length) v += faction.apply('fort.corveeSat', 0);
  return v;
}
homes.birthMul = (h) => classes.birthMul(h);
homes.extraCapacity = (p) => addons.totalsOf(p.id).capacity;
foodSys.riceSaving = (h) => addons.totals(h).riceSaving;
foodSys.varietyBonus = (h) => addons.totals(h).variety;
if (flood) game.addSystem(flood);
game.addSystem(addons);
game.addSystem(classes);
land.season = () => eco.season();
game.addSystem(land);
// 손 채집 · 기와 굽기
const upkeep = new UpkeepSystem(state, stock, faction);
upkeep.dailyNeed = () => foodSys.dailyNeed();
upkeep.food = () => FOOD_KINDS.reduce((a, r) => a + stock.total(r), 0);
game.addSystem(upkeep);
// 늙어 죽음 · 굶주려 떠남
const partWith = (us: UnitStateData[]) => {
  const ids = new Set(us.map((u) => u.id)), army = us.some((u) => u.unitType);
  for (const u of us) labor.release(u);
  state.units = state.units.filter((u) => !ids.has(u.id));
  for (const u of state.units) if (u.spouse != null && ids.has(u.spouse)) u.spouse = undefined;
  if (army) military.cleanLoaded();
};
homes.onDie = (u, cause) => { const soldier = !!u.unitType; combat.onDeath(u, cause); state.units = state.units.filter((q) => q !== u); if (soldier) military.cleanLoaded(); };
homes.onLeave = (h) => {
  toast(`<b>${h.surname}씨네</b>가 ${Math.floor(h.hunger ?? 0)}일을 굶고 마을을 떠났습니다`, 6);
  partWith(homes.members(h)); h.members = []; h.couples = [];
};
// ── 서당 수업료·결석·수료 · 잡과 · 관직(향리·생도) · 정해진 이주 ─────────
const exams = new ExamSystem(state, faction);
const offices = new OfficeSystem(state, faction);
offices.halt = () => !!state.alarm;
school.season = () => eco.season();
const advice = new AdviceSystem(state, game.bus, stock, foodSys, labor);
advice.season = () => eco.season();
homes.foodDays = () => advice.foodDays();
game.addSystem(advice);
school.canFarm = (u) => labor.can(u, 'farming');
const pname = (u: UnitStateData) => { const h = state.households.find((x) => x.id === u.household); return `${h?.surname ?? u.surname ?? ''}씨네 ${callName(u.given ?? '아이')}`; };
school.onGraduate = (u) => toast(`<b>${pname(u)}</b>가 서당을 마쳤습니다`, 4);
school.onUnpaid = (u) => toast(`${pname(u)} — 수업료(쌀)를 못 내 이번 계절 서당을 쉽니다`, 4);
exams.notify = (msg, big) => toast(big ? `<div class="toast-big">${msg}</div>` : msg, big ? 7 : 4.5);
exams.promote = (h) => classes.setClass(h, 'jungin');
exams.release = offices.release = (u) => { labor.release(u); };
exams.busyElsewhere = offices.busyElsewhere = (u) => military.reserved(u);
offices.blocked = (u) => colliders.blockedAt(u.x, u.z, 0.3);
offices.notify = (msg) => toast(msg, 5);
offices.arrive = (d) => arriveFamily(d);
land.taxLeak = () => offices.taxLeak();
land.taxFast = () => offices.taxFast();
homes.immMul = () => offices.immigrationMul();
{
  const base = stock.capScale;
  stock.capScale = (b) => {
    const k = base(b);
    if (b.defId !== 'gwana') return k;
    const r = storageOf(Registry.building(b.defId));
    return r ? k * (1 + offices.storeBonus() / Math.max(1, r.capacity)) : k;
  };
}
game.addSystem(exams);
game.addSystem(offices);
/** 정해진 이주 가구: 그 건물(관아) 곁 움막 + 가구 (부부 + 아이) — 집이 생기면 저절로 옮긴다 */
function arriveFamily(d: import('./data/offices').ImmigrationDef) {
  const g = state.buildings.find((b) => b.defId === d.near && b.status === 'complete');
  const C = START_CONDITIONS;
  const [x, z] = g ? localToWorld(16, -4, g.x, g.z, g.rot) : [START[0] + 20, START[1]];
  const hut = placeDone(C.hut.building, x, z, g ? g.rot : 0, 900 + state.households.length);
  if (!hut) return null;
  const h = homes.startFamily(plotAround(hut, 'camp'), { kids: d.kids, cls: d.cls });
  plotView.changed(); plotLabels();
  return h;
}
// 가구 곳간 볏섬은 가구 곳간 쌀(+ 세금 몫), 계절 소품은 계절을 따른다
buildings.extraStock = (b, set) => {
  const def = Registry.building(b.defId);
  if (!def.addon) return;
  const se = eco.season();
  for (const k of Object.keys(SEASON_LOOK) as (keyof typeof SEASON_LOOK)[]) set(`season:${k}`, SEASON_LOOK[k][se]);
  if (def.taxBuffer) {
    const h = state.households.find((x) => x.plot === b.plot);
    const cap = h ? Math.max(1, addons.granaryCap(h)) : def.taxBuffer.capacity;
    set('rice', ((h?.store?.rice ?? 0) + (b.buffer?.rice ?? 0)) / cap);
  }
};
game.onError = reportFailure;
safe('발전표', () => research.rebuild());
// 관아 산하 (연무장): 관아에서 정한 거리 안 · 관아 하나에 정한 수까지
function parentOf(defId: string, x: number, z: number): BuildingState | undefined {
  const nb = Registry.building(defId).nearBuilding;
  if (!nb) return undefined;
  return state.buildings.filter((b) => b.defId === nb.defId && Math.hypot(b.x - x, b.z - z) <= nb.maxDist)
    .sort((a, c) => Math.hypot(a.x - x, a.z - z) - Math.hypot(c.x - x, c.z - z))[0];
}
placer.extraCheck = (def, fp) => {
  // 부속 건물: 가구가 사는 부지에만 · 부지마다 정한 수까지
  if (def.addon) {
    const p = plots.plots.find((q) => pointInPoly(fp.x, fp.z, q.poly));
    if (!p) return '가구 부지 안에만 지을 수 있음';
    if (!state.households.some((h) => h.plot === p.id)) return '가구가 사는 부지에만 지을 수 있음';
    const a = addonDef(def.addon), n = addons.count(p.id, def.addon);
    if (a && n >= (a.max ?? 1)) return `${def.name}은 부지마다 ${a.max ?? 1}곳까지`;
  }
  const nb = def.nearBuilding;
  if (!nb) return null;
  if (!state.buildings.some((b) => b.defId === nb.defId)) return `${nb.label}을 먼저 지어야 함`;
  const near = state.buildings.filter((b) => b.defId === nb.defId && Math.hypot(b.x - fp.x, b.z - fp.z) <= nb.maxDist);
  if (!near.length) return `${nb.label}에서 ${nb.maxDist}m 안에 지어야 함`;
  const used = (pu: number) => state.buildings.filter((b) => b.defId === def.id && parentOf(def.id, b.x, b.z)?.uid === pu).length;
  if (!near.some((p) => used(p.uid) < nb.perParent)) return `${nb.label} 하나에 ${def.name} ${nb.perParent}곳까지`;
  return null;
};
const researchPanel = new ResearchPanel(ui, research);
researchPanel.onClose = () => researchPanel.toggle(false);
/** 길잡이가 세는 사실들 (data/tutorial want) */
const seen = { camMove: 0, camTurn: 0, save: 0, map: 0 };
function tutorialFacts(k: string): number {
  if (k in seen) return seen[k as keyof typeof seen];
  if (k === 'road') return state.roads.edges.length;
  if (k === 'field') return state.plots.filter((p) => p.type === 'dryfield' || p.type === 'paddy').length;
  const [what, id] = k.split(':');
  if (what === 'plot') return state.plots.filter((p) => p.type === id).length;
  const own = state.buildings.filter((b) => b.defId === id && !b.faction);
  return what === 'worker' ? state.units.filter((u) => u.role === 'gather' && own.some((b) => b.uid === u.home)).length : own.length;
}
const tutorial = new Tutorial(uiFrame.right, tutorialFacts, (i) => { state.tutorial = i; }, () => { if (userSettings.tutorial) setSetting('tutorial', false); });
let tutorialOn = userSettings.tutorial;
onSettings(() => {
  if (userSettings.tutorial === tutorialOn || IN_LOBBY) return;
  tutorialOn = userSettings.tutorial;
  if (tutorialOn) tutorial.go(0); else if (tutorial.on) tutorial.stop();
});
/** 화면이 움직인 거리·돌고 당긴 정도 */
const camWas = { x: NaN, z: 0, yaw: 0, d: 1 };
function tutorialFrame(dt: number) {
  if (!tutorial.on) { camWas.x = NaN; return; }
  if (!Number.isNaN(camWas.x)) { seen.camMove += Math.hypot(cam.target.x - camWas.x, cam.target.z - camWas.z); seen.camTurn += Math.abs(cam.yaw - camWas.yaw) + Math.abs(Math.log(cam.distance / camWas.d)); }
  camWas.x = cam.target.x; camWas.z = cam.target.z; camWas.yaw = cam.yaw; camWas.d = cam.distance;
  if (campaignMap.on || mapView()) { if (!mapWas) seen.map++; mapWas = true; } else mapWas = false;
  tutorial.frame(dt);
}
let mapWas = false;
const notices = new Notices(uiFrame.right, uiFrame.mid, () => dateText(state.time));
function toast(html: string, sec = 3.2) { notices.add(html, sec); }
game.bus.on('advice', ({ title, text, urgent }) => toast(`<b${urgent ? ' style="color:var(--accent)"' : ''}>${title}</b><br>${text}`, 8));
game.bus.on('research:completed', ({ name }) => { cp?.syncTech(); toast(`<b>${name}</b> 연구를 마쳤습니다`); });
game.bus.on('military:trained', () => toast('훈련을 마친 장정이 <b>포졸</b>이 되었습니다', 2.4));
game.bus.on('school:graduated', () => toast('어른이 된 학생이 서당을 그만두었습니다 (학업은 그대로)', 2.4));
const dutyPanels = new DutyPanels(faction, state, school, military, (b) => construction.progress(b));
dutyPanels.exams = exams;
dutyPanels.offices = offices;
panel.extra = (b) => dutyPanels.html(b);
panel.onExtra = (d, uid) => {
  const b = state.building(uid);
  if (!b) return;
  const id = d.xId != null ? Number(d.xId) : undefined;
  const say = (why: string | null) => { if (why) labels.flash(`<b>${why}</b>`, 'warn', new THREE.Vector3(b.x, terrain.heightAt(b.x, b.z) + 4, b.z), 1.8); };
  const r = dutyPanels.click(d, b);
  if (r !== false) { say(r); return; }
  switch (d.xAct) {
    case 'teacher': faction.setTeacher(b.uid, id); break;
    case 'ferry-del': confirmDialog('나루를 헐까요?', `선착장과 배, 사공 움막이 모두 없어집니다. 자재 ${BRIDGE_RULES.refund * 100}%를 되찾습니다.`, '헐기', () => faction.removeFerry(b.uid)); break;
    case 'ferry-hide': say(faction.hideFerry(b.uid, bridgeWar.safeSide(b))); break;
    case 'ferry-show': say(faction.hideFerry(b.uid, undefined)); break;
    case 'ferry-take': say(faction.seizeFerry(warSquads(b.x, b.z), b.uid)); break;
    case 'unteacher': faction.setTeacher(b.uid, undefined); break;
    case 'student': if (id != null) faction.setStudent(b.uid, id, true); break;
    case 'unstudent': if (id != null) faction.setStudent(b.uid, id, false); break;
    case 'automode': faction.toggleSchoolManual(b.uid); break;
    case 'train': if (id != null) say(faction.recruit(b.uid, id)); break;
    case 'untrain': if (id != null) faction.dismissTrainee(b.uid, id); break;
    case 'instructor': faction.setInstructor(b.uid, id); break;
    case 'uninstructor': faction.setInstructor(b.uid, undefined); break;
    case 'disband': if (id != null) faction.disband(id); break;
  }
};
panel.hpInfo = (b) => ({ ratio: combat.hpRatio(b), hp: combat.hpOf(b), max: combat.maxHp(b), eff: combat.condition(b), repair: b.repair ? Math.min(1, b.stageWork / Math.max(1e-6, b.repair.work)) : null });
const squadUi = new SquadInput(ui, frame, state, military, faction, cam, (x, z) => terrain.heightAt(x, z), rig.scene);
squadUi.pickBuilding = (x, z) => buildings.pick(x, z, state.buildings);
squadUi.moraleOf = (s) => combat.moraleOf(s);
squadUi.pickWall = (gx, gz) => { const q = fortTool.pick(gx, gz); return q ? { line: q.line.id, s: q.s } : null; };
squadUi.pickEngine = (gx, gz) => { const e = siege.engines.find((q) => q.state !== 'wreck' && siege.camp(q.camp)?.faction && Math.hypot(q.x - gx, q.z - gz) < 3.6); return e ? e.id : null; };
squadUi.onEngine = (ids, id) => { let ok = false; for (const q of ids) ok = !faction.burnEngine(q, id) || ok; toast(ok ? '부대가 공성 무기를 태우러 나갑니다' : '지금은 나갈 수 없습니다', 3); };
squadUi.onWall = (ids, line, s) => {
  const l = forts.line(line);
  if (!l) return;
  if (l.faction) {
    // 적의 성벽: 진을 친다 / 목표를 바꾼다
    const had = siege.camps.some((c) => c.fort === line && !c.faction);
    const id = faction.siegeCamp(ids, line, s);
    if (id != null) toast(had ? '공성 목표를 바꿨습니다' : '성벽 앞에 <b>진을 칩니다</b> — 공성 패널에서 무기를 고르세요', 4);
    return;
  }
  ids.forEach((id, i) => {
    const err = faction.postWall(id, line, forts.wrap(l, s + (i - (ids.length - 1) / 2) * 16));
    if (err) toast(err, 3); else if (i === 0) toast(fortDef(forts.typeAt(l, s)).topW > 0 ? '성벽 위에 세웁니다 — 등성 계단으로 올라갑니다' : '목책 뒤에 세웁니다 — 말뚝 너머로 찌릅니다', 3);
  });
};
squadUi.engaged = (s) => combat.isEngaged(s);
squadUi.jobText = (s) => bridgeWar.jobText(s);
squadUi.jobs = (ids) => {
  const L = state.squads.filter((s) => ids.includes(s.id)).map((s) => military.centroid(s)), near = (x: number, z: number) => L.some((c) => Math.hypot(c[0] - x, c[1] - z) < 220);
  const up = bridges.list.filter((b) => bridges.open(b) && near(...b.a)), out: ReturnType<typeof squadUi.jobs> = [];
  if (up.length) out.push({ id: 'cut', text: '다리 헐기', tip: '다리를 오른쪽 클릭하면 병사들이 헐어 끊는다' });
  if (up.some((b) => bridgeDef(b.kind).fire)) out.push({ id: 'burn', text: '다리 태우기', tip: '나무 다리를 오른쪽 클릭하면 횃불이나 불화살로 태운다' });
  if (researched(BRIDGE_WAR.temp.tech)) out.push({ id: 'lay', text: '임시 다리', tip: '강 건너 갈 곳을 오른쪽 클릭하면 물가에서 임시 다리를 놓고 건너간다 (통나무가 든다)' });
  if (ferries.list().some((b) => b.status === 'complete' && ferries.holder(b) && near(b.x, b.z))) out.push({ id: 'seize', text: '배 빼앗기', tip: '적이 쓰는 나루를 오른쪽 클릭하면 배를 빼앗는다' });
  return out;
};
squadUi.onJob = (ids, job, x, z) => {
  let err: string | null;
  if (job === 'lay') err = faction.layBridge(ids, x, z);
  else if (job === 'seize') { const b = ferries.list().map((q) => ({ q, d: Math.min(...ferries.shape(q)!.ends.map((e) => Math.hypot(e.at[0] - x, e.at[1] - z)), Math.hypot(q.x - x, q.z - z)) })).sort((p, q) => p.d - q.d)[0]; err = b && b.d < 30 ? faction.seizeFerry(ids, b.q.uid) : '나루를 가리켜야 함'; }
  else { const id = bridges.at(x, z, 12)?.id; err = id !== undefined ? faction.warBridge(ids, job, id) : '다리를 가리켜야 함'; }
  toast(err ?? { cut: '부대가 다리를 헐러 갑니다', burn: '부대가 다리를 태우러 갑니다', lay: '부대가 멈춰 <b>임시 다리</b>를 놓습니다', seize: '부대가 배를 빼앗으러 갑니다' }[job], 4);
};
cam.rightHook = () => squadUi.active;
let knowAcc = 0;
function dutyFrame(dt: number) {
  squadUi.update();
  researchPanel.update(dt);
  knowAcc -= dt;
  if (knowAcc <= 0) { knowAcc = 0.5; hud.setKnowledge(state.research.pool, school.yesterday || school.dailyEstimate()); }
}

// ── 벌목 구역 설정 · 채석 구덩이 놓기 ──
const areaTool: AreaTool = new AreaTool(terrain, nature, labels, rig.scene);
areaTool.highlight = (list) => natureMesh.highlight(list);
areaTool.pickTol = () => Math.max(0.8, cam.distance * 0.035);
areaTool.onConfirm = (uid, c, r) => faction.setWorkArea(uid, c, r);
areaTool.onEnd = () => showSelArea();
/** 흙채취 칸 표시: 제외 칸 빗금(붉게) · 다 판 칸 옅게 (selected = 선택 표시라 빗금만 옅게) */
function soilMarks(b: BuildingState, c: [number, number], r: number, light = false) {
  const s = gather.soilCells(b, c[0], c[1], r);
  const marks: { x: number; z: number; color: number; hatch: boolean }[] = [];
  for (const k of s.bad) { const [x, z] = terrain.vertexPos(k); marks.push({ x, z, color: light ? 0xc9867a : CLAY.hatchColor, hatch: true }); }
  for (const k of s.ok) if (gather.soilLeft(b, k) <= 1e-6) { const [x, z] = terrain.vertexPos(k); marks.push({ x, z, color: 0x5b4632, hatch: false }); }
  return marks;
}
areaTool.soilCells = (uid, c, r) => {
  const b = state.building(uid);
  if (!b) return { cells: 0, left: 0, bad: 0, marks: [] };
  const s = gather.soilCells(b, c[0], c[1], r);
  let left = 0, cells = 0;
  for (const k of s.ok) { const l = gather.soilLeft(b, k); left += l; if (l > 0) cells++; }
  return { cells, left, bad: s.bad.length, marks: soilMarks(b, c, r) };
};
panel.onEditArea = (uid) => {
  const b = state.building(uid);
  const g = b && gatherOf(Registry.building(b.defId));
  if (!b || !g) return;
  dropTools('area');
  const wa = b.workArea ?? { center: [b.x, b.z] as [number, number], radius: g.workArea?.defaultRadius ?? 25 };
  areaTool.start(uid, [b.x, b.z], wa.center, wa.radius, g.node === 'soil' ? 'soil' : 'tree');
  selArea.hide();
};
const pitTool = new PitTool(terrain, occupancy, labels, rig.scene);
/** 아직 확정하지 않은 채석장 (구덩이를 놓아야 확정) */
let pendingQuarry: Placement | null = null;
const quarryGhost = new Ghost(terrain, occupancy);
rig.scene.add(quarryGhost.group);
/** 채석장 몸채 다각형 (구덩이 겹침 검사) */
const polysOf = (fp: Footprint) => [...fp.core, fp.clear];
panel.onPlacePit = (uid) => {
  const b = state.building(uid);
  const fp = b && occupancy.footprintOf(uid);
  if (!b || !fp) return;
  dropTools();
  pendingQuarry = null;
  pitTool.start(b.x, b.z, polysOf(fp), b.rot);
  quarryGhost.hide();
  pitTool.quarryUid = uid;
};
pitTool.onCancel = () => { pendingQuarry = null; quarryGhost.hide(); };
pitTool.onConfirm = (d) => {
  let b: BuildingState | undefined;
  if (pendingQuarry) { b = faction.placeBuilding(pendingQuarry); pendingQuarry = null; quarryGhost.hide(); }
  else if (pitTool.quarryUid != null) b = state.building(pitTool.quarryUid);
  if (!b) return;
  faction.digPit(b.uid, d);
  select(b.uid);
};

/** 부지 고르기 → 부지 패널 */
const plotPanel = new PlotPanel(frame, plots, walls, homes, labor, faction);
plotPanel.water = waterSys;
plotPanel.food = foodSys;
// ── 우물: 고스트 사용 반경 · 반경 안 가구 부지 강조 · 길 안내 · 패널 ──
/** 이 점에서 반경 안에 물독(없으면 부지 가운데)이 드는 가구 부지 */
const wellReach = (x: number, z: number, r: number) => state.households.filter((h) => {
  const j = waterSys.jar(h);
  return !!j && Math.hypot(j.x - x, j.z - z) <= r;
});
ghost.wellRadius = (def) => waterSys.radius(def.id);
ghost.wellPlots = (x, z, r) => wellReach(x, z, r).map((h) => plots.plot(h.plot)?.poly).filter((p): p is P2[] => !!p);
placer.hint = (fp, fit) => {
  if (fp.def.role.type !== 'well') return '';
  const r = waterSys.radius(fp.def.id);
  const n = wellReach(fp.x, fp.z, r).length;
  if (fit?.plot) return `<span>집안 우물 · 이 집이 먼저 쓴다 · 반경 ${r}m 안 ${n}가구</span>`;
  const road = roadNet.nearest(fp.x, fp.z, 200);
  const d = road ? Math.hypot(road.x - fp.x, road.z - fp.z) : Infinity;
  return `<span>공용 우물 · 반경 ${r}m 안 ${n}가구 · ${d < 8 ? '길가 — 좋음' : `<i class="nolink">길에서 ${Number.isFinite(d) ? Math.round(d) + 'm' : '멀리'} — 공용 우물은 길에서 가까울수록 좋다</i>`}</span>`;
};
panel.wellInfo = (b) => {
  const us = waterSys.fetchers().filter((u) => u.water!.well === b.uid);
  const road = roadNet.nearest(b.x, b.z, 200);
  return {
    radius: waterSys.radius(b.defId), users: waterSys.usersOf(b), spots: waterSys.spotsOf(b).length,
    busy: us.filter((u) => u.water!.spot !== undefined).length, queue: us.filter((u) => u.water!.phase === 'queue').length,
    road: road ? Math.hypot(road.x - b.x, road.z - b.z) : 999,
  };
};
/** 문 옮기기 중인 부지 (패널 '문 옮기기'), 끌고 있는가 */
let gatePlot: number | null = null;
let gateDrag = false;
function selectPlot(id: number | null) {
  plotView.select(id);
  plotPanel.show(id);
  if (id == null) gatePlot = null;
}
function plotFlash(id: number, why: string, cls = 'warn') {
  const p = plots.plot(id);
  if (!p) return;
  const [x, z] = PlotRenderer.center(p);
  labels.flash(`<b>${why}</b>`, cls, new THREE.Vector3(x, terrain.heightAt(x, z) + 2, z), 2);
}
plotPanel.onClose = () => selectPlot(null);
plotPanel.onType = (id, t) => { const why = faction.setPlotType(id, t); if (why) plotFlash(id, why); };
plotPanel.onWall = (id, w) => {
  const why = faction.setPlotWall(id, w);
  if (why) plotFlash(id, why);
};
plotPanel.onGate = (id, on) => { gatePlot = on ? id : null; gateDrag = false; };
plotPanel.onDelete = (id) => { const why = faction.removePlot(id); if (why) plotFlash(id, why); else selectPlot(null); };

// ── 땅 나눠 주기 · 회수 · 부속 건물 짓기 (부지 패널 버튼) ─────────────
const landArt = new LandRenderer(state, terrain);
landArt.colorOf = (hid) => land.colorOf(hid);
landArt.fields = () => land.fields().map((f) => ({ id: f.id, poly: f.poly as [number, number][] }));
rig.scene.add(landArt.group);
const landTool = new LandTool(terrain, land, rig.scene, ui);
land.ready = fieldReady;
land.soilOf = (p) => (isSwidden(p) ? swidden.fert(p) * SWIDDEN.yield : 1);
land.workOf = (p) => (isSwidden(p) ? SWIDDEN.work : 1);
land.onReap = (p) => swidden.harvested(p);
const hhName = (h: Household) => homes.name_(h);
plotPanel.landUI = { land, fieldNote, classes, addons, household: (id) => state.households.find((h) => h.id === id), name: hhName };
// 가구원: 학업 · 수료 · 잡과 · 관직 · 서당 결석 / 향리가 있으면 호적을 자세히
plotPanel.personExtra = (u) => {
  const bits: string[] = [];
  if (u.graduated != null) bits.push('<b>서당 수료</b>');
  else if ((u.study ?? 0) > 0.05) bits.push(`학업 ${(u.study ?? 0).toFixed(1)}/${EDUCATION.graduate}`);
  if (u.duty === 'school') bits.push('서당에서 공부');
  else if (school.enrolled(u.id) && school.absent(u)) bits.push('오늘 결석 (집 농사)');
  if (u.exam) bits.push(u.exam.passed != null ? (u.exam.tries > 0 ? '<b>잡과 합격</b>' : '잡과 면제') : `잡과 ${u.exam.tries}번 떨어짐`);
  if (u.office) bits.push(`<b>${officeDef(u.office)?.name ?? u.office}</b>`);
  if (u.wounded != null) bits.push(`<b>부상</b> — ${Math.max(0, u.wounded - state.time).toFixed(1)}일 더 쉼`);
  if (u.soldier && u.unitType) bits.push(`체력 ${Math.round(Math.max(0, u.soldier.hp))} · 사기 ${Math.round(u.soldier.morale)}`);
  return bits.length ? ' · ' + bits.join(' · ') : '';
};
plotPanel.recordsHtml = (h) => {
  // 전사 기록 (systems/CombatSystem) — 향리가 없어도 늘 보인다
  const dead = (h.deaths ?? []).map((d) => `<div class="bp-row"><span>${d.name}</span><span class="muted">${d.day}일째 · ${d.cause}에서 죽음</span></div>`).join('');
  const deadHtml = dead ? `<div class="bp-sub"><b>세상을 떠난 식구</b></div>${dead}` : '';
  if (!offices.records()) return deadHtml;
  const ms = homes.members(h);
  const kids = ms.filter((u) => isChild(u)).length;
  const grads = ms.filter((u) => u.graduated != null).length;
  const passed = ms.filter((u) => u.exam?.passed != null).length;
  return `<div class="bp-row"><span>호적 (향리)</span><span>어른 ${ms.length - kids} · 아이 ${kids} · 서당 수료 ${grads} · 잡과 ${passed} · 낸 세금 쌀 ${(h.taxPaid ?? 0).toFixed(1)}</span></div>` + deadHtml;
};
hud.popTip = () => {
  const rows = classes.census().filter((c) => c.households > 0 || c.cls === 'jungin').map((c) => `<div class="tip-row">${classBadge(c.cls)} <span>${c.households}가구 · ${c.people}명</span></div>`).join('');
  return `<div class="sec">신분별</div>${rows || '<div class="muted">가구 없음</div>'}`;
};
/** 가구 고르기: 이름 · 신분 · 지금 땅 · 상민 체크리스트 · 거리 (멀면 경고 또는 막음) */
function pickHousehold(f: PlotState, poly: [number, number][]) {
  const area = Math.round(Math.abs(polyAreaOf(poly)));
  const list = document.createElement('ul');
  list.className = 'pp-list land-pick';
  const hs = state.households.slice();
  let dlg: ReturnType<typeof dialog> | null = null;
  for (const h of hs.sort((a, b) => land.distance(a, poly) - land.distance(b, poly))) {
    const st = classes.status(h);
    const d = land.distance(h, poly), note = land.distanceNote(h, poly);
    const li = document.createElement('li');
    const chk = st.items.map((i) => `${i.ok ? '✔' : '·'}${i.label}`).join(' ');
    li.innerHTML = `<span>${hhName(h)} ${classBadge(st.cls)} <span class="muted">땅 ${Math.round(land.landOf(h))}㎡ · ${Number.isFinite(d) ? Math.round(d) : '?'}m${chk ? ` · ${chk}` : ''}</span>${note ? ` <span class="warn">${note.text}</span>` : ''}</span>`;
    const btn = document.createElement('button');
    btn.className = 'btn small';
    btn.textContent = '주기';
    btn.disabled = !!note?.block;
    btn.addEventListener('click', () => {
      const why = faction.giveLand(f, poly, h);
      if (why) { plotFlash(f.id, why); return; }
      toast(`<b>${hhName(h)}</b>에게 ${area}㎡를 나눠 주었습니다`, 3.5);
      dlg?.close();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  if (!hs.length) list.innerHTML = '<li class="muted">땅을 받을 가구가 없음</li>';
  const body = document.createElement('div');
  body.innerHTML = `<div class="bp-row"><span>나눠 줄 땅</span><span><b>${area}㎡</b> · ${f.type === 'paddy' ? '논' : '밭'}</span></div><div class="bp-sub">${LAND_RULES.maxDistance}m보다 먼 가구는 ${LAND_RULES.distanceMode === 'block' ? '줄 수 없다' : '경고만 한다'}.</div>`;
  body.appendChild(list);
  dlg = dialog({ title: '땅을 받을 가구', body, wide: true, buttons: [{ label: '그만두기' }] });
}
landTool.onPicked = (f, poly) => pickHousehold(f, poly);
landTool.onEnd = () => {};
function revokeParcel(id: number) {
  const p = land.parcel(id);
  if (!p) return;
  const h = state.households.find((x) => x.id === p.owner);
  confirmDialog('땅 회수', `${h ? hhName(h) : '이 가구'}의 자작지 ${Math.round(p.area)}㎡를 나라 땅으로 되돌린다. 그 집 만족도가 크게 떨어지고(${Math.round(CLASS_RULES.revoke.amount * 100)}%, ${CLASS_RULES.revoke.days}일), 상민이면 유예가 시작된다.`, '회수', () => {
    faction.revokeLand(id);
    toast('땅을 회수했습니다', 3);
  });
}
/** 부속 건물 짓기: 그 부지 안에서 배치 도구를 켠다 */
function startAddon(plotId: number, id: string) {
  const p = plots.plot(plotId);
  if (!p) return;
  select(null);
  placer.start(id);
  const [cx, cz] = centroid(p.poly);
  cam.lookAt(cx, cz);
}
plotPanel.onAct = (act, v, plotId) => {
  const p = plots.plot(plotId);
  if (!p) return;
  switch (act) {
    case 'give': case 'cut': resetInput(); landTool.start(p, act === 'give' ? 'poly' : 'cut'); break;
    case 'revoke': revokeParcel(Number(v)); break;
    case 'addon': startAddon(plotId, v); break;
    case 'jump': {
      if (v === 'land') {
        // 가장 가까운 논·밭을 골라 패널을 연다 (거기서 [땅 나눠 주기])
        const h = homes.ofPlot(plotId);
        const home = h ? land.homeOf(h) : null;
        const f = land.fields().sort((a, b) => (home ? Math.hypot(centroid(a.poly)[0] - home[0], centroid(a.poly)[1] - home[1]) - Math.hypot(centroid(b.poly)[0] - home[0], centroid(b.poly)[1] - home[1]) : 0))[0];
        if (!f) { plotFlash(plotId, '논·밭 부지가 없음 — 먼저 논이나 밭 부지를 만든다'); break; }
        selectPlot(f.id);
        const [fx, fz] = centroid(f.poly);
        cam.lookAt(fx, fz);
        dropTools(); landTool.start(f, 'poly');
      } else if (v.startsWith('addon:')) {
        const id = v.slice(6);
        const ok = Registry.building(id).allowedPlots?.includes(p.type);
        startAddon(plotId, ok ? id : (p.type === 'gentry' && id === 'gotgan' ? 'gotgan_giwa' : id));
      }
      break;
    }
  }
};
plotPanel.onCouple = (id) => { const why = homes.addCouple(id); plotFlash(id, why ?? '부부가 들어왔다', why ? 'warn' : 'info'); };
let selUid: number | null = null;
const select = (uid: number | null) => {
  selUid = uid;
  if (uid != null) selectPlot(null);
  buildings.select(uid, state.buildings);
  const b = uid != null ? state.building(uid) : undefined;
  panel.show(b);
  dev.setSelected(b);
  showSelArea();
  // 사냥막을 고르면 동물 오버레이를 켠다 (스스로 켠 것만 고를 때 다시 끈다)
  const huntSel = !!b && gatherOf(Registry.building(b.defId))?.node === 'game';
  if (huntSel && !ecoView.on.land) { setEcoOverlay('land', true); ecoAuto = true; }
  else if (!huntSel && ecoAuto) { setEcoOverlay('land', false); ecoAuto = false; }
  // 낚시터를 고르면 물고기 오버레이
  const fishSel = fishSelected();
  if (fishSel && !ecoView.on.water) { setEcoOverlay('water', true); waterAuto = true; }
  else if (!fishSel && waterAuto && !placer.active) { setEcoOverlay('water', false); waterAuto = false; }
};
function fishSelected(): boolean {
  const b = selUid != null ? state.building(selUid) : undefined;
  return !!b && gatherOf(Registry.building(b.defId))?.node === 'fish';
}
panel.onClose = () => select(null);
// 건물 위 일꾼 머리 아이콘 줄 (모자란 생산 건물 — 누르면 패널)
const badges = new WorkerBadges(labels, labor, state, (uid) => { const v = buildings.visual(uid); return v ? v.group.localToWorld(v.model.top.clone().add(new THREE.Vector3(0, 1.1, 0))) : null; });
labels.onOpen = (uid) => { if (state.building(uid)) select(uid); };

game.bus.on('construction:completed', ({ uid }) => buildings.celebrate(uid));
game.bus.on('building:removed', ({ uid }) => { if (buildings.selected === uid) select(null); });
// 움막 가구가 새 집으로 옮기면 빈 움막과 임시 거처 부지를 없앤다
game.bus.on('household:moved', ({ from }) => {
  for (const b of plots.buildingsIn(from)) construction.remove(b.uid);
  plots.remove(from);
});
// 자동으로 만든 생산 부지는 마지막 건물이 헐리면 함께 없어진다
game.bus.on('building:removed', () => {
  for (const p of [...plots.plots]) if (p.auto && (p.type === 'work' || p.type === 'public') && !plots.buildingsIn(p.id).length) plots.remove(p.id);
});

/** 터 안의 나무·바위를 치운다 — 그루터기는 터 닦기가 끝날 때 (stumps: true면 같이) */
function clearNature(rects: Rect[], stumps = false) {
  for (const n of nature) {
    if (!present(n)) continue;
    if (!stumps && n.kind === 'tree' && n.state === 'stump') continue;
    if (rects.some((r) => n.x > r.x0 - 1 && n.x < r.x1 + 1 && n.z > r.z0 - 1 && n.z < r.z1 + 1)) clearNode(n);
  }
}
/** 노드 하나를 치운다 (나무: 상태 gone — 그루터기·쓰러진 줄기까지) */
function clearNode(n: ResourceNode) {
  n.amount = 0;
  if (n.kind === 'tree') {
    n.state = 'gone'; n.logs = 0; n.cuts = undefined;
    game.bus.emit('tree:changed', { id: n.id, what: 'gone' });
  } else natureMesh.hide(n.id);
}
// 터 닦기가 끝나면 그 자리 그루터기를 캔다
game.bus.on('construction:stageCompleted', ({ uid, stage }) => {
  if (stage !== 'site') return;
  const fp = occupancy.footprintOf(uid);
  if (fp) clearNature(fp.rects, true);
});

/** 점유 판정을 통과한 자리에 건설 현장을 연다 */
function build(defId: string, variantId: string, seed: number, fp: Footprint, baseY: number, podium?: Podium): BuildingState {
  const b = construction.create(defId, fp.x, fp.z, fp.rot, baseY, { variantId, seed });
  if (podium) b.podium = podium;
  occupancy.occupy(b.uid, fp);
  clearNature(fp.rects);
  // 길찾기는 occupancy.onDirty로 그 범위만
  return b;
}

/** 시작 지점 주변에서 빈 자리를 찾아 짓기 (처음 집, 콘솔용) */
function autoPlace(defId: string, opts: { variantId?: string; seed?: number } = {}): BuildingState | null {
  const def = Registry.building(defId);
  const seed = opts.seed ?? (1 + Math.floor(simRandom() * BUILDING_LOD.looks));
  const variantId = opts.variantId ?? pickVariant(def, mulberry32(seed)()).id;
  for (let r = 0; r <= 6; r++) {
    const n = r === 0 ? 1 : 8 * r;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = Math.round(START[0] + Math.cos(a) * r * 12), z = Math.round(START[1] + Math.sin(a) * r * 12);
      const fp = occupancy.footprint(def, variantId, seed, x, z, 0);
      const ev = occupancy.evaluate(fp);
      if (ev.ok) return build(defId, variantId, seed, fp, ev.baseY);
    }
  }
  return null;
}

placer.onPlace = (p) => {
  // 채석장: 구덩이까지 놓아야 확정 (한 세트)
  if (gatherOf(Registry.building(p.defId))?.node === 'rock') {
    pendingQuarry = p;
    quarryGhost.setModel(Registry.building(p.defId), p.variantId, p.seed);
    if (placer.last) quarryGhost.update(p.fp, placer.last.ev);
    // 배치 도구는 닫고 (계속 짓기 없음) 구덩이 고스트를 띄운다
    placer.cancel();
    pitTool.quarryUid = null;
    pitTool.start(p.fp.x, p.fp.z, polysOf(p.fp), p.fp.rot);
    return;
  }
  faction.placeBuilding(p);
};
/** 채석장 구덩이 파기 시작 */
function digPit(b: BuildingState, d: PitPlan) {
  // 예전 구덩이는 남되 일하지 않는다 — 새 구덩이가 작업 대상
  const old = pits.of(b);
  if (old) { old.quarry = null; game.bus.emit('pit:changed', { uid: old.uid }); }
  // 구덩이 자리의 나무·그루터기·바위를 치운다
  const corners = pitCorners({ w: d.w + 1, d: d.d + 1 }).map(([x, z]) => pitW(d, x, z));
  for (const n of nature) if (present(n) && pointInPoly(n.x, n.z, corners)) clearNode(n);
  const p = pits.create(b.uid, d.x, d.z, d.rot, d.w, d.d, d.stair, d.rimY);
  b.pit = p.uid;
}
// 플레이어의 짓기·살림 명령은 모두 FactionController를 지나 여기로 온다
faction.village = {
  place: placeBuilding,
  digPit: (uid, d) => { const b = state.building(uid); if (b) digPit(b, d); },
  road: (pts, g) => roadNet.commit(pts, g),
  cutRoad: (e, at) => { roadNet.cut(e, at); },
  removeRoad: (e) => roadNet.removeSpan(e),
  upgradeRoad: (e) => roadNet.upgrade(e),
  bridge: (k, a, b, join) => bridges.build(k, a, b, join),
  joinBridge: (id) => { bridges.join(id); },
  bridgeOrder: (id, o) => { if (o === 'burn') return bridgeWar.torch(id); if (o === 'stop') bridgeWar.callOff(id); return bridges.order(id, o); },
  ferry: buildFerry,
  removeFerry,
  plot: (t, sh) => plots.create(t, sh),
  plotType: (id, t) => plots.setType(id, t),
  plotShape: (id, sh) => { plots.setShape(id, sh); },
  removePlot: (id) => { const why = plots.remove(id); if (!why) land.dropField(id); return why; },
  plotWall: (id, w) => { const p = plots.plot(id); return p ? setWall(p, w) : '부지 없음'; },
  moveGate: (id, at) => { const p = plots.plot(id); if (p) walls.moveGate(p, at); },
  workers: (j, n) => labor.setWant(j, n),
  person: (j, u) => labor.assignPerson(j, u),
  giveLand: (f, poly, h) => { const got = land.give(f, poly, h); if (typeof got === 'string') return got; classes.check(h); return null; },
  teacher: (uid, u) => { const b = state.building(uid); if (b) school.setTeacher(b, u, u == null); },
  student: (uid, u, on) => { const b = state.building(uid); if (b) { if (on) school.addStudent(b, u); else school.removeStudent(b, u); } },
  office: (uid, id, u) => { const b = state.building(uid); return b ? offices.assign(b, id, u) : '건물 없음'; },
  leaveOffice: (u) => { offices.unassign(u); },
  revokeLand: (id) => {
    const h = state.households.find((x) => x.id === land.parcel(id)?.owner);
    land.revoke(id);
    if (h) { h.grudge = { amount: CLASS_RULES.revoke.amount, from: state.time, until: state.time + CLASS_RULES.revoke.days }; classes.check(h); }
  },
};
/** 배치 확정: 건설 현장 + 부지 */
function placeBuilding(p: Placement): BuildingState {
  haul.enabled = true; carts.enabled = true;
  const b = build(p.defId, p.variantId, p.seed, p.fp, p.baseY, p.podium);
  // 광산: 캐는 광맥 · 깎인 벽 높이 (단서 바위는 마당 자리에서 뺀다)
  if (p.fp.layout.mine) {
    const [px, pz] = portalOf(p.fp);
    const v = veinAt(px, pz) ?? veinAt(p.fp.x, p.fp.z);
    b.mine = { vein: v?.id ?? -1, wall: p.wall ?? MINE.ghostWall };
    cueDirty = true;
  }
  // 부지: 들어간 부지 / 부지 없이 놓은 생산 건물은 자동 생산 부지
  if (p.fit?.plot) b.plot = p.fit.plot.id;
  else if (p.fit?.auto) b.plot = plots.create(p.fit.autoType ?? 'work', p.fit.auto, true).id;
  plots.tidy();
  // 부지 담장 (서당 싸리 울타리 등 — 연무장은 부속 건물이 다 지어진 뒤: systems/AnnexSystem)
  const pw = Registry.building(p.defId).plotWall;
  if (pw && b.plot && !pw.afterAnnexes) { const pp = plots.plot(b.plot); if (pp && pp.wall.type === 'none') setWall(pp, pw.type); }
  // 대문 겸 사랑채: 부지 문을 이 건물의 대문간으로
  if (p.fp.layout.gate && p.fit?.plot) { const g = gateFront(p.fp); walls.adoptGate(p.fit.plot, b.uid, g.x, g.z, g.w); }
  if (b.plot) game.bus.emit('plots:changed', { id: b.plot });
  select(b.uid);
  // 안채를 놓으면 사랑채 고스트를 대문 가까운 추천 자리에 (옮기거나 Esc로 나중에)
  // (배치 도구가 닫힌 뒤 — Shift로 계속 짓는 중이면 띄우지 않는다)
  const gp = p.fit?.plot;
  if (p.defId === GENTRY.mainHouse && gp) queueMicrotask(() => { if (!placer.active) suggestSarang(gp, p.fp); });
  return b;
}

/** 사랑채 추천 자리: 부지 문(없으면 정면 가운데)에서 가까운, 안채 앞·옆의 빈 자리 (안채와 같은 방향 또는 옆으로 돌린 방향) */
function suggestSarang(plot: PlotState, anchae: Footprint) {
  const id = GENTRY.extraHouses[0];
  if (state.buildings.some((b) => b.plot === plot.id && b.defId === id)) return;
  const def = Registry.building(id);
  placer.start(id);
  const variantId = placer.variant;
  const g = plot.wall.type !== 'none' ? walls.at(plot, plot.wall.gate) : (() => {
    const a = plot.poly[0], c = plot.poly[1];
    return { x: (a[0] + c[0]) / 2, z: (a[1] + c[1]) / 2 };
  })();
  let best: { x: number; z: number; rot: number; d: number } | null = null;
  for (let dx = -15; dx <= 15; dx += 1.5) for (let dz = -15; dz <= 15; dz += 1.5) {
    const x = g.x + dx, z = g.z + dz;
    if (Math.hypot(dx, dz) > 16) continue;
    for (const dr of [0, Math.PI / 2, -Math.PI / 2]) {
      const rot = anchae.rot + dr;
      const fp = occupancy.footprint(def, variantId, 1, x, z, rot);
      const d = Math.hypot(dx, dz) + (dr ? 1.5 : 0);
      if (best && d >= best.d) continue;
      if (!occupancy.evaluate(fp).ok || !plots.fit(fp).ok) continue;
      best = { x, z, rot, d };
    }
  }
  if (best) placer.suggest(best.x, best.z, best.rot, '사랑채 추천 자리 · 옮기거나 R로 돌려도 되고 Esc로 나중에 지어도 된다');
}
dev.onSpawn = (id) => { select(null); placer.start(id); };

const removeAll = () => {
  [...state.buildings].forEach((b) => construction.remove(b.uid));
  occupancy.clearAll();
  speedTest.stop();
  joinTest.stop();
  bridgeScene?.stop();
  roadNet.clear();
  bridges.clear(); bridgeWear.reset(); drift.clear(); selectBridge(null);
  bridgeCrew.reset(); ferries.reset(); bridgeWar.reset();
  plots.clear();
  pits.clear();
  state.households = [];
  // 자작지·나라 땅 성장
  state.parcels = []; state.fieldGrow = {};
  pathfinder.invalidate();
  state.units = [];
  haul.enabled = true; carts.enabled = true;
  stock.resv.clear();
  stock.rebase();
  state.startGiven = false;
  // 생태: 구역을 처음 상태(가득)로
  state.habitats = generateHabitats(terrain, nature, ecoCap);
  eco.reset();
  animals.reset();
  // 광맥: 처음 상태로
  state.veins = makeVeins();
  cueDirty = true;
  // 흙채취로 판 땅을 메운다
  siegeTowns.length = 0; clipLog.length = 0; siege.reset(); state.siege = emptySiege(); siegeView.reset(); forts.reset(); state.forts = emptyForts(); fortView.reset(); fortCrew.reset(); selectFort(null);
  state.earth = emptyEarth(); earth.reset(); earthCrew.reset(); earthTool.cancel();
  const dug = terrain.clearDug();
  mines.reset();
  if (dug) game.bus.emit('terrain:changed', { x0: dug[0] - 2, z0: dug[1] - 2, x1: dug[2] + 2, z1: dug[3] + 2 });
  select(null);
};
dev.onReset = removeAll;

/** 백성 갤러리: 성인 남·여, 어린이 남·여, 병사(비교용)를 나란히 세우고 같은 동작을 시킨다 */
dev.onPeople = () => {
  if (!people.showcase.length) { placer.cancel(); removeAll(); }
  const p = cam.target;
  const looks = galleryLooks();
  const gap = 1.3;
  people.showcase = people.showcase.length ? [] : looks.map((look, i) => ({
    look, seed: 11 + i * 3, x: p.x + (i - (looks.length - 1) / 2) * gap, z: p.z, heading: 0,
  }));
  if (people.showcase.length) cam.setView({ distance: 7, pitch: 0.22, yaw: 0 }, false);
  // 노동 자격 아이콘 (수정자 반영): 사람 머리 위에
  for (let i = 0; i < looks.length; i++) labels.remove(`elig${i}`);
  people.showcase.forEach((s, i) => {
    const fake = { sex: s.look.sex, age: s.look.ageGroup === 'child' ? 9 : 28 } as UnitStateData;
    const kinds = labor.kindsOf(fake);
    const html = `<b>${kinds.map((k) => LABOR.kinds[k].icon).join(' ') || '—'}</b>`;
    const pos = new THREE.Vector3(s.x, terrain.heightAt(s.x, s.z) + (s.look.ageGroup === 'child' ? 1.25 : 1.85), s.z);
    labels.set(`elig${i}`, html, 'ghost', () => pos);
  });
};
dev.onMotion = (m) => { people.motion = m as Motion; };
// 서당·발전표·군사 디버그
let dutyGallery: number[] = [];
const weaponGallery = new WeaponGallery(state);
let galleryStep = '';
dev.onExtra = (id, on) => {
  const at = cam.target.clone();
  const say = (t: string) => labels.flash(`<b>${t}</b>`, 'info', new THREE.Vector3(at.x, terrain.heightAt(at.x, at.z) + 3, at.z), 1.8);
  switch (id) {
    case 'know100': research.gain(100); say('학식 +100'); break;
    case 'know1000': research.gain(1000); say('학식 +1000'); break;
    case 'finishCur': { const c = state.research.cur; const ids = [c.tech, c.civic].filter((x): x is string => !!x); ids.forEach((x) => research.complete(x)); if (!ids.length) say('연구 중인 항목이 없음'); break; }
    case 'finishAll': research.completeAll(); say('준비된 항목을 모두 마침'); break;
    case 'resetRes': research.reset(); say('발전표 초기화'); break;
    case 'gentry': {
      const p = homes.vacant(false, 'gentry')[0];
      if (!p) { say('빈 양반가 부지(안채가 선 부지)가 없음'); break; }
      const h = homes.settle(p, true);
      say(`${homes.name_(h)} 이주`);
      break;
    }
    case 'podol5': case 'podol20': {
      const n = military.spawnSoldiers(id === 'podol5' ? 5 : 20);
      say(n ? `포졸 ${n}명` : '연무장이 없거나 성인 남자가 없음');
      break;
    }
    case 'trainDone': military.finishTraining(); military.instant = on; say('훈련생 모두 훈련 마침'); break;
    case 'squadPaths': squadUi.showPaths = on; break;
    case 'weaponGallery': {
      weaponGallery.stop();
      weaponCheck.on = on;
      if (!on) break;
      Object.assign(weaponCheck, { frames: 0, worst: 0, warns: 0, flapWarns: 0, flapWorst: 0, last: '', armWarns: 0, shaftWarns: 0, jointWarns: 0, armWorst: 0, shaftWorst: 0, turn: 0, polearmFrames: 0 });
      weaponGallery.start(at.x, at.z);
      for (const l of weaponGallery.labels()) labels.flash(`<b>${l.text}</b>`, 'ghost', new THREE.Vector3(l.x, terrain.heightAt(l.x, l.z) + 2.4, l.z), 8);
      cam.setView({ distance: 12, pitch: 0.18, yaw: 0 }, false);
      say('무기 자세 확인: 방향 슬라이더·자동 회전으로 돌려 보기 · 검사 결과는 window.weaponCheck');
      break;
    }
    case 'podolGallery': {
      state.units = state.units.filter((u) => !dutyGallery.includes(u.id));
      dutyGallery = [];
      if (!on) break;
      const poses: [('school' | 'military'), string, boolean][] = [
        ['military', 'attention', true], ['military', 'march', true], ['military', 'thrust', true], ['military', 'dummy', true],
        ['military', 'receive', false], ['military', 'drum', false], ['military', 'command', false],
        ['school', 'read', false], ['school', 'write', false], ['school', 'look', false], ['school', 'recite', false],
      ];
      poses.forEach(([duty, action, podol], i) => {
        const x = at.x + (i - (poses.length - 1) / 2) * 1.6, z = at.z;
        const uid = state.nextUnitId++;
        state.units.push({ id: uid, role: 'villager', home: -1, x, z, cx: x, cz: z, state: 'work', timer: 1e9, sex: 'm', age: duty === 'school' && action !== 'recite' ? 10 : 28,
          duty, action, align: true, fx: 0, fz: 1, debug: true, unitType: podol ? 'podol' : undefined });
        dutyGallery.push(uid);
        labels.flash(`<b>${action}</b>`, 'ghost', new THREE.Vector3(x, terrain.heightAt(x, z) + 2.2, z), 6);
      });
      cam.setView({ distance: 11, pitch: 0.22, yaw: Math.PI }, false);
      break;
    }
  }
};
dev.onCarryView = ({ res, amt, yaw, spin }) => {
  weaponGallery.yaw = yaw; weaponGallery.spin = spin;
  people.showRes = res as ResourceId;
  people.showAmt = Math.round(amt * showMaxAmt(people.showRes));
  people.showYaw = yaw;
  people.showSpin = spin;
};
dev.onAge = (years) => { for (const u of state.units) u.age = (u.age ?? 30) + years; };
/** 성능 확인: 카메라 둘레에 주민 n명 (아이·어른 섞어서, 돌아다닌다) */
dev.onCrowd = (n) => {
  const p = cam.target;
  const rand = mulberry32(state.nextUnitId * 13 + 1);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 30;
    const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    const child = rand() < 0.3;
    const person = newPerson(child ? 'child' : 'migrant', rand);
    state.units.push({ id: state.nextUnitId++, role: child ? 'child' : 'villager', home: -1, x, z, state: 'idle', timer: rand() * 3, cx: x, cz: z, ...person });
  }
};
game.bus.on('building:removed', ({ uid }) => { for (const p of state.plots) if (p.wall.gateBy === uid) walls.releaseGate(p); });
game.bus.on('building:removed', ({ uid }) => { occupancy.release(uid); labels.remove(`noroad${uid}`); pits.unlink(uid); });

/** 속도 비교: 맨땅·소로·중로·대로·소달구지를 나란히 출발 */
dev.onSpeedTest = () => {
  placer.cancel();
  roadTool.cancel();
  const c = speedTest.start(cam.target.x, cam.target.z);
  if (!c) { labels.flash('<b>평평한 자리를 못 찾음</b>', 'warn', cam.target.clone(), 2); return; }
  cam.lookAt(c[0], c[1]);
  cam.setView({ distance: 70, pitch: 0.75, yaw: 0 }, false);
};
/** 다리 테스트: 개울·작은 강·큰 강의 다리와 나루를 사람·소달구지·병사가 오간다 */
const bridgeScene = world ? new BridgeScene(state, bridges, ferries, roadNet, traffic, terrain, WORLD.home / 2, {
  ferry: (p) => { const id = buildFerry(p.boat, p.shape!.a, p.shape!.b); if (typeof id === 'string') return id; const b = state.building(id)!; construction.skipTo(b, 99); return b; },
  crew: (b, n) => { const j = labor.jobForBuilding(b); if (j) labor.setWant(j, n); labor.reconcile(); for (const u of ferries.crewOf(b)) [u.x, u.z] = ferries.shape(b)!.ends[0].at; },
  // 걸어서 돌아가면 훨씬 먼 자리만
  spots: (boat, n) => ferrySpots(ferries, terrain, WORLD.home / 2, boat, n).filter((p) => { const [a, b] = p.shape!.ends, r = pathfinder.find(...a.at, ...b.at, 'foot', true); return !r || pathfinder.timeOf(r, 'foot', true, 1.7) > BRIDGE_SCENE.apart; }),
}) : null;
if (bridgeScene) {
  game.addSystem(bridgeScene);
  bridgeScene.onLabel = (i, html, x, z) => { if (!html) { labels.remove(`brs${i}`); return; } const p = new THREE.Vector3(x, terrain.heightAt(x, z) + 4, z); labels.set(`brs${i}`, html, 'ghost', () => p); };
}
let bridgeAt = -1;
function openBridgeScene(): string[] { const lock = bridges.unlocked; bridges.unlocked = () => true; try { return bridgeScene?.start() ?? ['한반도 지도에서만 됩니다']; } finally { bridges.unlocked = lock; } }
dev.onBridgeScene = (next) => {
  if (!bridgeScene) return;
  if (!next || !bridgeScene.sites.length) { const miss = openBridgeScene(); bridgeAt = -1; toast(`다리 테스트 — ${bridgeScene.sites.length}곳${miss.length ? ` (자리 없음: ${miss.join(', ')})` : ''}`, 4); }
  const s = bridgeScene.sites[(bridgeAt = (bridgeAt + 1) % Math.max(1, bridgeScene.sites.length))];
  if (s) { cam.lookAt(s.mid[0], s.mid[1]); cam.setView({ distance: 46, pitch: 0.6 }); }
};
/** 길 연결 테스트: 교차 모양마다 사람·소달구지가 오간다 */
dev.onJoinTest = () => {
  placer.cancel();
  roadTool.cancel();
  const c = joinTest.start(cam.target.x, cam.target.z);
  if (!c) { labels.flash('<b>평평한 자리를 못 찾음</b>', 'warn', cam.target.clone(), 2); return; }
  cam.lookAt(c[0], c[1]);
  cam.setView({ distance: JOIN_TEST.viewDistance, pitch: 0.95, yaw: 0 }, false);
};
let joinLabels = 0;
joinTest.onLabel = (i, html, x, z) => {
  const p = new THREE.Vector3(x, terrain.heightAt(x, z) + 3, z);
  labels.set(`join${i}`, html, 'ghost', () => p);
  joinLabels = Math.max(joinLabels, i + 1);
};
joinTest.onClearLabels = () => { for (let i = 0; i < joinLabels; i++) labels.remove(`join${i}`); };
dev.onWireframe = (on) => { roadView.wireframe = on; };
speedTest.onLabel = (i, html, x, z) => {
  const p = new THREE.Vector3(x, terrain.heightAt(x, z) + 2.6, z);
  labels.set(`speed${i}`, html, 'ghost', () => p);
};
/** 경로 보기: 움직이는 일꾼의 남은 경로를 선으로 */
const pathLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe08a, depthTest: false, transparent: true, opacity: 0.8 }));
pathLines.renderOrder = 7;
pathLines.frustumCulled = false;
pathLines.visible = false;
rig.scene.add(pathLines);
dev.onShowPaths = (on) => { pathLines.visible = on; };
function drawPaths() {
  if (!pathLines.visible) return;
  const pos: number[] = [];
  for (const u of state.units) {
    const p = mover.pathOf(u.id);
    if (!p || !p.length) continue;
    let px = u.x, pz = u.z;
    for (const [x, z] of p) {
      pos.push(px, terrain.heightAt(px, pz) + 0.3, pz, x, terrain.heightAt(x, z) + 0.3, z);
      px = x; pz = z;
    }
  }
  pathLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}

/** 건설 테스트 장면: 초가집 공사 현장 여러 곳에 디버그 일꾼(가구 없음, 남녀 섞어서)을 세운다 */
function syncTestCrew(b: BuildingState, n: number) {
  b.crew = n;
  const mine = state.units.filter((u) => u.debug && u.role === 'build' && u.home === b.uid);
  for (let i = mine.length; i < n; i++) {
    const a = simRandom() * Math.PI * 2;
    const x = b.x + Math.cos(a) * 9, z = b.z + Math.sin(a) * 9;
    state.units.push({ id: state.nextUnitId++, role: 'build', home: b.uid, x, z, state: 'idle', timer: simRandom(), cx: x, cz: z,
      sex: i % 2 ? 'f' : 'm', age: 22 + ((i * 7) % 15), seed: (simRandom() * 1e9) | 0, debug: true });
  }
  if (mine.length > n) {
    const drop = new Set(mine.slice(n).map((u) => u.id));
    state.units = state.units.filter((u) => !drop.has(u.id));
  }
}
function buildTest(sites: number, n: number) {
  placer.cancel();
  removeAll();
  crew.autoSupply = true;
  const placed: BuildingState[] = [];
  for (let i = 0; i < sites; i++) {
    const b = autoPlace('choga_house', { variantId: 'ilja', seed: 100 + i });
    if (!b) break;
    syncTestCrew(b, n);
    placed.push(b);
  }
  if (!placed.length) return;
  cam.lookAt(placed[0].x, placed[0].z);
  cam.setView({ distance: sites > 1 ? 90 : 22, pitch: 0.6, yaw: 0.4 }, false);
  if (sites === 1) select(placed[0].uid);
}
dev.onBuildTest = (n) => buildTest(1, n);
/** 충돌 테스트: 초가 3채(일자·ㄱ자·통) + 관아, 공사 중, 현장마다 일꾼 10명 */
function colTest(done: boolean) {
  placer.cancel(); select(null);
  removeAll();
  crew.autoSupply = true;
  const list: [string, string | undefined][] = [['choga_house', 'ilja'], ['choga_house', 'giyeok'], ['choga_house', 'tong'], ['gwana', undefined]];
  const placed: BuildingState[] = [];
  list.forEach(([id, v], i) => {
    const b = autoPlace(id, { variantId: v, seed: 300 + i });
    if (!b) return;
    placed.push(b);
    if (done) {
      construction.skipTo(b, 99);
      if (id === 'choga_house') {
        const p = plotAround(b, 'commoner');
        game.bus.emit('plots:changed', { id: p.id });
        setWall(p, 'fence');
        homes.settle(p);
      }
    } else syncTestCrew(b, 10);
  });
  if (done) walls.completeAll();
  if (!placed.length) return;
  const cx = placed.reduce((a, b) => a + b.x, 0) / placed.length, cz = placed.reduce((a, b) => a + b.z, 0) / placed.length;
  cam.lookAt(cx, cz);
  cam.setView({ distance: 48, pitch: 0.7, yaw: 0.4 }, false);
  colliders.insideWarnings = 0;
  villagers.reset();
}

/**
 * 우물 시험 장면: 초가 몇 채(가구·물독) + 공용 우물(완공) + 짓는 우물(일꾼 4). 물독을 반쯤 비워 바로 길러 가게.
 * perf: 초가 50채 격자 + 공용 우물 5 (60fps 확인)
 */
function wellTest(perf: boolean) {
  placer.cancel(); select(null);
  removeAll();
  crew.autoSupply = true;
  const house = Registry.building('choga_house'), well = Registry.building('well');
  const at = (def: typeof house, x: number, z: number, seed: number, variantId?: string) => {
    const v = variantId ?? pickVariant(def, mulberry32(seed)()).id;
    for (let r = 0; r <= 8; r += 2) for (let k = 0; k < (r ? 8 : 1); k++) {
      const a = (k / 8) * Math.PI * 2, px = Math.round(x + Math.cos(a) * r), pz = Math.round(z + Math.sin(a) * r);
      if (terrain.isWater(px, pz)) continue;
      if (def.publicSpace && plots.plots.some((p) => pointInPoly(px, pz, p.poly))) continue;
      const fp = occupancy.footprint(def, v, seed, px, pz, 0);
      const ev = occupancy.evaluate(fp);
      if (ev.ok) return build(def.id, v, seed, fp, ev.baseY);
    }
    return null;
  };
  const houses: BuildingState[] = [];
  const settle = (b: BuildingState) => {
    construction.skipTo(b, 99);
    const p = plotAround(b, 'commoner');
    game.bus.emit('plots:changed', { id: p.id });
    homes.settle(p);
    houses.push(b);
  };
  const wells: BuildingState[] = [];
  if (perf) {
    const n = 50, cols = 8, sp = 19;
    for (let i = 0; i < n; i++) {
      const b = at(house, (i % cols - (cols - 1) / 2) * sp, (Math.floor(i / cols) - 3) * sp, 500 + i);
      if (b) settle(b);
    }
    for (const [x, z] of [[0, 0], [-57, -38], [57, -38], [-57, 38], [57, 38]] as P2[]) {
      const w = at(well, x + sp / 2, z + sp / 2, 900 + wells.length);
      if (w) { construction.skipTo(w, 99); wells.push(w); }
    }
  } else {
    const spots: [number, number, string][] = [[-14, -10, 'ilja'], [14, -10, 'giyeok'], [-14, 14, 'ilja'], [14, 14, 'tong']];
    spots.forEach(([x, z, v], i) => { const b = at(house, x, z, 400 + i, v); if (b) settle(b); });
    const w = at(well, 0, 2, 901);
    if (w) { construction.skipTo(w, 99); wells.push(w); }
    // 짓는 우물: 단계 보기 (일꾼 4)
    const w2 = at(well, 0, 30, 902);
    if (w2) syncTestCrew(w2, 4);
  }
  walls.completeAll();
  // 물독을 반쯤 비워 바로 길러 가게 (집마다 조금씩 다르게)
  state.households.forEach((h, i) => { h.water = WATER.tub.capacity * (0.15 + 0.3 * ((i * 37) % 10) / 10); h.dry = 0; });
  state.waterGrace = 0;
  state.foodGrace = 0;
  waterSys.reset();
  foodSys.reset(); advice.reset();
  if (!(state.clock > WATER.hours[0] && state.clock < WATER.hours[1] - 0.1)) dev.onTimeSkip('morning');
  const pts = [...houses, ...wells];
  if (pts.length) {
    const cx = pts.reduce((a, b) => a + b.x, 0) / pts.length, cz = pts.reduce((a, b) => a + b.z, 0) / pts.length;
    cam.lookAt(perf ? cx : wells[0]?.x ?? cx, perf ? cz : wells[0]?.z ?? cz);
    cam.setView({ distance: perf ? 140 : 30, pitch: 0.75, yaw: 0.4 }, false);
  }
  villagers.reset();
}

/** 벌목·채석 시험 장면: 숲 옆 벌목장(일꾼 5) + 채석장과 구덩이(일꾼 5) + 창고·운반 일꾼. n = 3이면 각 3곳 (성능) */
function forestTest(n: number) {
  placer.cancel(); pitTool.cancel(); select(null);
  removeAll();
  crew.autoSupply = true;
  const camp = Registry.building('lumber_camp'), quarry = Registry.building('quarry');
  const mature = (x: number, z: number, r: number) => nature.filter((t) => t.kind === 'tree' && standing(t) && t.scale >= FOREST.matureScale && Math.hypot(t.x - x, t.z - z) < r).length;
  /** 빈 자리 찾기 (가까운 곳부터) */
  const spot = (def: typeof camp, cx: number, cz: number, rMax: number, score?: (x: number, z: number) => number) => {
    type Hit = { fp: Footprint; ev: ReturnType<typeof occupancy.evaluate>; s: number; v: string };
    let best = null as Hit | null;
    const v = pickVariant(def, 0.3).id;
    for (let r = 0; r <= rMax; r += 6) {
      const k = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 6);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2;
        const x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
        if (terrain.isWater(x, z)) continue;
        const fp = occupancy.footprint(def, v, 7, x, z, 0);
        const ev = occupancy.evaluate(fp);
        if (!ev.ok) continue;
        const s = (score ? score(x, z) : 0) - r * 0.01;
        if (!best || s > best.s) best = { fp, ev, s, v };
      }
      if (best && !score) break;
    }
    return best;
  };
  const men = (b: BuildingState, role: 'gather' | 'haul', k: number) => {
    b.assigned = k; // 일자리 인원 (노동 배정이 디버그 일꾼을 덜어내지 않게)
    for (let i = 0; i < k; i++) {
      // 문 앞에 옆으로 (건물 기둥·충돌체 안에서 시작하지 않게)
      const [dx0, dz0] = doorPoint(b);
      const x = dx0 + (i - (k - 1) / 2) * 0.8, z = dz0 + 0.6 * (i % 2);
      state.units.push({ id: state.nextUnitId++, role, home: b.uid, x, z, state: 'idle', timer: simRandom(), cx: x, cz: z, sex: 'm', age: 24 + ((i * 5) % 14), seed: (simRandom() * 1e9) | 0, debug: true });
    }
  };
  // 숲이 가까운 빈 자리 (시작점 둘레 140m 안에서 나무가 많은 곳)
  const camps: BuildingState[] = [];
  for (let i = 0; i < n; i++) {
    const f = spot(camp, i * 50 - (n - 1) * 25, 0, 140, (x, z) => mature(x, z, 22) - camps.reduce((a, c) => a + (Math.hypot(c.x - x, c.z - z) < 45 ? 999 : 0), 0));
    if (!f) break;
    const b = build(camp.id, f.v, 7, f.fp, f.ev.baseY);
    construction.skipTo(b, 99);
    men(b, 'gather', 5);
    camps.push(b);
  }
  const c0 = camps[0] ?? { x: 0, z: 0 };
  // 창고 + 운반 일꾼, 목재 조금 (계단 발판)
  const sf = spot(Registry.building('storehouse'), c0.x + 14, c0.z + 10, 60);
  let store: BuildingState | null = null;
  if (sf) {
    store = build('storehouse', sf.v, 7, sf.fp, sf.ev.baseY);
    construction.skipTo(store, 99);
    men(store, 'haul', 3 * n);
    stock.deposit(store, 'wood', 12 * n);
    stock.rebase();
  }
  // 채석장 + 구덩이
  for (let i = 0; i < n; i++) {
    const qf = spot(quarry, c0.x - 20 + i * 30, c0.z + 26, 90);
    if (!qf) break;
    const polys = [...qf.fp.core, qf.fp.clear];
    let pit: PitDraft | null = null;
    for (let r = 9; r < 30 && !pit; r += 2) for (let k = 0; k < 12 && !pit; k++) {
      const a = (k / 12) * Math.PI * 2;
      const d: PitDraft = { x: qf.fp.x + Math.cos(a) * r, z: qf.fp.z + Math.sin(a) * r, rot: 0, w: PIT.size.def[0], d: PIT.size.def[1], stair: 0, rimY: 0 };
      const [lx, lz] = [qf.fp.x - d.x, qf.fp.z - d.z];
      d.stair = Math.abs(lz) / d.d >= Math.abs(lx) / d.w ? (lz > 0 ? 0 : 1) : (lx > 0 ? 2 : 3);
      if (!pitTool.check(qf.fp.x, qf.fp.z, polys, d)) pit = d;
    }
    if (!pit) continue;
    const b = build(quarry.id, qf.v, 7, qf.fp, qf.ev.baseY);
    construction.skipTo(b, 99);
    const corners = pitCorners({ w: pit.w + 1, d: pit.d + 1 }).map(([x, z]) => pitW(pit!, x, z));
    for (const t of nature) if (present(t) && pointInPoly(t.x, t.z, corners)) clearNode(t);
    const p = pits.create(b.uid, pit.x, pit.z, pit.rot, pit.w, pit.d, pit.stair, pit.rimY);
    b.pit = p.uid;
    // 성능 장면은 구덩이를 다 지은 채로
    if (n > 1) { p.stage = PIT_DONE; p.work = 0; game.bus.emit('pit:changed', { uid: p.uid }); }
    men(b, 'gather', 5);
  }
  cam.lookAt(c0.x, c0.z + 12);
  cam.setView({ distance: n > 1 ? 110 : 55, pitch: 0.75, yaw: 0.3 }, false);
  colliders.insideWarnings = 0;
  if (camps[0] && n === 1) select(camps[0].uid);
}
dev.onForestTest = (n) => forestTest(n);

/**
 * 흙채취장 시험 장면: 창고(운반 일꾼) + 흙채취장(남 3·여 2), 자재 자동 공급 끔 — 실제 자원 흐름.
 * econ = 자원 흐름 장면: 여기에 벌목장(일꾼 3)과 짓는 중인 초가 2채를 더한다 (운반 일꾼이 현장에 자재를 나른다).
 */
function clayTest(econ: boolean) {
  placer.cancel(); pitTool.cancel(); select(null);
  removeAll();
  crew.autoSupply = false;
  stock.ledger.checking = true;
  const spot = (id: string, cx: number, cz: number, rMax = 80) => {
    const def = Registry.building(id), v = pickVariant(def, 0.3).id;
    for (let r = 0; r <= rMax; r += 4) {
      const k = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 4);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2;
        const x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
        if (terrain.isWater(x, z)) continue;
        const fp = occupancy.footprint(def, v, 7, x, z, 0);
        const ev = occupancy.evaluate(fp);
        if (ev.ok) return build(id, v, 7, fp, ev.baseY);
      }
    }
    return null;
  };
  const crewOf = (b: BuildingState, role: 'gather' | 'haul', sexes: ('m' | 'f')[]) => {
    b.assigned = sexes.length;
    sexes.forEach((sex, i) => {
      const [dx0, dz0] = doorPoint(b);
      const x = dx0 + (i - (sexes.length - 1) / 2) * 0.8, z = dz0 + 0.6 * (i % 2);
      state.units.push({ id: state.nextUnitId++, role, home: b.uid, x, z, state: 'idle', timer: simRandom(), cx: x, cz: z, sex, age: 22 + ((i * 7) % 16), seed: (simRandom() * 1e9) | 0, debug: true });
    });
  };
  const store = spot('storehouse', 0, 0);
  if (store) { construction.skipTo(store, 99); crewOf(store, 'haul', econ ? ['m', 'f', 'm', 'f'] : ['m', 'f']); }
  const pit = spot('clay_pit', 22, 6);
  if (pit) {
    construction.skipTo(pit, 99);
    crewOf(pit, 'gather', ['m', 'm', 'm', 'f', 'f']);
    // 구역: 헛간 앞쪽 트인 땅
    faction.setWorkArea(pit.uid, [pit.x + 10, pit.z + 8], 13);
  }
  if (econ) {
    const camp = spot('lumber_camp', -26, 10);
    if (camp) { construction.skipTo(camp, 99); crewOf(camp, 'gather', ['m', 'm', 'm']); }
    // 짓는 초가 2채: 현장 일꾼 4명씩 (자재는 창고 운반 일꾼이 우선순위대로 나른다)
    for (const [x, z] of [[4, 26], [-12, 28]]) { const h = spot('choga_house', x, z); if (h) syncTestCrew(h, 4); }
  }
  stock.rebase();
  cam.lookAt(pit ? pit.x + 4 : 0, pit ? pit.z + 6 : 0);
  cam.setView({ distance: econ ? 80 : 45, pitch: 0.8, yaw: 0.35 }, false);
  colliders.insideWarnings = 0;
  if (pit) select(pit.uid);
}
/**
 * 사냥 장면: 강 가까운 짐승 서식 구역 가장자리에 사냥막(사냥꾼 5명) + 창고(운반 2명), 동물 오버레이를 켠다.
 * 사냥꾼이 구역으로 가서 짐승을 찾으면 그 앞에 한 마리만 나타난다.
 */
function huntTest(n = 5) {
  placer.cancel(); pitTool.cancel(); select(null);
  removeAll();
  crew.autoSupply = false;
  const land = eco.zones.filter((z) => z.kind === 'land');
  const water = eco.zones.filter((z) => z.kind === 'water');
  const d2 = (a: { cx: number; cz: number }, x: number, z: number) => (a.cx - x) ** 2 + (a.cz - z) ** 2;
  const near = (z: { cx: number; cz: number }) => Math.min(...water.map((w) => d2(w, z.cx, z.cz)));
  const zone = [...land].sort((p, q) => near(p) - near(q))[0];
  if (!zone) return;
  // 구역 바깥, 강 쪽 트인 땅
  const riv = [...water].sort((p, q) => d2(p, zone.cx, zone.cz) - d2(q, zone.cx, zone.cz))[0];
  const ax = riv ? riv.cx : 0, az = riv ? riv.cz : 0;
  const place = (id: string, fx: number, fz: number) => {
    const def = Registry.building(id), v = pickVariant(def, 0.3).id;
    for (let r = 0; r <= 90; r += 3) {
      const k = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 3);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2;
        const x = Math.round(fx + Math.cos(a) * r), z = Math.round(fz + Math.sin(a) * r);
        if (terrain.isWater(x, z) || pointInPoly(x, z, zone.poly)) continue;
        const fp = occupancy.footprint(def, v, 7, x, z, 0);
        const ev = occupancy.evaluate(fp);
        if (ev.ok) return build(id, v, 7, fp, ev.baseY);
      }
    }
    return null;
  };
  // 구역 가장자리에서 강 쪽으로 12m
  const edge = [...zone.poly].sort((p, q) => Math.hypot(p[0] - ax, p[1] - az) - Math.hypot(q[0] - ax, q[1] - az))[0];
  const dl = Math.hypot(ax - edge[0], az - edge[1]) || 1;
  const lx = edge[0] + ((ax - edge[0]) / dl) * 12, lz = edge[1] + ((az - edge[1]) / dl) * 12;
  const lodge = place('hunting_lodge', lx, lz);
  const store = place('storehouse', lx + ((ax - edge[0]) / dl) * 14, lz + ((az - edge[1]) / dl) * 14);
  const crewOf = (b: BuildingState, role: 'gather' | 'haul', sexes: ('m' | 'f')[]) => {
    b.assigned = sexes.length;
    sexes.forEach((sex, i) => {
      const [dx0, dz0] = doorPoint(b);
      const x = dx0 + (i - (sexes.length - 1) / 2) * 0.8, z = dz0 + 0.6 * (i % 2);
      state.units.push({ id: state.nextUnitId++, role, home: b.uid, x, z, state: 'idle', timer: simRandom(), cx: x, cz: z, sex, age: 22 + ((i * 7) % 16), seed: (simRandom() * 1e9) | 0, debug: true });
    });
  };
  if (store) { construction.skipTo(store, 99); crewOf(store, 'haul', ['m', 'f']); }
  if (lodge) {
    construction.skipTo(lodge, 99);
    crewOf(lodge, 'gather', Array(n).fill('m'));
    faction.setWorkArea(lodge.uid, [zone.cx, zone.cz], 30);
  }
  stock.rebase();
  setEcoOverlay('land', true);
  cam.lookAt((lx * 2 + zone.cx) / 3, (lz * 2 + zone.cz) / 3);
  cam.setView({ distance: 70, pitch: 0.85, yaw: 0.3 }, false);
  colliders.insideWarnings = 0;
  if (lodge) select(lodge.uid);
}
/** 낚시 장면: 강가 낚시터(남2·여2) + 창고(운반 2) — 가장 가운데에 가까운 강 구간 */
function fishTest(n = 4) {
  placer.cancel(); pitTool.cancel(); select(null);
  removeAll();
  crew.autoSupply = false;
  const def = Registry.building('fishing_hut'), v = pickVariant(def, 0.3).id;
  let hut: BuildingState | null = null;
  // 물가 후보: 고을 둘레의 강 줄기에서 양쪽 기슭
  const banks: [number, number][] = [];
  for (const c of terrain.channels() ?? []) c.pts.forEach(([x, z, w], i) => {
    const q = c.pts[Math.min(i + 1, c.pts.length - 1)], p = c.pts[Math.max(0, i - 1)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    for (const sd of [1, -1]) for (const off of [9, 11, 13, 15]) banks.push([Math.round(x - ((q[1] - p[1]) / L) * sd * (w / 2 + off)), Math.round(z + ((q[0] - p[0]) / L) * sd * (w / 2 + off))]);
  });
  banks.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  for (const [x, z] of banks) {
    let fp = occupancy.footprint(def, v, 7, x, z, 0);
    const rot = placer.riverRot!(x, z, fp);
    if (rot === null) continue;
    fp = occupancy.footprint(def, v, 7, x, z, rot);
    const ev = occupancy.evaluate(fp);
    if (!ev.ok || !dockFor(fp, terrain).dock) continue;
    hut = build('fishing_hut', v, 7, fp, ev.baseY);
    break;
  }
  if (!hut) { console.warn('[낚시 장면] 자리를 못 찾음'); return; }
  const sdef = Registry.building('storehouse'), sv = pickVariant(sdef, 0.3).id;
  let store: BuildingState | null = null;
  for (let r = 12; r < 90 && !store; r += 3) {
    const k = Math.ceil((2 * Math.PI * r) / 4);
    for (let i = 0; i < k && !store; i++) {
      const a = (i / k) * Math.PI * 2;
      const x = Math.round(hut.x + Math.cos(a) * r), z = Math.round(hut.z + Math.sin(a) * r);
      // 강 건너편·강가 쪽은 빼고 뭍 쪽으로
      if (Array.from({ length: 10 }, (_, q) => (q + 1) / 10).some((f) => terrain.isWater(hut!.x + (x - hut!.x) * f, hut!.z + (z - hut!.z) * f))) continue;
      const fp = occupancy.footprint(sdef, sv, 7, x, z, 0);
      const ev = occupancy.evaluate(fp);
      if (ev.ok) store = build('storehouse', sv, 7, fp, ev.baseY);
    }
  }
  const crewOf = (b: BuildingState, role: 'gather' | 'haul', sexes: ('m' | 'f')[]) => {
    b.assigned = sexes.length;
    sexes.forEach((sex, i) => {
      const [dx0, dz0] = doorPoint(b);
      const x = dx0 + (i - (sexes.length - 1) / 2) * 0.8, z = dz0 + 0.6 * (i % 2);
      state.units.push({ id: state.nextUnitId++, role, home: b.uid, x, z, state: 'idle', timer: simRandom(), cx: x, cz: z, sex, age: 22 + ((i * 7) % 16), seed: (simRandom() * 1e9) | 0, debug: true });
    });
  };
  if (store) { construction.skipTo(store, 99); crewOf(store, 'haul', ['m', 'f']); }
  construction.skipTo(hut, 99);
  crewOf(hut, 'gather', (['m', 'f', 'm', 'f'] as ('m' | 'f')[]).slice(0, n));
  stock.rebase();
  const d = dockOf(hut);
  cam.lookAt(d ? (hut.x + d.ex) / 2 : hut.x, d ? (hut.z + d.ez) / 2 : hut.z);
  cam.setView({ distance: 40, pitch: 0.8, yaw: 0.6 }, false);
  colliders.insideWarnings = 0;
  select(hut.uid);
}
dev.onEcoScene = () => huntTest();
dev.onFishScene = () => fishTest();
// ── 광맥·광산 디버그 ──
/**
 * 광맥 생성 검사: 시드 runs개로 지형(480m — 빠르게)을 만들어 광맥을 뽑아 본다.
 * 광맥 0개인 맵 수(0이어야 함)·종류별로 생긴 맵 비율·광맥 수·첫 광맥이 시작 지점에서 nearMax 안인 비율
 */
function veinCheck(runs = VEIN.checkRuns) {
  const t0 = performance.now();
  let zero = 0, near = 0, total = 0;
  const maps: Record<string, number> = { copper: 0, iron: 0, gold: 0 }, count: Record<string, number> = { copper: 0, iron: 0, gold: 0 };
  for (let i = 0; i < runs; i++) {
    const seed = (1000 + i * 7919) >>> 0;
    const tr = new Terrain({ seed, size: 480, cell: MAP.cell });
    const st: [number, number] = [0, 0];
    const vs = generateVeins(tr, st, LAND ? REGION.oreBonus : {});
    if (!vs.length) zero++;
    total += vs.length;
    for (const o of ORE_ORDER) if (vs.some((v) => v.ore === o)) maps[o]++;
    for (const v of vs) count[v.ore]++;
    if (vs.some((v) => Math.hypot(v.cx - st[0], v.cz - st[1]) <= VEIN.nearMax)) near++;
  }
  const ms = performance.now() - t0;
  const pct = (n: number) => `${Math.round((n / runs) * 100)}%`;
  const out = { runs, zero, perMap: (total / runs).toFixed(2), copper: pct(maps.copper), iron: pct(maps.iron), gold: pct(maps.gold), veins: count, nearStart: pct(near), ms: Math.round(ms) };
  console.info('[광맥 검사]', out);
  return `<span>${runs}개 시드 · <b class="${zero ? 'bad' : ''}">광맥 0개인 맵 ${zero}</b> · 맵당 ${out.perMap}개 · 구리 ${out.copper} · 철 ${out.iron} · 금 ${out.gold} · 시작 ${VEIN.nearMax}m 안 ${out.nearStart} (${out.ms}ms)</span>`;
}
dev.onVeinCheck = () => veinCheck();
dev.veinList = () => state.veins.map((v) => ({ id: v.id, name: `${ORES[v.ore].name} #${v.id}`, left: v.left, max: v.max }));
dev.onVeinSet = (id, left) => { const v = state.vein(id); if (v) v.left = Math.max(0, Math.min(v.max, left)); };
/** 이 광맥 안에서 광산을 놓을 수 있는 자리 (가운데에 가까운 순) */
function mineSpotIn(v: VeinState, ignoreLimit = true) {
  const def = Registry.building('mine');
  const pts: [number, number][] = [];
  const bb = bboxOf(v.poly);
  for (let x = bb.x0; x <= bb.x1; x += 2.5) for (let z = bb.z0; z <= bb.z1; z += 2.5) if (pointInPoly(x, z, v.poly)) pts.push([x, z]);
  pts.sort((a, b) => Math.hypot(a[0] - v.cx, a[1] - v.cz) - Math.hypot(b[0] - v.cx, b[1] - v.cz));
  for (const [x, z] of pts) {
    let fp = occupancy.footprint(def, v.ore, 7, x, z, 0);
    const r = placer.mineRot!(x, z, fp);
    if (r === null) continue;
    // 자동 회전 둘레로 조금씩 돌려 본다
    for (const dr of [0, 0.25, -0.25, 0.5, -0.5]) {
      fp = occupancy.footprint(def, v.ore, 7, x, z, r + dr);
      const ev = occupancy.evaluate(fp);
      if (!ev.ok) continue;
      const [px, pz] = portalOf(fp);
      if (veinAt(px, pz)?.id !== v.id) continue;
      if (!ignoreLimit && veinView.minesOn(v) >= VEIN.minesPerVein) return null;
      return { fp, ev };
    }
  }
  return null;
}
/** 광산 장면: 구리·철·금 광맥마다 광산 하나 (완공) + 광부 5명, 가까운 곳에 창고 (운반 2) */
function mineScene() {
  placer.cancel(); pitTool.cancel(); select(null);
  removeAll();
  const made: BuildingState[] = [];
  for (const o of ORE_ORDER) {
    // 이 종류 광맥: 시작 지점에서 가까운 것, 없으면 시험용으로 하나 더 만든다
    let vs = state.veins.filter((v) => v.ore === o).sort((a, b) => Math.hypot(a.cx - START[0], a.cz - START[1]) - Math.hypot(b.cx - START[0], b.cz - START[1]));
    let spot = vs.map((v) => ({ v, s: mineSpotIn(v) })).find((q) => q.s);
    if (!spot) {
      const only = { copper: -1, iron: -1, gold: -1, [o]: 1 };
      for (let salt = 1; salt < 8 && !spot; salt++) {
        const extra = generateVeins(terrain, START, only, salt).filter((v) => v.ore === o);
        for (const v of extra) {
          v.id = Math.max(0, ...state.veins.map((q) => q.id)) + 1;
          state.veins.push(v);
          const s = mineSpotIn(v);
          if (s) { spot = { v, s }; break; }
        }
      }
      vs = state.veins.filter((v) => v.ore === o);
    }
    if (!spot?.s) { console.warn(`[광산 장면] ${ORES[o].name} 광산 자리를 찾지 못함`); continue; }
    const b = build('mine', o, 7, spot.s.fp, spot.s.ev.baseY);
    b.mine = { vein: spot.v.id, wall: spot.s.ev.wall ?? MINE.ghostWall };
    construction.skipTo(b, 99);
    b.assigned = MINE.maxWorkers;
    for (let i = 0; i < MINE.maxWorkers; i++) {
      const [dx0, dz0] = doorPoint(b);
      const x = dx0 + (i - 2) * 0.8, z = dz0 + 0.6 * (i % 2);
      state.units.push({ id: state.nextUnitId++, role: 'gather', home: b.uid, x, z, state: 'idle', timer: simRandom() * 2, cx: x, cz: z, sex: 'm', age: 22 + ((i * 7) % 16), seed: (simRandom() * 1e9) | 0, debug: true });
    }
    made.push(b);
  }
  // 창고: 첫 광산 앞 산 아래 쪽 빈 자리
  if (made[0]) {
    const m = made[0], def = Registry.building('storehouse'), v = pickVariant(def, 0.3).id;
    const [fx, fz] = doorPoint(m, 12);
    let store: BuildingState | null = null;
    for (let r = 0; r <= 60 && !store; r += 3) {
      const k = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 4);
      for (let i = 0; i < k && !store; i++) {
        const a = (i / k) * Math.PI * 2;
        const fp = occupancy.footprint(def, v, 7, Math.round(fx + Math.cos(a) * r), Math.round(fz + Math.sin(a) * r), m.rot);
        const ev = occupancy.evaluate(fp);
        if (ev.ok) store = build('storehouse', v, 7, fp, ev.baseY);
      }
    }
    if (store) {
      construction.skipTo(store, 99);
      store.assigned = 2;
      for (const sex of ['m', 'f'] as const) {
        const [dx0, dz0] = doorPoint(store);
        state.units.push({ id: state.nextUnitId++, role: 'haul', home: store.uid, x: dx0, z: dz0, state: 'idle', timer: 0, cx: dx0, cz: dz0, sex, age: 30, seed: (simRandom() * 1e9) | 0, debug: true });
      }
    }
    cam.lookAt(m.x, m.z);
    cam.setView({ distance: 38, pitch: 0.6, yaw: m.rot + Math.PI }, false);
    select(m.uid);
  }
  cueDirty = true;
  stock.rebase();
  setVeinOverlay(true);
  console.info(`[광산 장면] 광산 ${made.length}곳: ${made.map((b) => `${Registry.building(b.defId).name}(${b.variantId}) #${b.uid} 벽 ${b.mine?.wall.toFixed(1)}m`).join(', ')}`);
  return made;
}
dev.onMineScene = () => { mineScene(); };
dev.onFlood = (v) => { if (flood) { flood.force = v === 'date' ? null : v === 'on'; flood.sync(true); } };
dev.onEcoSpeed = (x) => { eco.speed = x; };
dev.onEcoExtinct = (id) => eco.extinctZone(id);
dev.onEcoRespawn = () => eco.skipRespawn();
dev.onEcoHunt = (id) => eco.hunt(id, 0.25);
dev.onEcoPop = (id, sp, n) => eco.setPop(id, sp, n);
dev.ecoZones = () => eco.zones.map((z) => ({ id: z.id, name: `${z.name} (${z.kind === 'land' ? '짐승' : '물고기'})`, pop: Object.entries(z.pop).map(([sp, p]) => ({ sp, name: speciesOf(sp).name, n: p.n, cap: p.cap })) }));
dev.onClayTest = () => clayTest(false);
dev.onEconTest = () => clayTest(true);
dev.onLedger = (on) => { stock.ledger.checking = on; if (on) stock.rebase(); };
dev.onPitBench = (k) => {
  if (k < 0) return;
  for (const p of state.pits) {
    if (p.stage < PIT_DONE) continue;
    p.mined = Math.min(p.reserve - 1, (p.reserve * (k + 0.5)) / (PIT.deepen.steps + 1));
    game.bus.emit('pit:changed', { uid: p.uid });
  }
};
dev.onPitDone = () => { for (const p of state.pits) if (p.stage < PIT_DONE) { p.stage = PIT_DONE; p.work = 0; p.paid = false; game.bus.emit('pit:changed', { uid: p.uid }); } };
dev.onColTest = () => colTest(false);
dev.onResTest = () => colTest(true);
dev.onTimeSkip = (to) => {
  const day = Math.floor(state.time);
  const at = to === 'night' ? DAY.nightFrom + 0.01 : to === 'morning' ? DAY.nightTo + 0.005 : 0.5;
  state.time = day + at + (state.clock > at ? 1 : 0);
};
dev.onDaySpeed = (x) => { villagers.daySpeed = x; homes.daySpeed = x; };
dev.onWellTest = (perf) => wellTest(perf);
dev.onWaterUse = (x) => { waterSys.useSpeed = x; };
dev.onEmptyJars = () => { for (const h of state.households) waterSys.empty(h); };
// 우물 반경 겹쳐 보기 (우물마다 원 하나, 1초마다 다시)
const wellRings: AreaRing[] = [];
let wellRingOn = false, wellRingT = 0;
dev.onWellRadius = (on) => { wellRingOn = on; wellRingT = 0; if (!on) for (const r of wellRings) r.hide(); };
function wellRingFrame(dt: number) {
  if (!wellRingOn || (wellRingT -= dt) > 0) return;
  wellRingT = 1;
  const ws = state.buildings.filter((b) => waterSys.isWell(b));
  while (wellRings.length < ws.length) { const r = new AreaRing(terrain, 0x8fc8ee); rig.scene.add(r.group); wellRings.push(r); }
  wellRings.forEach((r, i) => { const b = ws[i]; if (b) r.show(b.x, b.z, waterSys.radius(b.defId), []); else r.hide(); });
}
dev.onColView = (on) => colView.set(on);
// ── 디버그: 기와 결 ──
/** 어긋난 면: 물매와 기와 줄 사이 각이 3도를 넘거나, 골짜기·추녀 너머로 넘어간 기와가 있는 면 */
const GRAIN_TOL_DEG = 3;
const grainBad = (g: RoofGrain) => g.angle > GRAIN_TOL_DEG || g.spill > 0;
let grainOn = false;
function grainView(on: boolean) {
  grainOn = on;
  for (const b of state.buildings) {
    const v = buildings.visual(b.uid);
    if (!v) continue;
    v.group.getObjectByName('grainDbg')?.removeFromParent();
    if (!on || !v.model.grain?.length) continue;
    const g = new THREE.Group();
    g.name = 'grainDbg';
    for (const f of v.model.grain) {
      const at = f.at.clone().add(new THREE.Vector3(0, 0.6, 0));
      g.add(new THREE.ArrowHelper(f.slope, at, 2.2, 0x2f6fd8, 0.45, 0.28));
      g.add(new THREE.ArrowHelper(f.tiles, at.clone().add(new THREE.Vector3(0, 0.12, 0)), 1.8, grainBad(f) ? 0xff00aa : 0xd83a2f, 0.4, 0.24));
    }
    g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.depthTest = false; m.transparent = true; } o.renderOrder = 999; });
    v.group.add(g);
  }
}
dev.onGrainView = (on) => grainView(on);
game.bus.on('building:placed', () => { if (grainOn) setTimeout(() => grainView(true), 0); });
/** 모든 기와 건물·변형·시드에서 어긋난 면 수를 센다 (콘솔 표 + 반환) */
function roofGrainCheck(seeds = [1, 7, 42]) {
  type Row = { 건물: string; 변형: string; 면: number; 어긋난면: number; 최대각: number; 넘침: number; 마루들뜸: number; 최대틈cm: number; 튀어나온뼈대: number; 지붕뚫림: number; 회첨위마루: number; 교점넘은용마루: number; 열린박공: number; 박공단면: number; 선자연없는귀: number; 덮인끝합각: number; 단면물매: string; 단면벗어남: number; 회첨골: number; 회첨각어긋남: number };
  const rows: Row[] = [];
  const where: string[] = [];
  for (const def of Registry.buildings()) for (const v of variantsOf(def)) {
    let faces = 0, bad = 0, maxA = 0, spill = 0, tile = false, rOver = 0, rMax = -1;
    const j = { frameOut: 0, frameThrough: 0, ridgeValley: 0, ridgePast: 0, gableOpen: 0, edgeOpen: 0, fanMissing: 0, coveredGable: 0, slopeBad: 0, valleyN: 0, valleyAngleBad: 0 };
    let slope = '';
    for (const seed of seeds) {
      const m = generateHanok(def, { seed, padDepth: 0.3, variantId: v.id });
      if (!m.grain?.length) continue;
      tile = true;
      for (const f of m.grain) { faces++; if (grainBad(f)) bad++; maxA = Math.max(maxA, f.angle); spill += f.spill; }
      if (m.ridgeCheck) { rOver += m.ridgeCheck.over; rMax = Math.max(rMax, m.ridgeCheck.max); }
      const c = m.roofCheck;
      if (c) {
        for (const k of Object.keys(j) as (keyof typeof j)[]) j[k] += c[k];
        slope = `${c.slopeEave.toFixed(2)}/${c.slopeRidge.toFixed(2)}`;
        if (seed === seeds[0]) for (const w of c.where.slice(0, 4)) where.push(`${def.name} ${v.name ?? v.id}: ${w}`);
      }
    }
    if (rOver) console.warn(`[마루 들뜸] ${def.name} ${v.name ?? v.id}: 마루 밑이 지붕에서 ${Math.round(RIDGE_GAP_TOL * 100)}cm 넘게 뜬 표본 ${rOver}곳 (가장 큰 틈 ${Math.round(rMax * 100)}cm)`);
    if (tile) rows.push({
      건물: def.name, 변형: v.name ?? v.id, 면: faces, 어긋난면: bad, 최대각: Math.round(maxA * 10) / 10, 넘침: spill, 마루들뜸: rOver, 최대틈cm: Math.round(rMax * 100),
      튀어나온뼈대: j.frameOut, 지붕뚫림: j.frameThrough, 회첨위마루: j.ridgeValley, 교점넘은용마루: j.ridgePast, 열린박공: j.gableOpen, 박공단면: j.edgeOpen,
      선자연없는귀: j.fanMissing, 덮인끝합각: j.coveredGable, 단면물매: slope, 단면벗어남: j.slopeBad, 회첨골: j.valleyN, 회첨각어긋남: j.valleyAngleBad,
    });
  }
  console.table(rows);
  if (where.length) console.warn('[지붕 연결부 검사] 예시\n' + where.slice(0, 30).join('\n'));
  const sum = (k: keyof Row) => rows.reduce((t, r) => t + (r[k] as number), 0);
  const joint = sum('튀어나온뼈대') + sum('지붕뚫림') + sum('회첨위마루') + sum('교점넘은용마루') + sum('열린박공') + sum('박공단면')
    + sum('선자연없는귀') + sum('덮인끝합각') + sum('단면벗어남') + sum('회첨각어긋남');
  return { rows, where, bad: sum('어긋난면'), ridgeOver: sum('마루들뜸'), joint };
}
/** 부재 맞물림 검사: 모든 건물·변형의 벽·창호·기둥 맞물림을 센다 (콘솔 표 + 반환, 모두 0이어야 한다) */
function wallJointCheck(seeds = [1, 4242], quiet = false) {
  const rows: Record<string, string | number>[] = [];
  const where: string[] = [];
  let total = 0;
  for (const def of Registry.buildings()) for (const v of variantsOf(def)) {
    const row: Record<string, string | number> = { 건물: def.name, 변형: v.name ?? v.id, id: `${def.id}/${v.id}`, 칸: 0, 틈: 0, 구멍어긋남: 0, 구멍밖: 0, 겹채움: 0, 통과: 0, 같은평면: 0, 튀어나옴: 0, 단면재질: 0 };
    for (const seed of seeds) {
      const r = jointCheck(generateHanok(def, { seed, padDepth: 0.3, variantId: v.id }));
      const add = (k: string, n: number) => { row[k] = (row[k] as number) + n; };
      row.칸 = r.bays;
      add('틈', r.gap); add('구멍어긋남', r.hole); add('구멍밖', r.out); add('겹채움', r.multi); add('통과', r.overlap); add('같은평면', r.plane); add('튀어나옴', r.proud); add('단면재질', r.single);
      total += jointSum(r);
      if (seed === seeds[0]) for (const w of r.where.slice(0, 8)) where.push(`${def.id}/${v.id} ${w}`);
    }
    rows.push(row);
  }
  if (!quiet) console.table(rows);
  if (total) console.warn(`[벽 맞물림 검사] 경고 ${total}건\n` + where.slice(0, 60).join('\n'));
  else if (!quiet) console.info(`[벽 맞물림 검사] ${rows.length}종 모두 통과`);
  return { rows, where, total };
}
dev.onJointCheck = () => {
  const r = wallJointCheck();
  labels.flash(`<b>벽 맞물림 검사</b><span>${r.rows.length}종 · 경고 ${r.total}</span>`, r.total ? 'warn' : 'info', cam.target.clone(), 3);
};
// 디버그 시점: 정해 둔 자리(data/debugViews) + 직접 저장한 자리 (이 브라우저에만)
const VIEW_KEY = 'sangryang.debugViews';
type SavedView = { name: string; eye: number[]; to: number[] };
const savedViews = (): SavedView[] => { try { return JSON.parse(localStorage.getItem(VIEW_KEY) ?? '[]') as SavedView[]; } catch { return []; } };
const listViews = (pick?: string) => dev.setViews([...DEBUG_VIEWS.map((v, i): [string, string] => [`p${i}`, v.name]), ...savedViews().map((v, i): [string, string] => [`s${i}`, `저장: ${v.name}`])], pick);
/** 정해 둔 시점으로 (그 건물이 없으면 false) */
function debugView(i: number): boolean {
  const v = DEBUG_VIEWS[i];
  const b = v && state.buildings.find((x) => x.defId === v.def && (x.variantId ?? 'base') === v.variant);
  if (!b) return false;
  const L = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  const f = L.facades.filter((x) => (v.facade === 'part' ? x.name.startsWith('part') : x.name === v.facade))[v.nth ?? 0];
  if (!f) return false;
  const len = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]), t = [(f.b[0] - f.a[0]) / len, (f.b[1] - f.a[1]) / len];
  const at = (out: number, along: number, y: number) => {
    const u = f.cuts[v.cut] + along;
    const [x, z] = localToWorld(f.a[0] + t[0] * u + f.n[0] * out, f.a[1] + t[1] * u + f.n[1] * out, b.x, b.z, b.rot);
    return new THREE.Vector3(x, b.baseY + y, z);
  };
  const to = at(0, v.look[0], v.look[1]);
  cam.lookAt(to.x, to.z);
  cam.setView({ distance: MAP.camera.minDistance }, true);
  cam.pin(at(...v.eye), to);
  return true;
}
dev.onViewSave = () => {
  const eye = cam.camera.position, to = eye.clone().add(cam.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(6));
  const list = savedViews();
  list.push({ name: `${list.length + 1}번 (${eye.x.toFixed(0)}, ${eye.z.toFixed(0)})`, eye: eye.toArray(), to: to.toArray() });
  localStorage.setItem(VIEW_KEY, JSON.stringify(list));
  listViews(`s${list.length - 1}`);
};
dev.onViewLoad = (id) => {
  const i = Number(id.slice(1));
  if (id[0] === 's') {
    const v = savedViews()[i];
    if (v) cam.pin(new THREE.Vector3().fromArray(v.eye), new THREE.Vector3().fromArray(v.to));
  } else if (!debugView(i)) labels.flash('<b>시점</b><span>그 건물이 없습니다 — 먼저 건물 갤러리를 펼치세요</span>', 'warn', cam.target.clone(), 3);
};
listViews();
dev.onGrainCheck = () => {
  const r = roofGrainCheck();
  labels.flash(`<b>기와 결·마루·연결부 검사</b><span>${r.rows.length}종 · 어긋난 면 ${r.bad} · 마루 들뜸 ${r.ridgeOver} · 연결부·박공 경고 ${r.joint}</span>`, r.bad || r.ridgeOver || r.joint ? 'warn' : 'info', cam.target.clone(), 3);
};
dev.onCrew = (b, n) => {
  if (construction.isComplete(b)) return;
  if (state.units.some((u) => u.debug && u.home === b.uid)) syncTestCrew(b, n);
  else b.crew = n;
};
/** 작업 지점 점: 선택한 공사 현장의 지점 (건물 둘레 땅) */
const spotDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.35, vertexColors: true, depthTest: false, transparent: true }));
spotDots.renderOrder = 8;
spotDots.frustumCulled = false;
spotDots.visible = false;
rig.scene.add(spotDots);
dev.onSpots = (on) => { spotDots.visible = on; };
dev.onJumpCheck = (on) => { people.jumpCheck = on; people.jumps = 0; if (on) console.info('[점프 검사] 켬 — 일꾼 몸 높이가 한 프레임에 5cm(60fps 기준) 넘게 바뀌면 경고'); };
function drawSpots() {
  if (!spotDots.visible) return;
  const b = buildings.selected != null ? state.building(buildings.selected) : undefined;
  const pos: number[] = [], col: number[] = [];
  for (const sp of b ? buildCrew.spotsOf(b.uid) : []) {
    pos.push(sp.x, terrain.heightAt(sp.x, sp.z) + 0.15, sp.z);
    col.push(0.4, 0.95, 0.4);
  }
  spotDots.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  spotDots.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
}

/** 길과 연결되지 않은 건물 위에 표시 */
let linkAcc = 0;
function updateLinkIcons(dt: number) {
  if ((linkAcc += dt) < 0.4) return;
  linkAcc = 0;
  for (const b of state.buildings) {
    const key = `noroad${b.uid}`;
    if (gallery.includes(b.uid) || Registry.building(b.defId).requiresRoad === false || link.info(b).connected) { labels.remove(key); continue; }
    const pos = new THREE.Vector3(b.x, b.baseY + 7.5, b.z);
    labels.set(key, link.info(b).cut ? '길이 물에 끊김' : '길과 연결되지 않음', 'noroad', () => pos);
  }
}


/** 건물 갤러리: 모든 건물과 모든 변형을 한 줄로 늘어놓고 같은 진행도로 맞춘다 */
let gallery: number[] = [];
dev.onGallery = () => {
  // 갤러리를 열 때마다 '문 앞 마루' 규칙을 모든 건물·변형에 대해 검사 (위반은 콘솔 경고)
  validateDoorMaru(Registry.buildings());
  setTimeout(() => wallJointCheck([4242], true), 0);   // 벽 맞물림도 (경고가 있을 때만 콘솔에)
  placer.cancel();
  removeAll();
  haul.enabled = false; carts.enabled = false;
  const items = Registry.buildings().flatMap((def) => variantsOf(def).map((v) => ({ def, v })));
  const seed = 4242;
  const sized = items.map(({ def, v }) => {
    const l = getLayout(def, v.id, seed);
    return { def, v, l, w: l.site.x1 - l.site.x0, d: l.site.z1 - l.site.z0 };
  });
  // 여러 줄로 나눈다 (한 줄 최대 폭) — 긴 한 줄이 강을 건너 물 위에 놓이던 문제. 부속 건물은 따로 한 줄부터
  const gap = 3, maxRow = 110;
  const rows: (typeof sized)[] = [];
  for (const group of [sized.filter((it) => !it.def.addon), sized.filter((it) => !!it.def.addon)]) {
    let cur: typeof sized = [], wsum = 0;
    for (const it of group) {
      if (cur.length && wsum + gap + it.w > maxRow) { rows.push(cur); cur = []; wsum = 0; }
      wsum += (cur.length ? gap : 0) + it.w;
      cur.push(it);
    }
    if (cur.length) rows.push(cur);
  }
  // 줄마다 물·급경사가 하나도 없는 자리를 찾는다 (줄 전체 폭 × 깊이를 검사, 앞 줄과 겹치지 않게)
  const used: { x0: number; x1: number; z0: number; z1: number }[] = [];
  const badAt = (x0: number, x1: number, z0: number, z1: number) => {
    let bad = 0;
    for (let x = x0; x <= x1; x += 3) for (let z = z0; z <= z1; z += 3) if (terrain.isWater(x, z) || terrain.slopeAt(x, z) > 0.5) bad++;
    return bad;
  };
  gallery = [];
  let first: [number, number] | null = null;
  const half = terrain.homeHalf - 20;
  for (const row of rows) {
    const total = row.reduce((a, it) => a + it.w, 0) + gap * (row.length - 1);
    const depth = Math.max(...row.map((it) => it.d)) + 6;
    let best: { x: number; z: number; bad: number } | null = null;
    for (let r = 0; r <= 400 && !(best && best.bad === 0); r += 8) for (let k = 0, n = Math.max(1, Math.round(r / 4)); k < n; k++) {
      const a = (k / n) * Math.PI * 2, cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      const box = { x0: cx - total / 2 - 4, x1: cx + total / 2 + 4, z0: cz - depth / 2 - 4, z1: cz + depth / 2 + 6 };
      if (box.x0 < -half || box.x1 > half || box.z0 < -half || box.z1 > half) continue;
      if (used.some((u) => box.x0 < u.x1 && box.x1 > u.x0 && box.z0 < u.z1 && box.z1 > u.z0)) continue;
      const bad = badAt(box.x0, box.x1, box.z0, box.z1);
      if (!best || bad < best.bad) best = { x: cx, z: cz, bad };
      if (bad === 0) break;
    }
    if (!best) continue;
    const box = { x0: best.x - total / 2 - 4, x1: best.x + total / 2 + 4, z0: best.z - depth / 2 - 6, z1: best.z + depth / 2 + 10 };
    used.push(box);
    // 비교하기 좋게 줄 앞뒤의 나무를 치운다
    clearNature([{ x0: box.x0, x1: box.x1, z0: box.z0 - 6, z1: box.z1 + 6 }]);
    let x = best.x - total / 2;
    for (const { def, v, l, w } of row) {
      const bx = x - l.site.x0;
      x += w + gap;
      const fp = occupancy.footprint(def, v.id, seed, bx, best.z, 0);
      const ev = occupancy.evaluate(fp);
      const b = build(def.id, v.id, seed, fp, ev.baseY);
      b.crew = 0;
      construction.setProgress(b, dev.galleryProgress);
      setBuffer(b, dev.bufferFraction);
      gallery.push(b.uid);
    }
    first ??= [best.x, best.z];
  }
  cam.lookAt(first?.[0] ?? 0, first?.[1] ?? 0);
  cam.setView({ distance: 110, pitch: 0.55, yaw: 0 }, false);
};
dev.onGalleryProgress = (p) => {
  for (const uid of gallery) {
    const b = state.building(uid);
    if (b) construction.setProgress(b, p);
  }
};
/** 임시 저장이 있는 건물의 저장량을 용량 비율로 맞춘다 (디버그) */
function setBuffer(b: BuildingState, f: number) {
  const buf = bufferOf(Registry.building(b.defId), b.variantId);
  if (buf) b.buffer = { ...b.buffer, [buf.resource]: Math.round(f * buf.capacity) };
  stock.rebase();
}
dev.onBuffer = (f) => { for (const b of state.buildings) setBuffer(b, f); };
dev.onFaction = (id) => faction.setFaction(id);
dev.onRadius = (uid, r) => {
  const b = state.building(uid);
  if (b) faction.setWorkArea(uid, b.workArea?.center ?? [b.x, b.z], r);
};
dev.onStock = (f) => {
  buildings.stock.set('wood', f);
  buildings.stock.set('stone', f);
  // 갤러리 창고: 받는 자원마다 자원별 상한의 f만큼 채운다 (칸 더미·넘친 더미·걸대 확인)
  for (const uid of gallery) {
    const b = state.building(uid);
    const role = b && storageOf(Registry.building(b.defId));
    if (!b || !role || Registry.building(b.defId).role.type !== 'storage') continue;
    const store: Partial<Record<ResourceId, number>> = {};
    for (const r of RESOURCES) if (accepts(role, r.id) && role.caps?.[r.id] !== undefined) store[r.id] = Math.round(f * role.caps[r.id]!);
    b.store = store;
  }
  stock.rebase();
};

// 시작: 초가집 한 채를 바로 짓기 시작
// 새 게임: 고른 지역 (주소로 바로 들어오면 경기) — 그 지역 세력이 플레이어 세력
if (!IN_LOBBY) {
  state.region = region(bootParams().region).id;
  faction.setFaction(region(state.region).faction);
}
/**
 * 새 게임 시작 (data/startConditions): 관아(완공) + 앞 소로 + 관아 마당가 움막 다섯 + 가구 다섯(부부 + 아이) +
 * 관아 옆 시작 자원 더미 (창고가 생기기 전까지 관아가 임시 창고). 지역 startBonus를 더한다.
 */
function startVillage(): BuildingState | null {
  const C = START_CONDITIONS;
  const g = placeDone('gwana', START[0], START[1], 0, 11);
  if (!g) return null;
  state.startVersion = C.version;
  setFordsOnly(true);
  // 관아 앞 소로를 깔고, 움막은 그 길 양쪽(관아 왼쪽 마당가)에 길을 보고 선다
  const road = startRoad(g);
  for (let i = 0; i < C.households; i++) {
    const [along, side] = C.hut.slots[i % C.hut.slots.length];
    let x: number, z: number, rot = g.rot;
    if (road) {
      const a = Math.min(along, road.half - 2);
      x = road.c[0] + road.t[0] * a + road.n[0] * side;
      z = road.c[1] + road.t[1] * a + road.n[1] * side;
      // 길 바깥쪽 움막은 관아 쪽(길)을 본다
      if (side > 0) rot = g.rot + Math.PI;
    } else [x, z] = localToWorld(-along, side - 8, g.x, g.z, g.rot);
    const hut = placeDone(C.hut.building, x, z, rot, 40 + i);
    if (!hut) continue;
    homes.startFamily(plotAround(hut, 'camp'));
  }
  const bonus = region(state.region).startBonus;
  const stockAll: Partial<Record<ResourceId, number>> = { ...C.stock };
  for (const [r, n] of Object.entries(bonus) as [ResourceId, number][]) stockAll[r] = (stockAll[r] ?? 0) + n;
  stock.giveStart(g, stockAll);
  state.startGiven = true;
  // 잡과 일정 · 정해진 이주 (향리 가문 — 며칠 뒤)
  state.exam = {};
  state.immigration = [];
  state.alarm = null;
  state.bandits = undefined;
  state.waegu = undefined;
  state.threats = { ...THREATS_DEFAULT };
  offices.schedule();
  return g;
}
const first = IN_LOBBY || bootParams().action === 'switch' ? null : startVillage();
/** 처음 건물 입구 앞에 소로 한 줄 (완공 상태로) — 깐 길의 가운데·길 방향(t)·바깥 방향(n)·반 길이 */
function startRoad(b: BuildingState): { c: [number, number]; t: [number, number]; n: [number, number]; half: number } | null {
  const l = getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  const e = l.entrance;
  // 입구에서 조금씩 멀리 (건물 칸과 겹치지 않는 가장 가까운 줄)
  for (const gap of [0.6, 1.2, 1.8, 2.4, 4, 5.5, 7, 8.5]) {
    const out = 1 + roadGrade('small').width / 2 + gap;
    const [dx, dz] = localToWorld(e.p[0] + e.n[0] * out, e.p[1] + e.n[1] * out, b.x, b.z, b.rot);
    const [ax, az] = localToWorld(e.p[0], e.p[1], b.x, b.z, b.rot);
    let nx = dx - ax, nz = dz - az;
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    const tx = -nz, tz = nx;
    for (const half of [26, 20, 14, 10, 7, 5]) {
      const ctrl: [number, number][] = [[dx - tx * half, dz - tz * half], [dx, dz], [dx + tx * half, dz + tz * half]];
      if (!roadNet.plan(ctrl, 'small').ok) continue;
      roadNet.commit(ctrl, 'small');
      return { c: [dx, dz], t: [tx, tz], n: [nx, nz], half };
    }
  }
  return null;
}
cam.lookAt(first?.x ?? START[0], first?.z ?? START[1]);
cam.setView({ distance: 52, pitch: 0.62 }, true);
if (first) select(first.uid);

// ── 저장·불러오기 ─────────────────────
/** 마지막으로 저장·불러온 때 (게임 시간) — 그 뒤 진행이 있으면 나갈 때 묻는다 */
let savedAt = state.time;
/** 저장 칸에 쓴다 (멈춤 메뉴 · 자동 저장). 실패면 까닭 */
async function saveToSlot(slot: string): Promise<string | null> {
  const t = state.time, why = await writeSlot(slot, serialize(state), state.region);
  if (!why) { savedAt = t; if (SLOTS.includes(slot)) seen.save++; }
  return why;
}
// ── 자동 저장: 한 철마다, 그리고 실제 시간 몇 분마다 (data/save) ──
/** 화질 이름 (자동이면 지금 단계의 값까지) */
const qualityName = () => { const q = quality(); return DISPLAY.quality[userSettings.quality].name + (autoOn() ? ` (픽셀 ${Math.round(q.pixelRatio * 100) / 100} · 그림자 ${q.shadow} · 먼 모양 ${q.veryFar}m)` : ''); };
/** 재는 동안에는 자동 저장을 미룬다 (저장이 재는 값을 흐린다) */
let measuring = false;
const perfInfo = () => ({
  그래픽카드: gpuName(), '창 크기': `${innerWidth}×${innerHeight}`, '픽셀 비율': `${Math.round(renderer.getPixelRatio() * 100) / 100} (화면 ${Math.round(devicePixelRatio * 100) / 100})`,
  화질: qualityName(), 버전: VERSION,
});
debug.onMeasure = async () => {
  const { measureHere } = await import('./debug/PerfScenes'), was = game.speed;
  measuring = true; if (!was) setSpeed(1);
  try { await measureHere({ game, state, renderer }, ui, perfInfo); } finally { measuring = false; if (!was) setSpeed(0); }
};
const autoSave = { season: Math.floor(state.time / SAVES.auto.everyDays), real: performance.now(), busy: false, fails: 0, tick: () => autoSaveTick() };
function autoSaveTick() {
  if (IN_LOBBY || autoSave.busy || measuring || perfMode() || !game.speed || state.campaign?.over) return;
  const season = Math.floor(state.time / SAVES.auto.everyDays), min = SAVES.auto.everyMinutes;
  if (season === autoSave.season && !(min && performance.now() - autoSave.real > min * 60000)) return;
  autoSave.season = season; autoSave.real = performance.now(); autoSave.busy = true;
  void saveToSlot(nextAutoSlot()).then((why) => {
    autoSave.busy = false;
    if (!why) { autoSave.fails = 0; toast('자동 저장했습니다', 2); } else if (!autoSave.fails++) toast(`자동 저장 실패 — ${why}`, 8);
  });
}
// ── 오류 창: 보고서에 넣을 판 정보 · 마지막 저장 ──
recordCalls(faction, ['apply', 'extra', 'setFaction'], () => state.time, () => game.stepping);
let heldSpeed = 0, loadedGame: string | undefined;
setErrorHooks({
  info: () => ({
    '지도 크기': state.open ? `1/${state.open}` : '예전 지도', 지역: state.region, 시드: state.seed,
    날짜: `${calendarText(state.time)} (${state.time.toFixed(2)}일)`, 배속: heldSpeed || game.speed, 사람: state.units.length, 건물: state.buildings.length,
    화질: qualityName(), '불러온 저장의 버전': loadedGame,
  }),
  hold: (on) => { if (on) { heldSpeed = game.speed; if (heldSpeed) setSpeed(0); } else if (heldSpeed) { setSpeed(heldSpeed); heldSpeed = 0; } },
  lastSave: () => { const m = listSlots().sort((a, b) => b.savedAt - a.savedAt)[0]; return m && { label: `${slotName(m.slot)}, ${m.date}`, load: () => void bootSlot(m.slot) }; },
});
/** 저장할 데이터 한 벌 (움직이는 나룻배의 형편까지) */
function serialize(st: typeof state): SaveData {
  const all = ferries.list();
  for (const b of all) b.ferry!.run = ferries.snapshot(b);
  try { return packState(st); } finally { for (const b of all) delete b.ferry!.run; }
}
/** 저장 데이터로 세상을 다시 세운다 (예전 형식: 부지 없는 집 → 자동 민가 부지, 주민 → 가구) */
function loadGame(raw: unknown): string | null {
  const d = migrateSave(raw);
  const bad = saveProblem(raw);
  if (bad || !d) return bad ?? '저장 데이터가 없습니다';
  // 다른 시드·지역·지도 크기: 그 값으로 세상을 다시 세운 뒤 불러온다 (페이지 다시 읽기)
  if ((d.seed && d.seed !== state.seed) || IN_LOBBY || d.open !== OPEN || !!d.padFill !== state.padFill || (d.region ?? DEFAULT_REGION) !== REGION.id) {
    void setPending(raw);
    reboot({ seed: d.seed || state.seed, action: 'load', region: d.region, open: d.open, padFill: d.padFill });
    return '세상을 다시 세우는 중…';
  }
  placer.cancel(); roadTool.cancel(); bridgeTool.cancel(); ferryTool.cancel(); fortTool.cancel(); earthTool.cancel(); plotTool.cancel();
  removeAll();
  state.faction = d.faction;
  state.region = d.region ?? DEFAULT_REGION;
  state.open = d.open;
  // v12부터는 손댄 노드만 저장 → 나머지는 처음 상태로
  if (d.version >= 12) for (const n of state.nodes) {
    if (n.amount === (n.max ?? n.amount) && (n.state ?? 'stand') === 'stand' && !n.grow) continue;
    n.amount = n.max ?? n.amount;
    n.state = undefined; n.fall = undefined; n.cuts = undefined; n.logs = undefined; n.grow = undefined;
    if (n.kind === 'tree') natureMesh.refresh(n, false); else natureMesh.setAmount(n.id, n.amount);
  }
  for (const [id, amt, x] of d.nodes) {
    const n = state.node(id);
    if (!n) continue;
    n.amount = amt;
    if (n.kind === 'tree') {
      n.state = x?.s; n.fall = x?.f; n.cuts = x?.c; n.logs = x?.l; n.grow = x?.g;
      natureMesh.refresh(n, false);
    } else natureMesh.setAmount(id, amt);
  }
  forest.invalidate();
  setFordsOnly(d.fordsOnly);
  roadNet.load(d.roads);
  bridges.load(d.bridges, d.nextBridgeId ?? 1);
  for (const raw of d.buildings) {
    if (!Registry.buildings().some((x) => x.id === raw.defId)) { console.warn(`[불러오기] 알 수 없는 건물 ${raw.defId} — 건너뜀`, raw.uid); continue; }
    const b = migrateBuilding(raw);
    if (Registry.building(b.defId).role.type === 'ferry' && ![b.ferry?.a, b.ferry?.b].every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) { console.warn('[불러오기] 물가를 모르는 나루 — 건너뜀', b.uid); continue; }
    state.buildings.push(b);
    occupancy.occupy(b.uid, occupancy.footprint(Registry.building(b.defId), b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot));
  }
  state.pits = d.pits.map((p) => ({ ...p }));
  state.nextUid = Math.max(d.nextUid, ...state.buildings.map((b) => b.uid + 1), ...state.pits.map((p) => p.uid + 1));
  pits.restore();
  // 예전 채석장: 구덩이 없음 (패널에서 놓는다) / 없어진 구덩이를 가리키는 번호는 지운다
  for (const b of state.buildings) if (b.pit !== undefined && !state.pit(b.pit)) b.pit = undefined;
  plots.load(d.plots);
  state.nextPlotId = Math.max(state.nextPlotId, d.nextPlotId);
  // 예전 세이브: 부지 없는 집 → 자동 민가 부지, 부지 없는 생산 건물 → 자동 생산 부지
  for (const b of state.buildings) {
    if (b.plot != null && plots.plot(b.plot)) continue;
    if (b.plot == null && (raw as SaveData).version >= 28) continue; // 처음부터 부지 없이 선 건물
    b.plot = undefined;
    const bd = Registry.building(b.defId);
    if (bd.publicSpace) continue; // 공용 우물: 부지 밖 그대로
    const allowed = bd.allowedPlots;
    if (allowed?.length) plotAround(b, allowed[0]);
  }
  state.units = d.units;
  state.nextUnitId = Math.max(d.nextUnitId, ...state.units.map((u) => u.id + 1), 1);
  state.households = migrateHouseholds(d.households);
  state.nextHouseholdId = Math.max(d.nextHouseholdId, ...state.households.map((h) => h.id + 1), 1);
  state.rules = { ...d.rules };
  loadedGame = d.game ?? '0.5.0 전';
  state.time = d.time ?? state.time;
  state.flood = d.flood ?? null;
  ferries.load(); // 나룻배와 탄 사람·줄
  savedAt = state.time;
  state.waterGrace = d.waterGrace ?? 0;
  // 발전표·부대: 수정자는 마친 항목에서 다시 만든다. 서당·연무장의 걷던 길은 저장하지 않으므로 비운다
  state.research = d.research ?? emptyResearch();
  state.squads = (d.squads ?? []).map((q) => ({ ...q, members: q.members.filter((id) => state.units.some((u) => u.id === id)) })).filter((q) => q.members.length);
  state.nextSquadId = Math.max(d.nextSquadId ?? 1, ...state.squads.map((q) => q.id + 1), 1);
  // 자작지: 밭 부지·가구가 남아 있는 조각만 (예전 세이브 = 모든 논·밭이 나라 땅)
  state.parcels = (d.parcels ?? []).filter((p) => land.field(p.field) && state.households.some((h) => h.id === p.owner));
  state.nextParcelId = Math.max(d.nextParcelId ?? 1, ...state.parcels.map((p) => p.id + 1), 1);
  state.fieldGrow = { ...(d.fieldGrow ?? {}) };
  // 잡과 일정 · 정해진 이주 (예전 세이브: 비어 있음 → 향리 가문은 불러온 뒤 며칠 뒤로)
  state.exam = { ...(d.exam ?? {}) };
  state.immigration = (d.immigration ?? []).map((e) => ({ ...e }));
  state.alarm = d.alarm ?? null;
  state.bandits = d.bandits ? structuredClone(d.bandits) : undefined;
  state.waegu = d.waegu ? structuredClone(d.waegu) : undefined;
  state.world = d.world;
  state.threats = { bandits: d.threats?.bandits !== false, waegu: d.threats?.waegu !== false };
  // 팔도 (예전 한 지역 저장: 새로 세운다 — 불러오기 끝에서)
  state.campaign = d.campaign ? structuredClone(d.campaign) : undefined;
  // 관직 명단에 없는 사람의 office 표시는 지운다
  for (const u of state.units) if (u.office && !state.buildings.some((b) => b.offices?.[u.office!]?.includes(u.id))) u.office = undefined;
  landArt.clear();
  // 새 시스템 보정은 하나가 실패해도 나머지 불러오기와 입력은 계속된다 (화면에 실패한 시스템 이름)
  safe('큰물', () => { flood?.sync(false); swellFrame(1e6); bridgeWear.reset(); bridgeWar.reset(); });
  safe('발전표', () => research.rebuild());
  safe('서당', () => school.cleanLoaded());
  safe('잡과', () => exams.cleanLoaded());
  safe('관직', () => { offices.cleanLoaded(); offices.schedule(); });
  safe('연무장', () => military.cleanLoaded());
  // 성벽·공성 자료가 먼저 — 성벽 위 병사와 진에 딸린 부대가 제 성벽·진을 찾게
  state.forts = structuredClone(d.forts ?? emptyForts());
  state.siege = structuredClone(d.siege ?? emptySiege());
  safe('전투', () => { combat.cleanLoaded(); wallTop.cleanLoaded(); siege.cleanLoaded(); });
  squadUi.cancel();
  state.foodGrace = d.foodGrace ?? 0;
  // 생태: 저장된 구역 (예전 세이브는 새로 만들어 가득 채운 채)
  if (d.habitats) state.habitats = d.habitats;
  // 광맥: 저장된 남은 매장량 (예전 세이브는 같은 시드로 새로 만든 그대로 — 보장 규칙 포함)
  // 예전 세이브(광맥 없음): 같은 시드로 광맥을 다시 만든다 (생성은 시드로만 정해진다)
  state.veins = d.veins ?? makeVeins();
  cueDirty = true;
  eco.reset();
  animals.reset();
  // 흙채취장: 판 칸 깊이·흙빛을 지형에 다시
  gather.applyDig();
  // 성벽: 해자·점유를 다시 (자료는 위에서 되돌렸다)
  safe('성벽', () => { forts.rebuildAll(); fortView.reset(); });
  // 축대·땅 깎기·계단식 논밭 (예전 저장: 없음)
  state.earth = structuredClone(d.earth ?? emptyEarth());
  safe('축대', () => earth.restore());
  // 광산: 단계에 맞춰 깎인 마당을 다시 (다음 update)
  mines.reset();
  // 가구 없는 예전 일꾼·자격이 안 맞는 배정은 풀고 자격 있는 주민으로 다시 채운다 (콘솔에 수)
  buildCrew.reset();
  labor.cleanLoaded();
  // v26 앞의 저장: 새로 늘어난 산비탈 나무 가운데 마을과 겹친 것을 치운다
  warnOverlaps();
  homes.reset();
  villagers.reset();
  waterSys.reset();
  pathfinder.invalidate();
  link.invalidate();
  // 자원: 예약은 짐 진 사람의 도착지로 다시 만들고, 장부는 불러온 총량을 새 기준으로
  state.startGiven = d.startGiven ?? stock.stores().length > 0;
  state.startVersion = d.startVersion;
  stock.resv.rebuild(state.units);
  stock.moveMisfiled();
  stock.rebase();
  // 충돌체는 저장하지 않는다 — 부재에서 다시 만든 뒤 건물과 겹친 사람은 가장 가까운 빈 자리로 (불러오기 보정)
  colliders.snapTicks = 30;
  game.bus.emit('plots:changed', { id: 0 });
  wallView.changed();
  attachCampaign();
  // 난수는 맨 끝에: 불러오는 동안 쓴 만큼 되돌린다
  setSimRng(d.rng ?? d.seed);
  autoSave.season = Math.floor(state.time / SAVES.auto.everyDays);
  return null;
}
/** 불러온 저장에 팔도가 없었나 (예전 한 지역 저장) */
/** 예전 세이브의 집이 새 크기(안채·사랑채 확대 등)로 다시 지어져 부지를 넘으면 건물 위에 '부지보다 큼' 경고 (오류 없이 불러온다) */
const oversize = new Set<number>();
function checkOversize(b: BuildingState): boolean {
  const fp = occupancy.footprintOf(b.uid);
  const p = plots.plot(b.plot);
  const over = !!(fp && p && !fp.core.every((c) => polyInside(c, p.poly, 0)));
  if (over) {
    const pos = new THREE.Vector3(b.x, b.baseY + 9, b.z);
    labels.set(`oversize${b.uid}`, '<b>부지보다 큼</b><span>부지를 넓히거나 다시 지으세요</span>', 'warn', () => pos);
    oversize.add(b.uid);
  } else if (oversize.delete(b.uid)) labels.remove(`oversize${b.uid}`);
  return over;
}
// 부지를 넓히거나 건물을 헐면 경고를 다시 본다
game.bus.on('plots:changed', () => {
  for (const uid of [...oversize]) {
    const b = state.buildings.find((x) => x.uid === uid);
    if (b) checkOversize(b); else { oversize.delete(uid); labels.remove(`oversize${uid}`); }
  }
});
/** 불러온 뒤 겹침 검사 — 예전 세이브를 바꾼 결과가 겹쳐도 오류 없이 불러오고 콘솔 경고만 */
function warnOverlaps() {
  const bs = state.buildings;
  for (const b of bs) {
    const fp = occupancy.footprintOf(b.uid);
    if (!fp) continue;
    const hit = fp.core.map((c) => occupancy.firstHit(c, ['core'], b.uid)).find((h) => h && h.owner > b.uid && state.building(h.owner)?.parent !== b.uid && b.parent !== h.owner);
    if (hit) console.warn(`[불러오기] 건물 #${b.uid}(${b.defId})와 #${hit.owner}의 몸채가 겹침`);
    const p = plots.plot(b.plot);
    if (checkOversize(b)) console.warn(`[불러오기] 건물 #${b.uid}(${b.defId})가 부지 #${p!.id} 경계를 넘음 — 새 크기가 부지보다 큼`);
  }
  const ps = plots.plots;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
    if (polysOverlap(offsetPoly(ps[i].poly, -PLOT_RULES.touchTol), ps[j].poly)) console.warn(`[불러오기] 부지 #${ps[i].id}와 #${ps[j].id}가 겹침`);
  // 예전 자유 다각형 부지(꼭짓점 4개가 아니거나 오목): 그대로 두되 모양 고치기는 막는다
  for (const p of ps) if (!p.auto && isLegacyShape(p)) console.warn(`[불러오기] 부지 #${p.id}는 구형 부지 (꼭짓점 ${p.verts.length}개${p.verts.length === 4 ? ', 오목' : ''}) — 그대로 두고 모양 고치기 핸들은 띄우지 않음`);
}
// 개발자 도구의 빠른 저장·불러오기: 자동 저장 칸을 쓴다
let quickSlot = '';
dev.onSave = () => { quickSlot = nextAutoSlot(); void saveToSlot(quickSlot).then((why) => labels.flash(`<b>${why ?? `저장했다 (${slotName(quickSlot)})`}</b>`, why ? 'warn' : 'info', cam.target.clone(), 1.6)); };
dev.onLoad = () => void readSlot(quickSlot || LEGACY_SLOT).then((raw) => {
  const why = loadGame(raw);
  labels.flash(`<b>${why ?? '불러왔다'}</b>`, why ? 'warn' : 'info', cam.target.clone(), 2);
});
dev.onBirthSpeed = (x) => { homes.speed = x; };
// ── 디버그: 점유·길찾기 ──
const occView = new OccDebugView(terrain, occupancy, pathfinder);
const colView = new ColliderDebugView(terrain, colliders);
rig.scene.add(colView.group);
rig.scene.add(occView.group);
dev.onOccView = (on) => occView.setOcc(on);
dev.onGridView = (on) => occView.setGrid(on);
/**
 * 시험 장면: (cx, cz)를 지나는 S자 곡선 길 + 양쪽 자동 분할 부지 + 부지마다 초가집을 정면 기준 15°씩 더 돌려 앉힘 + 울타리·돌담 완공.
 * 돌린 집 사이·담장 사이로 길찾기가 지나가는지 본다.
 */
function occTest(cx = cam.target.x, cz = cam.target.z) {
  select(null); selectPlot(null);
  // 지형이 받아 주는 가장 가까운 자리 (경사·물이면 둘레로 옮겨 본다)
  const curve = (x: number, z: number): [number, number][] => [[x - 60, z], [x - 30, z + 18], [x, z + 10], [x + 30, z - 14], [x + 60, z - 4]];
  let ctrl: [number, number][] | null = null;
  for (let r = 0; r <= 8 && !ctrl; r++) for (let k = 0; k < Math.max(1, r * 8) && !ctrl; k++) {
    const a = (k / Math.max(1, r * 8)) * Math.PI * 2, x = cx + Math.cos(a) * r * 30, z = cz + Math.sin(a) * r * 30;
    if (roadNet.plan(curve(x, z), 'medium').ok) { ctrl = curve(x, z); cx = x; cz = z; }
  }
  if (!ctrl) return { plots: 0, placed: 0, x: cx, z: cz };
  const ids = roadNet.commit(ctrl, 'medium');
  const made: number[] = [];
  for (const id of ids) {
    const e = roadNet.edge(id);
    if (!e) continue;
    const L = roadNet.length(e);
    for (const side of [1, -1]) for (const d of plots.drafts(id, 2, L - 2, side, 20, 'commoner', 16)) if (d.ok) made.push(plots.create('commoner', d).id);
  }
  const def = Registry.building('choga_house');
  const variants = def.variants?.map((v) => v.id) ?? ['ilja'];
  let placed = 0;
  made.forEach((pid, k) => {
    const p = plots.plot(pid)!;
    const variantId = variants[k % variants.length];
    const fp0 = occupancy.footprint(def, variantId, 100 + k, 0, 0, 0);
    const [fx, fz] = plots.frontDir(p);
    const n = fp0.layout.entrance.n;
    const rot = Math.atan2(fx, fz) - Math.atan2(n[0], n[1]) + ((k % 5) - 2) * (15 * Math.PI) / 180;
    const [ox, oz] = PlotRenderer.center(p);
    const tries = samplesIn(p.poly, 1).sort((a, b) => Math.hypot(a[0] - ox, a[1] - oz) - Math.hypot(b[0] - ox, b[1] - oz));
    for (const [x, z] of tries) {
      const fp = occupancy.footprint(def, variantId, 100 + k, x, z, rot);
      const ev = occupancy.evaluate(fp);
      if (!ev.ok || plots.fit(fp).plot?.id !== pid) continue;
      const b = build('choga_house', variantId, 100 + k, fp, ev.baseY);
      b.plot = pid;
      construction.skipTo(b, 99);
      placed++;
      break;
    }
    setWall(p, k % 3 === 2 ? 'stonewall' : 'fence');
  });
  walls.completeAll();
  game.bus.emit('plots:changed', { id: 0 });
  cam.lookAt(cx, cz);
  return { plots: made.length, placed, x: cx, z: cz };
}
/**
 * 양반가 장면: 곧은 길 한쪽에 양반가 부지 둘 (돌담 완공).
 * 1) ㄷ자 안채 + 누마루 사랑채  2) 일자 안채 + 대문 겸 사랑채 (길 쪽 담장 자리, 대문간이 부지 문).
 * 집은 완공 상태 — 양반 가구가 이주해 오는지, 정원(안채+사랑채)·만족도를 본다.
 */
function gentryTest(cx = cam.target.x, cz = cam.target.z) {
  select(null); selectPlot(null); placer.cancel();
  const line = (x: number, z: number): [number, number][] => [[x - 55, z], [x + 55, z]];
  // 길을 놓고 부지 둘이 다 들어가는 첫 자리 (마을과 겹치면 길을 걷어 내고 다음 자리)
  const made: number[] = [];
  for (let r = 0; r <= 10 && !made.length; r++) for (let k = 0; k < Math.max(1, r * 8) && !made.length; k++) {
    const a = (k / Math.max(1, r * 8)) * Math.PI * 2, x = cx + Math.cos(a) * r * 30, z = cz + Math.sin(a) * r * 30;
    if (!roadNet.plan(line(x, z), 'medium').ok) continue;
    const ids = roadNet.commit(line(x, z), 'medium');
    for (const id of ids) {
      const e = roadNet.edge(id);
      if (!e) continue;
      const L = roadNet.length(e);
      for (const side of [1, -1]) {
        const ds = plots.drafts(id, L / 2 - 46, L / 2 + 46, side, 40, 'gentry', 46);
        if (ds.length >= 2 && ds.every((d) => d.ok)) { for (const d of ds) made.push(plots.create('gentry', d).id); break; }
      }
      if (made.length) break;
    }
    if (made.length) { cx = x; cz = z; } else for (const id of ids) roadNet.remove(id);
  }
  if (!made.length) return { plots: 0, placed: 0 };
  const sets: [string, string][][] = [[['anchae', 'digeut'], ['sarangchae', 'numaru4']], [['anchae', 'ilja'], ['sarangchae', 'gate']]];
  let placed = 0;
  made.slice(0, 2).forEach((pid, k) => {
    const p = plots.plot(pid)!;
    setWall(p, 'stonewall');
    const [fx, fz] = plots.frontDir(p);
    const [ox, oz] = PlotRenderer.center(p);
    sets[k].forEach(([defId, variantId], j) => {
      const def = Registry.building(defId);
      const fp0 = occupancy.footprint(def, variantId, 700 + k * 10 + j, 0, 0, 0);
      const n = fp0.layout.entrance.n;
      const rot = Math.atan2(fx, fz) - Math.atan2(n[0], n[1]);
      // 안채는 부지 뒤쪽, 사랑채는 앞쪽 (대문 겸이면 길 쪽 담장 자리에 붙는 첫 자리)
      const tries = samplesIn(p.poly, 1).sort((a, b) => {
        const da = (a[0] - ox) * fx + (a[1] - oz) * fz, db = (b[0] - ox) * fx + (b[1] - oz) * fz;
        const la = Math.abs((a[0] - ox) * fz - (a[1] - oz) * fx), lb = Math.abs((b[0] - ox) * fz - (b[1] - oz) * fx);
        return j === 0 ? (da + la * 0.3) - (db + lb * 0.3) : (db - lb * 0.3) - (da - la * 0.3);
      });
      for (const [x, z] of tries) {
        const fp = occupancy.footprint(def, variantId, 700 + k * 10 + j, x, z, rot);
        const ev = occupancy.evaluate(fp);
        const fit = plots.fit(fp);
        if (!ev.ok || fit.plot?.id !== pid) continue;
        const b = build(defId, variantId, 700 + k * 10 + j, fp, ev.baseY);
        b.plot = pid;
        if (fp.layout.gate) { const g = gateFront(fp); walls.adoptGate(p, b.uid, g.x, g.z, g.w); }
        construction.skipTo(b, 99);
        placed++;
        break;
      }
    });
  });
  walls.completeAll();
  game.bus.emit('plots:changed', { id: 0 });
  cam.lookAt(cx, cz);
  cam.setView({ distance: 70, pitch: 0.75, yaw: 0.4 }, false);
  return { plots: made.length, placed };
}
dev.onGentryScene = () => { gentryTest(); };

/**
 * 땅 나누기 장면 (디버그): 초가집 세 채(가구 셋, 모두 천민) + 그 앞 밭 하나를 세 조각으로 나눠 준다.
 * 첫 집만 곳간·장독대를 갖춰 사흘 뒤 상민이 된다 (나머지 둘은 체크리스트에 빈 칸).
 */
/**
 * 서당·잡과·관직 확인 (window.eduTest): 지금 마을에 서당(완공)을 관아 곁에 놓고,
 * 첫 가구를 양반(훈장), 나머지를 상민으로 · 아이를 서당 나이로 · 곳간에 수업료 쌀.
 */
function eduTest() {
  const g = state.buildings.find((b) => b.defId === 'gwana');
  if (!g) return { ok: false, why: '관아 없음' };
  const [x, z] = localToWorld(-18, 14, g.x, g.z, g.rot);
  const s = state.buildings.find((b) => b.defId === 'seodang') ?? placeDone('seodang', x, z, g.rot, 77);
  if (!s) return { ok: false, why: '서당 자리 없음' };
  const hs = state.households;
  hs.forEach((h, i) => {
    classes.setClass(h, i === 0 ? 'gentry' : 'sangmin');
    h.store = { ...h.store, rice: (h.store?.rice ?? 0) + 20 };
    for (const u of homes.members(h)) if (isChild(u)) { u.age = 8 + (u.id % 3); u.sex = 'm'; }
  });
  return { ok: true, seodang: s.uid, households: hs.length };
}
function landTest(cx = cam.target.x, cz = cam.target.z) {
  placer.cancel(); select(null); selectPlot(null);
  removeAll();
  crew.autoSupply = true;
  const house = Registry.building('choga_house');
  const at = (defId: string, x: number, z: number, seed: number, rot = 0, plotId?: number) => {
    const def = Registry.building(defId);
    const v = pickVariant(def, mulberry32(seed)()).id;
    for (let r = 0; r <= 10; r += 1) for (let k = 0; k < (r ? 8 : 1); k++) {
      const a = (k / 8) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (terrain.isWater(px, pz)) continue;
      const fp = occupancy.footprint(def, v, seed, px, pz, rot);
      const ev = occupancy.evaluate(fp);
      if (!ev.ok) continue;
      if (plotId != null) { const f = plots.fit(fp); if (f.plot?.id !== plotId) continue; }
      const b = build(defId, v, seed, fp, ev.baseY);
      if (plotId != null) b.plot = plotId;
      return b;
    }
    return null;
  };
  // 물이 없는 평지를 찾는다
  let ox = cx, oz = cz;
  for (let r = 0; r <= 12; r++) {
    let hit = false;
    for (let k = 0; k < Math.max(1, r * 8) && !hit; k++) {
      const a = (k / Math.max(1, r * 8)) * Math.PI * 2, x = cx + Math.cos(a) * r * 20, z = cz + Math.sin(a) * r * 20;
      if (samplesIn([[x - 40, z - 20], [x + 40, z - 20], [x + 40, z + 45], [x - 40, z + 45]], 5).every(([px, pz]) => !terrain.isWater(px, pz) && terrain.slopeAt(px, pz) < 0.25)) { ox = x; oz = z; hit = true; }
    }
    if (hit) break;
  }
  const homesPl: PlotState[] = [];
  // 집마다 22m × 28m 민가 부지 (곳간·장독대 자리가 남게) — 집은 부지 뒤쪽
  const rect = (x0: number, z0: number, x1: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  [-24, 0, 24].forEach((dx, i) => {
    const vs = rect(ox + dx - 11, oz - 9, ox + dx + 11, oz + 19);
    const p = plots.create('commoner', shapeOf(vs, vs.map(() => ({ k: 'line' as const }))));
    const b = at(house.id, ox + dx, oz - 2, 610 + i, 0, p.id);
    if (!b) { plots.remove(p.id); return; }
    construction.skipTo(b, 99);
    game.bus.emit('plots:changed', { id: p.id });
    homes.settle(p);
    homesPl.push(p);
  });
  // 밭 (집들 앞 60m × 18m)
  const fz = oz + 22, verts: P2[] = [[ox - 33, fz], [ox + 33, fz], [ox + 33, fz + 18], [ox - 33, fz + 18]];
  const field = plots.create('dryfield', shapeOf(verts, verts.map(() => ({ k: 'line' as const }))));
  game.bus.emit('plots:changed', { id: field.id });
  const hs = homesPl.map((p) => homes.ofPlot(p.id)).filter((h): h is Household => !!h);
  hs.forEach((h, i) => {
    h.class = 'cheonmin'; h.rise = undefined;
    const x0 = ox - 33 + i * 22;
    const r = land.give(field, [[x0 + 0.5, fz + 0.5], [x0 + 21.5, fz + 0.5], [x0 + 21.5, fz + 17.5], [x0 + 0.5, fz + 17.5]], h);
    if (typeof r === 'string') console.warn('[땅 나누기 장면]', r);
  });
  // 첫 집만 곳간 + 장독대
  const p0 = homesPl[0];
  if (p0) {
    const [hx] = centroid(p0.poly);
    const g = at('gotgan', hx - 6, oz + 12, 640, 0, p0.id);
    const j = at('jangdokdae', hx + 6, oz + 13, 641, 0, p0.id);
    for (const b of [g, j]) if (b) construction.skipTo(b, 99);
  }
  walls.completeAll();
  addons.reset();
  villagers.reset();
  cam.lookAt(ox, oz + 10);
  cam.setView({ distance: 75, pitch: 0.8, yaw: 0.35 }, false);
  return { households: hs.length, parcels: state.parcels.length, field: field.id };
}
dev.onLandScene = () => { landTest(); };
dev.onClassCheck = () => { classes.checkAll(); toast('신분 판정을 지금 돌렸다', 2.5); };
dev.onClassSkip = () => { classes.skipWaits(); toast('승급 대기·유예를 건너뛰었다', 2.5); };
// 전투 시험 (F4 → 전투): 가구 없는 무리(spawnBand)로 바로 맞붙인다 — 플레이어 쪽도 같은 포졸 능력치
const days = (d: number) => d >= 1 ? `${d.toFixed(1)}일` : `${(d * 24).toFixed(1)}시간`;
dev.aiInfo = () => {
  const d = bandits.den, B = state.bandits, W = state.waegu, r = waegu.raid;
  const bl = !state.threats.bandits ? '꺼짐'
    : d ? `산채 도적 ${d.men.toFixed(1)}명 (한도 ${bandits.cap().toFixed(1)}) · 습격 나감 ${d.raids.length}무리 · 다음 습격 ${days(d.nextRaid - state.time)} 뒤 · 한 번에 ${bandits.raidSize()}명<br>지난 판단: ${d.note ?? '-'} · 쌓인 약탈품: ${lootText(d.loot) || '없음'}`
    : `산채 없음 · ${B ? days(Math.max(0, B.next - state.time)) + ' 뒤 세움' : '시작 전'}`;
  const phase: Record<string, string> = { arrive: '다가오는 중', landed: '뭍에 내림', leave: '떠나는 중' };
  const wl = !waegu.coastal ? '바다가 닿지 않는 지역 — 오지 않음' : !state.threats.waegu ? '꺼짐'
    : r ? `왜선 ${phase[r.phase]} · ${r.men}명 · 무리 ${r.squads.length} · 실은 것: ${lootText(r.loot) || '없음'}<br>지난 판단: ${W?.note ?? '-'}`
    : `다음 습격 ${W ? days(Math.max(0, W.next - state.time)) + ' 뒤' : `${WAEGU.firstDay}일 뒤 (시작 전)`} · 간격 ${days(waegu.interval())} · 한 번에 ${waegu.raidSize()}명 · 철 ${['봄', '여름', '가을', '겨울'][waegu.seasonOf(state.time)]}${W?.note ? `<br>지난 판단: ${W.note}` : ''}`;
  const wt = W ? `<br>지금까지 ${W.count}번 · 빼앗긴 것: ${lootText(W.taken) || '없음'}` : '';
  return `<div class="dbg-hint"><b>도적</b> ${bl}</div><div class="dbg-hint"><b>왜구</b> ${wl}${wt}</div>`;
};
dev.threats = () => state.threats;
dev.onThreat = (k, on) => { state.threats[k] = on; toast(`${k === 'bandits' ? '도적' : '왜구'} ${on ? '켬' : '끔'}`, 2); };
/**
 * 성벽 지킴이 (1초마다)
 * - 성 안 건물을 노리는 AI 부대가 닫을 수 있는 성벽에 막히면: 도적·왜구는 낮은 성벽만 비제로, 다른 세력은 진을 치고 공성 무기를 만든다.
 * - 적이 다가오면 AI 수비 부대는 성벽 위로 올라가고, 물러가면 내려온다.
 */
/** 이 건물을 감싼, 우리와 다른 편의 닫을 수 있는 성 */
const wallAround = (b: { x: number; z: number; faction?: string }) => forts.lines.find((l) => (l.faction ?? undefined) === (b.faction ?? undefined) && forts.closable(l) && forts.inside(l, b.x, b.z));
const wallMinH = (l: FortLine) => l.segs.reduce((a, q) => (q.gate != null ? a : Math.min(a, fortDef(q.from ?? q.type).height)), 99);
const RAIDERS = ['bandit', 'waegu'];
bandits.guarded = waegu.guarded = (b) => { const l = wallAround(b); return !!l && wallMinH(l) > SIEGE.raiderMaxH; };
let fwT = 0;
const postT = new Map<number, number>();
game.addSystem({
  name: 'fortWatch',
  update(dt: number) {
    if (!forts.lines.length || (fwT += dt) < 1) return;
    const step = fwT; fwT = 0;
    // 막힌 공격 부대
    for (const s of state.squads) {
      const f = s.faction ?? 'player';
      if (f === 'player' || f === 'enemy' || s.siege != null || s.rout || s.withdraw || s.target?.kind !== 'building' || !s.members.length) continue;
      const b = state.building(s.target.id), l = b && wallAround(b);
      if (!b || !l || !hostile(l.faction, f)) continue;
      const [x, z] = military.centroid(s);
      if (forts.inside(l, x, z)) continue;
      const n = forts.nearest(l, x, z);
      if (n.d > 95) continue;
      const raid = RAIDERS.includes(f);
      if (raid && wallMinH(l) > SIEGE.raiderMaxH) {
        // 넘을 수 없다: 성 밖의 다른 곳을 털거나 돌아간다
        const o = state.buildings.filter((q) => !q.faction && q.status === 'complete' && !forts.lines.some((k) => forts.inside(k, q.x, q.z)) && Registry.building(q.defId).role.type !== 'den').sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0];
        if (o) { s.target = { kind: 'building', id: o.uid }; toast(`${f === 'bandit' ? '도적' : '왜구'}이(가) <b>성벽을 넘지 못해</b> 성 밖의 ${Registry.building(o.defId).name}(으)로 갑니다`, 4); }
        else { s.target = undefined; s.withdraw = true; toast(`${f === 'bandit' ? '도적' : '왜구'}이(가) <b>성벽을 넘지 못하고</b> 돌아갑니다`, 4); }
        continue;
      }
      const c = siege.camps.find((q) => q.fort === l.id && q.faction === f);
      if (c) { siege.addTo(c, [s]); continue; }
      // 옹성 없는 성문이 가까우면 그 옆으로
      const g = l.gates.map((q) => ({ q, d: Math.abs(forts.delta(l, q.s, n.s)) })).filter((q) => q.d < 45 && !q.q.ong).sort((p, q) => p.d - q.d)[0];
      const at = g ? forts.wrap(l, g.q.s + (forts.delta(l, g.q.s, n.s) >= 0 ? 14 : -14)) : n.s;
      const L = cp?.c.live?.find((q) => q.squads.includes(s.id));
      const cid = siege.startCamp([s], l, at, { faction: f, auto: true, raid, goal: b.uid, ready: L?.engines }), cc = siege.camp(cid ?? undefined);
      if (L && cc) { if (L.fill && l.moat) for (const i of siege.toFill(cc, l)) forts.fillMoat(l, i, L.fill); L.engines = undefined; L.fill = undefined; }
    }
    // AI 수비: 성벽 위로 / 내려오기
    for (const l of forts.lines) {
      if (!l.faction) continue;
      const g = forts.geo(l), cx = (g.box.x0 + g.box.x1) / 2, cz = (g.box.z0 + g.box.z1) / 2, R = Math.hypot(g.box.x1 - g.box.x0, g.box.z1 - g.box.z0) / 2;
      let foe: [number, number] | null = null, fd = Infinity;
      for (const s of state.squads) if (hostile(s.faction, l.faction) && s.members.length && !s.rout) { const c = military.centroid(s), d = Math.hypot(c[0] - cx, c[1] - cz); if (d < R + 110 && d < fd) { fd = d; foe = c; } }
      const own = state.squads.filter((s) => s.faction === l.faction && s.members.length && !s.rout && s.siege == null);
      // 성안에 든 적: 성벽에서 내려와 가까운 적 부대로 달려든다 (관아를 지킨다)
      const inFoe = state.squads.map((s) => ({ s, n: hostile(s.faction, l.faction) && !s.rout ? s.members.filter((m) => { const u = state.unit(m); return !!u && !u.fallen && !u.wall && forts.inside(l, u.x, u.z); }).length : 0 })).filter((q) => q.n >= 2).sort((a, b) => b.n - a.n);
      if (inFoe.length) {
        for (const s of own) {
          if (s.wall?.f === l.id) { const k = own.indexOf(s); if (own.length > 1 && k === 0 && foe && forts.closable(l) && !forts.inside(l, foe[0], foe[1])) continue; wallTop.leave(s); }
          if (s.target?.kind === 'squad' && state.squads.some((q) => q.id === s.target!.id && q.members.length && !q.rout)) continue;
          const [x, z] = military.centroid(s), t = inFoe.map((q) => ({ q, d: (([a, b]) => Math.hypot(a - x, b - z))(military.centroid(q.s)) })).sort((a, b) => a.d - b.d)[0];
          faction.setHold(s.id, false); faction.attackSquad(s.id, t.q.s.id);
        }
        continue;
      }
      if (foe && forts.closable(l) && !forts.inside(l, foe[0], foe[1])) { postT.set(l.id, 0); wallTop.autoPost(l, own.filter((s) => !s.target && !siege.sortie(s.id)), foe); }
      else if (own.some((s) => s.wall?.f === l.id)) { const t = (postT.get(l.id) ?? 0) + step; postT.set(l.id, t); if (t > (forts.closable(l) ? 25 : 2)) for (const s of own) if (s.wall?.f === l.id) { wallTop.leave(s); military.returnHome(s.id); s.hold = true; } }
    }
  },
});

/** 공성 시험: 세 마을(목책·토성·석축 읍성)을 나란히 세운다 — 무기를 골라 한 마을씩 친다 */
interface SiegeTown { type: FortId; line: number; x: number; z: number; def: number[]; hall?: number }
const siegeTowns: SiegeTown[] = [];
const SIEGE_TOWNS: { type: FortId; r: number; full: boolean }[] = [{ type: 'mokchaek', r: 27, full: false }, { type: 'toseong', r: 30, full: false }, { type: 'seokseong', r: 36, full: true }];
function siegeTest(types: FortId[] = SIEGE_TOWNS.map((t) => t.type), side: string | undefined = undefined): SiegeTown[] {
  const spots: { x: number; z: number; d: number }[] = [], half = MAP.size / 2 - 90;
  for (let x = -half; x <= half; x += 12) for (let z = -half; z <= half; z += 12) {
    if (forts.around(x, z, true) || state.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 70)) continue;
    let hi = -1e9, lo = 1e9, ok = true;
    for (let a = 0; a < 12 && ok; a++) for (const r of [0, 22, 44, 66]) { const qx = x + Math.cos(a * 0.524) * r, qz = z + Math.sin(a * 0.524) * r, h = terrain.heightAt(qx, qz); if (terrain.isWater(qx, qz)) { ok = false; break; } if (r <= 44) { hi = Math.max(hi, h); lo = Math.min(lo, h); } }
    if (ok && hi - lo < 7) spots.push({ x, z, d: Math.hypot(x - cam.target.x, z - cam.target.z) + (hi - lo) * 25 });
  }
  spots.sort((a, b) => a.d - b.d);
  const out: SiegeTown[] = [];
  for (const t of SIEGE_TOWNS) {
    if (!types.includes(t.type)) continue;
    for (const c of spots) {
      if ([...siegeTowns, ...out].some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 150)) continue;
      const pl = forts.autoRing(c.x, c.z, t.r, t.type, { faction: side, autoChi: t.full, rmax: t.r + 8 });
      if (!pl || !pl.ok) continue;
      const id = forts.commit(pl, t.type, { faction: side, done: true }), l = forts.line(id)!;
      if (t.full) { forts.addMoat(id, true); if (l.gates[0]) forts.addOngseong(id, l.gates[0].id); }
      forts.finish(l); l.stones = FORT_DEFENSE.stone.start; fortView.changed(id);
      const homes = [[0, 0], [11, 3], [-10, 5], [2, -12]].map(([dx, dz], i) => placeDone('choga_house', c.x + dx, c.z + dz, i * 0.7, 700 + i)).filter((b): b is BuildingState => !!b);
      for (const b of homes) b.faction = side;
      out.push({ type: t.type, line: id, x: c.x, z: c.z, def: [], hall: homes[0]?.uid });
      break;
    }
  }
  siegeTowns.push(...out);
  return out;
}
/** 시험 공격: 이 마을을 무기 목록으로 친다 (수비 부대는 성벽 위로) */
function siegeAttack(t: SiegeTown, kinds: EngineId[], o: { men?: number; guard?: number; build?: boolean; go?: boolean; def?: string; att?: string; at?: number } = {}): number | null {
  const l = forts.line(t.line);
  if (!l) return null;
  const def = o.def ?? 'player', att = o.att ?? 'enemy', g = l.gates[0], s = o.at ?? forts.wrap(l, (g?.s ?? 0) + (l.gates[0]?.ong ? 30 : 16));
  const p = forts.at(l, s), w = forts.off(l, s, 50), mk = () => ({ ...newPerson('migrant'), sex: 'm' as const });
  if (o.guard !== 0) {
    const d = military.spawnBand(o.guard ?? 10, t.x, t.z, def, 'podol', mk), q = state.squads.find((x) => x.id === d)!;
    t.def.push(d);
    wallTop.post(q, l, s);
  }
  let men = o.men ?? 24;
  const ids: number[] = [];
  for (let i = 0; men > 0; i++) { const n = Math.min(12, men); men -= n; ids.push(military.spawnBand(n, w[0] + p.tx * (i * 9 - 5) + p.nx * 4, w[1] + p.tz * (i * 9 - 5) + p.nz * 4, att, 'podol', mk)); }
  const sq = ids.map((id) => state.squads.find((q) => q.id === id)).filter((q): q is SquadState => !!q);
  const id = siege.startCamp(sq, l, s, { faction: att, goal: t.hall, ready: o.build ? [] : kinds, wood: 200 }), c = siege.camp(id ?? undefined);
  if (!c) return null;
  if (o.build) c.queue = [...kinds];
  if (g) c.gate = g.id;
  if (l.type === 'mokchaek' && kinds.length === 0) c.fire = true;
  if (o.go !== false && !o.build) siege.assault(c);
  return c.id;
}
/** 무기·사다리가 성벽을 뚫는 프레임 찾기 (디버그 창이 열렸을 때) */
let clipT = 0;
const clipLog: string[] = [];
function siegeClip(dt: number) {
  if (!siegeTowns.length || !siege.engines.length || (clipT += dt) < 0.4) return;
  clipT = 0;
  for (const w of siege.clipCheck()) if (!clipLog.includes(w) && clipLog.length < 200) { clipLog.push(w); console.warn(`[공성 뚫림] ${w}`); }
}
/** 고증 대조: 게임 치수와 조사 문서 (docs/reference/fortress.md) */
const siegeAct = (kinds: EngineId[], build = false) => {
  if (!siegeTowns.length && !siegeTest().length) { toast('성을 세울 평평한 땅이 없습니다', 3); return; }
  for (const t of siegeTowns) siegeAttack(t, kinds, { build });
  const t = siegeTowns[0]; cam.lookAt(t.x, t.z); cam.setView({ distance: 110 });
  toast(`세 마을을 <b>${kinds.map((k) => ENGINES[k].name).join('·') || '불화살과 맨손'}</b>(으)로 칩니다`, 4);
};
let townAt = 0;

dev.onWar = (act) => {
  if (act.startsWith('sg:')) {
    const k = act.slice(3);
    if (k === 'scene') { const n = siegeTowns.length || siegeTest().length; const t = siegeTowns[0]; if (t) { cam.lookAt(t.x, t.z); cam.setView({ distance: 130 }); } toast(n ? `성 ${n}곳: 목책 · 토성 · 석축 읍성(옹성·치·해자)` : '성을 세울 평평한 땅이 없습니다', 4); }
    else if (k === 'next') { const t = siegeTowns[++townAt % Math.max(1, siegeTowns.length)]; if (t) { cam.lookAt(t.x, t.z); cam.setView({ distance: 110 }); } }
    else if (k === 'clip') toast(clipLog.length ? `뚫림 경고 ${clipLog.length}개: ${clipLog.slice(-3).join(' / ')}` : `뚫림 경고 0개 (무기 ${siege.engines.length}대 검사)`, 5);
    else if (k === 'make') siegeAct(['unje', 'dangcha'], true);
    else if (k === 'fire') siegeAct([]);
    else siegeAct(k.split('+') as EngineId[]);
    return;
  }
  if (campaignDebug(act)) return;
  const c = cam.target, band = (n: number, x: number, z: number, f: string) => military.spawnBand(n, x, z, f, 'podol', () => ({ ...newPerson('migrant'), sex: 'm' as const }));
  const face = (id: number, dx: number, dz: number) => { const s = state.squads.find((q) => q.id === id); if (s) { s.dirX = dx; s.dirZ = dz; } };
  const sel = selUid != null ? state.building(selUid) : undefined;
  switch (act) {
    case 'scene': {
      const a = band(10, c.x - 14, c.z, 'player'), e = band(10, c.x + 14, c.z, 'enemy');
      face(a, 1, 0); face(e, -1, 0);
      faction.attackSquad(e, a);
      toast('포졸 10 대 적 10 — 적이 다가온다. 우리 부대를 골라 적 위에서 오른쪽 클릭하면 공격', 4);
      break;
    }
    case 'flank': {
      const a = band(10, c.x - 6, c.z, 'player'), e = band(10, c.x + 6, c.z, 'enemy'), f = band(6, c.x + 6, c.z + 22, 'player');
      face(a, 1, 0); face(e, -1, 0); face(f, 0, -1);
      faction.attackSquad(e, a); faction.attackSquad(a, e); faction.attackSquad(f, e);
      toast('정면 10 대 10 + 옆에서 6명이 적의 옆구리를 친다', 4);
      break;
    }
    case 'enemy': band(10, c.x, c.z, 'enemy'); toast('적 부대 10명', 2.5); break;
    case 'waegu': {
      // 왜구 칼·창 무리 + 활잡이 (활은 뒤에서 쏜다) 대 포졸 10
      const mk = () => ({ ...newPerson('migrant'), sex: 'm' as const });
      const a = band(10, c.x - 12, c.z, 'player');
      const w = military.spawnBand(8, c.x + 12, c.z, 'enemy', 'waegu', mk), g = military.spawnBand(6, c.x + 24, c.z, 'enemy', 'waeguGung', mk);
      face(a, 1, 0); face(w, -1, 0); face(g, -1, 0);
      faction.attackSquad(w, a); faction.attackSquad(g, a); faction.attackSquad(a, w);
      toast('왜구 8 + 활잡이 6 대 포졸 10', 4);
      break;
    }
    case 'raid': {
      if (!sel) { toast('건물을 먼저 고른다', 2.5); break; }
      const e = band(8, sel.x + 22, sel.z, 'enemy');
      faction.attackBuilding(e, sel.uid);
      toast(`적 8명이 <b>${Registry.building(sel.defId).name}</b>을(를) 친다`, 3);
      break;
    }
    case 'plunder': {
      // 마을 습격: 가장 가까운 (자원이 든) 창고를 적 무리가 턴다
      const stores = state.buildings.filter((b) => b.status === 'complete' && b.store && Object.values(b.store).some((v) => (v ?? 0) >= 1));
      const tgt = sel?.store ? sel : stores.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
      if (!tgt) { toast('자원이 든 창고가 없다', 2.5); break; }
      const ang = simRandom() * Math.PI * 2;
      const e = band(6, tgt.x + Math.cos(ang) * 55, tgt.z + Math.sin(ang) * 55, 'enemy');
      faction.attackBuilding(e, tgt.uid);
      toast(`적 6명이 <b>${Registry.building(tgt.defId).name}</b>을(를) 털러 온다`, 3);
      break;
    }
    case 'alarm': alarm.force(!state.alarm); break;
    case 'bden': {
      if (bandits.den) { toast('산채가 이미 있다', 2.5); break; }
      (state.bandits ??= { next: 0, seed: 1 }).next = 0;
      if (!bandits.found()) toast('산채 자리를 못 찾았다', 2.5);
      break;
    }
    case 'braid': toast(`도적: ${bandits.tryRaid(true)}`, 4); break;
    case 'bgo': { const b = bandits.denBuilding(); if (!b) { toast('산채가 없다', 2.5); break; } select(b.uid); cam.lookAt(b.x, b.z); cam.setView({ distance: 40 }, true); break; }
    case 'bhp0': { const b = bandits.denBuilding(); if (b) combat.setHp(b, 0); else toast('산채가 없다', 2.5); break; }
    case 'bstat': {
      const d = bandits.den, B = state.bandits;
      toast(d ? `산채 도적 ${d.men.toFixed(1)}명 (한도 ${bandits.cap().toFixed(1)}) · 습격 ${d.raids.length} · 다음 습격 ${((d.nextRaid - state.time) * 24).toFixed(1)}시간 뒤 · 간격 ${bandits.interval().toFixed(2)}일 · 한 번에 ${bandits.raidSize()}명<br>지난 판단: ${d.note ?? '-'}<br>약탈품: ${lootText(d.loot) || '없음'}`
        : `산채 없음 · ${B ? ((B.next - state.time) * 24).toFixed(1) + '시간 뒤 세움' : '시작 전'}`, 7);
      break;
    }
    case 'wraid': {
      if (!waegu.coastal) { toast('이 지역은 바다가 닿지 않아 왜구가 오지 않는다', 3); break; }
      if (!state.threats.waegu) { toast('왜구가 꺼져 있다 (AI 칸에서 켠다)', 3); break; }
      toast(`왜구: ${waegu.tryRaid(true)}`, 4);
      break;
    }
    case 'wgo': {
      const p = waegu.shipPose();
      if (!p) { toast('와 있는 왜선이 없다', 2.5); break; }
      cam.lookAt(p[0], p[1]); cam.setView({ distance: 70 }, true);
      break;
    }
    case 'wbye': waegu.dismiss(); toast('왜구를 거두었다', 2); break;
    case 'hp30': case 'hp0':
      if (!sel || sel.status !== 'complete') { toast('다 지은 건물을 먼저 고른다', 2.5); break; }
      combat.setHp(sel, act === 'hp30' ? 0.3 : 0);
      break;
    case 'clear': {
      const gone = new Set(state.units.filter((u) => u.role === 'warrior' && u.faction && u.faction !== 'player').map((u) => u.id));
      state.units = state.units.filter((u) => !gone.has(u.id));
      state.squads = state.squads.filter((s) => (s.faction ?? 'player') === 'player' || (s.members = s.members.filter((id) => !gone.has(id))).length);
      toast(`적 ${gone.size}명을 지웠다`, 2.5);
      break;
    }
    case 'morale':
      for (const s of state.squads) if ((s.faction ?? 'player') !== 'player') for (const id of s.members) { const u = state.unit(id); if (u?.soldier) u.soldier.morale = 0.5; }
      break;
  }
};
dev.onEdu = (act, on) => {
  const studs = state.buildings.flatMap((b) => b.school?.students ?? []).map((id) => state.unit(id)).filter((u): u is UnitStateData => !!u);
  switch (act) {
    case 'study': for (const u of studs) u.study = (u.study ?? 0) + 30; toast(`학생 ${studs.length}명 학업 +30`, 2.5); break;
    case 'graduate': for (const u of studs) school.graduate(u); if (!studs.length) toast('서당 학생이 없다', 2.5); break;
    case 'exam': exams.open(true); break;
    case 'pass': exams.forcePass = !!on; toast(on ? '잡과 모두 합격 켬' : '잡과 모두 합격 끔', 2); break;
    case 'hyangri': offices.arriveNow(); break;
  }
};
dev.onClassForce = (to) => {
  const id = plotPanel.shown;
  const h = id != null ? homes.ofPlot(id) : undefined;
  if (!h) { toast('가구 부지를 먼저 고른다', 2.5); return; }
  classes.setClass(h, to);
};
(window as unknown as Record<string, unknown>).landTest = landTest;
(window as unknown as Record<string, unknown>).gentryTest = gentryTest;
// ── 로비 배경 마을 ─────────────────────
/** 모양을 둘레로 옮겨 가며 지형·점유가 받아 주는 첫 자리에 완공 상태로 세운다 */
function placeDone(defId: string, x: number, z: number, rot: number, seed: number): BuildingState | null {
  const def = Registry.building(defId);
  const variantId = pickVariant(def, mulberry32(seed)()).id;
  for (let r = 0; r <= 40; r += 2) for (let k = 0, n = Math.max(1, r * 3); k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const fp = occupancy.footprint(def, variantId, seed, x + Math.cos(a) * r, z + Math.sin(a) * r, rot);
    const ev = occupancy.evaluate(fp, -1, { podium: true });
    if (!ev.ok) continue;
    const b = build(defId, variantId, seed, fp, ev.baseY, ev.podium);
    construction.skipTo(b, 99);
    return b;
  }
  return null;
}
/**
 * 로비 배경: 강가 평지에 굽은 흙길 + 길 따라 초가집 부지·밭 (data/lobby 순서) + 길 끝에 기와 건물 + 우물 + 담장.
 * 집마다 한 가구씩 들어와 마을 안을 오간다. 화면 입력은 받지 않는다.
 */
let lobbyCenter: [number, number] = [0, 0];
function lobbyScene() {
  const V = LOBBY.village;
  cam.input = false;
  renderer.domElement.style.pointerEvents = 'none';
  state.time = Math.floor(state.time) + 0.36;
  const z0 = 0;
  let cx = terrain.riverX(z0) + LOBBY.riverOffset, cz = z0;
  const curve = (x: number, z: number): [number, number][] => [[x - 50, z - 6], [x - 24, z + 14], [x, z + 6], [x + 26, z - 12], [x + 52, z - 2]];
  let ctrl: [number, number][] | null = null;
  for (let r = 0; r <= 10 && !ctrl; r++) for (let k = 0; k < Math.max(1, r * 8) && !ctrl; k++) {
    const a = (k / Math.max(1, r * 8)) * Math.PI * 2, x = cx + Math.cos(a) * r * 12, z = cz + Math.sin(a) * r * 12;
    if (roadNet.plan(curve(x, z), 'medium').ok) { ctrl = curve(x, z); cx = x; cz = z; }
  }
  lobbyCenter = [cx, cz];
  if (ctrl) {
    const ids = roadNet.commit(ctrl, 'medium');
    const houses: { pid: number; k: number }[] = [];
    let k = 0;
    for (const id of ids) {
      const e = roadNet.edge(id);
      if (!e) continue;
      const L = roadNet.length(e);
      for (const side of [1, -1]) for (const d of plots.drafts(id, 2, L - 2, side, V.plotDepth, 'commoner', V.plotWidth)) {
        if (!d.ok) continue;
        const type = V.plotPattern[k % V.plotPattern.length];
        const p = plots.create(type, d);
        if (type === 'commoner') houses.push({ pid: p.id, k });
        k++;
      }
    }
    const def = Registry.building('choga_house');
    const variants = def.variants?.map((v) => v.id) ?? ['ilja'];
    for (const { pid, k } of houses) {
      const p = plots.plot(pid)!;
      const variantId = variants[k % variants.length];
      const fp0 = occupancy.footprint(def, variantId, 300 + k, 0, 0, 0);
      const [fx, fz] = plots.frontDir(p);
      const n = fp0.layout.entrance.n;
      const rot = Math.atan2(fx, fz) - Math.atan2(n[0], n[1]);
      const [ox, oz] = PlotRenderer.center(p);
      for (const [x, z] of samplesIn(p.poly, 1).sort((a, b) => Math.hypot(a[0] - ox, a[1] - oz) - Math.hypot(b[0] - ox, b[1] - oz))) {
        const fp = occupancy.footprint(def, variantId, 300 + k, x, z, rot);
        const ev = occupancy.evaluate(fp);
        if (!ev.ok || plots.fit(fp).plot?.id !== pid) continue;
        const b = build('choga_house', variantId, 300 + k, fp, ev.baseY);
        b.plot = pid;
        construction.skipTo(b, 99);
        break;
      }
      setWall(p, k % V.stonewallEvery === V.stonewallEvery - 1 ? 'stonewall' : 'fence');
    }
    // 마을 북쪽(산 쪽)에 기와 건물 (남쪽 = 마을을 보게), 길 가운데 옆에 우물
    V.tiled.forEach((id, i) => {
      const [ox, oz] = V.tiledAt[i % V.tiledAt.length];
      placeDone(id, cx + ox, cz + oz, 0, 500 + i);
    });
    placeDone('well', ctrl[2][0] + 6, ctrl[2][1] - 9, 0, 600);
    walls.completeAll();
    for (const { pid } of houses) { const p = plots.plot(pid); if (p && homes.houses(p).length) homes.settle(p); }
    game.bus.emit('plots:changed', { id: 0 });
  }
  cam.lookAt(cx, cz - LOBBY.camera.lookAhead);
  cam.setView({ distance: LOBBY.camera.distance, pitch: LOBBY.camera.pitch, yaw: 0 }, true);
  const newGame = (lobbyHooks.newGame = () => {
    lobby.hide();
    if (!regionSel) regionSel = new RegionSelect({
      onBack: () => { regionSel?.hide(); lobby.show(); },
      onStart: startNew,
    });
    regionSel.show();
  });
  const lobby = new Lobby({
    onNew: newGame,
    onLoad: (slot) => void bootSlot(slot),
    regionName,
    tools: slotTools,
  });
  let regionSel: RegionSelect | null = null;
  // 설정에서 로비 배경을 바꾸면 그 배경으로 다시 연다
  onSettings(() => { if (lobbyKind() === 'ink') reboot({}); });
}
let lobbyT = 0;
/** 로비 카메라: 마을을 천천히 돌며 다가갔다 물러난다. 낮이 이어지게 시각을 되돌린다 */
function lobbyFrame(dt: number) {
  lobbyT += dt;
  const C = LOBBY.camera;
  cam.lookAt(lobbyCenter[0], lobbyCenter[1] - C.lookAhead);
  cam.setView({ yaw: Math.sin((lobbyT / C.yawPeriod) * Math.PI * 2) * C.yawSwing, distance: C.distance + Math.sin((lobbyT / C.breathePeriod) * Math.PI * 2) * C.breathe });
  if (state.clock > 0.7) state.time -= 0.34;
}
dev.onOccTest = () => {
  const r = occTest();
  dev.setPerf(`부지 ${r.plots} · 집 ${r.placed}`);
};
/** 배치 판정 시간: 카메라 주변 무작위 자리 200곳에서 (몸채·처마 점유 + 부지 규칙) */
function placementPerf() {
  const def = Registry.building('choga_house');
  const rnd = mulberry32(5);
  const t0 = performance.now();
  const N = 200;
  for (let i = 0; i < N; i++) {
    const x = cam.target.x + (rnd() - 0.5) * 120, z = cam.target.z + (rnd() - 0.5) * 120;
    const fp = occupancy.footprint(def, 'giyeok', 1, x, z, rnd() * Math.PI * 2);
    occupancy.evaluate(fp);
    plots.fit(fp);
  }
  const ms = (performance.now() - t0) / N;
  return { ms, buildings: state.buildings.length, plots: plots.plots.length, walls: plots.plots.filter((p) => p.wall.type !== 'none').length };
}
dev.onPerf = () => {
  const r = placementPerf();
  dev.setPerf(`판정 ${r.ms.toFixed(3)}ms/회 · 건물 ${r.buildings} · 부지 ${r.plots} · 담장 ${r.walls}`);
};
dev.onWallsDone = () => walls.completeAll();
dev.onCouple = () => {
  const id = plotPanel.shown;
  if (id == null) { labels.flash('<b>부지를 먼저 고르세요</b>', 'warn', cam.target.clone(), 1.6); return; }
  plotPanel.onCouple(id);
};

// ── 둥근 단추와 선택 창의 연결 ────────────────
/** 켜고 끄는 보기 (지도 > 보기) */
const VIEWS: Record<string, (on: boolean) => void> = {
  land: (on) => { setEcoOverlay('land', on); ecoAuto = false; }, fish: (on) => { setEcoOverlay('water', on); waterAuto = false; },
  river: (on) => waterView?.set(on), vein: (on) => { setVeinOverlay(on); veinAuto = false; },
  owner: (on) => { landArt.overlay = on; }, plots: (on) => { plotView.setOverlay(on); plotLabels(); },
};
/** 선택 창의 항목 하나를 고른다 ('도구:종류') */
function pick(id: string) {
  const at = id.indexOf(':'), kind = id.slice(0, at), v = id.slice(at + 1);
  if (kind === 'view') { const on = !pickWin.isOn(id); VIEWS[v](on); pickWin.setOn(id, on); return; }
  if (kind === 'map') { openMenu(null); campaignMap.show(); return; }
  if (id === pickWin.active) { dropTools(); return; }
  if (kind === 'building') {
    select(null);
    const role = Registry.building(v).role;
    // 나루는 양쪽 물가를 찍는 도구로
    dropTools();
    if (role.type === 'ferry') ferryTool.start(role.boat); else placer.start(v);
    return;
  }
  dropTools();
  if (kind === 'road') roadTool.start(v as RoadMode);
  else if (kind === 'bridge') bridgeTool.start(v as BridgeMode);
  else if (kind === 'plot') plotTool.start(v as PlotTypeId);
  else if (kind === 'earth') earthTool.start(v as EarthMode);
  else if (kind === 'fort') fortTool.start(v as FortMode);
}
pickWin.onPick = pick;
pickWin.onQuit = () => dropTools();
pickWin.have = (r) => stock.availableTotal(r);
/** 못 짓는 까닭: 연구 · 먼저 지을 건물 · 개수 */
pickWin.lockOf = (i) => {
  if (!researched(i.tech)) return `발전표에서 '${techName(i.tech!)}'을(를) 먼저 연구해야 한다`;
  if (!i.id.startsWith('building:')) return '';
  const d = Registry.building(i.id.slice(9)), nb = d.nearBuilding;
  if (!nb) return '';
  const up = state.buildings.filter((b) => b.defId === nb.defId && !b.faction).length, n = state.buildings.filter((b) => b.defId === d.id && !b.faction).length;
  return !up ? `${nb.label}을(를) 먼저 지어야 한다` : n >= up * nb.perParent ? `${nb.label} 하나에 ${nb.perParent}곳까지` : '';
};
/** 둥근 단추의 창은 한 번에 하나만 (다시 누르거나 Esc로 닫는다) */
let opened: DockId | null = null, turning = false;
function openMenu(id: DockId | null, tab?: BookTab) {
  if (turning) return;
  turning = true;
  if (id !== opened) dropTools();
  opened = id;
  pickWin.open(id === 'road' || id === 'build' || id === 'map' ? id : null);
  settingsPanel.toggle(id === 'gear');
  book.toggle(id === 'book', tab);
  if (id) { notices.toggle(false); researchPanel.toggle(false); }
  dock.setOpen(id);
  turning = false;
}
const toggleMenu = (id: DockId) => { if (opened === id) { dropTools(); openMenu(null); } else openMenu(id); };
dock.onPick = toggleMenu;
settingsPanel.onShow = (on) => { if (on) openMenu('gear'); else if (opened === 'gear') openMenu(null); };
book.onClose = () => openMenu(null);
book.techName = techName;
/** 발전표 · 지난 소식은 사전 위쪽 단추와 글쇠가 같은 곳으로 (다른 창은 닫는다) */
const openResearch = (on = !researchPanel.open) => { openMenu(null); notices.toggle(false); researchPanel.toggle(on); };
const openNews = (on = !notices.open) => { openMenu(null); notices.toggle(on); };
book.onResearch = () => openResearch(true);
book.onNews = () => openNews(true);
notices.onUnread = (on) => { dock.setNew('book', on); book.setNews(on); };
/** 답을 기다리는 서찰 수 (지도 단추와 팔도 지도 카드) */
function setLetters(n: number) { dock.setDot('map', n); pickWin.setBadge('map:korea', n); }

// ── 입력 ─────────────────────────────
/**
 * 입력 모드 (한 곳에서 판정): 도구·편집·끌기·창이 켜져 있으면 그 모드가 클릭을 받는다.
 * 기본 모드 = 건물·부지 고르기와 카메라. Esc → resetInput()으로 어떤 모드든 기본으로.
 * 디버그(F3) '입력' 줄에 지금 모드가 보인다.
 */
type InputMode = 'default' | 'land' | 'place' | 'road' | 'fort' | 'plot' | 'pit' | 'area' | 'gate' | 'plotEdit' | 'squad' | 'squadDrag' | 'research' | 'menu';
function inputMode(): InputMode {
  if (pause.isOpen || dialogOpen()) return 'menu';
  if (researchPanel.open) return 'research';
  if (placer.active) return 'place';
  if (roadTool.active || bridgeTool.active || ferryTool.active) return 'road';
  if (fortTool.active || earthTool.active) return 'fort';
  if (plotTool.active) return 'plot';
  if (pitTool.active) return 'pit';
  if (areaTool.active) return 'area';
  if (landTool.active) return 'land';
  if (gatePlot != null || gateDrag) return 'gate';
  if (plotEdit.dragging) return 'plotEdit';
  if (squadUi.dragging) return 'squadDrag';
  if (squadUi.active) return 'squad';
  return 'default';
}
const TOOLS = { place: placer, road: roadTool, bridge: bridgeTool, ferry: ferryTool, fort: fortTool, earth: earthTool, plot: plotTool, pit: pitTool, area: areaTool, land: landTool };
/** 도구는 한 번에 하나: 켜려는 것(keep) 말고는 모두 끈다 */
function dropTools(keep?: keyof typeof TOOLS) {
  for (const k of Object.keys(TOOLS) as (keyof typeof TOOLS)[]) if (k !== keep && TOOLS[k].active) TOOLS[k].cancel();
  if (gatePlot != null) { plotPanel.gateMode = false; gatePlot = null; }
  gateDrag = false;
}
function resetInput() {
  dropTools();
  plotEdit.release();
  squadUi.cancel();
  researchPanel.toggle(false);
  down = null; rdown = null;
}

const setSpeed = (s: number) => { game.speed = s; hud.setSpeed(s); };
hud.onSpeed = setSpeed;
let lastSpeed = 1;
window.addEventListener('keyup', (e) => { if (e.key === 'Shift') roadTool.key(e); plotTool.modKey(e); placer.keyup(e); });
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (IN_LOBBY) return;
  const esc = isKey(e, 'escape');
  // 멈춤 메뉴·대화 상자가 떠 있으면 Esc만 (맨 위 상자부터 닫는다)
  if (pause.isOpen || dialogOpen()) { if (esc) pause.toggle(); return; }
  if (campaignMap.on && (!world || esc || isKey(e, 'map'))) { if (esc || isKey(e, 'map')) { e.preventDefault(); campaignMap.hide(); } return; }
  if (esc) {
    // 어떤 도구든 Esc 한 번이면 기본 모드로 → 떠 있는 창 닫기 → 고른 것 풀기 → 멈춤 메뉴
    if (inputMode() !== 'default') resetInput();
    else if (opened || notices.open) { openMenu(null); notices.toggle(false); }
    else if (buildings.selected != null || plotPanel.shown != null || fortPanel.shown != null || bridgePanel.shown != null) { select(null); selectPlot(null); selectFort(null); selectBridge(null); }
    else pause.toggle();
    return;
  }
  if (pitTool.key(e) || areaTool.key(e) || roadTool.key(e) || bridgeTool.key(e) || ferryTool.key(e) || fortTool.key(e) || earthTool.key(e) || plotTool.key(e) || placer.key(e)) return;
  if (isKey(e, 'map') && cp) campaignMap.show();
  else if (isKey(e, 'variant')) e.preventDefault();
  else if (isKey(e, 'pause')) { e.preventDefault(); if (game.speed) { lastSpeed = game.speed; setSpeed(0); } else setSpeed(lastSpeed); }
  else if (isKey(e, 'speed1')) setSpeed(FRAME.speeds[0]);
  else if (isKey(e, 'speed2')) setSpeed(FRAME.speeds[1]);
  else if (isKey(e, 'speed3')) setSpeed(FRAME.speeds[2]);
  else if (isKey(e, 'help')) openMenu(opened === 'book' && book.showing === 'keys' ? null : 'book', 'keys');
  else if (isKey(e, 'menuRoad')) toggleMenu('road');
  else if (isKey(e, 'menuBuild')) toggleMenu('build');
  else if (isKey(e, 'menuMap')) toggleMenu('map');
  else if (isKey(e, 'menuGear')) toggleMenu('gear');
  else if (isKey(e, 'news')) openNews();
  else if (isKey(e, 'research')) openResearch();
  else if (isKey(e, 'allSquads')) { e.preventDefault(); squadUi.selectAll(); }
  else if (isKey(e, 'debug')) { e.preventDefault(); setSetting('showDebug', !debug.el.classList.toggle('hidden')); }
  else if (isKey(e, 'dev')) { e.preventDefault(); setSetting('showDev', !dev.el.classList.toggle('hidden')); }
});
/** Esc 메뉴: 열려 있는 동안 게임을 멈추고 카메라 입력을 막는다 */
let pausedSpeed = 1;
const pause = new PauseMenu({
  onOpen() { pausedSpeed = game.speed; setSpeed(0); cam.input = false; },
  onClose() { setSpeed(pausedSpeed); cam.input = true; },
  onSave: saveToSlot,
  onLoad: (slot) => void bootSlot(slot),
  tools: slotTools,
  onLobby: () => reboot({}),
  dirty: () => state.time - savedAt > 0.01,
  regionName,
});

let down: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  down = { x: e.clientX, y: e.clientY };
  if (mapView()) return;
  const gp = cam.pickGround(e.clientX, e.clientY);
  // 구덩이 핸들·안쪽 / 벌목 구역 원
  if (gp && pitTool.press(gp.x, gp.z)) down = null;
  else if (gp && areaTool.press(gp.x, gp.z)) down = null;
  // 철거: 누르는 순간 자르고 끌기 시작
  else if (roadTool.press(e.shiftKey)) down = null;
  // 부지: 누르고 길을 따라 끌기 → 놓고 깊이 → 클릭
  else if (plotTool.press()) down = null;
  // 문 옮기기: 담장 가까이 눌러 끌기
  else if (gatePlot != null && dragGate(e.clientX, e.clientY, true)) down = null;
  // 부지 고치기: 고른 부지의 핸들
  else if (gatePlot == null && !placer.active && !roadTool.active && !bridgeTool.active && !ferryTool.active && !fortTool.active && !earthTool.active && !plotTool.active && !landTool.active && plotPanel.shown != null) {
    const g = cam.pickGround(e.clientX, e.clientY);
    if (g && plotEdit.press(plotPanel.shown, g.x, g.z)) down = null;
  }
  // 부대 상자 고르기 (도구가 없을 때)
  if (down && !placer.active && !roadTool.active && !bridgeTool.active && !ferryTool.active && !fortTool.active && !earthTool.active && !plotTool.active && !pitTool.active && !areaTool.active && !landTool.active && gatePlot == null) squadUi.boxStart(e.clientX, e.clientY);
});
function dragGate(cx: number, cy: number, start: boolean): boolean {
  const p = gatePlot != null ? plots.plot(gatePlot) : undefined;
  const g = cam.pickGround(cx, cy);
  if (!p || !g || p.wall.type === 'none') return false;
  const r = walls.nearestS(p, g.x, g.z);
  if (start && r.d > WALL_RULES.gatePick) return false;
  gateDrag = true;
  if (Math.abs(r.s - p.wall.gate) > 0.25) faction.moveGate(p.id, r.s);
  return true;
}
window.addEventListener('mouseup', (e) => { if (e.button === 0) { pitTool.release(); areaTool.release(); roadTool.release(); plotTool.release(); plotEdit.release(); gateDrag = false; } });
let rdown: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 2 && !mapView()) { rdown = { x: e.clientX, y: e.clientY }; squadUi.rightDown(e.clientX, e.clientY); } });
renderer.domElement.addEventListener('mouseup', (e) => {
  if (mapView()) {
    // 지도 보기: 누른 곳으로 내려간다
    if (e.button === 0 && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) { const g = cam.pickGround(e.clientX, e.clientY); if (g) descend(g.x, g.z); }
    down = null; rdown = null; return;
  }
  // 고른 부대: 오른쪽 클릭 = 이동 · 끌기 = 앞줄 폭·방향
  if (e.button === 2 && squadUi.rightUp(e.clientX, e.clientY, e.ctrlKey)) { rdown = null; return; }
  if (e.button === 0 && squadUi.boxEnd(e.clientX, e.clientY, e.shiftKey)) { down = null; return; }
  if (e.button === 2 && rdown) {
    // 우클릭(끌지 않음): 부지 그리는 중이면 마지막 점 취소, 아니면 배치 취소
    if (Math.hypot(e.clientX - rdown.x, e.clientY - rdown.y) < 5 && !landTool.undo() && !plotTool.undo() && !fortTool.undo() && !earthTool.undo()) dropTools();
    rdown = null;
    return;
  }
  if (e.button !== 0 || !down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 5) return;
  if (landTool.active) {
    const g = cam.pickGround(e.clientX, e.clientY);
    if (g) landTool.click(g.x, g.z);
    return;
  }
  if (pitTool.active || areaTool.active) {
    const g = cam.pickGround(e.clientX, e.clientY);
    if (g && pitTool.active) pitTool.click(g.x, g.z);
    else if (g) areaTool.click(g.x, g.z);
    return;
  }
  if (roadTool.active) { roadTool.click(); return; }
  if (bridgeTool.active) { bridgeTool.click(); return; }
  if (ferryTool.active) { ferryTool.click(); return; }
  if (fortTool.active) { fortTool.click(); return; }
  if (earthTool.active) { earthTool.click(); return; }
  if (placer.active) { placer.click(e.shiftKey); return; }
  if (squadUi.active && !e.shiftKey) squadUi.selected.clear();
  const p = cam.pickGround(e.clientX, e.clientY);
  const uid = p ? buildings.pick(p.x, p.z, state.buildings) : null;
  select(uid);
  // 건물이 아니면 다리 → 성벽 → 부지
  const br = uid == null && p ? bridges.at(p.x, p.z, 0.6) : null;
  selectBridge(br?.id ?? null);
  const fl = uid == null && !br && p ? fortTool.pick(p.x, p.z) : null;
  selectFort(fl?.line.id ?? null);
  selectPlot(uid == null && !br && !fl && p ? plots.plotAt(p.x, p.z)?.id ?? null : null);
});

renderer.domElement.addEventListener('dblclick', () => { roadTool.dblclick(); bridgeTool.dblclick(); fortTool.dblclick(); });

const resize = () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  cam.resize(window.innerWidth, window.innerHeight);
};
window.addEventListener('resize', resize);
resize();

let hover = '-';
renderer.domElement.addEventListener('mousemove', (e) => {
  if (mapView()) return;
  const p = cam.pickGround(e.clientX, e.clientY);
  placer.pointer(e.clientX);
  placer.move(p);
  pitTool.move(p);
  areaTool.move(p);
  landTool.pointer(e.clientX, e.clientY);
  landTool.move(p);
  roadTool.move(p, e.shiftKey);
  bridgeTool.move(p);
  ferryTool.move(p);
  fortTool.move(p);
  earthTool.move(p);
  plotTool.move(p, { shift: e.shiftKey, alt: e.altKey });
  ecoView.pointer(p?.x ?? null, p?.z ?? null, e.clientX, e.clientY);
  veinView.pointer(p?.x ?? null, p?.z ?? null, e.clientX, e.clientY);
  waterView?.pointer(p?.x ?? null, p?.z ?? null, e.clientX, e.clientY);
  if (gateDrag && e.buttons & 1) dragGate(e.clientX, e.clientY, false);
  if (e.buttons & 1) squadUi.boxMove(e.clientX, e.clientY);
  if (plotEdit.dragging && p) plotEdit.move(p.x, p.z, e.altKey);
  hover = p
    ? `${p.x.toFixed(1)}, ${p.z.toFixed(1)} · 높이 ${terrain.heightAt(p.x, p.z).toFixed(1)} · 경사 ${terrain.slopeAt(p.x, p.z).toFixed(2)}${terrain.isWater(p.x, p.z) ? ' · 물' : ''}`
    : '-';
});

// HUD: 창고 수량 + (생산 건물 임시 저장량) + 하루 증감 · 툴팁(어디서 생산·소비, 창고별, 예약) · 부족하면 깜빡임
let bufAcc = 1;
function hudShortages(): Set<string> {
  // 건설 현장이 기다리는 자원 (모자란데 창고에도 꺼낼 게 없음)
  const out = new Set<string>();
  for (const b of state.buildings) {
    if (b.status === 'complete') continue;
    for (const [r, m] of Object.entries(construction.missing(b)) as [ResourceId, number][]) {
      if (m - stock.resv.incoming(b.uid, r) > 0.5 && stock.availableTotal(r) < 0.5 && (b.status === 'stalled' || !crew.autoSupply)) out.add(r);
    }
  }
  return out;
}
function bName(uid: number) {
  const b = state.building(uid);
  return b ? Registry.building(b.defId).name : uid < 0 ? '마을' : '(철거됨)';
}
/** 식량 툴팁: 종류별 창고·임시 저장, 최근 하루 생산·소비, 하루 먹는 양, 버티는 날 */
function foodTip(): string {
  const rows = (list: [string, string][], cls = '') => list.map(([a, b]) => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`).join('');
  let total = 0;
  const kinds = FOOD_KINDS.map((k) => {
    const r = RES_BY_ID[k];
    const s = stock.total(k), buf = stock.buffered(k), d = stock.ledger.dayDelta(k);
    total += s;
    return [r.name, `${Math.floor(s)}${buf >= 1 ? ` (+${Math.floor(buf)})` : ''} · +${d.produced.toFixed(1)} / −${d.consumed.toFixed(1)}`] as [string, string];
  });
  const fstores = stock.stores().filter((b) => stock.takes(b, 'rice') || FOOD_KINDS.some((k) => (b.store?.[k] ?? 0) >= 1)).map((b) => [
    `${Registry.building(b.defId).name} #${b.uid}${stock.takes(b, 'rice') ? (stock.hasRealStore('food') ? '' : ' (임시 보관)') : ' (옮길 것)'}`,
    FOOD_KINDS.map((k) => `${RES_BY_ID[k].name} ${Math.floor(b.store?.[k] ?? 0)}`).join(' · ')] as [string, string]);
  const need = foodSys.dailyNeed();
  const days = need > 0 ? total / need : Infinity;
  const fed = state.households.filter((h) => (h.hunger ?? 0) > 0.05).length;
  return `<h4>식량</h4>
    <div class="sec">쌀·생선·고기를 가구가 골고루 나눠 먹는다 (여러 가지를 먹으면 만족도가 오른다)</div>
    <div class="sec">종류별: 창고 (+생산 건물) · 최근 하루 생산 / 소비</div>${rows(kinds)}
    <div class="sec">식량 보관 (${stock.hasRealStore('food') ? '가구는 가까운 식량 창고에서 가져간다' : '식량 창고 없음 — 관아가 임시로 맡는다'})</div>${rows(fstores.length ? fstores : [['보관할 곳 없음', '-']])}
    <div class="sec">하루 먹는 양 ${need.toFixed(1)} (가구 ${state.households.length})</div>
    ${rows([['창고 식량으로 버티는 날', Number.isFinite(days) ? `${days.toFixed(1)}일` : '-'], ['굶는 가구', `${fed}`]], fed ? 'minus' : '')}`;
}
/** 광석 툴팁: 종류별 창고·광산 더미·최근 하루 채광, 광맥 남은 양 */
function oreTip(): string {
  const rows = (list: [string, string][], cls = '') => list.map(([a, b]) => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`).join('');
  const kinds = ORE_ORDER.map((o) => {
    const res = ORES[o].resource, s = stock.total(res), buf = stock.buffered(res), d = stock.ledger.dayDelta(res);
    return [`${ORES[o].name} 광석`, `${Math.floor(s)}${buf >= 1 ? ` (+${Math.floor(buf)})` : ''} · 하루 +${d.produced.toFixed(1)}`] as [string, string];
  });
  const veins = state.veins.map((v) => [`${ORES[v.ore].name} 광맥 #${v.id}`, `${Math.floor(v.left)} / ${v.max} · ${veinBand(v.left, v.max)}`] as [string, string]);
  return `<h4>광석</h4>
    <div class="sec">광산에서 캔다 · 쓰는 곳: 아직 없음 (제련은 나중에)</div>
    <div class="sec">종류별: 창고 (+광산 더미) · 최근 하루 채광</div>${rows(kinds)}
    <div class="sec">광맥 (남은 매장량 — 다하면 다시 생기지 않는다)</div>${rows(veins.length ? veins : [['광맥 없음', '-']])}`;
}
hud.tipFor = (id) => {
  if (id === 'food') return foodTip();
  if (id === 'ore') return oreTip();
  const r = RES_BY_ID[id as ResourceId];
  if (!r) return '';
  const res = id as ResourceId;
  const day = stock.ledger.dayDelta(res);
  const rows = (list: [string, string][], cls = '') => list.map(([a, b]) => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`).join('');
  // 이 분류를 받는 창고만 (관아는 임시 보관일 때만, 남아 있는 다른 분류는 '옮길 것'으로)
  const stores = stock.stores().filter((b) => stock.takes(b, res) || (b.store?.[res] ?? 0) >= 1).map((b) => [
    `${Registry.building(b.defId).name} #${b.uid}${stock.takes(b, res) ? (storageOf(Registry.building(b.defId))?.type !== 'storage' ? ' (임시 보관)' : '') : ' (옮길 것)'}`,
    `${Math.floor(b.store?.[res] ?? 0)}${stock.takes(b, res) ? ` / ${stock.capOf(b, res)}` : ''}`] as [string, string]);
  const cat = categoryOf(res);
  const bufs = state.buildings.filter((b) => (b.buffer?.[res] ?? 0) >= 1).map((b) => [`${bName(b.uid)} 임시 저장`, `${Math.floor(b.buffer![res]!)}`] as [string, string]);
  const flows = stock.ledger.breakdown(res);
  const prod = flows.filter((f) => f.amt > 0).slice(0, 5).map((f) => [`${bName(f.uid)} · ${f.why}`, `+${f.amt.toFixed(1)}`] as [string, string]);
  const cons = flows.filter((f) => f.amt < 0).slice(0, 5).map((f) => [`${bName(f.uid)} · ${f.why}`, `${f.amt.toFixed(1)}`] as [string, string]);
  const rv = stock.resv.summary(res);
  return `<h4>${r.name}</h4>
    <div class="sec">얻는 곳: ${r.source} · 쓰는 곳: ${r.use}</div>
    <div class="sec">${CATEGORY_NAME[cat]} 보관 (${cat === 'food' ? '식량 창고' : '자재 창고'}${stock.hasRealStore(cat) ? '' : ' 없음 — 관아가 임시로 맡는다'})</div>${rows(stores.length ? stores : [['보관할 곳 없음', '-']])}
    ${bufs.length ? `<div class="sec">생산 건물 (창고로 나르기 전)</div>${rows(bufs)}` : ''}
    <div class="sec">최근 하루 생산 +${day.produced.toFixed(1)}</div>${rows(prod, 'plus')}
    <div class="sec">최근 하루 소비 −${day.consumed.toFixed(1)}</div>${rows(cons, 'minus')}
    <div class="sec">예약: 꺼내러 가는 중 ${rv.take.toFixed(1)} · 들어올 예정 ${rv.put.toFixed(1)}</div>`;
};
let menuN = 0;
function updateBufferHud(dt: number) {
  if ((bufAcc += dt) < 0.25) return;
  bufAcc = 0;
  const pop = homes.totals();
  hud.setPopulation(pop.residents, pop.cap, state.units.filter((u) => u.role === 'gather' || u.role === 'haul' || u.role === 'build' || u.role === 'farm').length);
  const short = hudShortages();
  for (const r of RESOURCES) {
    hud.setResource(r.id, stock.total(r.id));
    const buf = stock.buffered(r.id);
    hud.setExtra(r.id, buf >= 1 ? `(+${Math.floor(buf)})` : '');
    const d = stock.ledger.dayDelta(r.id);
    hud.setDelta(r.id, d.produced - d.consumed);
    hud.setShort(r.id, short.has(r.id));
  }
  let ft = 0, fb = 0, fd = 0;
  for (const k of FOOD_KINDS) { ft += stock.total(k); fb += stock.buffered(k); const d = stock.ledger.dayDelta(k); fd += d.produced - d.consumed; }
  hud.setResource('food', ft);
  hud.setExtra('food', fb >= 1 ? `(+${Math.floor(fb)})` : '');
  hud.setDelta('food', fd);
  hud.setShort('food', FOOD_KINDS.some((k) => short.has(k)));
  let ot = 0, ob = 0, od = 0;
  for (const k of ORE_KINDS) { ot += stock.total(k); ob += stock.buffered(k); const d = stock.ledger.dayDelta(k); od += d.produced - d.consumed; }
  hud.setResource('ore', ot);
  hud.setExtra('ore', ob >= 1 ? `(+${Math.floor(ob)})` : '');
  hud.setDelta('ore', od);
  hud.refreshTip();
  if ((menuN = (menuN + 1) % 4) === 0) pickWin.refresh();
}

/** 날짜·시각 (하루 = data/daynight DAY.length 초, 30일 = 한 철) */
let dayShown = -1;
hud.clock = () => `${clockText(state.clock)} · ${isNight(state.clock) ? '밤' : '낮'}`;
hud.realSpeed = () => game.pace;
function updateClock() {
  const d = Math.floor(state.time);
  if (d !== dayShown) { dayShown = d; hud.setDay(d); }
}
// ── 한반도 한 장: 확대·축소에 따라 지도 보기로 ──
/** 지도에서 고른 곳으로 내려간다 (고을 좌표) */
function descend(x: number, z: number) { cam.ease = 2.6; cam.lookAt(x, z); cam.setView({ distance: KOREA.map.landDistance, pitch: 0.72 }); }
/** 지도 보기인가 (건물·사람을 고르거나 짓지 않는다) */
const mapView = () => cam.mapBlend > 0.4;
function setupOpenView(k: KoreaScene, w: OpenWorld) {
  const { ox, oz } = w.home, H = terrain.homeHalf;
  k.tiles.ground = w.terrain;
  k.mini.el.classList.add('in-game');
  ui.prepend(k.labels.el);
  frame.prepend(k.mini.el);
  // 고을 둘레의 숲은 자원으로 그린다. 그 밖은 화면용 — 건물·길이 놓이면 치운다
  const home = (x: number, z: number) => Math.abs(x - ox) < H && Math.abs(z - oz) < H;
  k.nature.skip = (x, z, s) => x >= ox - H && z >= oz - H && x + s <= ox + H && z + s <= oz + H;
  // 다른 고을: 간추린 셈의 건물·사람을 제자리에
  const tv = new TV(w, () => cp?.c ?? null, (id) => campaignMap.open(id), (rs) => campaignMap.note(rs));
  tv.onRaise = (x, z, r) => k.nature.rehide(x + ox - r, z + oz - r, x + ox + r, z + oz + r);
  const xv = new CV(w, () => cp?.c ?? null);
  xv.onRaise = tv.onRaise;
  k.nature.hidden = (x, z) => home(x, z) || occupancy.blockedNear(x - ox, z - oz, 1.2, ['core', 'eave', 'clear', 'road', 'wall']) || tv.blocks(x - ox, z - oz) || xv.blocks(x - ox, z - oz);
  rig.scene.add(tv.group, tv.people.group, xv.group);
  const av = new AV(w, (id) => campaignMap.openArmy(id));
  rig.scene.add(av.group, av.people.group);
  ui.prepend(tv.labels, av.labels);
  towns = tv; armyView = av; crossView = xv;
  // 남의 땅에는 짓지 못한다 (다스리는 지역 · 우리 지역만)
  occupancy.landRule = (x, z) => {
    const n = w.regionAt(x, z), id = w.regionId(n);
    if (n > 9) return '나라 밖';
    if (!id || !cp || id === cp.c.active || cp.c.regions[id].owner === cp.c.player) return '';
    return `${region(id).name} 땅 (우리 땅이 아님)`;
  };
  clearTrees = (b) => { if (b.x0 < -H || b.x1 > H || b.z0 < -H || b.z1 > H) k.nature.rehide(b.x0 + ox - 2, b.z0 + oz - 2, b.x1 + ox + 2, b.z1 + oz + 2); };
  natureMesh.fade(KOREA.nature.clumpFar * 0.86, KOREA.nature.clumpFar);
}
function koreaZoom(k: KoreaScene) {
  cam.mapBlend = k.mapBlend(cam.distance);
  cam.zoomSpeed = 1 + 1.6 * THREE.MathUtils.smoothstep(cam.distance, 60, 500);
}
function koreaFrame(dt: number) {
  korea!.frame(dt, cam, koreaAt, rig.scene.fog as THREE.Fog, rig.sky);
  rig.sun.castShadow = cam.distance < 700 && quality().shadow > 0;
  document.body.classList.toggle('map-view', mapView());
  towns?.update(dt, dt * game.speed, cam.camera, cam.target, cam.distance, mapView());
  crossView?.update(dt * game.speed, cam.target, cam.distance, mapView());
  if (armyView) { armyView.selected = campaignMap.army; armyView.update(dt, cp, state.time, cam.camera, cam.target, cam.distance, mapView()); }
}
// ── 프레임 ───────────────────────────
game.addFrameUpdater({
  frame(dt, alpha) {
    if (IN_LOBBY) lobbyFrame(dt);
    // 재는 동안·안 보이는 탭에서는 화질을 바꾸지 않는다
    if (autoOn()) { if (measuring || document.hidden) autoQuality.reset(); else autoQuality.frame(performance.now(), frameLog.gap, frameLog.busy); }
    if (korea) koreaZoom(korea);
    cam.update(dt);
    terrainMesh?.update(cam.camera.position);
    natureMesh.lod(cam.camera.position);
    updateBufferHud(dt);
    updateClock();
    rig.follow(cam.target, cam.distance);
    frameLog.mark('땅·나무');
    if (korea) koreaFrame(dt);
    frameLog.mark('한반도 지도');
    // 불러오기 화면 뒤에서 못 마친 것은 틈날 때만 조금씩 (바쁜 장에는 아주 조금)
    const spare = dt * 1000 > WORLD.warm.busy ? WORLD.warm.slowMs : WORLD.warm.ms;
    if (world?.step(spare)) pathWarm?.step(spare);
    frameLog.mark('길 미리 살피기');
    buildings.frame(dt, state.buildings);
    frameLog.mark('건물');
    damageView.update(state.buildings);
    updateAlarmBar();
    sound.pace = game.speed; sound.frame(dt, cam.camera, cam.distance);
    combatSounds.frame(dt);
    arrowFx.frame(dt);
    waeguShip.update(dt, waegu.shipPose(), waegu.raid?.dx ?? 0, waegu.raid?.dz ?? 1);
    if (cp) campaignMap.update(dt);
    frameLog.mark('팔도');
    autoSaveTick();
    frameLog.mark('자동 저장');
    if (weaponGallery.on) {
      weaponGallery.tick(dt);
      if (weaponGallery.step !== galleryStep) {
        galleryStep = weaponGallery.step;
        const c = cam.target;
        labels.flash(`<b>${galleryStep}</b>`, 'ghost', new THREE.Vector3(c.x, terrain.heightAt(c.x, c.z) + 3.4, c.z), 1.2);
      }
    }
    landArt.frame(dt);
    doors.frame(dt * Math.max(1, game.speed), cam.target.x, cam.target.z);
    frameLog.mark('문');
    colView.frame(dt, cam.target.x, cam.target.z);
    natureMesh.update(dt * game.speed);
    docks.update(state.buildings);
    animals.frame(dt * game.speed, alpha);
    ripples.update(dt * game.speed, cam.target);
    fishing.update(dt * game.speed, state.units, isFisher, cam.target);
    ecoView.update(dt);
    veinView.update(dt);
    waterView?.update(dt, cam.target, cam.distance);
    mineView.update(state.buildings, isNight(state.clock) ? 1 : 0, performance.now() / 1000);
    veinCues.frame(dt);
    if (cueDirty) { cueDirty = false; veinCues.build(state.veins); }
    pitView.frame(dt * game.speed);
    frameLog.mark('짐승·물·구덩이');
    people.pace = game.speed; people.frame(dt, cam.camera);
    frameLog.mark('사람');
    wellRingFrame(dt);
    vehicles.frame(dt, cam.camera);
    frameLog.mark('수레');
    roadView.frame(dt);
    frameLog.mark('길');
    wallView.frame(dt);
    fortCrew.update(dt * game.speed);
    earthCrew.update(dt * game.speed);
    bridgeCrew.update(dt * game.speed);
    bridgeView.frame(dt * game.speed, bridgeCrew.boats);
    ferryView.frame(dt * game.speed);
    bridgeTagFrame(dt);
    litterView.frame([...fortCrew.shown(), ...earthCrew.shown(), ...bridgeCrew.shown()]);
    swidFx.frame(dt * Math.min(3, game.speed), state.plots);
    frameLog.mark('다리·나루·일터');
    fortView.frame(dt);
    fortPanel.frame(dt);
    frameLog.mark('성벽');
    bridgePanel.frame(dt);
    drift.frame(dt * game.speed);
    swellFrame(dt * Math.max(1, game.speed));
    siegeView.frame(dt * Math.max(0.0001, game.speed));
    siegePanel.frame(dt);
    frameLog.mark('공성 장비');
    tutorialFrame(dt);
    siegeClip(dt);
    occView.frame(dt, cam.target.x, cam.target.z);
    fieldView.frame();
    updateWallStall(dt);
    updateLinkIcons(dt);
    drawPaths();
    drawSpots();
    if (nodeDirty) { nodeDirty = false; showSelArea(); }
    plotPanel.update(dt);
    panel.update(dt, buildings.selected != null ? state.building(buildings.selected) : undefined);
    dutyFrame(dt);
    frameLog.mark('창·표시');
    renderer.render(rig.scene, cam.camera);
    frameLog.mark('그리기');
    badges.update(dt);
    labels.update(dt, cam.camera, window.innerWidth, window.innerHeight);
    frameLog.mark('글자표');
    // 통계는 창이 열려 있을 때만 셈한다
    debug.update(dt, () => { const info = renderer.info.render, st = buildings.stats(); return {
      '입력': inputMode(),
      '화질': qualityName(),
      '드로우콜': info.calls,
      '삼각형': info.triangles.toLocaleString(),
      '건물': `${st.count}채 · 부재 ${st.parts.toLocaleString()} · 병합 ${st.baked}`,
      '틱': game.tick,
      '길': `${roadNet.roads.edges.length}개 · 경로 계산 ${pathfinder.stats.computed} · 캐시 ${pathfinder.stats.cached} · 실패 ${pathfinder.stats.failed}`,
      '사람': `${state.units.length + people.showcase.length} (그림 ${people.drawn} · 묶음 ${people.renderer.batchCount})`,
      '지면': hover,
      '팔도': cp ? `${cp.lastMs.toFixed(2)}ms · 부대 ${cp.c.armies.length}` : '-',
    }; });
    frameLog.mark('측정 표시');
  },
});


// ── 팔도 (전략 화면 · 다른 지역 · 부대 · 적 침입 · 공성) ─────────────────
/**
 * 활성 지역 = 지금 보는 지도 (완전한 셈). 나머지 지역은 Campaign이 한 시간 단위로 간추려 셈한다.
 * 지역을 옮기면: 지금 지역을 통째로 IndexedDB('snap:live:<지역>')에 두고, 팔도 상태를 'pending:campaign'에 둔 뒤
 * 그 지역 시드로 세상을 다시 세운다 (action 'switch'). 다시 오면 통째 저장을 불러와 그 사이 바뀐 자원·지킴이 몫만 더한다.
 */
let cp: Campaign | null = null;
let switching = false;
/** 길목: 부대가 고을 둘레로 들고 나는 자리 (밖으로 향하는 방향 · 어느 고을 쪽) */
interface Gate { x: number; z: number; dx: number; dz: number; other: string; sea: boolean; label: string }
/** 길목으로 걸어가는 출정 부대 (닿으면 팔도 지도의 부대가 된다) */
const marching: { squads: number[]; target: string; food: number; wood: number; commander?: string; gate: Gate; t: number; goal: Army['goal'] }[] = [];
const PCOL = 'player';
const regionOwnerName = (f: string | null) => (f ? cp?.c.factions[f]?.name ?? f : '주인 없는 고을');
const hallB = (fac?: string) => state.buildings.find((b) => b.defId === 'gwana' && (fac === undefined ? !b.faction : b.faction === fac));
const squadAlive = (id: number) => state.squads.some((q) => q.id === id && q.members.length > 0);
const squadMen = (ids: number[]) => ids.reduce((a, id) => a + (state.squads.find((q) => q.id === id)?.members.length ?? 0), 0);
const soldiersOf = (fac: string) => state.units.filter((u) => u.soldier && !u.fallen && (u.faction ?? PCOL) === fac).length;

/** 땅 위 길의 길목: 그 고을(또는 자리)에서 오는 길이 다스리는 고을 둘레로 들어서는 곳 */
function landGate(from: string | [number, number] | undefined): Gate | undefined {
  if (!world || !cp) return undefined;
  const id = cp.c.active, src = typeof from === 'string' ? from : world.neighbors(id).find((r) => cp!.c.regions[r].owner !== cp!.c.player) ?? world.neighbors(id)[0];
  let at: [number, number] | null = Array.isArray(from) ? from : null, sea = false;
  const [hx, hz] = world.hallAt(id);
  // 관아 바로 곁이면(다시 불러온 포위군 등) 온 쪽 길목으로
  if (at && Math.hypot(at[0] - hx, at[1] - hz) < 120) at = null;
  if (!at) {
    const p = world.march(...world.hallAt(src), id); if (!p) return undefined;
    sea = p.sea; let i = p.x.length - 1;
    while (i > 0 && world.inside(id, p.x[i], p.z[i]) && !terrain.isWater(p.x[i] - world.home.ox, p.z[i] - world.home.oz)) i--;
    i = Math.min(p.x.length - 1, i + 1); at = [p.x[i], p.z[i]];
  }
  const x = at[0] - world.home.ox, z = at[1] - world.home.oz; let dx = at[0] - hx, dz = at[1] - hz; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const way = ['동쪽', '동남쪽', '남쪽', '서남쪽', '서쪽', '서북쪽', '북쪽', '동북쪽'][Math.round(Math.atan2(dz, dx) / (Math.PI / 4) + 8) % 8];
  return { other: src, x, z, dx, dz, sea, label: `${way} 길목` };
}
const gateOf = (toward?: string, at?: [number, number]): Gate | undefined => landGate(at ?? toward);
/** 길목 안쪽 (들어온 부대가 서는 곳) */
const inside = (g: Gate, k = 10): [number, number] => [g.x - g.dx * k, g.z - g.dz * k];

/** 활성 지역 → 간추린 목록 (하루 한 번 · 떠나기 전) */
function liveSummary(rs: RegionSim) {
  if (!cp) return;
  const c = cp.c;
  if (c.siege && rs.id === c.active) {
    // 공성 중인 적 지역: 남은 지킴이만 (사람·자원·건물은 간추린 그대로)
    rs.garrison = soldiersOf(rs.owner ?? 'neutral');
    const g = hallB(rs.owner ?? 'neutral');
    rs.hallHp = g ? combat.hpRatio(g) : 0;
    rs.wall = wallToAbstract(rs.owner ?? 'neutral');
    crossLink?.read(c, rs.id, rs.owner ?? 'neutral');
    return;
  }
  if (rs.owner !== c.player) return;
  rs.wall = wallToAbstract();
  crossLink?.read(c, rs.id, c.player);
  rs.pop = state.units.filter((u) => u.household != null).length;
  const res: Res = {};
  for (const r of RESOURCES) { const v = stock.total(r.id); if (v > 0.01) res[r.id] = v; }
  rs.res = res;
  rs.garrison = soldiersOf(PCOL);
  const g = hallB();
  rs.hallHp = g ? combat.hpRatio(g) : 0;
  if (g) rs.hall = [g.x, g.z];
  const bl: AbsBuilding[] = state.buildings.filter((b) => !b.faction).map((b) => ({ defId: b.defId, x: b.x, z: b.z, rot: b.rot, done: b.status === 'complete' }));
  for (const p of state.plots) if (p.type === 'paddy' || p.type === 'dryfield' || p.type === 'hwajeon') {
    const [cx, cz] = centroid(p.poly);
    bl.push({ defId: `field:${p.type}`, x: cx, z: cz, rot: 0, done: true, area: p.area });
  }
  rs.buildings = bl;
}

/** 사람 지우기 (출정 — 길목을 나간 병사): 가구·부부·부대에서도 뺀다 */
/** 실제 지도의 고을 성벽 → 간추린 성벽 (다 이어진 닫힌 성만) */
function wallToAbstract(fac?: string, l = forts.eupseong(fac)): WallSim | undefined {
  if (!l || !l.closed || forts.progress(l) < 0.98) return undefined;
  const len = Math.round(forts.geo(l).len), body = l.segs.filter((q) => q.gate == null), n = new Map<FortId, number>();
  for (const q of body) n.set(q.type, (n.get(q.type) ?? 0) + 1);
  const type = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? l.type;
  const hp = body.reduce((a, q) => a + forts.hpRatio(l, q), 0) / Math.max(1, body.length), gate = l.gates.length ? Math.min(...l.gates.map((g) => forts.gateRatio(l, g))) : 1;
  return {
    type, len, span: len, hp: forts.closable(l) ? Math.max(0.05, hp * 0.7 + gate * 0.3) : 0.05, gates: l.gates.length,
    chi: l.parts.filter((q) => q.kind === 'chi' && q.prog >= 1).length, ong: l.gates.some((g) => (g.ong ?? 0) >= 1), moat: !!l.moat && l.moat.prog > 0.95,
  };
}
/** 간추린 성벽 → 실제 지도의 성벽 (관아를 두른 고리) */
function wallFromAbstract(rs: RegionSim, fac?: string): FortLine | undefined {
  const w = rs.wall;
  if (!w || w.len <= 0) return undefined;
  const r = w.len / (2 * Math.PI);
  let pl: ReturnType<typeof forts.autoRing> = null;
  // 바닷가·산골 고을: 가운데를 뭍 쪽으로 옮겨 보고, 안 되면 산비탈을 타고 넘는 성벽까지 허용한다 (steep)
  const shift: [number, number][] = [[0, 0]];
  for (const d of [10, 20, 28]) for (let k = 0; k < 8; k++) shift.push([Math.cos(k * Math.PI / 4) * d, Math.sin(k * Math.PI / 4) * d]);
  for (const steep of [1, 1.5, 2.2]) for (const [dx, dz] of shift) {
    if (pl) break;
    const q = forts.autoRing(rs.hall[0] + dx, rs.hall[1] + dz, Math.max(28, r - 8), w.type, { faction: fac, autoChi: w.chi > 0, rmax: r + 26, gates: w.gates, steep });
    if (q?.ok && q.hallInside) pl = q;
  }
  if (!pl?.ok) { console.warn(`[성벽] ${rs.id}: 관아 둘레에 성벽을 두를 자리가 없음`); return undefined; }
  const id = forts.commit(pl, w.type, { faction: fac, done: true }), l = forts.line(id)!;
  if (w.moat) forts.addMoat(id, true);
  if (w.ong) for (const g of l.gates) forts.addOngseong(id, g.id);
  forts.finish(l);
  if (w.hp < 0.98) for (const q of l.segs) { if (q.gate == null) q.hp = forts.maxHp(l, q) * Math.max(0.15, w.hp); else { const g = l.gates.find((k) => k.id === q.gate); if (g) g.hp = forts.gateMax(l, g) * Math.max(0.15, w.hp); } }
  forts.touch(l);
  fortView.changed(id);
  return l;
}
function removeUnits(ids: Set<number>) {
  state.units = state.units.filter((u) => !ids.has(u.id));
  for (const u of state.units) if (u.spouse != null && ids.has(u.spouse)) u.spouse = undefined;
  for (const h of state.households) h.members = h.members.filter((id) => !ids.has(id));
  military.cleanLoaded();
}
/** 들어온 부대를 길목 안쪽에 세운다 (병종마다 한 무리) */
function spawnForce(units: Record<string, number>, g: Gate, fac: string): number[] {
  const out: number[] = [];
  let k = 0;
  for (const [u, n0] of Object.entries(units)) {
    let n = Math.round(n0);
    while (n > 0) {
      const m = Math.min(14, n);
      const [x, z] = inside(g, 10 + k * 5);
      const sq = military.spawnBand(m, x - g.dz * (k % 2 ? 6 : -6), z + g.dx * (k % 2 ? 6 : -6), fac, UNITS[u] ? u : BATTLE.garrisonUnit, military.bandPerson);
      const q = state.squads.find((s) => s.id === sq);
      if (q) { q.base = [g.x, g.z]; q.dirX = -g.dx; q.dirZ = -g.dz; }
      out.push(sq); n -= m; k++;
    }
  }
  return out;
}

function newCampaign() {
  let set: CampaignSettings = { ...DEFAULT_SETTINGS };
  try {
    const raw = sessionStorage.getItem(NEW_SETTINGS);
    if (raw) { set = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<CampaignSettings>) }; sessionStorage.removeItem(NEW_SETTINGS); }
  } catch { /* 기본 */ }
  if (world) set.world = world.size.id;
  state.threats = { bandits: set.bandits, waegu: set.waegu };
  { const s = worldSize(set.world); state.world = { size: s.id, den: s.den }; }
  state.campaign = createCampaign((Math.imul(SEED, 2654435761) ^ 0x5a17) >>> 0, state.region ?? DEFAULT_REGION, SEED, set, state.time);
  state.campaign.regions[state.region ?? DEFAULT_REGION].hall = [START[0], START[1]];
  void clearLive();
}
function attachCampaign() {
  if (!state.campaign || IN_LOBBY) { cp = null; return; }
  cp = new Campaign(state.campaign);
  const c = cp.c;
  c.live ??= [];
  aiTech = (f, tech) => (c.factions[f] ? c.factions[f].tech.includes(tech) : true);
  cp.learned = () => state.research.done; cp.syncTech();
  cp.hooks = {
    notify(text, r) {
      const rs = r ? c.regions[r] : undefined;
      if ((rs && rs.owner === c.player) || text.includes(c.factions[c.player]?.name ?? '#')) toast(text, 4);
    },
    letter() {
      setLetters(c.letters.filter((l) => l.ask).length);
      const L = c.letters[c.letters.length - 1];
      if (!L) return;
      if (L.ask) {
        dialog({
          title: `${c.factions[L.from]?.name ?? L.from}에서 온 서찰`, body: `<div class="cm-letter hanji"><p>${L.text}</p></div>`,
          buttons: [{ label: '물리친다', onClick: () => { cp?.answer(L.id, false); setLetters(c.letters.filter((l) => l.ask).length); } },
            { label: '받아들인다', primary: true, onClick: () => { cp?.answer(L.id, true); setLetters(c.letters.filter((l) => l.ask).length); } }],
        });
      } else toast(`서찰: ${L.text}`, 6);
    },
    report(r) {
      dialog({
        title: '전투 보고', wide: false,
        body: `<div class="cm-letter hanji"><div class="cm-letter-h">${r.where} · <small>${dateText(r.day)}</small></div><p>${r.text}</p>
          <p>${regionOwnerName(r.a)} ${r.aStart}명 가운데 ${r.aLoss}명을 잃었다.<br>${r.b ? regionOwnerName(r.b) : '고을 지킴이'} ${r.bStart}명 가운데 ${r.bLoss}명을 잃었다.</p></div>`,
        buttons: [{ label: '덮는다', primary: true }],
      });
    },
    liveSummary,
    armyArrives: (a) => armyEnters(a),
    over(kind) {
      const win = kind === 'win';
      dialog({
        title: win ? '팔도를 하나로' : '나라를 잃다',
        body: win ? `<p>아홉 지역이 모두 ${c.factions[c.player]?.name}의 깃발 아래 모였습니다. 오랜 난리가 끝나고 백성은 다시 논밭으로 돌아갑니다.</p><p>${dateText(c.last)} · 거느린 사람 ${Math.round(Object.values(c.regions).reduce((s, r) => s + r.pop, 0))}명</p>`
          : `<p>마지막 고을마저 적의 손에 넘어갔습니다. 흩어진 백성은 산으로 숨고, 이름은 잊힙니다.</p><p>${dateText(c.last)}</p>`,
        buttons: [{ label: '로비로', onClick: () => reboot({}) }, { label: '지도를 더 본다', primary: true }],
      });
    },
    choose: (a, rs) => chooseAssault(a, rs),
  };
  setLetters(c.letters.filter((l) => l.ask).length);
}

/** 플레이어 부대가 적 지역 앞에 닿음 */
function chooseAssault(a: Army, rs: RegionSim) {
  if (!cp) return;
  const c = cp.c, n = Math.round(headcount(a.units)), w = walled(rs), sd = cp.sideOf(a);
  const now = odds(c, sd, rs, { engines: {}, fill: 0, men: n }), best = oddsReady(c, sd, rs), word = (v: number) => (v >= SIEGE_WAR.assault ? '넉넉함' : v >= SIEGE_WAR.assaultReady ? '해 볼 만함' : v >= SIEGE_WAR.assaultLast ? '아슬아슬' : '어려움');
  dialog({
    title: `${region(rs.id).name} 앞`,
    body: `<p>우리 부대 ${n}명이 <b>${region(rs.id).name}</b>(${regionOwnerName(rs.owner)}) 앞에 닿았습니다. 지키는 병사는 약 ${Math.round(rs.garrison)}명, 관아 내구도 ${Math.round(rs.hallHp * 100)}%.</p>
      ${w ? `<p>성벽: <b>${wallText(rs.wall)}</b><br>이길 셈 — 지금 바로 ${now.toFixed(2)} (${word(now)}) · 맞는 공성 무기를 갖추면 ${best.toFixed(2)} (${word(best)})<br>성 안 먹을 것은 포위하면 약 ${Math.round(insideDays(rs))}일치, 우리 군량은 약 ${Math.floor(foodDaysOf(a, 1 - SIEGE_WAR.forage))}일치.</p>` : ''}
      <p class="cm-hint">${w ? '[포위]: 진을 치고 성 밖의 생산을 끊는다. 나무를 베어 공성 무기를 만들고 해자를 메우며, 먹을 것이 떨어지기를 기다리거나 때를 보아 총공격한다 (팔도 지도에서 지휘). ' : ''}[직접 지휘]: 그 고을로 가서 싸운다 (관아를 무너뜨리거나 지키는 병사를 모두 물리치면 점령). [자동 전투]: 병종·성벽·무기로 바로 셈한다.</p>`,
    buttons: [
      { label: '물러난다', onClick: () => { const h = regionsOf(cp!.c, cp!.c.player)[0]; if (h) cp!.order(a, h.id, 'return'); } },
      { label: '자동 전투', onClick: () => { cp!.siege(a, rs); } },
      ...(w ? [{ label: '포위', primary: true, onClick: () => { startBesiege(a); } }] : []),
      { label: '직접 지휘', primary: !w, disabled: !!cp.c.siege, onClick: () => { void switchRegion(rs.id, a); } },
    ],
  });
}
/** 머무는 우리 부대로 포위 (팔도 지도 · 닿았을 때 창) */
function startBesiege(a: Army) {
  if (!cp || a.route) return;
  const rs = cp.c.regions[a.at];
  if (!walled(rs)) { toast('성벽이 없는 고을은 포위할 것 없이 바로 칠 수 있습니다', 4); return; }
  if (rs.siege) { toast('이미 포위 중입니다', 3); return; }
  cp.besiege(a, rs);
  toast(`<b>${jo(region(rs.id).name, '을')}</b> 포위했습니다 — 팔도 지도(M)에서 공성 무기와 총공격을 지휘합니다`, 6);
}
function assault(armyId: number, mode: 'auto' | 'live') {
  const a = cp?.c.armies.find((x) => x.id === armyId);
  if (!cp || !a || a.route) return;
  const rs = cp.c.regions[a.at];
  if (mode === 'auto') cp.siege(a, rs); else void switchRegion(rs.id, a);
}

/** 팔도 부대가 활성 지역에 닿음 → 길목으로 들어온다 */
function armyEnters(a: Army): boolean {
  if (!cp) return false;
  const c = cp.c;
  const g = gateOf(a.from, a.pos);
  if (!g) return false;
  const n = Math.round(headcount(a.units));
  if (a.owner === c.player) {
    const hb = hallB() ?? hallB(c.regions[c.active].owner ?? 'neutral');
    if (a.goal === 'supply') {
      if (hb && a.cargo) stock.giveStart(hb, a.cargo);
      toast(`보급 수레가 <b>${g.label}</b>으로 들어왔습니다`, 4);
      return true;
    }
    const sq = spawnForce(a.units, g, PCOL);
    if (c.siege) { const F = c.siege.force; F.squads.push(...sq); F.men += n; F.food += a.food; F.wood = (F.wood ?? 0) + (a.wood ?? 0); }
    else if (hb && (a.food > 0 || a.wood)) stock.giveStart(hb, { rice: a.food, wood: Math.floor(a.wood ?? 0) });
    toast(`우리 부대 ${n}명이 <b>${g.label}</b>으로 들어왔습니다`, 4);
    return true;
  }
  if (c.siege) {
    // 공성 중인 지역에 그 주인의 원군: 지키는 쪽에 더한다
    if (a.owner === c.regions[c.active].owner) { const sq = spawnForce(a.units, g, a.owner); c.siege.defenders?.push(...sq); toast(`<b>${regionOwnerName(a.owner)}</b> 원군 ${n}명이 들어왔습니다`, 4); return true; }
    return false;
  }
  const hb = hallB();
  const L: LiveForce = { owner: a.owner, squads: [], units: { ...a.units }, men: n, food: a.food, wood: a.wood, commander: a.commander, came: a.came, since: c.last, defStart: soldiersOf(PCOL), back: 0, engines: a.engines, fill: a.fill };
  const wl = forts.eupseong();
  c.live!.push(L);
  if (wl && a.engines && forts.closable(wl)) {
    // 이미 포위하던 적: 성벽 앞 진에서 이어 간다
    campAtWall(wl, g, a.units, a.owner, L, { goal: hb?.uid, auto: true });
    L.engines = undefined; L.fill = undefined;
    toast(`<b>${regionOwnerName(a.owner)}</b> 군사 ${n}명이 <b>성벽 앞에 진을 치고</b> 있습니다`, 6);
    return true;
  }
  L.squads = spawnForce(a.units, g, a.owner);
  for (const id of L.squads) if (hb) faction.attackBuilding(id, hb.uid);
  const cut = hb && bridgeWar.raid(L.squads, [hb.x, hb.z]);
  toast(`<b>${regionOwnerName(a.owner)}</b> 군사 ${n}명이 <b>${g.label}</b>으로 쳐들어왔습니다!${cut ? ' 한 무리가 <b>다리를 태우러</b> 갑니다' : ''}`, 6);
  return true;
}

/** 침입이 끝남 (털고 물러감 / 물리침) */
function raidDone(L: LiveForce, plundered: boolean) {
  if (!cp) return;
  const c = cp.c;
  c.live = c.live!.filter((x) => x !== L);
  const back = L.back ?? 0;
  const lost = Math.max(0, (L.defStart ?? 0) - soldiersOf(PCOL));
  const home = regionsOf(c, L.owner).find((r) => r.id !== c.active);
  if (back >= 1 && home) cp.raiseArmy(L.owner, c.active, { [BATTLE.garrisonUnit]: back }, L.food * 0.5, 'return', home.id, undefined, undefined, L.wood);
  cp.liveReport(region(c.active).name, L.owner, c.player, L.men, L.men - back, L.defStart ?? 0, lost, plundered ? L.owner : c.player, plundered ? '고을 앞에서 싸웠다. 적은 마을을 털고 물러갔다' : '고을 앞에서 싸웠다. 적을 물리쳤다');
}
/** 관아가 무너짐 → 그 세력이 이 지역을 차지한다 */
function regionLost(L: LiveForce) {
  if (!cp) return;
  const c = cp.c, rs = c.regions[c.active];
  const survivors = squadMen(L.squads);
  liveSummary(rs);
  if (!rs.buildings.some((b) => b.defId === 'gwana')) rs.buildings.unshift({ defId: 'gwana', x: rs.hall[0], z: rs.hall[1], rot: 0, done: true });
  for (const F of c.live!) for (const id of F.squads) faction.gatherBand(id);
  c.live = [];
  cp.liveReport(region(rs.id).name, L.owner, c.player, L.men, L.men - survivors, L.defStart ?? 0, Math.max(0, (L.defStart ?? 0) - soldiersOf(PCOL)), L.owner, '관아를 두고 싸웠다. 관아가 무너졌다');
  const army: Army = { id: -1, owner: L.owner, units: { [BATTLE.garrisonUnit]: Math.max(1, survivors) }, hp: 1, morale: 1, food: L.food, at: rs.id, goal: 'attack' };
  void idbDel(`snap:live:${rs.id}`);
  cp.occupy(rs, army);
  const next = regionsOf(c, c.player)[0];
  if (!next) return; // over('lose')
  dialog({
    title: `${jo(region(rs.id).name, '을')} 잃다`, body: `<p>${regionOwnerName(L.owner)}의 군사가 관아를 무너뜨렸습니다. 남은 백성을 데리고 <b>${jo(region(next.id).name, '로')}</b> 물러납니다.</p>`,
    buttons: [{ label: `${jo(region(next.id).name, '로')}`, primary: true, onClick: () => { void switchRegion(next.id); } }],
  });
}

/** 포위하던 부대를 길목 쪽 성벽 앞 진에 세운다: 만든 무기 · 메운 해자를 이어받음. 진 자리를 돌려준다 */
function campAtWall(wl: FortLine, g: Gate, units: Record<string, number>, owner: string, F: { squads: number[]; engines?: EngineId[]; fill?: number }, o: { goal?: number; auto?: boolean }): [number, number] {
  const n = forts.nearest(wl, g.x, g.z), p = forts.at(wl, n.s), [wx, wz] = forts.off(wl, n.s, SIEGE.campDist + 10);
  F.squads = spawnForce(units, { ...g, x: wx + p.nx * 10, z: wz + p.nz * 10, dx: p.nx, dz: p.nz }, owner);
  const id = siege.startCamp(state.squads.filter((q) => F.squads.includes(q.id)), wl, n.s, { faction: owner === PCOL ? undefined : owner, auto: o.auto, ready: F.engines, goal: o.goal }), cc = siege.camp(id ?? undefined);
  if (cc && F.fill && wl.moat) for (const i of siege.toFill(cc, wl)) forts.fillMoat(wl, i, F.fill);
  return [wx, wz];
}

/** 공성 시작 (적 지역 지도를 세운 뒤): 지키는 병사 · 우리 부대 */
function spawnSiege() {
  const c = cp!.c, S = c.siege!, rs = c.regions[c.active];
  const fac = rs.owner ?? 'neutral';
  const hb = hallB(fac);
  const [hx, hz] = hb ? [hb.x, hb.z] : rs.hall;
  S.defenders = [];
  let left = Math.round(rs.garrison), k = 0;
  while (left > 0) {
    const n = Math.min(12, left);
    const a = (k / 4) * Math.PI * 2;
    const sq = military.spawnBand(n, hx + Math.cos(a) * 12, hz + Math.sin(a) * 12, fac, BATTLE.garrisonUnit, military.bandPerson);
    faction.setHold(sq, true);
    S.defenders.push(sq); left -= n; k++;
  }
  S.dStart = Math.round(rs.garrison);
  const g = gateOf(S.home)!;
  const wl = forts.eupseong(fac), units = S.force.units ?? { [BATTLE.garrisonUnit]: S.force.men };
  if (g && wl && S.force.engines && forts.closable(wl)) {
    // 포위하던 부대: 성벽 앞 진에서 시작 (만든 무기 · 메운 해자)
    const [wx, wz] = campAtWall(wl, g, units, PCOL, S.force, { goal: hb?.uid });
    S.force.engines = undefined;
    cam.lookAt(wx, wz); cam.setView({ distance: 95 });
  } else {
    S.force.squads = g ? spawnForce(units, g, PCOL) : [];
    if (g) cam.lookAt(...inside(g, 20));
  }
  if (wl && forts.closable(wl)) toast(`성벽이 둘러 있습니다 (${fortDef(wl.type).name}). 부대를 고르고 성벽을 오른쪽으로 누르면 진을 치고 공성 무기를 만듭니다`, 9);
  toast(`<b>${region(rs.id).name}</b> 공성 — 관아를 무너뜨리거나 지키는 병사를 모두 물리치면 점령합니다`, 7);
}
function siegeTick() {
  const c = cp!.c, S = c.siege!, rs = c.regions[c.active];
  const fac = rs.owner ?? 'neutral';
  S.force.squads = S.force.squads.filter(squadAlive);
  const defenders = state.squads.filter((q) => q.faction === fac && q.members.length > 0);
  if (!S.force.squads.length) { siegeLost(); return; }
  if (!defenders.length || !hallB(fac)) siegeWon();
}
function siegeWon() {
  const c = cp!.c, S = c.siege!, rs = c.regions[c.active];
  const fac = rs.owner ?? 'neutral';
  const survivors = squadMen(S.force.squads);
  cp!.liveReport(region(rs.id).name, c.player, rs.owner, S.force.men, Math.max(0, S.force.men - survivors), S.dStart ?? 0, Math.max(0, (S.dStart ?? 0) - soldiersOf(fac)), c.player, '관아를 두고 싸웠다 (직접 지휘)');
  for (const q of state.squads.filter((x) => x.faction === fac)) faction.gatherBand(q.id);
  c.siege = undefined;
  const army: Army = { id: -1, owner: c.player, units: { [BATTLE.garrisonUnit]: survivors }, hp: 1, morale: 1, food: S.force.food, at: rs.id, goal: 'attack' };
  cp!.occupy(rs, army);
  // 지도: 건물을 우리 것으로 · 관아(무너졌으면 다시) · 남은 자원 · 백성
  for (const b of state.buildings) if (b.faction === fac) b.faction = undefined;
  for (const b of state.bridges) if (b.faction === fac) delete b.faction;
  for (const l of state.forts.lines) if (l.faction === fac) { l.faction = undefined; forts.touch(l); fortView.changed(l.id); }
  let g = hallB();
  if (!g) { g = placeDone('gwana', rs.hall[0], rs.hall[1], 0, 11) ?? undefined; if (g) combat.setHp(g, OCCUPY.hallHpAfter); }
  settleFromAbstract(rs, g);
  rs.boot ??= [...rs.hall] as [number, number];
  toast(`<b>${jo(region(rs.id).name, '을')}</b> 점령했습니다. 민심이 불안합니다 (생산 줄어듦)`, 7);
}
function siegeLost() {
  const c = cp!.c, S = c.siege!, rs = c.regions[c.active];
  const fac = rs.owner ?? 'neutral';
  rs.garrison = soldiersOf(fac);
  cp!.liveReport(region(rs.id).name, c.player, rs.owner, S.force.men, S.force.men, S.dStart ?? 0, Math.max(0, (S.dStart ?? 0) - rs.garrison), rs.owner, '관아를 두고 싸웠다 (직접 지휘)');
  c.siege = undefined;
  const home = regionsOf(c, c.player).find((r) => r.id === S.home) ?? regionsOf(c, c.player)[0];
  if (!home) return;
  dialog({ title: '공성 실패', body: `<p>우리 부대가 모두 쓰러지거나 흩어졌습니다. <b>${jo(region(home.id).name, '로')}</b> 돌아갑니다.</p>`, buttons: [{ label: '돌아간다', primary: true, onClick: () => { void switchRegion(home.id); } }] });
}

/** 간추린 목록의 집·밭·백성·자원을 지도에 세운다 (점령 직후 · 처음 활성) */
function settleFromAbstract(rs: RegionSim, g: BuildingState | undefined) {
  const dwell: BuildingState[] = [];
  for (const b of state.buildings) {
    if (b.faction || b.defId === 'gwana') continue;
    if (housingOf(b.defId) > 0) dwell.push(b);
    else if (b.plot == null) { const al = Registry.building(b.defId).allowedPlots; if (al?.length && !Registry.building(b.defId).publicSpace) safe('부지', () => plotAround(b, al[0])); }
  }
  const fam = Math.min(dwell.length, Math.max(1, Math.round(rs.pop / 4)));
  for (let i = 0; i < fam; i++) {
    const b = dwell[i];
    const t = (Registry.building(b.defId).allowedPlots?.[0] ?? 'camp') as PlotTypeId;
    safe('가구', () => { homes.startFamily(b.plot != null && plots.plot(b.plot) ? plots.plot(b.plot)! : plotAround(b, t)); });
  }
  if (g) stock.giveStart(g, rs.res);
  state.startGiven = true;
}
/** 간추린 목록으로 지역 지도를 세운다 (enemy: 적 건물 · 사람 없음) */
function buildFromAbstract(c: CampaignState, rs: RegionSim, enemy: boolean) {
  const fac = enemy ? rs.owner ?? 'neutral' : undefined;
  let g = placeDone('gwana', rs.hall[0], rs.hall[1], 0, 11) ?? undefined;
  if (!g) {
    // 예전 판에서 산속·물 위에 잡힌 자리: 새 자리로 고을을 통째로 옮긴다
    const [hx, hz] = hallSite(rs.id), dx = hx - rs.hall[0], dz = hz - rs.hall[1];
    for (const b of rs.buildings) { b.x += dx; b.z += dz; }
    rs.hall = [hx, hz];
    g = placeDone('gwana', hx, hz, 0, 11) ?? undefined;
  }
  if (g) { g.faction = fac; if (rs.hallHp < 1) combat.setHp(g, Math.max(0.2, rs.hallHp)); }
  wallFromAbstract(rs, fac);
  // 다리와 나루는 건물보다 먼저 (물가는 옮길 수 없지만 집은 비켜 앉을 수 있다)
  crossLink?.build(c, rs.id, fac);
  let i = 0;
  for (const b of rs.buildings) {
    i++;
    if (b.defId === 'gwana' || !b.done) continue;
    if (b.defId.startsWith('field:')) {
      if (enemy) continue;
      const half = Math.sqrt(b.area ?? 150) / 2;
      const pts: P2[] = [[b.x - half, b.z - half], [b.x + half, b.z - half], [b.x + half, b.z + half], [b.x - half, b.z + half]];
      safe('밭', () => { const q = plots.quadShape(pts, [], false, b.defId === 'field:hwajeon'); if (!q.shape) return; const np = plots.create(b.defId.slice(6) as PlotTypeId, q.shape), w = earth.ofPlot(np.id); if (w) earth.finish(w); if (isSwidden(np)) swidden.finish(np, 0.7); });
      continue;
    }
    if (!Registry.buildings().some((d) => d.id === b.defId)) continue;
    const nb = placeDone(b.defId, b.x, b.z, b.rot, 200 + i);
    if (nb) nb.faction = fac;
  }
  if (!enemy) {
    settleFromAbstract(rs, g);
    if (rs.garrison >= 1 && g) military.spawnBand(Math.round(rs.garrison), g.x + 8, g.z + 8, PCOL, BATTLE.garrisonUnit, military.bandPerson);
  }
  rs.boot ??= [...rs.hall] as [number, number];
  if (g) { cam.lookAt(g.x, g.z); if (!g.faction) select(g.uid); }
}

/** 다른 지역으로 (내 지역 · 공성) */
async function switchRegion(target: string, siegeArmy?: Army) {
  if (!cp || switching) return;
  switching = true;
  const c = cp.c, old = c.regions[c.active];
  toast(`${jo(region(target).name, '로')} 가는 중…`, 3);
  // 1) 지금 지역에서 싸우던 적은 간추린 셈으로 넘긴다 (지역을 떠난 뒤 자동 전투)
  const pending: Army[] = [];
  for (const L of c.live ?? []) {
    const n = squadMen(L.squads);
    for (const id of L.squads) faction.gatherBand(id);
    if (n >= 1) pending.push({ id: c.nextArmyId++, owner: L.owner, units: { [BATTLE.garrisonUnit]: n }, hp: 1, morale: 0.8, food: L.food, at: old.id, goal: 'attack' });
  }
  c.live = [];
  if (c.siege) {
    // 공성을 그만둠: 남은 우리 병사는 부대가 되어 돌아간다
    const S = c.siege, n = squadMen(S.force.squads);
    liveSummary(old);
    c.siege = undefined;
    if (n >= 1) cp.raiseArmy(c.player, old.id, { [BATTLE.garrisonUnit]: n }, S.force.food * 0.5, 'return', S.home, undefined, undefined, S.force.wood);
  } else if (old.owner === c.player) {
    liveSummary(old);
    // 길목으로 걸어가던 출정 부대는 지금 바로 나간다
    for (const M of [...marching]) marchOut(M);
    const snap = serialize(state);
    snap.campaign = undefined;
    await idbSet(`snap:live:${old.id}`, snap);
    old.snap = true; old.snapRes = { ...old.res }; old.snapPop = old.pop;
  }
  const rs = c.regions[target];
  // 포위 중이던 곳: 만든 무기와 메운 해자를 가지고 실제 지도로 들어간다
  if (rs.siege) {
    const S = rs.siege, a = c.armies.find((x) => x.id === S.army);
    if (a) { a.engines = engineList(S); a.fill = S.fill; }
    if (!a || a === siegeArmy || rs.owner === c.player) { cp.liftSiege(rs, '', false); if (a && a !== siegeArmy) a.goal = 'attack'; }
  }
  if (siegeArmy) {
    c.siege = { force: { owner: c.player, squads: [], units: { ...siegeArmy.units }, men: Math.round(headcount(siegeArmy.units)), food: siegeArmy.food, wood: siegeArmy.wood, commander: siegeArmy.commander, came: siegeArmy.came, since: c.last, engines: siegeArmy.engines, fill: siegeArmy.fill }, home: old.owner === c.player ? old.id : regionsOf(c, c.player)[0]?.id ?? old.id };
    c.armies = c.armies.filter((x) => x !== siegeArmy);
  }
  c.active = target;
  for (const a of pending) { c.armies.push(a); cp.siege(a, old); }
  c.last = Math.max(c.last, state.time);
  await idbSet('pending:campaign', JSON.parse(JSON.stringify(c)));
  reboot({ action: 'switch', region: target, seed: rs.seed, open: OPEN, padFill: state.padFill });
}

/** 'switch'로 다시 세운 뒤: 그 지역을 지도에 올린다 */
async function enterRegion(c: CampaignState) {
  const rs = c.regions[c.active];
  let loaded = false;
  if (rs.owner === c.player && rs.snap) {
    const snap = await idbGet(`snap:live:${rs.id}`);
    if (snap && !loadGame(snap)) {
      loaded = true;
      // 떠나 있는 동안 바뀐 몫 (보급·출정·간추린 생산) — 자원 · 지킴이
      const give: Res = {};
      const keys = new Set([...Object.keys(rs.res), ...Object.keys(rs.snapRes ?? {})]) as Set<ResourceId>;
      for (const k of keys) {
        const d = (rs.res[k] ?? 0) - (rs.snapRes?.[k] ?? 0);
        if (d > 0.5) give[k] = d; else if (d < -0.5) stock.withdraw(k, -d, -1, '팔도');
      }
      const hb = hallB();
      if (hb && Object.keys(give).length) stock.giveStart(hb, give);
      const live = soldiersOf(PCOL), dg = Math.round(rs.garrison - live);
      if (dg >= 1 && hb) military.spawnBand(dg, hb.x + 8, hb.z + 8, PCOL, BATTLE.garrisonUnit, military.bandPerson);
      else if (dg <= -1) removeUnits(new Set(state.units.filter((u) => u.soldier && (u.faction ?? PCOL) === PCOL).slice(0, -dg).map((u) => u.id)));
      crossLink?.apply(c, rs.id);
    }
  }
  if (!loaded) { removeAll(); buildFromAbstract(c, rs, rs.owner !== c.player); }
  state.campaign = c;
  state.time = Math.max(state.time, c.last);
  state.region = rs.id;
  faction.setFaction(region(c.player).faction);
  savedAt = state.time;
  attachCampaign();
  if (c.siege) spawnSiege();
  else {
    liveSummary(rs);
    // 우리 고을을 포위하던 적은 길목에서 바로 진을 친다
    for (const a of [...c.armies]) if (a.at === c.active && !a.route && a.owner !== c.player && a.goal === 'attack' && armyEnters(a)) c.armies = c.armies.filter((x) => x !== a);
  }
}

/** [출정]: 고른 부대를 길목으로 걸려 보내고, 닿으면 땅 위를 걷는 부대가 된다 */
function marchDialog(ids: number[]) {
  if (!cp) { toast('팔도가 없는 판입니다', 3); return; }
  const c = cp.c;
  const sqs = state.squads.filter((q) => ids.includes(q.id) && (q.faction ?? PCOL) === PCOL);
  const n = sqs.reduce((a, q) => a + q.members.length, 0);
  if (!n) return;
  const rice = Math.floor(stock.total('rice')), T = BRIDGE_WAR.temp, logs = researched(T.tech) ? Math.floor(Math.min(n * T.carry, stock.availableTotal('wood'))) : -1;
  const want = Math.ceil(n * ARMY.ration * Math.max(...world!.neighbors(c.active).map((r) => cp!.rationDays(c.active, r))));
  const lead = sqs.map((q) => (q.leader != null ? state.units.find((u) => u.id === q.leader) : undefined)).find((u) => u);
  const leadName = lead ? `${lead.surname ?? ''}${lead.given ?? lead.id}` : undefined;
  const box = document.createElement('div');
  box.className = 'cm-form';
  box.innerHTML = `<p>${n}명이 길목을 지나 땅 위 길로 떠납니다.</p>
    <label>목표 <select data-t>${REGIONS.filter((r) => r.id !== c.active).map((r) => { const o = c.regions[r.id].owner; return `<option value="${r.id}">${r.name} — ${regionOwnerName(o)}${o === c.player ? ' (우리 땅)' : o && rel(c, c.player, o).state === 'war' ? ' (전쟁 중)' : ''}</option>`; }).join('')}</select></label>
    <label>군량 (쌀) <input type="number" min="0" max="${rice}" value="${Math.min(rice, want)}" data-f style="width:90px"> <small>하루 ${(n * ARMY.ration).toFixed(1)} · 창고 ${rice}</small></label>
    ${logs >= 0 ? `<label>통나무 <input type="number" min="0" max="${logs}" value="0" data-w style="width:90px"> <small>큰 강에 임시 다리를 놓는 데 쓴다 · ${logs}까지 지고 간다</small></label>` : ''}
    <p class="cm-hint" data-way></p>
    <label class="chk"><input type="checkbox" data-c ${leadName ? 'checked' : 'disabled'}> 지휘관 ${leadName ?? '(분대장이 없음)'} — 빠르기 ×${ARMY.commanderSpeed} · 사기</label>
    <p class="cm-hint">군량이 떨어지면 사기가 꺾이고 병사가 달아납니다. 겨울 고갯길은 더디고 얼어 죽는 이가 생깁니다.</p>`;
  // 고른 목표까지의 길: 날 · 건널 강 · 임시 다리에 들 통나무
  const pick = box.querySelector('[data-t]') as HTMLSelectElement, log = box.querySelector('[data-w]') as HTMLInputElement | null;
  const showWay = () => {
    const p = world!.march(...world!.hallAt(c.active), pick.value), el = box.querySelector('[data-way]') as HTMLElement;
    if (!p) { el.textContent = ''; return; }
    const need = woodFor(c, c.player, p);
    if (log) log.value = String(Math.min(logs, Math.ceil(need)));
    el.innerHTML = `가는 길 약 ${tripDays(c, { owner: c.player, goal: 'attack', wood: Math.min(Math.max(0, logs), need) }, p, cp!.flood).toFixed(1)}일${p.cross.length ? ` · 건널 곳: ${crossList(p)}` : ''}${need ? `<br>배도 다리도 없는 큰 강이 있습니다 — ${logs < 0 ? '떼를 엮어 건너느라 하루 가까이 걸립니다' : `임시 다리에 통나무 ${Math.ceil(need)} (모자라면 떼를 엮어 건너느라 더딥니다)`}` : ''}${cp!.flood ? '<br>지금은 큰물이라 여울이 막혀 있습니다' : ''}`;
  };
  pick.addEventListener('change', showWay); showWay();
  dialog({
    title: '출정', body: box, buttons: [
      { label: '그만둔다' },
      {
        label: '출정', primary: true, onClick: () => {
          const target = (box.querySelector('[data-t]') as HTMLSelectElement).value;
          const path = findPath(c.active, target, c.last);
          if (!path) { toast('그리로 가는 길이 없습니다 (겨울 뱃길이 막혔을 수 있다)', 4); return false; }
          const g = gateOf(target);
          if (!g) return false;
          const food = stock.withdraw('rice', Math.max(0, Math.min(rice, Number((box.querySelector('[data-f]') as HTMLInputElement).value) || 0)), -1, '군량');
          const own = c.regions[target].owner === c.player, wood = log ? stock.withdraw('wood', Math.max(0, Math.min(logs, Number(log.value) || 0)), -1, '출정') : 0;
          for (const q of sqs) { faction.setNoPursuit(q.id, true); faction.moveSquad(q.id, g.x, g.z, g.dx, g.dz); }
          marching.push({ squads: sqs.map((q) => q.id), target, food, wood, commander: (box.querySelector('[data-c]') as HTMLInputElement).checked ? leadName : undefined, gate: g, t: 0, goal: own ? 'return' : 'attack' });
          squadUi.selected.clear();
          toast(`${n}명이 <b>${g.label}</b>으로 갑니다`, 4);
          return true;
        },
      },
    ],
  });
}
function marchOut(M: (typeof marching)[number]) {
  const units: Record<string, number> = {};
  const gone = new Set<number>();
  for (const id of M.squads) {
    const q = state.squads.find((s) => s.id === id);
    if (!q) continue;
    for (const m of q.members) { const u = state.unit(m); if (u && !u.fallen) { units[q.unit] = (units[q.unit] ?? 0) + 1; gone.add(m); } }
  }
  marching.splice(marching.indexOf(M), 1);
  if (!gone.size || !cp) return;
  removeUnits(gone);
  cp.raiseArmy(cp.c.player, cp.c.active, units, M.food, M.goal, M.target, M.commander, world ? [M.gate.x + world.home.ox, M.gate.z + world.home.oz] : undefined, M.wood);
  toast(`부대 ${gone.size}명이 고을을 나섰습니다 → ${region(M.target).name} (지도 M)`, 4);
}
function marchTick(dt: number) {
  for (const M of [...marching]) {
    M.t += dt;
    M.squads = M.squads.filter(squadAlive);
    if (!M.squads.length) { marching.splice(marching.indexOf(M), 1); continue; }
    const near = M.squads.every((id) => {
      const q = state.squads.find((s) => s.id === id)!;
      const us = q.members.map((m) => state.unit(m)).filter((u) => u);
      const cx = us.reduce((a, u) => a + u!.x, 0) / us.length, cz = us.reduce((a, u) => a + u!.z, 0) / us.length;
      return Math.hypot(cx - M.gate.x, cz - M.gate.z) < 14;
    });
    if (near || M.t > 240) marchOut(M);
  }
}

/** 놀이의 틱마다: 사냥감, 짓는 건물의 충돌체, 그리고 게임 시간 1초마다 팔도 (배속·화면 장수와 상관없이 같은 차례로 흐른다) */
let liveN = 0;
game.onLive = (dt) => {
  animals.step(dt, (id) => { const u = state.unit(id); return u ? [u.x, u.z] : undefined; });
  buildings.tick(state.buildings);
  if (++liveN >= game.tickRate) { liveN = 0; campaignTick(1); }
};
/** 게임 시간 1초마다: 침입 · 공성 · 출정 */
let campAcc = 0;
function campaignTick(dt: number) {
  if (!cp) return;
  cp.advance(state.time);
  campAcc += dt;
  if (campAcc < 1) return;
  const step = campAcc; campAcc = 0;
  const c = cp.c;
  marchTick(step);
  if (c.siege) { siegeTick(); return; }
  for (const L of [...(c.live ?? [])]) {
    L.food = Math.max(0, L.food - (squadMen(L.squads) * ARMY.ration * (1 - SIEGE_WAR.forage) * step) / DAY.length);
    L.squads = L.squads.filter(squadAlive);
    if (!L.squads.length) raidDone(L, (L.back ?? 0) > 0);
  }
  // 관아가 무너진 채 적이 남아 있으면 → 그 세력이 차지한다
  if (c.live?.length && !hallB() && c.regions[c.active].owner === c.player) regionLost(c.live[0]);
}
game.bus.on('combat:looted', ({ squad }) => {
  const L = cp?.c.live?.find((x) => x.squads.includes(squad));
  if (!L) return;
  L.back = (L.back ?? 0) + faction.gatherBand(squad);
  L.squads = L.squads.filter((id) => id !== squad);
  if (!L.squads.length) raidDone(L, true);
});
/** 지금 지역의 포위 (지도 표시): 성 안 먹을 것 며칠치 · 공성 무기 진척 */
function liveSiege(): { days: number; text: string; p: number } | null {
  const c = cp && siege.camps.find((q) => !q.raid && forts.line(q.fort)?.closed);
  if (!c) return null;
  const rs = cp!.c.regions[cp!.c.active], E = siege.engines.filter((e) => e.camp === c.id && e.state !== 'wreck'), total = E.length + c.queue.length;
  return { days: foodOf(rs.res) / Math.max(1e-6, foodNeed(rs)), text: `${siege.describe(c)}${c.note ? ` · ${c.note}` : ''}`, p: total ? E.reduce((a, e) => a + siege.progress(e), 0) / total : 1 };
}
// 실제 지도의 AI 진: 팔도와 같은 이길 셈으로 총공격 · 굶기기 · 물러남을 정한다
siege.mayAssault = (cc, l) => {
  const L = cp?.c.live?.find((q) => q.squads.some((id) => cc.squads.includes(id)));
  if (!cp || !L || !cc.faction) return 'go';
  const men = squadMen(cc.squads), eng: Partial<Record<EngineId, number>> = {};
  for (const e of siege.engines) if (e.camp === cc.id && e.state !== 'wreck' && e.state !== 'build') eng[e.kind] = (eng[e.kind] ?? 0) + 1;
  const def: RegionSim = { ...cp.c.regions[cp.c.active], garrison: soldiersOf(PCOL), wall: wallToAbstract(undefined, l) ?? { type: l.type, len: 1, span: 1, hp: 0.05, gates: 0, chi: 0, ong: false, moat: false } };
  const v = odds(cp.c, { faction: L.owner, units: { [BATTLE.garrisonUnit]: men }, hp: 1, morale: 0.9, mul: 1 }, def, { engines: eng, fill: 1, men });
  const days = L.food / Math.max(0.1, men * ARMY.ration * (1 - SIEGE_WAR.forage));
  const base = cc.note?.split(' · 이길 셈')[0] ?? '';
  cc.note = `${base} · 이길 셈 ${v.toFixed(2)} · 군량 ${Math.floor(days)}일`;
  if (v >= SIEGE_WAR.assaultReady) return 'go';
  if (days > SIEGE_WAR.foodLow) { if (!waitTold.has(cc.id)) { waitTold.add(cc.id); toast('적이 <b>성벽을 넘기 어렵다고 보고</b> 진을 친 채 우리 식량이 떨어지기를 기다립니다', 6); } return 'wait'; }
  return v >= SIEGE_WAR.assaultLast ? 'go' : 'leave';
};
const waitTold = new Set<number>();
const campaignMap = new CampaignMap(() => cp, {
  switchTo: (id) => { void switchRegion(id); },
  dispatch(from, n, target, cmdr) {
    if (!cp) return;
    const c = cp.c, rs = c.regions[from];
    n = Math.min(Math.floor(rs.garrison), n);
    if (n < ARMY.minSize) return;
    const food = Math.min(rs.res.rice ?? 0, n * ARMY.ration * cp.rationDays(from, target));
    rs.res.rice = (rs.res.rice ?? 0) - food;
    const wood = cp.loadWood(rs, n, target);
    rs.garrison -= n;
    cp.raiseArmy(c.player, from, { [BATTLE.garrisonUnit]: n }, food, c.regions[target].owner === c.player ? 'return' : 'attack', target, cmdr ? '부장' : undefined, undefined, wood);
    toast(`${region(from).name}에서 ${n}명이 ${jo(region(target).name, '로')} 떠났습니다`, 4);
  },
  supply(to, rice) {
    if (!cp) return;
    const take = stock.withdraw('rice', rice, -1, '보급');
    if (take < 1) { toast('창고에 쌀이 없습니다', 3); return; }
    const a = cp.raiseArmy(cp.c.player, cp.c.active, {}, 0, 'supply', to);
    a.cargo = { rice: take };
    toast(`쌀 ${Math.round(take)}만큼 실은 수레가 ${jo(region(to).name, '로')} 떠났습니다`, 4);
  },
  assault,
  besiege(id) { const a = cp?.c.armies.find((x) => x.id === id); if (a) startBesiege(a); },
  sortie(id, burn) {
    const rs = cp?.c.regions[id];
    if (!cp || !rs?.siege) return;
    if (burn) { if (engineList(rs.siege).length === 0) toast('아직 만든 공성 무기가 없습니다', 3); else toast(burnRaid(cp, rs) ? '공성 무기를 태우고 돌아왔습니다' : '들켜서 쫓겨 돌아왔습니다', 4); }
    else sortie(cp, rs);
  },
  liveSiege,
  shown(on, map) {
    if (!world || !korea) { cam.input = !on; return; }
    if (on && map && !mapView()) { cam.ease = 2.6; cam.setView({ distance: korea.length * KOREA.map.to * 1.05, pitch: 1.35 }); }
  },
  look: (id) => { const rs = cp?.c.regions[id]; if (!rs || !world) return; const [x, z] = world.toHome(id, rs.hall[0], rs.hall[1]); descend(x, z); },
});
squadUi.onMarch = (ids) => marchDialog(ids);

/** 개발자 도구: AI만 몇 해 (지금 판과 따로 셈) — 해마다 세력 표 */
function campaignTest(years = 10, seed = 4242, size = world?.size.id) {
  const t0 = performance.now();
  const c = createCampaign(seed, 'gyeonggi', seed, { ...DEFAULT_SETTINGS, aiCount: 8, world: size }, 0);
  c.factions.gyeonggi.player = false;
  c.active = '';
  c.player = '';
  const sim = new Campaign(c);
  sim.noOver = true;
  sim.maxHours = 1e9;
  const walls: string[] = [], bridges: string[] = [];
  sim.hooks.notify = (t, r) => { if (/놓았습니다|끊었습니다|태웠습니다|지키러/.test(t)) bridges.push(`${(c.last / CAMPAIGN.year).toFixed(2)}년 ${t.replace(/<[^>]+>/g, '')}`); if (r && t.includes('다 지었')) walls.push(`${r} ${(c.last / CAMPAIGN.year).toFixed(1)}년 ${t.replace(/<[^>]+>|.*에 /g, '').replace(' 다 지었습니다', '')}`); };
  let warNow = new Set<string>(), warCount = 0, first: number | undefined; const turns: string[] = [], owners: Record<string, string | null> = {};
  const rows: { year: number; ms: number; factions: { res: Record<string, number>; id: string; regions: number; pop: number; garrison: number; tech: number; weary: number; food: number }[]; wars: number; armies: number; battles: number }[] = [];
  for (let y = 1; y <= years; y++) {
    const ty = performance.now();
    // 닷새마다 보며 새 전쟁과 주인 바뀜을 센다
    for (let d = 5; d <= CAMPAIGN.year; d += 5) {
      sim.advance((y - 1) * CAMPAIGN.year + d);
      const at = +((y - 1) + d / CAMPAIGN.year).toFixed(2), now = new Set(c.relations.filter((q) => q.state === 'war').map((q) => `${q.a}-${q.b}`));
      for (const k of now) if (!warNow.has(k)) { warCount++; first ??= at; }
      warNow = now;
      for (const q of Object.values(c.regions)) { if (owners[q.id] !== undefined && owners[q.id] !== q.owner) turns.push(`${at}년 ${q.id} ${owners[q.id] ?? '빈땅'}→${q.owner ?? '빈땅'}`); owners[q.id] = q.owner; }
    }
    rows.push({
      year: y, ms: Math.round(performance.now() - ty),
      factions: Object.values(c.factions).map((f) => { const rr = regionsOf(c, f.id); const res: Record<string, number> = {}; for (const q of rr) for (const k of ['rice', 'wood', 'stone', 'clay', 'straw', 'tile'] as const) res[k] = Math.round((res[k] ?? 0) + (q.res[k] ?? 0)); return { id: f.id, res, regions: rr.length, pop: Math.round(rr.reduce((a, r) => a + r.pop, 0)), garrison: Math.round(rr.reduce((a, r) => a + r.garrison, 0)), tech: f.tech.length, weary: Math.round(f.weary), food: Math.round(rr.reduce((a, r) => a + foodOf(r.res), 0) / Math.max(1e-6, rr.reduce((a, r) => a + foodNeed(r), 0))) }; }),
      wars: c.relations.filter((r) => r.state === 'war').length, armies: c.armies.length, battles: c.reports[0]?.id ?? 0,
    });
  }
  return { c, first, warCount, turns, temps: sim.temps, bridges, notes: crossNotes(sim), crossed: sim.crossed, ms: Math.round(performance.now() - t0), msPerDay: (performance.now() - t0) / (years * CAMPAIGN.year), rows, walls, fallen: Object.values(c.factions).filter((f) => !f.alive).map((f) => f.name), log: c.log.slice(0, 30).map((l) => `${dateText(l.day)} ${l.text.replace(/<[^>]+>/g, '')}`) };
}
/** 보정: 지금 지역의 실제 하루 생산(장부) 대 같은 건물·사람으로 간추린 셈 하루 */
function campaignCalibrate() {
  if (!cp) return null;
  const rs = structuredClone(cp.c.regions[cp.c.active]);
  liveSummary(rs);
  const before = { ...rs.res };
  rs.made = {};
  stepRegion(null, rs, 1, state.time, { grow: false });
  const rows: { res: string; real: number; abstract: number }[] = [];
  for (const r of RESOURCES) {
    const real = stock.ledger.dayDelta(r.id).produced, abs = rs.made[r.id] ?? 0;
    if (real > 0.05 || abs > 0.05) rows.push({ res: r.name, real: +real.toFixed(1), abstract: +abs.toFixed(1) });
  }
  void before;
  return { pop: rs.pop, rows };
}
dev.campInfo = () => {
  if (!cp) return '<div class="dbg-hint">팔도 없음 (로비 · 예전 지형)</div>';
  const c = cp.c;
  const rows = Object.values(c.factions).map((f) => {
    const rr = regionsOf(c, f.id);
    const wars = enemiesOf(c, f.id).map((e) => c.factions[e]?.name).join('·');
    return `<tr><td style="color:${f.color}">${f.name}${f.player ? '*' : ''}</td><td>${f.alive ? rr.map((r) => region(r.id).name).join('·') : '무너짐'}</td><td>${Math.round(rr.reduce((a, r) => a + r.pop, 0))}</td><td>${Math.round(rr.reduce((a, r) => a + r.garrison, 0))}</td><td>${f.goal}</td><td>${f.tech.length}</td><td>${Math.round(f.weary)}</td><td>${wars || '-'}</td></tr>`;
  }).join('');
  return `<div class="dbg-hint">${dateText(c.last)} · 부대 ${c.armies.length} · 침입 ${c.live?.length ?? 0}${c.siege ? ' · 공성 중' : ''} · 셈 ${cp.lastMs.toFixed(2)}ms/프레임</div>
    <table class="dbg-table"><tr><th>세력</th><th>땅</th><th>사람</th><th>병사</th><th>목표</th><th>기술</th><th>피로</th><th>전쟁</th></tr>${rows}</table>
    ${crossInfo()}${siegeInfo(c)}`;
};
/** 관찰 도구: AI가 놓는·지으려는·끊으려는 다리와 지키는 부대 (누르면 그 자리를 본다) */
function crossInfo(): string {
  const w = world!, name = { plan: '지으려 함', build: '짓는 중', cut: '끊으려 함', guard: '지킴', stand: '서 있음', down: '못 건넘' }, order = Object.keys(name);
  const rows = crossNotes(cp!).sort((a, b) => order.indexOf(a.what) - order.indexOf(b.what)).map((n) => `<tr class="dbg-go" data-look="${Math.round(n.x - w.home.ox)},${Math.round(n.z - w.home.oz)}" title="누르면 그 자리로"><td>${region(n.region).name}</td><td>${name[n.what]}</td><td>${n.text}</td></tr>`);
  return rows.length ? `<table class="dbg-table"><tr><th>다리</th><th></th><th>형편</th></tr>${rows.join('')}</table>` : '';
}
dev.onLook = (x, z) => descend(x, z);
/** 관찰 도구: 고을 성벽과 공성 계획 (목표 구간 · 무기 · 진척) */
function siegeInfo(c: CampaignState): string {
  const out: string[] = [];
  for (const rs of Object.values(c.regions)) if (rs.wall && (rs.wall.len > 0 || rs.wall.work)) out.push(`<tr><td>${region(rs.id).name}</td><td colspan="2">${wallText(rs.wall)}</td></tr>`);
  const sg: string[] = [];
  for (const rs of Object.values(c.regions)) if (rs.siege) sg.push(`<tr><td>${region(rs.id).name}</td><td>${c.factions[rs.siege.by]?.name} ${Math.floor(c.last - rs.siege.since)}일째</td><td>${rs.siege.note ?? ''} · 성 안 ${Math.floor(insideDays(rs))}일치${rs.siege.hunger > 0 ? ` · 굶주림 ${Math.floor(rs.siege.hunger)}일` : ''}</td></tr>`);
  for (const q of siege.camps) {
    const l = forts.line(q.fort), g = l?.gates.find((k) => k.id === q.gate);
    sg.push(`<tr><td>지금 지도</td><td>${regionOwnerName(q.faction ?? c.player)}</td><td>목표 구간 ${Math.round(q.s)}m${g ? ` · 성문 ${l!.gates.indexOf(g) + 1}` : ''} · ${siege.describe(q)} · ${siege.engines.filter((e) => e.camp === q.id && e.state !== 'wreck').map((e) => `${ENGINES[e.kind].name} ${Math.round(siege.progress(e) * 100)}%`).join(', ')}${q.note ? `<br>${q.note}` : ''}</td></tr>`);
  }
  return `${sg.length ? `<table class="dbg-table"><tr><th>공성</th><th>공격</th><th>계획</th></tr>${sg.join('')}</table>` : ''}${out.length ? `<table class="dbg-table"><tr><th>성벽</th><th colspan="2">상태</th></tr>${out.join('')}</table>` : ''}`;
}
let gateIdx = 0;
function campaignDebug(act: string): boolean {
  if (!act.startsWith('c')) return false;
  if (act === 'cmap') { campaignMap.show(); return true; }
  if (!cp) { toast('팔도 없음', 3); return true; }
  const c = cp.c;
  const ai = Object.values(c.factions).filter((f) => f.alive && !f.player);
  const near = (f: { id: string }) => regionsOf(c, f.id).some((r) => adjacentRegion(r.id, c.active));
  if (act === 'cwar') {
    const f = ai.find((x) => near(x) && rel(c, x.id, c.player).state !== 'war') ?? ai.find((x) => rel(c, x.id, c.player).state !== 'war');
    if (!f) { toast('선전포고할 세력이 없다', 3); return true; }
    cp.aiDeclare(f.id, c.player);
  }
  if (act === 'carmy') {
    const near = world!.neighbors(c.active), from = near.find((q) => c.regions[q].owner !== c.player) ?? near[0];
    const f = (c.regions[from].owner && c.regions[from].owner !== c.player ? c.factions[c.regions[from].owner!] : undefined) ?? ai[0];
    if (!f) { toast('AI 세력이 없다', 3); return true; }
    if (rel(c, f.id, c.player).state !== 'war') cp.aiDeclare(f.id, c.player);
    const a = cp.raiseArmy(f.id, from, { [BATTLE.garrisonUnit]: 12 }, 60, 'attack', c.active);
    if (a.route) a.t = 0.995;
    toast(`${f.name} 군사 12명이 곧 들어온다`, 4);
  }
  if (act === 'cgate') {
    const near = world!.neighbors(c.active), g = gateOf(near[gateIdx++ % near.length]);
    if (!g) return true;
    cam.lookAt(g.x, g.z);
    cam.setView({ distance: 40, pitch: 0.55 });
    toast(`${region(g.other).name} 쪽 ${g.label}`, 3);
  }
  if (act === 'ctest') {
    toast('AI만 10년 셈 중…', 2);
    setTimeout(() => {
      const r = campaignTest(10);
      const last = r.rows[r.rows.length - 1];
      dialog({
        title: `AI만 10년 (${(r.ms / 1000).toFixed(1)}초 · 하루 ${r.msPerDay.toFixed(2)}ms)`, wide: true,
        body: `<table class="dbg-table"><tr><th>해</th>${last.factions.map((f) => `<th>${region(f.id).name}</th>`).join('')}<th>전쟁</th><th>전투</th></tr>
          ${r.rows.map((y) => `<tr><td>${y.year}</td>${y.factions.map((f) => `<td>${f.regions ? `${f.regions}곳 ${f.pop}명 병${f.garrison} 쌀${f.food}일` : '-'}</td>`).join('')}<td>${y.wars}</td><td>${y.battles}</td></tr>`).join('')}</table>
          <p>무너진 세력: ${r.fallen.join('·') || '없음'}</p><ul class="cm-log">${r.log.map((l) => `<li>${l}</li>`).join('')}</ul>`,
        buttons: [{ label: '닫기', primary: true }],
      });
    }, 30);
  }
  if (act === 'ccal') {
    const r = campaignCalibrate();
    if (r) dialog({ title: '보정: 하루 생산 (실제 장부 대 간추린 셈)', body: `<p>사람 ${r.pop}명</p><table class="dbg-table"><tr><th>자원</th><th>실제</th><th>간추림</th></tr>${r.rows.map((x) => `<tr><td>${x.res}</td><td>${x.real}</td><td>${x.abstract}</td></tr>`).join('')}</table>`, buttons: [{ label: '닫기', primary: true }] });
  }
  return true;
}

// 길찾기 표: 고을 둘레는 불러오기 화면 뒤에서, 나머지는 게임이 도는 동안 틈틈이 (systems/PathWarm)
const pathWarm = world && korea ? new PathWarm(world.terrain, pathfinder, (x, z, size, prio, done) => korea.w.ask('height', x + world.home.ox, z + world.home.oz, size, () => prio, (o) => done(o && o.k === 'height' ? o.h : null)), START[0], START[1]) : null;
if (pathWarm) {
  await loading.step(0.9, '길을 살피는 중');
  // 높이 조각을 작업자가 만드는 동안 이쪽은 팔도의 행군 길을 만든다
  let near = false, march = false;
  for (const t0 = performance.now(); performance.now() - t0 < WORLD.warm.waitMs && !(near && march);) {
    korea!.w.pump(); near ||= pathWarm.step(20, WORLD.warm.first); march ||= world!.step(20);
    await new Promise((r) => setTimeout(r, 0));
  }
}
await loading.step(0.95, '사람들이 모이는 중');
if (!IN_LOBBY && bootParams().action !== 'load') showTitleCard();
game.bus.emit('world:ready', { seed: SEED });
if (IN_LOBBY) lobbyScene();
// 다른 시드·맵 크기의 세이브를 고르면 그 값으로 다시 세운 뒤 여기서 불러온다 (저장 칸이면 그 칸)
if (!IN_LOBBY && !bootParams().action) { newCampaign(); attachCampaign(); }
if (bootParams().action === 'new') { newCampaign(); attachCampaign(); }
if (bootParams().action === 'switch') {
  const c = await idbGet<CampaignState>('pending:campaign');
  if (c) { await idbDel('pending:campaign'); await enterRegion(c); }
  else { newCampaign(); attachCampaign(); }
}
if (bootParams().action === 'load') {
  const slot = bootParams().slot, raw = slot ? await readSlot(slot) : await takePending();
  try {
    const why = loadGame(raw);
    if (why) throw new Error(why);
    toast('불러왔습니다', 2);
  } catch (e) { loadBroken(e); }
}
if (IN_LOBBY) showLoadError();
// 시험용 주소 값 ?hold=1: 멈춘 채로 시작 (처음 몇 프레임이 컴퓨터마다 다르게 흐르지 않게)
const HOLD = !!new URLSearchParams(location.search).get('hold');
if (HOLD) setSpeed(0);
// 길잡이: 새 게임이면 처음부터, 불러온 판이면 멈춘 걸음부터
if (!IN_LOBBY && !HOLD && userSettings.tutorial) { if (bootParams().action === 'new') tutorial.go(0); else if (state.tutorial !== undefined) tutorial.go(state.tutorial); }
// 첫 틱과 첫 장에 몰리는 일을 불러오기 화면 뒤에서 (게임 시간은 흘리지 않는다)
if (!IN_LOBBY) {
  await loading.step(0.98, '그림을 준비하는 중');
  for (const b of state.buildings) link.connected(b.uid);
  gather.prepare();
  game.drawOnce();
  buildings.makeFar(Infinity);
  await new ShaderWarm().run(renderer, rig.scene, cam.camera, cam.target, () => { shadows.force(); game.drawOnce(); }, FRAME.shaderWait);
}
game.start();
loading.done();

/** 모양 무결성 검사 (debug/Integrity · Sheets — 쓸 때만 읽는다) */
const integrity = {
  async buildings() { const m = await import('./debug/Integrity'); return m.buildings({ roof: () => roofGrainCheck([1, 42]), joint: () => wallJointCheck([1, 4242], true) }); },
  async people() {
    const m = await import('./debug/Integrity'); placer.cancel(); removeAll();
    return m.people({ state, people, camera: cam.camera, looks: galleryLooks(), gallery: weaponGallery, check: weaponCheck, at: { x: cam.target.x, z: cam.target.z }, look: (x, z, distance) => { cam.lookAt(x, z); cam.setView({ distance, pitch: 0.2, yaw: 0 }, false); cam.update(0); cam.camera.updateMatrixWorld(); } });
  },
  /** 지금 서 있는 다리 */
  async bridges() { const m = await import('./debug/Integrity'); return m.bridges({ terrain, net: roadNet, list: bridges.list.filter((b) => bridges.done(b)).map((b) => ({ id: b.id, kind: b.kind, name: bridgeDef(b.kind).name, shape: bridges.shape(b.id)! })) }); },
  /** 지금 서 있는 마을·길·성벽 */
  async land() { const m = await import('./debug/Integrity'); for (let i = 0; i < 60; i++) { roadView.frame(0.25); fortView.frame(0.25); } return m.land({ state, terrain, net: roadNet, forts, roads: roadView.group, walls: fortView.group, padDepth: (b) => buildings.padDepth(b) }); },
  /** 메뉴·사전에 쓰는 건물 카드 그림 (scripts/building-cards.cjs) */
  async cards() { const { Sheets } = await import('./debug/Sheets'), s = new Sheets(renderer); return Registry.buildings().map((d) => ({ id: d.id, name: d.name, url: s.card(d.id) })); },
  async sheets() {
    const { Sheets } = await import('./debug/Sheets'), s = new Sheets(renderer), x = cam.target.x, z = cam.target.z;
    return [s.buildings(), s.buildings(true), s.stages(['choga_house', 'storehouse', 'well']), s.people(people, galleryLooks(), { x, y: terrain.heightAt(x, z), z })];
  },
};
dev.onIntegrity = async () => {
  const b = await integrity.buildings(), l = await integrity.land(), r = await integrity.bridges();
  for (const t of [b, l, r]) { console.table(t.rows); if (t.where.length) console.warn(`[모양 무결성] ${t.name} ${t.total}건\n` + t.where.slice(0, 60).join('\n')); }
  labels.flash(`<b>모양 무결성 검사</b><span>건물 ${b.total} · 지형 ${l.total} · 다리 ${r.total}</span>`, b.total + l.total + r.total ? 'warn' : 'info', cam.target.clone(), 4);
};

// 성능 재기 (?perf=1: 장면들을 차례로 재서 표로 · ?perf=scene: 도구만, scripts/perf.cjs가 쓴다)
const perfArg = new URLSearchParams(location.search).get('perf');
if (perfArg && !IN_LOBBY) void import('./debug/PerfScenes').then(({ PerfScenes }) => {
  const P = new PerfScenes({
    game, state, renderer, maxZoom: 1e9,
    place: (id, x, z, n) => {
      const seed = 1 + (n * 7) % BUILDING_LOD.looks;
      const def = Registry.building(id), v = pickVariant(def, mulberry32(seed)()).id;
      const fp = occupancy.footprint(def, v, seed, x, z, 0), ev = occupancy.evaluate(fp);
      if (!ev.ok) return null;
      const b = build(id, v, seed, fp, ev.baseY); construction.skipTo(b, 99); return b;
    },
    road: (ax, az, bx, bz) => { const c: [number, number][] = [[ax, az], [bx, bz]]; if (!roadNet.plan(c, 'medium').ok) return false; roadNet.commit(c, 'medium'); return true; },
    settle: (b) => { const p = plotAround(b, 'commoner'); game.bus.emit('plots:changed', { id: p.id }); homes.settle(p); },
    staff: (b) => { const j = labor.jobForBuilding(b); if (j && j.role !== 'build') labor.setWant(j, Math.min(j.max, 3)); },
    siege: (att, def) => {
      const t = siegeTest(['seokseong'])[0]; if (!t) return '(성 자리 없음)';
      siegeAttack(t, ['unje', 'dangcha'], { men: att, guard: Math.min(12, def) });
      for (let n = def - 12; n > 0; n -= 12) military.spawnBand(Math.min(12, n), t.x + ((n / 12) % 3) * 5 - 5, t.z, 'player', 'podol', () => ({ ...newPerson('migrant'), sex: 'm' as const }));
      return `성 ${Math.round(t.x)},${Math.round(t.z)}`;
    },
    crossings: () => { const lock = bridges.unlocked; bridges.unlocked = () => true; try { return bridgeScene?.many(BRIDGE_SCENE.many.bridges, BRIDGE_SCENE.many.ferries) ?? ''; } finally { bridges.unlocked = lock; } },
    view: (x, z, distance) => { const t = siegeTowns[0]; cam.lookAt(t?.x ?? x, t?.z ?? z); cam.setView({ distance }); buildings.rush = true; },
    clear: () => { siegeTowns.length = 0; removeAll(); state.threats = { bandits: false, waegu: false }; stock.ledger.checking = false; state.foodGrace = state.time + 9; },
  });
  Object.assign(window, { perf: P, perfBudget: PERF_BUDGET });
  if (perfArg === '1') void P.run(ui, perfInfo);
});

// 개발 중 콘솔에서 상태를 들여다볼 수 있게
Object.assign(window as object, { autoQuality,
  /** 시험용: 화면 없이 게임 날 수만큼 앞으로 (팔도까지). 컴퓨터 빠르기와 상관없이 같은 결과가 나온다 */
  simStep(days: number) {
    const sec = days * DAY.length, chunk = 1;
    for (let t = 0; t < sec - 1e-6; t += chunk) { game.advance(chunk); campaignTick(chunk); }
  },
  simRngState, pathWarm,
  korea, world, descend, towns, armyView, crossView, crossLink, crossNotes: () => (cp ? crossNotes(cp) : []), cpLive: cp, armyAt,
  /** 나루 자리 (사진용) · 나루 시험 */
  ferrySpots: (boat: BoatId = 'small', n = 3) => ferrySpots(ferries, terrain, WORLD.home / 2, boat, n),
  ferryTest: () => ferryTest(ferries, state, mover, pathfinder, terrain, WORLD.home / 2, {
    build: (p) => { const id = faction.buildFerry(p.boat, p.shape!.a, p.shape!.b); return typeof id === 'string' ? id : state.building(id)!; },
    finish: (b) => construction.skipTo(b, 99),
    remove: (uid) => { faction.removeFerry(uid); },
    crew: (b, n) => { const j = labor.jobForBuilding(b); if (j) labor.setWant(j, n); labor.reconcile(); },
    reload: () => { const why = loadGame(JSON.parse(JSON.stringify(serialize(state)))); return why ? String(why) : null; },
  }),
  bridgeWorkTest: () => {
    const lock = bridges.unlocked, free = crew.autoSupply, work = bridges.working, flooded = bridges.flooded;
    bridges.unlocked = () => true; crew.autoSupply = true; bridges.working = () => true; bridges.flooded = () => false;
    try {
      return bridgeWorkTest(bridges, pathfinder, terrain, WORLD.home / 2, {
        flood: (on) => { bridges.flooded = () => on; },
        reload: () => { const why = loadGame(JSON.parse(JSON.stringify(serialize(state)))); crew.autoSupply = true; return why ? String(why) : null; },
        frame: (dt) => { bridgeCrew.update(dt); bridgeView.frame(dt, bridgeCrew.boats); },
        men: () => bridgeCrew.units.length,
      });
    } finally { bridges.unlocked = lock; crew.autoSupply = free; bridges.working = work; bridges.flooded = flooded; }
  },
  /** 두 해 동안의 섶다리·여울·나루 (다리와 물만 돌린다) */
  seasonTest: () => {
    const lock = bridges.unlocked; bridges.unlocked = () => true;
    try { return flood ? seasonTest(bridges, roadNet, bridgeWear, flood, state, pathfinder, terrain, WORLD.home / 2, game.bus, { flooded: () => !!waterways?.flood, ferryPace: () => ferries.slow() }) : null; } finally { bridges.unlocked = lock; }
  },
  /** 다리 위 싸움 · 헐기 · 태우기 · 나룻배 빼앗기 · 임시 다리 (싸움에 드는 시스템만 돌린다) */
  warTest: (games?: number) => {
    const lock = bridges.unlocked, free = crew.autoSupply, lay = (kind: Parameters<typeof layBridge>[4], o: Parameters<typeof layBridge>[5]) => layBridge(bridges, roadNet, terrain, WORLD.home / 2, kind, o);
    bridges.unlocked = () => true; crew.autoSupply = true;
    try {
      return warTest(bridgeWar, bridges, ferries, military, combat, pathfinder, state, {
        step: (dt) => { colliders.sync.update(dt); mover.update(); ferries.update(dt); colliders.post.update(dt); military.update(dt); combat.update(dt); bridges.update(dt); bridgeWar.update(dt); },
        lay, lift: (L) => liftBridge(bridges, roadNet, L), spots: () => {
          // 관아에서 걸어 닿는 쪽에 움막이 서는, 가장 가까운 나루 자리 (건너편은 걸어서 못 가거나 아주 멀다)
          const g = state.buildings.find((b) => b.defId === 'gwana'), hub: [number, number] = g ? (doorPoint(g, 2) as [number, number]) : [0, 0], far = (p: ReturnType<typeof ferrySpots>[number]) => Math.min(...p.shape!.ends.map((e) => Math.hypot(e.at[0] - hub[0], e.at[1] - hub[1])));
          for (const p of ferrySpots(ferries, terrain, WORLD.home / 2, 'small', 80).sort((a, b) => far(a) - far(b))) {
            const [a, b] = p.shape!.ends, near = pathfinder.byLand(hub, a.at, 'foot'), q = near ? p : pathfinder.byLand(hub, b.at, 'foot') ? ferries.between('small', p.shape!.b, p.shape!.a) : null;
            if (!q || typeof q === 'string' || !q.ok) continue;
            const r = pathfinder.find(...a.at, ...b.at, 'foot', true);
            if (!r || pathfinder.timeOf(r, 'foot', true, 1.7) > 300) return [q];
          }
          return [];
        },
        ferry: (p) => { const id = faction.buildFerry(p.boat, p.shape!.a, p.shape!.b); if (typeof id === 'string') return id; const b = state.building(id)!; construction.skipTo(b, 99); return b; },
        unferry: (uid) => { faction.removeFerry(uid); },
      }, games);
    } finally { bridges.unlocked = lock; crew.autoSupply = free; }
  },
  /** 장면 '다리 테스트'를 세워 초만큼 돌리고 살핀다 */
  bridgeSceneTest: (sec: number = BRIDGE_SCENE.test) => {
    const miss = openBridgeScene();
    for (let t = 0; t < sec; t += 0.5) game.advance(0.5);
    const s = bridgeScene?.sites ?? [];
    return { miss, bad: bridgeScene?.verdict() ?? [], sites: s.map((q) => ({ 이름: q.name, 폭: q.bridge?.wet.toFixed(1) ?? '', 사람: q.people, 수레: q.carts, 병사: q.men, 줄: q.line })) };
  },
  bridgeScene,
  layBridge: (kind: Parameters<typeof layBridge>[4], o?: Parameters<typeof layBridge>[5]) => { const lock = bridges.unlocked; bridges.unlocked = () => true; try { return layBridge(bridges, roadNet, terrain, WORLD.home / 2, kind, o); } finally { bridges.unlocked = lock; } },
  liftBridge: (L: Parameters<typeof liftBridge>[2]) => liftBridge(bridges, roadNet, L),
  bridgeTest: () => {
    const lock = bridges.unlocked, free = crew.autoSupply;
    bridges.unlocked = () => true; crew.autoSupply = true;
    try { return bridgeTest(bridges, roadNet, pathfinder, terrain, WORLD.home / 2); } finally { bridges.unlocked = lock; crew.autoSupply = free; }
  },
  /** 한 줄 다리에서 비켜 주기 · 물 건너 길 연결 · 물가에서 서기 */
  trafficTest: () => {
    const lock = bridges.unlocked, free = crew.autoSupply;
    bridges.unlocked = () => true; crew.autoSupply = true;
    try { return trafficTest(bridges, roadNet, pathfinder, terrain, mover, traffic, link, state, WORLD.home / 2, (() => { const g = state.buildings.find((b) => b.defId === 'gwana'); return (g ? doorPoint(g, 2) : [0, 0]) as [number, number]; })()); } finally { bridges.unlocked = lock; crew.autoSupply = free; }
  },
  traffic,
  waterTest: () => { if (!world) return null; const r = { shape: fordShapes(world.t), path: fordPaths(world.terrain, pathfinder, WORLD.home / 2) }; pathfinder.setFlood(!!waterways!.flood); return r; },
  pagedTest: () => pagedTest(state, terrain, colliders.idsOf),
  camp: () => cp, campaignMap, campaignTest, campaignCalibrate, switchRegion, marching, marchDialog,
  alarm, bandits, waegu, waeguShip, weaponCheck, weaponGallery, sound, arrowFx,
  buildingsView: buildings, BUILDING_LOD,
  advice, errorReport, reportFailure, tutorial, seen, pick, pickWin, dock, openMenu, notices, settingsPanel, book, pause, TOOLS, resetInput, toast, setSetting, school, exams, offices, eduTest, research, military, combat, squadUi, researchPanel, gentryTest, saveToSlot, inputMode, classes, land, addons, landTool, landArt, landTest,
  buildTest,
  labor, buildCrew, roofGrainCheck, wallJointCheck, integrity, jointCheck, jointSum, debugView, DEBUG_VIEWS, mines, mineScene, veinCheck, veinView, mineView, grainView, generateHanok, wellTest, waterSys, dev, farms, colTest, doors, colView,
  ferries, ferryTool, ferryView, waterways, flood, waterView, bridges, bridgeTool, bridgeView, bridgePicker, bridgeCrew, bridgeWear, bridgeWar, bridgePanel, selectBridge, drift, dockFor, eco, animals, ecoView, setEcoOverlay, huntTest, fishTest, foodSys, hud, docks, dockOf, fishing, game, state, Registry, build, terrain, renderer, rig, pits, forest, forestTest, clayTest, labels, select, pitTool, areaTool, pitView, panel, quarryGhost, occTest, placementPerf, occView, plots, plotView, plotEdit, plotTool, plotPanel, homes, autoSave, readSlot, exportSlot, importFile, bootSlot, saveProblem, listSlots, loadGame, serialize, walls, wallView, setWall, wallTop, siege, siegeView, siegePanel, siegeTest, siegeAttack, siegeTowns, clipLog, siegeMath: { odds, oddsReady, defSide, assailOf, autoResolve, wallToAbstract, wallMul, SIEGE_WAR, hallSite }, forts, fortView, fortTool, fortPanel, fortCrew, selectFort, earth, earthView, earthTool, earthCrew, swidden, roadNet, pathfinder, mover, link, carts, speedTest, joinTest, roadView, roadTool, construction, crew, occupancy, gather, haul, stock, faction, natureMesh, people, villagers, autoPlace, cam, buildings, placer, colliders,
  /** 예전 형식 건물 데이터를 불러와 본다 (세이브 호환 확인용) */
  loadLegacy(raw: Partial<BuildingState> & { uid: number; defId: string }) {
    const b = migrateBuilding(raw);
    state.buildings.push(b);
    state.nextUid = Math.max(state.nextUid, b.uid + 1);
    const def = Registry.building(b.defId);
    const fp = occupancy.footprint(def, b.variantId, b.seed ?? b.uid, b.x, b.z, b.rot);
    occupancy.occupy(b.uid, fp);
    return b;
  },
  /** 길 상태를 불러온다 (세이브 호환 확인용 — 없으면 빈 길) */
  loadRoads(raw?: Partial<RoadState>) {
    roadNet.load(raw);
  },
  ROAD_RULES,
  rectToWorld,
  validateDoorMaru: () => validateDoorMaru(Registry.buildings()),
  layoutOf: (defId: string, v?: string, seed = 4242) => getLayout(Registry.building(defId), v, seed),
});
