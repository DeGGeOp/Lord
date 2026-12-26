import type { GameState } from '../core/GameState';
import { COMBAT, strikeSpeed } from '../data/combat';
import { weaponIdOf } from '../data/units';
import { WEAPONS } from '../data/weapons';
import type { UnitStateData } from '../entities/Unit';

/**
 * 디버그 장면 '무기 자세 확인': 포졸·도적·왜구를 나란히 세우고 같은 순서를 되풀이한다.
 * 차렷 → 행진 → 겨눔 → 찌르기·베기 3번(가운데·위·아래) → 걸어 막기 → 맞음 → 쓰러짐.
 * 방향(갤러리 '방향' 슬라이더·자동 회전)으로 360° 돌려 본다. 손·자루·옷자락 검사는 render/people weaponCheck.
 */
interface Row { unitType: string; weapon: string }
const ROWS: Row[] = [
  { unitType: 'podol', weapon: 'dangpa' },
  { unitType: 'dojeok', weapon: 'club' },
  { unitType: 'dojeok', weapon: 'nat' },
  { unitType: 'waegu', weapon: 'waegeom' },
  { unitType: 'waegu', weapon: 'chang' },
  { unitType: 'waeguGung', weapon: 'yumi' },
];

type Step = { name: string; dur: number; action: string; move?: boolean; v?: number };
const S = COMBAT.strike;
const STEPS: Step[] = [
  { name: '차렷', dur: 2.2, action: 'attention' },
  { name: '행진', dur: 2.6, action: 'march', move: true },
  { name: '겨눔', dur: 1.6, action: 'guard' },
  { name: '찌르기 1', dur: S.windup + S.recover + 0.35, action: 'strike', v: 0 },
  { name: '찌르기 2', dur: S.windup + S.recover + 0.35, action: 'strike', v: 1 },
  { name: '찌르기 3', dur: S.windup + S.recover + 0.35, action: 'strike', v: 2 },
  { name: '걸어 막기', dur: COMBAT.react.block + 0.5, action: 'block' },
  { name: '맞음', dur: COMBAT.react.recoil + 0.5, action: 'recoil' },
  { name: '쓰러짐', dur: 2.4, action: 'fall' },
];
export const WEAPON_CYCLE = STEPS.reduce((a, s) => a + s.dur, 0);

export class WeaponGallery {
  ids: number[] = [];
  private base: { x: number; z: number }[] = [];
  private t = 0;
  /** 지금 단계 이름 (화면 표시) */
  step = '';
  /** 방향 (라디안) — 0 = 카메라 쪽 */
  yaw = 0;
  spin = false;

  constructor(private state: GameState) {}

  get on() { return this.ids.length > 0; }

  /** only = 한 줄만 (모양 검사) */
  start(x: number, z: number, only?: Row) {
    this.stop();
    this.t = 0;
    const rows = only ? [only] : ROWS;
    rows.forEach((r, i) => {
      const px = x + (i - (rows.length - 1) / 2) * 2.2, pz = z;
      // 원하는 무기가 나오는 시드 (병종 무기 목록에서 시드로 고르므로)
      let seed = 1000 + i * 37;
      while (weaponIdOf(r.unitType, seed) !== r.weapon) seed++;
      const id = this.state.nextUnitId++;
      this.state.units.push({
        id, role: 'villager', home: -1, x: px, z: pz, cx: px, cz: pz, state: 'work', timer: 1e9, sex: 'm', age: 28,
        duty: 'military', action: 'attention', align: true, fx: px, fz: pz + 10, debug: true, unitType: r.unitType, seed,
      } as UnitStateData);
      this.ids.push(id);
      this.base.push({ x: px, z: pz });
    });
  }

  stop() {
    if (!this.ids.length) return;
    const set = new Set(this.ids);
    this.state.units = this.state.units.filter((u) => !set.has(u.id));
    this.ids = [];
    this.base = [];
  }

  /** 글자: 줄마다 무기 이름 */
  labels(): { x: number; z: number; text: string }[] {
    return ROWS.map((r, i) => ({ ...this.base[i], text: WEAPONS[r.weapon].name }));
  }

  tick(dt: number) {
    if (!this.ids.length) return;
    this.t += dt;
    if (this.spin) this.yaw += dt * 0.6;
    let k = this.t % WEAPON_CYCLE, step = STEPS[0];
    for (const s of STEPS) { if (k < s.dur) { step = s; break; } k -= s.dur; }
    this.step = step.name;
    const fy = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.ids.forEach((id, i) => {
      const u = this.state.units.find((q) => q.id === id);
      if (!u) return;
      const b = this.base[i];
      // 행진: 앞으로 걸어갔다가 (다음 바퀴 처음에 제자리로)
      const marchStart = STEPS[0].dur, marchDur = STEPS[1].dur;
      const walked = Math.max(0, Math.min(marchDur, (this.t % WEAPON_CYCLE) - marchStart)) * 1.1;
      u.x = b.x + fy * walked; u.z = b.z + fz * walked;
      u.cx = u.x; u.cz = u.z;
      u.fx = u.x + fy * 10; u.fz = u.z + fz * 10;
      u.state = step.move ? 'wander' : 'work';
      u.action = step.action;
      u.actT = k;
      if (step.action === 'strike') {
        // 찌르기 길이는 사람마다 다르다 (strikeSpeed) — 한 번만 찌르도록 actT를 그 길이 안에
        const dur = (S.windup + S.recover) * strikeSpeed(u.seed ?? u.id);
        u.actT = Math.min(k, dur * 0.999);
        u.actV = step.v;
      } else u.actV = undefined;
      if (step.action === 'fall') u.fallen = { t: k, injured: true, dirX: 0, dirZ: 1 };
      else u.fallen = undefined;
    });
  }
}
