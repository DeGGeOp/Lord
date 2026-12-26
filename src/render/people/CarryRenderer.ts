import * as THREE from 'three';
import { TORSO_Y, torsoOuterR } from './garments';
import { carryLayout, type CarryLayout, type CarrySlot, type CarryStyle } from '../../data/carry';
import type { ResourceId } from '../../data/resources';
import { mulberry32 } from '../../core/rng';
import { JIGE, P, PIECE_COLOR, slotBox } from './carryPieces';
import { peopleMaterials } from './fabric';
import { BODY, type Rig } from './Rig';

/** 한 사람의 짐 그리기 입력 */
export interface CarryView {
  style: CarryStyle;
  /** 짐이 없으면 undefined (빈 지게) */
  res?: ResourceId;
  /** 완전히 놓인 조각 수 (아래 슬롯부터) */
  filled: number;
  /** 옮기는 중인 조각: f 0 = 더미, 1 = 슬롯 */
  moving?: { index: number; f: number };
  /** 새끼줄로 묶였는가 */
  rope: boolean;
  /** 0 = 몸에 짐(머리에 임), 1 = 땅에 받쳐 둠. 사이는 내리고 지는 중 */
  place: number;
  /** 받쳐 두는 자리 (땅 높이 y, 방향) */
  placeAt?: { x: number; y: number; z: number; heading: number };
  /** 더미 자리 (싣는 조각이 오는 곳 / 내린 조각이 가는 곳) */
  pile?: { x: number; y: number; z: number };
  /** 지게 2차 흔들림 (라디안) */
  lagPitch: number;
  lagRoll: number;
  /** 작대기: 손에 / 지게 받침 / 없음 */
  stick: 'hand' | 'prop' | 'none';
  /** 그릇(함지·광주리·바지게)을 보일까 */
  container: boolean;
  seed: number;
  /** 사람이 선 땅 높이 */
  ground: number;
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();
const _p = new THREE.Vector3(), _p2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
/** 몸통 높이 a~b에서 가장 굵은 반지름 */
const widest = (a: number, b: number) => { let r = 0; for (let i = 0; i <= 6; i++) { const y = a + ((b - a) * i) / 6; if (y >= TORSO_Y[0] && y <= TORSO_Y[1]) r = Math.max(r, torsoOuterR(y)); } return r; };
/** 짐 틀을 지고 내려놓을 때 몸을 비켜 도는 폭 (m) */
const CARRY_ARC = { head: 0.42, jige: 0.34 };
const _half = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();

/** 레이아웃 슬롯이 경계 상자를 벗어나면 개발 중 경고 (한 번만) */
const checked = new Set<CarryLayout>();
function checkBounds(l: CarryLayout, style: CarryStyle) {
  if (checked.has(l)) return;
  checked.add(l);
  l.slots.forEach((s, i) => {
    const [mn, mx] = slotBox(s);
    for (let a = 0; a < 3; a++) {
      if (mn[a] < l.bounds.min[a] - 1e-3 || mx[a] > l.bounds.max[a] + 1e-3) {
        console.warn(`[짐] ${style}/${l.resource} 슬롯 ${i}(${s.piece})이 경계 상자 밖`, s.pos);
        return;
      }
    }
  });
}

/**
 * 지게·머리 짐 렌더러. 사람 견본 골격에 자세를 적용한 직후 불려,
 * 몸통/머리/손의 월드 행렬에 지게·그릇·짐 조각·새끼줄을 붙여 공유 InstancedMesh에 넣는다.
 * 일꾼마다 메쉬를 만들지 않는다. 멀리서는 새끼줄·작은 돌·밀삐를 생략한다.
 */
export class CarryRenderer {
  private frame = new THREE.Matrix4();

  add(c: CarryView, rig: Rig, far: boolean, push: (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, col: THREE.Color) => void) {
    const { smooth, cloth } = peopleMaterials();
    const g = P();
    const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string, mat: THREE.Material = smooth, shade = 1) =>
      push(geo, mat, m, _c.setHex(PIECE_COLOR[key]).multiplyScalar(shade));

    // 1) 짐 틀(지게·그릇)의 월드 행렬: 몸에 진 자리 ↔ 땅에 받친 자리 사이를 보간
    const frame = this.frame;
    const worn = this.wornMatrix(c, rig, _m);
    if (c.place > 0 && c.placeAt) {
      const placed = this.placedMatrix(c, _m2);
      if (c.place >= 1) frame.copy(placed);
      else {
        const t = c.place;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), s = new THREE.Vector3();
        worn.decompose(a, qa, s);
        placed.decompose(b, qb, s);
        // 머리 짐은 먼저 앞으로 나온 뒤 내려간다 (정수리에서 바로 내리면 얼굴을 지난다)
        const y = a.y + (b.y - a.y) * (c.style === 'head' ? Math.pow(t, 1.9) : t);
        a.lerp(b, t);
        a.y = y + Math.sin(Math.PI * t) * (c.style === 'head' ? 0.12 : 0.18);
        // 몸을 비켜 돈다: 지게는 등 뒤로, 그릇은 가슴 앞으로
        const h = c.placeAt.heading, out = Math.pow(Math.sin(Math.PI * t), c.style === 'head' ? 0.5 : 1) * (c.style === 'head' ? CARRY_ARC.head : -CARRY_ARC.jige) * rig.root.scale.x;
        a.x += Math.sin(h) * out; a.z += Math.cos(h) * out;
        qa.slerp(qb, t);
        frame.compose(a, qa, s);
      }
    } else frame.copy(worn);

    // 2) 틀
    if (c.style === 'jige') {
      put(g.jigeFrame, frame, 'jigeFrame');
      put(g.deungtae, frame, 'deungtae', cloth);
      if (!far && c.place < 0.5) put(g.milppi, frame, 'milppi', cloth);
    } else if (c.style === 'head' && c.container) {
      if (c.place < 1) put(g.ttwari, this.headTop(rig, _m3), 'ttwari', cloth);
    }
    // 작대기
    if (c.stick === 'hand') this.stickInHand(rig, c, put);
    else if (c.stick === 'prop' && c.style === 'jige') this.stickProp(frame, c, put);

    if (!c.res) return;
    const l = carryLayout(c.style, c.res);
    checkBounds(l, c.style);
    if (c.container) {
      if (l.container === 'bajige') put(g.bajige, _m3.copy(frame).multiply(_m2.makeTranslation(0, -0.01, -0.27)), 'bajige', cloth);
      else if (l.container === 'hamji') put(g.hamji, _m3.copy(frame).multiply(_m2.makeTranslation(0, 0.04, 0)), 'hamji');
      else if (l.container === 'samtaegi') put(g.samtaegi, _m3.copy(frame).multiply(_m2.makeTranslation(0, 0.03, 0)), 'samtaegi', cloth);
      else if (l.container === 'gwangju') put(g.gwangju, _m3.copy(frame).multiply(_m2.makeTranslation(0, 0.04, 0)), 'gwangju', cloth);
    }

    // 3) 슬롯
    this.addLoad(l, c.filled, frame, far, c.seed, put, c.moving, c.pile, rig);

    // 4) 새끼줄: 채운 짐을 실제로 감싸는 자리에
    if (c.rope && !far && l.rope && c.filled > 0 && l.pattern !== 'mound') this.ropes(l, c.filled, frame, c.style, put);
  }


  /**
   * 짐 조각 (레이아웃 슬롯을 아래부터 filled개) — 주어진 틀 행렬 기준.
   * 지게·머리 짐과 수레 짐칸이 함께 쓴다.
   */
  addLoad(l: CarryLayout, filled: number, frame: THREE.Matrix4, far: boolean, seed: number,
    put: (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string, mat?: THREE.Material, shade?: number) => void,
    moving?: { index: number; f: number }, pile?: { x: number; y: number; z: number }, rig?: Rig) {
    const { smooth } = peopleMaterials();
    const g = P();
    const c = { filled, moving, pile };
    const total = l.slots.length;
    const rand = mulberry32(seed * 131 + 7);
    const jit = l.slots.map(() => [rand(), rand(), rand(), rand()]);
    if (l.pattern === 'mound') {
      // 흙: 봉우리 하나가 담긴 만큼 높아진다
      const k = c.filled / total;
      if (k > 0) {
        const s0 = l.slots[0];
        _m3.compose(_p.set(s0.pos[0], s0.pos[1] - 0.06, s0.pos[2]), _q.identity(), _s.set(0.75 + 0.25 * k, 0.25 + 0.75 * k, 0.75 + 0.25 * k));
        put(g.clayMound, _m2.multiplyMatrices(frame, _m3), 'clayMound');
      }
    } else {
      for (let i = 0; i < Math.min(c.filled, total); i++) {
        const s = l.slots[i];
        if (far && s.small) continue;
        this.slotMatrix(l, s, jit[i], _m3);
        put(g[s.piece], _m2.multiplyMatrices(frame, _m3), s.piece, smooth, 0.92 + jit[i][3] * 0.14);
      }
    }
    // 옮기는 중인 조각: 더미 ↔ 슬롯 사이 포물선
    if (c.moving && c.pile && c.moving.index < total) {
      const s = l.slots[c.moving.index];
      const jt = jit[c.moving.index];
      const local = this.slotMatrix(l, s, jt, _m3);
      if (l.pattern === 'mound') local.makeTranslation(s.pos[0], s.pos[1] + 0.12, s.pos[2]);
      const end = _m2.multiplyMatrices(frame, local);
      end.decompose(_p, _q, _s);
      const f = c.moving.f;
      _p2.set(c.pile.x, c.pile.y + 0.07, c.pile.z);
      _p2.lerp(_p, f);
      _p2.y += Math.sin(Math.PI * f) * 0.3;
      const piece = l.pattern === 'mound' ? 'clayLump' : s.piece;
      if (rig) this.clearBody(_p2, rig, g[piece], _q, _s.x);
      put(g[piece], _m.compose(_p2, _q, _s), piece, smooth, 0.92 + jt[3] * 0.14);
    }

  }

  /** 몸에 진(인) 자리: 지게 = 몸통 뒤 + 흔들림, 머리 = 정수리, 안기 = 가슴 앞 */
  private wornMatrix(c: CarryView, rig: Rig, out: THREE.Matrix4) {
    if (c.style === 'jige') {
      out.copy(rig.torso.matrixWorld).multiply(_m3.makeTranslation(JIGE.mount.x, JIGE.mount.y, JIGE.mount.z));
      if (c.lagPitch || c.lagRoll) {
        out.multiply(_m3.makeTranslation(JIGE.pivot.x, JIGE.pivot.y, JIGE.pivot.z))
          .multiply(_m3.makeRotationFromEuler(_e.set(c.lagPitch, 0, c.lagRoll)))
          .multiply(_m3.makeTranslation(-JIGE.pivot.x, -JIGE.pivot.y, -JIGE.pivot.z));
      }
      return out;
    }
    if (c.style === 'head') return this.headTop(rig, out);
    return out.copy(rig.torso.matrixWorld).multiply(_m3.makeTranslation(0, 0.2, 0.3));
  }

  /** 정수리 (똬리 자리) */
  private headTop(rig: Rig, out: THREE.Matrix4) {
    return out.copy(rig.head.matrixWorld).multiply(_m2.makeTranslation(0, BODY.HEAD_R * 0.97, 0));
  }

  /** 땅에 받친 자리: 지게는 새장 발이 땅에 닿고 뒤로 기울어 작대기에 기댄다 */
  private placedMatrix(c: CarryView, out: THREE.Matrix4) {
    const a = c.placeAt!;
    if (c.style === 'jige') {
      const tilt = -0.24;
      return out.compose(
        _p.set(a.x, a.y - JIGE.bottom * Math.cos(tilt), a.z),
        _q.setFromEuler(_e.set(tilt, a.heading, 0, 'YXZ')),
        _s.set(1, 1, 1),
      );
    }
    // 그릇: 바닥이 땅에
    return out.compose(_p.set(a.x, a.y - 0.03, a.z), _q.setFromAxisAngle(UP, a.heading), _s.set(1, 1, 1));
  }

  private slotMatrix(l: CarryLayout, s: CarrySlot, j: number[], out: THREE.Matrix4) {
    const js = l.jitter?.scale ?? 0, jr = l.jitter?.rot ?? 0;
    const k = (s.scale ?? 1) * (1 + (j[0] - 0.5) * 2 * js);
    const r = s.rot ?? [0, 0, 0];
    _e.set(r[0] + (j[1] - 0.5) * jr * 0.5, r[1] + (j[2] - 0.5) * jr, r[2] + (j[1] - j[2]) * jr * 0.5);
    return out.compose(_p.set(s.pos[0], s.pos[1], s.pos[2]), _q.setFromEuler(_e), _s.set(s.piece === 'log' ? (s.scale ?? 1) : k, k, k));
  }

  /** 짐을 감는 새끼줄 고리 (4마디 사각 고리) */
  private ropes(l: CarryLayout, filled: number, frame: THREE.Matrix4, style: CarryStyle, put: (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string) => void) {
    const pad = l.rope!.pad ?? 0.02;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < filled; i++) {
      const [a, b] = slotBox(l.slots[i]);
      for (let d = 0; d < 3; d++) { mn[d] = Math.min(mn[d], a[d]); mx[d] = Math.max(mx[d], b[d]); }
    }
    // 지게면 새장(z=0)까지 함께 감는다
    if (style === 'jige') { mx[2] = Math.max(mx[2], 0.02); mn[1] = Math.min(mn[1], -0.03); }
    const y0 = mn[1] - pad, y1 = mx[1] + pad, z0 = mn[2] - pad, z1 = mx[2] + pad, x0 = mn[0] - pad, x1 = mx[0] + pad;
    const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      _p.set(ax, ay, az); _p2.set(bx, by, bz);
      const len = _p.distanceTo(_p2);
      _q.setFromUnitVectors(UP, _p2.clone().sub(_p).normalize());
      _m3.compose(_p.add(_p2).multiplyScalar(0.5), _q, _s.set(1, len + 0.02, 1));
      put(P().rope, _m2.multiplyMatrices(frame, _m3), 'rope');
    };
    const r = l.rope!;
    for (const at of r.at) {
      if (r.axis === 'x') {
        const x = Math.max(x0, Math.min(x1, at));
        seg(x, y0, z0, x, y1, z0); seg(x, y1, z0, x, y1, z1); seg(x, y1, z1, x, y0, z1); seg(x, y0, z1, x, y0, z0);
      } else {
        const y = mn[1] + (mx[1] - mn[1]) * at;
        seg(x0, y, z0, x1, y, z0); seg(x1, y, z0, x1, y, z1); seg(x1, y, z1, x0, y, z1); seg(x0, y, z1, x0, y, z0);
      }
    }
  }

  /** 옮기는 조각이 몸통·머리를 지나지 않게 몸 밖으로 민다 (조각 굵기만큼) */
  private clearBody(p: THREE.Vector3, rig: Rig, geo: THREE.BufferGeometry, q: THREE.Quaternion, scale: number) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const b = geo.boundingBox!, sc = rig.root.scale.x;
    // 원점이 가운데가 아닌 조각(볏단·기와)도 있어 원점에서 먼 쪽까지 잰다
    _half.set(Math.max(-b.min.x, b.max.x), Math.max(-b.min.y, b.max.y), Math.max(-b.min.z, b.max.z)).multiplyScalar(scale);
    for (let k = 0; k < 4; k++) {
      // 머리를 먼저 비키고 몸통을 나중에 비킨다 (머리에서 밀려 몸통으로 들어가지 않게)
      rig.head.getWorldPosition(_t); _d.subVectors(p, _t);
      const r = BODY.HEAD_R * sc + Math.min(_half.x, _half.y, _half.z), l = _d.length();
      if (l < r) p.addScaledVector(l > 0.01 ? _d.divideScalar(l) : _d.set(0, 1, 0), r - l);
      rig.torso.worldToLocal(_t.copy(p));
      // 몸에서 조각 쪽 방향으로 잰 조각 반지름
      let dx = _t.x, dz = _t.z; const d = Math.hypot(dx, dz);
      if (d < 0.02) { dx = 0; dz = 1; } else { dx /= d; dz /= d; }
      _d.set(dx, 0, dz).applyQuaternion(rig.torso.getWorldQuaternion(_q3)).applyQuaternion(_q4.copy(q).invert());
      const reach = (Math.abs(_d.x) * _half.x + Math.abs(_d.y) * _half.y + Math.abs(_d.z) * _half.z) / sc;
      const y = Math.max(TORSO_Y[0], Math.min(TORSO_Y[1], _t.y)), up = Math.abs(_t.y - y);
      const tall = Math.max(_half.x, _half.y, _half.z) / sc, need = up > tall ? 0 : widest(_t.y - tall, _t.y + tall) * 1.06 + Math.min(reach, 0.6) + 0.02;
      if (d >= need) break;
      _t.x = dx * need; _t.z = dz * need;
      rig.torso.localToWorld(p.copy(_t));
    }
  }

  /** 걸을 때: 오른손에 쥐고 앞쪽 땅을 짚는다 */
  private stickInHand(rig: Rig, c: CarryView, put: (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string) => void) {
    rig.handR.getWorldPosition(_p);
    rig.root.getWorldQuaternion(_q2);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(_q2);
    const bottom = _p2.set(_p.x + fwd.x * 0.22, c.ground, _p.z + fwd.z * 0.22);
    const top = _p.clone().addScaledVector(UP, 0.16).addScaledVector(fwd, -0.02);
    const len = bottom.distanceTo(top);
    _q.setFromUnitVectors(UP, top.clone().sub(bottom).normalize());
    put(P().stick, _m.compose(bottom, _q, _s.set(1, len, 1)), 'stick');
  }

  /** 받쳐 둔 지게: 위 세장에서 짐 쪽 뒤 땅으로 */
  private stickProp(frame: THREE.Matrix4, c: CarryView, put: (geo: THREE.BufferGeometry, m: THREE.Matrix4, key: string) => void) {
    const top = _p.set(0, 0.7, -0.04).applyMatrix4(frame);
    const bottom = _p2.set(0, JIGE.bottom, -0.62).applyMatrix4(frame);
    bottom.y = c.placeAt?.y ?? c.ground;
    const len = bottom.distanceTo(top) + 0.08;
    _q.setFromUnitVectors(UP, top.clone().sub(bottom).normalize());
    put(P().stick, _m.compose(bottom, _q, _s.set(1, len, 1)), 'stick');
  }
}
