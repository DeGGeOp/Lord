import * as THREE from 'three';
import { WATER_CLASSES, WATERWAYS } from '../data/waterways';
import { ribbonVertex } from '../korea/RiverView';
import type { KoreaUniforms } from '../korea/look';
import { depthOf, flowName, waterClass, type Waterways } from '../world/Waterways';
import type { WorldLabels } from './WorldLabels';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/**
 * 물길 보기: 강을 종류 색으로 칠하고(가운데가 깊을수록 짙다), 물살 무늬가 흐르는 쪽으로 물살 빠르기만큼 움직인다.
 * 여울은 노란 띠(큰물이면 붉은 띠)와 이름표. 마우스를 올리면 종류·폭·깊이·물살을 적는다.
 * 정점은 지도 좌표 — KoreaScene의 group에 담는다.
 */
export class WaterOverlay {
  readonly group = new THREE.Group();
  private u = { uTime: { value: 0 }, uFlood: { value: 0 } };
  private built = false;
  private shown = new Set<string>();
  private t = 0;
  private tip: HTMLDivElement;
  private legend: HTMLDivElement;
  private at: [number, number] | null = null;
  on = false;

  constructor(private water: Waterways, private look: KoreaUniforms, private labels: WorldLabels, root: HTMLElement, legendAt: HTMLElement, private origin: { x: number; z: number }) {
    this.group.visible = false;
    this.tip = document.createElement('div');
    this.tip.className = 'res-tip eco-tip hanji';
    this.legend = document.createElement('div');
    this.legend.className = 'water-legend hanji passthrough';
    this.tip.style.display = this.legend.style.display = 'none'; root.appendChild(this.tip); legendAt.appendChild(this.legend);
  }

  set(on: boolean) {
    this.on = on;
    if (on && !this.built) this.build();
    this.group.visible = on;
    this.legend.style.display = on ? 'block' : 'none';
    if (!on) { this.tip.style.display = 'none'; for (const k of this.shown) this.labels.remove(k); this.shown.clear(); }
    this.t = 0;
  }

  private build() {
    this.built = true;
    const pos: number[] = [], side: number[] = [], col: number[] = [], flow: number[] = [], ix: number[] = [], c = new THREE.Color(), V = WATERWAYS.flow;
    for (const r of this.water.t.p.rivers) {
      const P = r.pts, n = P.length / 4; let along = 0;
      for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 1) * 4, b = Math.min(n - 1, k + 1) * 4, q = k * 4;
        let dx = P[b] - P[a], dz = P[b + 1] - P[a + 1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        if (k) along += Math.hypot(P[q] - P[q - 4], P[q + 1] - P[q - 3]);
        const w = P[q + 2], v = Math.min(V.max, V.base + Math.sqrt(Math.abs(P[b + 3] - P[a + 3]) / l) * V.slopeK);
        c.setHex(waterClass(w).color);
        for (const s of [-1, 1]) { pos.push(P[q], P[q + 3], P[q + 1]); side.push(-dz * s, dx * s, w / 2 + 0.3); col.push(c.r, c.g, c.b); flow.push(along, s, v, depthOf(w)); }
        if (k) { const o = pos.length / 3 - 4; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4)); g.setIndex(ix);
    const m = this.mat(1.2, 6, 0.09, true);
    m.onBeforeCompile = this.patch((s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFlow; varying vec4 vFlow; varying float vFar;').replace('#include <project_vertex>', '#include <project_vertex>\nvFlow = aFlow; vFar = -mvPosition.z;');
      // 강 점은 어귀에서 위로 세므로, 무늬는 along이 줄어드는 쪽(아래)으로 흐른다. 갈매기 꼴의 뾰족한 끝이 흐르는 쪽
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vFlow; varying float vFar; uniform float uTime, uFlood;').replace('#include <opaque_fragment>', `
        float across = abs(vFlow.y), deep = clamp(vFlow.w / 2.6, 0.0, 1.0) * (1.0 - across * across);
        outgoingLight = mix(outgoingLight * 1.12, outgoingLight * 0.5, deep);
        float ph = fract((vFlow.x - across * 5.0 + uTime * vFlow.z * (1.0 + uFlood * 0.8) * 3.0) / 16.0);
        float mark = smoothstep(0.0, 0.06, ph) * smoothstep(0.2, 0.14, ph) * (1.0 - smoothstep(0.75, 0.9, across));
        outgoingLight = mix(outgoingLight, vec3(1.0), mark * 0.55 * smoothstep(900.0, 300.0, vFar));
        diffuseColor.a = 0.82;
        #include <opaque_fragment>`);
    }, 1.2, 6, 0.09);
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 5;
    // 여울 띠: 강을 가로지르는 얕은 네모
    const fp: number[] = [], fs: number[] = [], fi: number[] = [];
    for (const f of this.water.t.p.fords) {
      const o = fp.length / 3;
      for (const e of [-1, 1]) for (const s of [-1, 1]) {
        const h = (f.w / 2 + 2.5) * e;
        fp.push(f.x - f.dz * h, f.y, f.z + f.dx * h); fs.push(f.dx * s, f.dz * s, f.half);
      }
      fi.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('aSide', new THREE.Float32BufferAttribute(fs, 3)); fg.setIndex(fi);
    const fm = this.mat(3, 12, 0.16, false);
    this.fordMat = fm; fm.opacity = 0.8;
    fm.onBeforeCompile = this.patch(() => {}, 3, 12, 0.16);
    const fords = new THREE.Mesh(fg, fm); fords.renderOrder = 6;
    for (const x of [mesh, fords]) { x.frustumCulled = false; this.group.add(x); }
  }
  private fordMat: THREE.MeshBasicMaterial | null = null;
  private mat(px: number, grow: number, lift: number, colors: boolean) {
    const m = new THREE.MeshBasicMaterial({ vertexColors: colors, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.customProgramCacheKey = () => `water${px}${grow}${lift}${colors}`;
    return m;
  }
  private patch(more: (s: THREE.WebGLProgramParametersWithUniforms) => void, px: number, grow: number, lift: number) {
    return (s: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(s.uniforms, this.look, this.u);
      s.vertexShader = ribbonVertex(s.vertexShader, px, grow, lift);
      more(s);
    };
  }

  /** 마우스 아래 물 (고을 좌표) */
  pointer(x: number | null, z: number | null, sx: number, sy: number) {
    if (!this.on) return;
    this.at = x === null || z === null ? null : [x, z];
    this.tip.style.left = `${sx + 16}px`; this.tip.style.top = `${sy + 12}px`;
    this.showTip();
  }
  private showTip() {
    const i = this.at && this.water.at(this.at[0] + this.origin.x, this.at[1] + this.origin.z);
    this.tip.style.display = i ? 'block' : 'none';
    if (!i) return;
    const row = (k: string, v: string) => `<div class="row"><span>${k}</span><span>${v}</span></div>`;
    const cross = i.ford ? (this.water.open(i.ford) ? '여울 — 사람은 천천히 건넘, 수레는 못 건넘' : '여울 — 큰물로 막힘')
      : i.cls.id === 'small' && !this.water.fordsOnly && i.w <= WATERWAYS.legacyW ? WATER_CLASSES[0].cross : i.cls.cross;
    this.tip.innerHTML = `<h4>${i.name || i.cls.name} <small>${i.ford ? '여울' : i.cls.name}</small></h4>`
      + (i.w ? row('폭', `${i.w.toFixed(0)}m`) + row('깊이', `여기 ${i.depth.toFixed(1)}m · 한가운데 ${i.mid.toFixed(1)}m`) + row('물살', `${flowName(i.flow)} (초속 ${i.flow.toFixed(1)}m)`) : row('깊이', `${i.depth.toFixed(1)}m`))
      + `<div class="sec">${cross}${this.water.flood && i.w ? '<br>큰물이 져 물이 불었습니다' : ''}</div>`;
  }

  /** target = 카메라가 보는 자리 (고을 좌표), dist = 카메라 거리 */
  update(dt: number, target: { x: number; z: number }, dist: number) {
    if (!this.on) return;
    this.u.uTime.value = (this.u.uTime.value + dt) % 9600;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.4;
    const flood = !!this.water.flood, V = WATERWAYS.view;
    this.u.uFlood.value = flood ? 1 : 0;
    this.fordMat!.color.setHex(flood ? V.closedColor : V.fordColor);
    this.legend.innerHTML = `<b>물길</b>${WATER_CLASSES.map((c) => `<span><i style="background:${hex(c.color)}"></i>${c.name}</span>`).join('')}<span><i style="background:${hex(flood ? V.closedColor : V.fordColor)}"></i>여울${flood ? ' (막힘)' : ''}</span>${flood ? '<em>큰물</em>' : ''}`;
    const x = target.x + this.origin.x, z = target.z + this.origin.z, keep = new Set<string>();
    const near = dist > V.labelDist ? [] : this.water.t.p.fords.map((f, i) => ({ f, i, d: Math.hypot(f.x - x, f.z - z) })).filter((q) => q.d < V.labelR).sort((a, b) => a.d - b.d).slice(0, V.labels);
    for (const { f, i } of near) {
      const key = `ford${i}`; keep.add(key);
      const pos = new THREE.Vector3(f.x - this.origin.x, f.y + 1.5, f.z - this.origin.z);
      this.labels.set(key, `<b>여울</b><span class="er">${flood ? '큰물로 막힘' : `깊이 ${WATERWAYS.ford.depth.toFixed(1)}m · 폭 ${f.w.toFixed(0)}m`}</span>`, `eco-label water${flood ? ' extinct' : ''}`, () => pos);
    }
    for (const k of this.shown) if (!keep.has(k)) this.labels.remove(k);
    this.shown = keep;
    if (this.at) this.showTip();
  }
}
