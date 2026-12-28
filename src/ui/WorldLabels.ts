import * as THREE from 'three';

interface Label {
  el: HTMLDivElement;
  pos: () => THREE.Vector3;
  until: number;   // Infinity = 계속
  born: number;
  /** 마지막으로 적은 것 (바뀔 때만 다시 적는다) */
  html?: string; cls?: string; x?: number; y?: number; shown?: boolean;
}

/** 화면 밖으로 이만큼(픽셀) 나가면 감춘다 · 이만큼 움직여야 자리를 다시 적는다 */
const EDGE = 260, STEP = 0.5;

/** 3D 위치에 붙는 HTML 라벨 ('자재 부족', '상량' 같은 표시) */
export class WorldLabels {
  private root: HTMLDivElement;
  private labels = new Map<string, Label>();
  private v = new THREE.Vector3();
  private time = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'world-labels passthrough';
    parent.appendChild(this.root);
    // 누를 수 있는 라벨 (data-open = 건물 uid → 패널)
    this.root.addEventListener('pointerdown', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-open]');
      if (!t) return;
      e.preventDefault(); e.stopPropagation();
      this.onOpen(Number(t.dataset.open));
    });
  }

  /** data-open 라벨을 눌렀을 때 */
  onOpen: (uid: number) => void = () => {};

  /** 계속 떠 있는 라벨 (같은 key면 내용만 갱신) */
  set(key: string, html: string, cls: string, pos: () => THREE.Vector3) {
    let l = this.labels.get(key);
    if (!l) {
      const el = document.createElement('div');
      this.root.appendChild(el);
      l = { el, pos, until: Infinity, born: this.time };
      this.labels.set(key, l);
    }
    if (l.cls !== cls) { l.cls = cls; l.el.className = `wlabel ${cls}`; }
    if (l.html !== html) { l.html = html; l.el.innerHTML = html; }
    l.pos = pos;
  }

  /** 잠깐 떴다가 사라지는 라벨 */
  flash(html: string, cls: string, pos: THREE.Vector3, seconds = 2.6) {
    const key = `f${Math.random()}`;
    const el = document.createElement('div');
    el.className = `wlabel flash ${cls}`;
    el.innerHTML = html;
    el.style.setProperty('--dur', `${seconds}s`);
    this.root.appendChild(el);
    const p = pos.clone();
    this.labels.set(key, { el, pos: () => p, until: this.time + seconds, born: this.time });
  }

  remove(key: string) {
    const l = this.labels.get(key);
    if (l) { l.el.remove(); this.labels.delete(key); }
  }

  update(dt: number, camera: THREE.Camera, w: number, h: number) {
    this.time += dt;
    for (const [k, l] of this.labels) {
      if (this.time > l.until) { l.el.remove(); this.labels.delete(k); continue; }
      this.v.copy(l.pos()).project(camera);
      const x = ((this.v.x + 1) / 2) * w, y = ((1 - this.v.y) / 2) * h;
      const on = this.v.z <= 1 && this.v.z >= -1 && x > -EDGE && x < w + EDGE && y > -EDGE && y < h + EDGE;
      if (on !== l.shown) { l.shown = on; l.el.style.display = on ? '' : 'none'; }
      if (!on || (l.x !== undefined && Math.abs(x - l.x) < STEP && Math.abs(y - l.y!) < STEP)) continue;
      l.x = x; l.y = y;
      l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }
}
