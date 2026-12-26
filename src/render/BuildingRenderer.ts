import type { StockKey } from '../data/resources';
import * as THREE from 'three';
import { Registry } from '../core/Registry';
import type { BuildingState } from '../entities/Building';
import { getLayout, polyToWorld } from '../entities/BuildingLayout';
import { pointInPoly, samplesIn, unxform } from '../core/geom';
import type { ResourceId } from '../data/resources';
import type { ConstructionSystem } from '../systems/ConstructionSystem';
import { categoryOf, PACKAGING_ORDER, RESOURCES, resourcesOfPackaging } from '../data/resources';
import { bufferOf, storageOf } from '../data/buildings/types';
import type { WorldLabels } from '../ui/WorldLabels';
import { Terrain } from '../world/Terrain';
import { BuildingVisual } from './BuildingVisual';
import { generateHanok } from './hanok/HanokGenerator';
import { Smoke } from './Smoke';

const resName = Object.fromEntries(RESOURCES.map((r) => [r.id, r.name])) as Record<string, string>;

/** 게임 상태의 건물 목록을 3D 장면과 맞춘다. */
/** 이 거리(m)보다 멀면 기와 한 장씩을 숨기고 기와 줄 텍스처 판으로 바꾼다 */
const TILE_LOD_DIST = 120;

export class BuildingRenderer {
  readonly group = new THREE.Group();
  readonly smoke = new Smoke();
  private visuals = new Map<number, BuildingVisual>();
  /** 개발자 옵션: 소품 재고 비율 (장작더미·돌더미) */
  readonly stock = new Map<ResourceId, number>();
  private selection: THREE.Group;
  selected: number | null = null;
  /** 공사 중 부재 하나가 나타남 (월드 위치) — 옆 일꾼의 마무리 동작 */
  /** 이 자원을 받을 창고(맞는 분류의 창고·관아)에 자리가 하나도 없는가 (main이 Stockpile로 잇는다) */
  noStore: (res: ResourceId) => boolean = () => false;
  /** 카메라 위치 (기와 LOD) — main이 넣는다 */
  camPos: THREE.Vector3 | null = null;
  tileLodDist = TILE_LOD_DIST;
  onPartShown: ((uid: number, p: THREE.Vector3, stage: import('../data/stages').StageId, dur: number) => void) | null = null;

  constructor(
    private terrain: Terrain,
    private construction: ConstructionSystem,
    private labels: WorldLabels,
  ) {
    this.group.add(this.smoke.points);
    this.selection = new THREE.Group();
    this.selection.visible = false;
    this.group.add(this.selection);
  }

  /** 터 아래 흙더미가 지면까지 닿을 깊이 */
  private layout(b: BuildingState) {
    return getLayout(Registry.building(b.defId), b.variantId, b.seed ?? b.uid);
  }

  private padDepth(b: BuildingState): number {
    let min = Infinity;
    // 몸채 다각형 안·둘레 샘플 (돌린 건물도 실제 모양대로)
    for (const lp of this.layout(b).core) {
      const p = polyToWorld(lp, b.x, b.z, b.rot);
      for (const [x, z] of [...samplesIn(p, 1), ...p]) min = Math.min(min, this.terrain.heightAt(x, z));
    }
    return Math.max(0.4, b.baseY - min + 0.4);
  }

  visual(uid: number) {
    return this.visuals.get(uid);
  }

  private create(b: BuildingState): BuildingVisual {
    const def = Registry.building(b.defId);
    const model = generateHanok(def, { seed: b.seed ?? b.uid, padDepth: def.structure === 'mine' ? 0 : this.padDepth(b), variantId: b.variantId, mineWall: b.mine?.wall, podium: b.podium });
    const v = new BuildingVisual(def, model);
    v.group.position.set(b.x, b.baseY, b.z);
    v.group.rotation.y = b.rot;
    v.onSangryang = () => {
      this.labels.flash('<b>상량</b><span>종도리를 올렸다</span>', 'sangryang', v.group.localToWorld(model.ridge.clone()), 3.2);
    };
    v.onReveal = (local, stage, dur) => { if (b.status !== 'complete') this.onPartShown?.(b.uid, v.group.localToWorld(local.clone()), stage, dur); };
    this.group.add(v.group);
    this.visuals.set(b.uid, v);
    return v;
  }

  /** 건물별 더미 비율 (main: 가구 곳간 · 계절) */
  extraStock: ((b: BuildingState, set: (k: StockKey, frac: number) => void) => void) | null = null;

  frame(dt: number, buildings: BuildingState[]) {
    const alive = new Set<number>();
    for (const b of buildings) {
      alive.add(b.uid);
      const v = this.visuals.get(b.uid) ?? this.create(b);
      for (const [res, f] of this.stock) v.setStock(res, f);
      // 임시 저장이 있는 건물: 그 자원 더미는 이 건물의 저장량을 따른다 (비면 받침목만)
      const buf = bufferOf(v.def, b.variantId);
      if (buf) {
        const amt = b.buffer?.[buf.resource] ?? 0;
        v.setStock(buf.resource, amt / buf.capacity);
        if (buf.byproduct) v.setStock(buf.byproduct.resource, (b.buffer?.[buf.byproduct.resource] ?? 0) / buf.byproduct.capacity);
        const fk = `full${b.uid}`;
        if (b.status === 'complete' && amt >= buf.capacity - 1e-6) {
          const none = this.noStore(buf.resource);
          this.labels.set(fk, none
            ? `<b>보관할 곳이 없음</b><span>${resName[buf.resource]} ${Math.floor(amt)}/${buf.capacity} · ${categoryOf(buf.resource) === 'food' ? '식량 창고' : '자재 창고'}를 지어야 함</span>`
            : `<b>저장 공간 가득 참</b><span>${resName[buf.resource]} ${Math.floor(amt)}/${buf.capacity} · 창고로 날라야 함</span>`, 'stall', () => v.group.localToWorld(v.model.top.clone()));
        } else this.labels.remove(fk);
      }
      // 건물마다 따로 정하는 더미 (가구 곳간 볏섬 = 가구 곳간 쌀 · 계절 나무·박·멍석)
      this.extraStock?.(b, (k, f) => v.setStock(k, f));
      // 창고: 마당 더미는 자원별 저장량(자원별 상한 대비)을 따른다
      const role = storageOf(v.def);
      if (role && b.status === 'complete') {
        for (const r of RESOURCES) v.setStock(r.id, (b.store?.[r.id] ?? 0) / (role.caps?.[r.id] ?? role.capacity));
        // 포장 구역 더미: 그 포장을 쓰는 자원들의 저장량 합 / 상한 합
        for (const pk of PACKAGING_ORDER) {
          let have = 0, cap = 0;
          for (const id of resourcesOfPackaging(pk)) {
            const c = role.caps?.[id];
            if (c === undefined) continue;
            have += b.store?.[id] ?? 0; cap += c;
          }
          if (cap > 0) v.setStock(`pack:${pk}`, have / cap);
        }
      }
      v.sync(b.stageIndex, this.construction.stageFraction(b), this.construction.siteStock(b));
      v.frame(dt);
      if (this.camPos) v.setLod(this.camPos.distanceTo(v.group.position) > this.tileLodDist);
      // 자재 부족 표시
      const key = `stall${b.uid}`;
      if (b.status === 'stalled') {
        const miss = Object.entries(this.construction.missing(b))
          .map(([k, n]) => `${resName[k] ?? k} ${Math.ceil(n ?? 0)}`).join(' · ');
        this.labels.set(key, `<b>자재 부족</b><span>${miss}</span>`, 'stall', () => v.group.localToWorld(v.model.top.clone()));
      } else this.labels.remove(key);
      if (b.status === 'complete' && v.model.smoke) {
        this.smoke.emit(b.uid, v.group.localToWorld(v.model.smoke.clone()), dt);
      }
    }
    for (const [uid, v] of this.visuals) {
      if (!alive.has(uid)) {
        this.group.remove(v.group);
        v.dispose();
        this.visuals.delete(uid);
        this.labels.remove(`stall${uid}`);
        this.labels.remove(`full${uid}`);
        if (this.selected === uid) this.select(null, buildings);
      }
    }
    this.smoke.update(dt);
  }

  /** 완공 연출 */
  celebrate(uid: number) {
    const v = this.visuals.get(uid);
    if (!v) return;
    this.labels.flash('<b>완공</b><span>건물이 다 지어졌다</span>', 'complete', v.group.localToWorld(v.model.top.clone()), 3);
  }

  /** 지면 좌표에 있는 건물 */
  pick(x: number, z: number, buildings: BuildingState[]): number | null {
    for (const b of buildings) {
      const L = this.layout(b);
      const [lx, lz] = unxform(x, z, b.x, b.z, b.rot);
      if (pointInPoly(lx, lz, L.eave) || L.core.some((p) => pointInPoly(lx, lz, p))) return b.uid;
    }
    return null;
  }

  select(uid: number | null, buildings: BuildingState[]) {
    this.selected = uid;
    this.selection.clear();
    const b = uid != null ? buildings.find((x) => x.uid === uid) : undefined;
    if (!b) { this.selection.visible = false; return; }
    // 실제 점유 영역(ㄱ자 등)의 테두리
    const mat = new THREE.MeshBasicMaterial({ color: 0x9c2f26, transparent: true, opacity: 0.85, depthWrite: false });
    const t = 0.12;
    // 몸채 외곽(ㄱ자 등)을 따라 — 각 변을 그 방향으로 돌린 얇은 띠
    const L = this.layout(b);
    for (const poly of L.core.slice(0, 1)) {
      poly.forEach((a, i) => {
        const c = poly[(i + 1) % poly.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 1e-4) return;
        const m = new THREE.Mesh(new THREE.BoxGeometry(len + t, 0.06, t), mat);
        m.position.set((a[0] + c[0]) / 2, 0.06, (a[1] + c[1]) / 2);
        m.rotation.y = -Math.atan2(c[1] - a[1], c[0] - a[0]);
        this.selection.add(m);
      });
    }
    this.selection.position.set(b.x, b.baseY, b.z);
    this.selection.rotation.y = b.rot;
    this.selection.visible = true;
  }

  stats() {
    let calls = 0, parts = 0, baked = 0;
    for (const v of this.visuals.values()) { calls += v.drawCalls; parts += v.partCount; if (v.isBaked) baked++; }
    return { count: this.visuals.size, calls, parts, baked };
  }
}
