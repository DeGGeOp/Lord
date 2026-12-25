import type { EventBus } from '../core/EventBus';
import type { GameState } from '../core/GameState';
import { SOUND } from '../data/sound';
import { weaponIdOf } from '../data/units';
import { weaponDef, type WeaponDef } from '../data/weapons';
import type { UnitStateData } from '../entities/Unit';
import type { ArrowFx } from '../render/ArrowFx';
import type { Sound } from './Sound';

/**
 * 전투·훈련 사건 → 소리 (src/audio/Sound) · 화살 그림 (render/ArrowFx).
 * 찌르기 소리는 찌르기 시작(combat:swing), 맞힘·막힘은 판정(combat:damage) = 가장 멀리 뻗은 순간.
 * 막힘 소리는 두 무기 재질로 고른다 (쇠·쇠 / 쇠·나무), 창이 막으면 곁날로 걸어 막는 소리.
 */
export class CombatSounds {
  private drumAt = new Map<number, number>();
  private stepAt = new Map<number, number>();
  private t = 0;

  constructor(private state: GameState, bus: EventBus, private sound: Sound, private arrows: ArrowFx, private heightAt: (x: number, z: number) => number) {
    bus.on('combat:swing', ({ unit }) => {
      const u = this.unit(unit), w = this.weapon(u);
      if (!u || !w) return;
      const y = this.y(u) + 1.1;
      if (w.sound.swing === 'bow') return; // 활은 놓는 순간(판정)에
      this.sound.play(w.sound.swing === 'thrust' ? 'whoosh' : 'swing', u.x, y, u.z);
      if (Math.random() < 0.18) this.sound.play('shout', u.x, y + 0.3, u.z, 0.7);
    });
    bus.on('combat:damage', ({ unit, target, amount }) => {
      const a = unit != null ? this.unit(unit) : undefined, wa = this.weapon(a);
      if (target < 0) {
        // 건물 치기
        if (a) this.sound.play('hitWood', a.x, this.y(a) + 1, a.z);
        return;
      }
      const e = this.unit(target);
      if (!e) return;
      const ey = this.y(e) + 1.1;
      if (wa?.kind === 'bow' && a) {
        this.sound.play('bowRelease', a.x, this.y(a) + 1.2, a.z);
        this.arrows.shoot(a.x, this.y(a) + 1.25, a.z, e.x, ey, e.z, wa.arrowSpeed ?? 38);
        this.sound.play('arrow', (a.x + e.x) / 2, ey, (a.z + e.z) / 2);
        if (amount > 0) this.sound.play('hitBody', e.x, ey, e.z, 0.7);
        return;
      }
      if (amount > 0) { this.sound.play('hitBody', e.x, ey, e.z); return; }
      const we = this.weapon(e);
      const metal = (wa?.sound.clash ?? 'wood') === 'metal' && (we?.sound.clash ?? 'wood') === 'metal';
      if (we?.kind === 'polearm' && Math.random() < 0.6) this.sound.play('parry', e.x, ey, e.z);
      else this.sound.play(metal ? 'clashMetal' : 'clashWood', e.x, ey, e.z);
    });
    bus.on('combat:fell', ({ unit }) => {
      const u = this.unit(unit);
      if (!u) return;
      this.sound.play('fall', u.x, this.y(u) + 0.3, u.z);
      this.sound.play('shout', u.x, this.y(u) + 1.3, u.z, 0.8, 0.85);
    });
    bus.on('combat:started', ({ a, b }) => {
      for (const id of [a, b]) {
        const s = this.state.squads.find((q) => q.id === id);
        if (!s) continue;
        s.members.slice(0, 3).forEach((m, i) => {
          const u = this.unit(m);
          if (u) setTimeout(() => this.sound.play('shout', u.x, this.y(u) + 1.3, u.z), i * 140);
        });
      }
    });
    bus.on('alarm:raised', () => {
      const hall = this.state.buildings.find((b) => b.defId === 'gwana');
      if (!hall) return;
      for (let i = 0; i < 6; i++) setTimeout(() => this.sound.play('drum', hall.x, this.heightAt(hall.x, hall.z) + 1.5, hall.z), i * 380);
    });
  }

  private unit(id: number) { return this.state.units.find((u) => u.id === id); }
  /** 사람이 선 높이 (성벽 위 포함 — main) */
  yOf: ((u: UnitStateData) => number) | null = null;
  private y(u: UnitStateData) { return this.yOf ? this.yOf(u) : this.heightAt(u.x, u.z); }
  private weapon(u: UnitStateData | undefined): WeaponDef | undefined {
    if (!u) return undefined;
    return weaponDef(u.weapon ?? (u.unitType ? weaponIdOf(u.unitType, u.seed ?? u.id) : u.duty === 'military' ? 'dangpa' : undefined));
  }

  /** 매 프레임: 연무장 북 · 행진 발소리 (부대마다 하나) */
  frame(dt: number) {
    this.t += dt;
    if (!this.sound.ready) return;
    const seen = new Set<number>();
    for (const u of this.state.units) {
      if (u.action === 'drum') {
        seen.add(u.id);
        const next = this.drumAt.get(u.id) ?? this.t;
        if (this.t >= next) { this.sound.play('drum', u.x, this.y(u) + 1, u.z); this.drumAt.set(u.id, this.t + Math.PI / 7); }
      }
    }
    for (const id of this.drumAt.keys()) if (!seen.has(id)) this.drumAt.delete(id);
    for (const s of this.state.squads) {
      const m = s.members.map((id) => this.unit(id)).filter((u): u is UnitStateData => !!u && (u.action === 'march' || (u.state === 'wander' && !!u.soldier)));
      if (m.length < 2) continue;
      const next = this.stepAt.get(s.id) ?? 0;
      if (this.t < next) continue;
      this.stepAt.set(s.id, this.t + SOUND.stepEvery * (0.9 + Math.random() * 0.2));
      const cx = m.reduce((a, u) => a + u.x, 0) / m.length, cz = m.reduce((a, u) => a + u.z, 0) / m.length;
      this.sound.play('step', cx, this.heightAt(cx, cz), cz, Math.min(1.6, 0.6 + m.length * 0.06));
    }
  }
}
