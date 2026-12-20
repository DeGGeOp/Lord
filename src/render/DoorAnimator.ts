import type { GameState } from '../core/GameState';
import { DOOR_ANIM, ROOF_HIDE } from '../data/colliders';
import { settings } from '../core/Settings';
import type { ColliderSystem } from '../systems/ColliderSystem';
import type { BuildingRenderer } from './BuildingRenderer';

/**
 * 문짝 여닫기 + 지붕 감추기 (그리기만 — 시뮬레이션·저장과 무관).
 * - 여닫이 문: 사람이 openDist 안으로 오면 열고, 떠나면 hold 뒤 닫는다. 가까운 사람은 미는 팔.
 * - 지붕: 설정이 켜져 있으면 고른 건물, 또는 카메라가 가까울 때 보는 점 둘레의 건물.
 */
export class DoorAnimator {
  private doors = new Map<string, { ang: number; hold: number }>();
  private push = new Map<number, number>();
  private hidden = new Set<number>();

  constructor(private state: GameState, private colliders: ColliderSystem, private buildings: BuildingRenderer) {}

  pushOf = (id: number) => this.push.get(id) ?? 0;

  frame(dt: number, cx: number, cz: number, camDist: number) {
    const D = DOOR_ANIM;
    // 사람 칸 (2m)
    const grid = new Map<number, { id: number; x: number; z: number }[]>();
    const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
    for (const u of this.state.units) {
      if (Math.abs(u.x - cx) > ROOF_HIDE.doorDist + 4 || Math.abs(u.z - cz) > ROOF_HIDE.doorDist + 4) continue;
      const k = key(Math.floor(u.x / 2), Math.floor(u.z / 2));
      let a = grid.get(k); if (!a) grid.set(k, (a = []));
      a.push({ id: u.id, x: u.x, z: u.z });
    }
    const pushNow = new Map<number, number>();
    const live = new Set<string>();
    for (const [uid] of this.colliders.all()) {
      const v = this.buildings.visual(uid);
      if (!v) continue;
      const b = this.state.building(uid);
      if (!b || Math.hypot(b.x - cx, b.z - cz) > ROOF_HIDE.doorDist) continue;
      for (const e of this.colliders.entriesOf(uid)) {
        if (!e.hinged) continue;
        const dk = uid + ':' + e.idx;
        live.add(dk);
        let st = this.doors.get(dk);
        if (!st) this.doors.set(dk, (st = { ang: 0, hold: 0 }));
        // 문 가운데에 가장 가까운 사람
        let best = 99, who = -1;
        const i0 = Math.floor(e.p[0] / 2), j0 = Math.floor(e.p[1] / 2);
        for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
          for (const q of grid.get(key(i, j)) ?? []) {
            const d = Math.hypot(q.x - e.p[0], q.z - e.p[1]);
            if (d < best) { best = d; who = q.id; }
          }
        }
        if (best < D.openDist) st.hold = D.hold;
        else st.hold -= dt;
        const want = st.hold > 0 ? D.angle : 0;
        // 여는 중에 가까이 있는 사람은 문을 민다
        if (who >= 0 && best < D.pushDist && st.ang < D.angle * 0.85 && want > 0) pushNow.set(who, 1);
        const step = D.speed * dt;
        st.ang = want > st.ang ? Math.min(want, st.ang + step) : Math.max(want, st.ang - step);
        v.setDoor(e.idx, st.ang);
      }
    }
    for (const k of this.doors.keys()) if (!live.has(k)) this.doors.delete(k);
    // 미는 팔: 부드럽게 들고 내린다
    for (const [id, k] of this.push) { if (!pushNow.has(id)) { const n = k - dt * 4; if (n <= 0) this.push.delete(id); else this.push.set(id, n); } }
    for (const id of pushNow.keys()) this.push.set(id, Math.min(1, (this.push.get(id) ?? 0) + dt * 5));

    // 지붕 감추기
    const want = new Set<number>();
    if (settings.roofHide) {
      const sel = this.buildings.selected;
      if (sel != null) want.add(sel);
      if (camDist < ROOF_HIDE.camDist) {
        for (const b of this.state.buildings) if (Math.hypot(b.x - cx, b.z - cz) < ROOF_HIDE.nearR) want.add(b.uid);
      }
    }
    for (const uid of this.hidden) if (!want.has(uid)) this.buildings.visual(uid)?.setRoofHidden(false);
    for (const uid of want) this.buildings.visual(uid)?.setRoofHidden(true);
    this.hidden = want;
  }
}
