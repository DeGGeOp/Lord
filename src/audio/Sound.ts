import * as THREE from 'three';
import { SAMPLES, SOUND, type SfxId } from '../data/sound';
import { battleBed, synth } from './synth';

interface Voice { src: AudioBufferSourceNode; dist: number; id: SfxId; end: number }

/**
 * 3D 위치 소리 (Web Audio). 소리는 처음 입력(클릭·키) 때 오디오를 열면서 한 번에 합성해 둔다.
 * - 듣는 사람 = 카메라 (매 프레임 위치·방향)
 * - 동시 재생 상한: 전체 maxVoices, 소리마다 cap · minGap. 넘치면 카메라에서 먼 소리를 빼거나 새 소리를 버린다
 * - 멀거나(ambientDist) 줌을 많이 뺐으면 낱소리 대신 전투 소음 배경을 키운다
 * - 마스터: 크기(설정) → 압축기 → 출력. 끄기(설정)면 크기 0
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bufs = new Map<SfxId, AudioBuffer[]>();
  private voices: Voice[] = [];
  private last = new Map<SfxId, number>();
  private ambGain: GainNode | null = null;
  private amb = 0;
  private listener = new THREE.Vector3();
  private zoom = 0;
  volume = SOUND.defaultVolume;
  muted = false;
  /** 재생한 수 · 버린 수 (디버그) */
  stats = { played: 0, dropped: 0, ambient: 0 };

  constructor() {
    const unlock = () => { this.open(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** 오디오 열기 (사용자 입력 안에서 불러야 브라우저가 허락한다) */
  open() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.applyVolume();
    const sr = ctx.sampleRate;
    const make = (id: SfxId, v: number) => synth(id, v, sr);
    for (const [id, d] of Object.entries(SOUND.sfx) as [SfxId, (typeof SOUND.sfx)[SfxId]][]) {
      this.bufs.set(id, Array.from({ length: d.variants }, (_, v) => this.toBuffer(make(id, v))));
    }
    // 라이선스를 확인한 파일이 있으면 합성음 대신 (data/sound.ts SAMPLES)
    for (const [id, urls] of Object.entries(SAMPLES) as [SfxId, string[]][]) {
      void Promise.all(urls.map((u) => fetch(import.meta.env.BASE_URL + u).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a))))
        .then((list) => { if (list.length) this.bufs.set(id, list); })
        .catch(() => { /* 합성음 유지 */ });
    }
    // 배경 소음 (반복)
    const bed = ctx.createBufferSource();
    bed.buffer = this.toBuffer(battleBed(sr, 6, make));
    bed.loop = true;
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0;
    bed.connect(this.ambGain).connect(this.master);
    bed.start();
    void ctx.resume();
  }

  private toBuffer(d: Float32Array) {
    const b = this.ctx!.createBuffer(1, d.length, this.ctx!.sampleRate);
    b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
    return b;
  }

  setVolume(v: number, muted: boolean) { this.volume = v; this.muted = muted; this.applyVolume(); }
  private applyVolume() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** 매 프레임: 듣는 자리(카메라) · 줌 정도 · 배경 소음 */
  frame(dt: number, camera: THREE.Camera, camDist: number) {
    if (!this.ctx) return;
    camera.getWorldPosition(this.listener);
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (L.positionX) {
      L.positionX.setValueAtTime(this.listener.x, t); L.positionY.setValueAtTime(this.listener.y, t); L.positionZ.setValueAtTime(this.listener.z, t);
      L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t);
      L.upX.setValueAtTime(u.x, t); L.upY.setValueAtTime(u.y, t); L.upZ.setValueAtTime(u.z, t);
    } else {
      L.setPosition(this.listener.x, this.listener.y, this.listener.z);
      L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
    const [z0, z1] = SOUND.zoomOut;
    this.zoom = Math.max(0, Math.min(1, (camDist - z0) / (z1 - z0)));
    const A = SOUND.ambient;
    this.amb = Math.max(0, this.amb - A.decay * dt * Math.max(0.2, this.amb));
    this.ambGain?.gain.setTargetAtTime(Math.min(A.max, this.amb), t, 0.4);
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > now);
  }

  /** 지금 배속: 빠르면 같은 소리의 간격을 그만큼 벌려 한꺼번에 쏟아지지 않게 */
  pace = 1;

  /** 소리 하나 (x,y,z 월드 자리). vol·rate는 곱하기 */
  play(id: SfxId, x: number, y: number, z: number, vol = 1, rate = 1) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx!, d = SOUND.sfx[id], now = ctx.currentTime;
    const dist = Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z);
    // 멀거나 줌을 뺐으면 배경 소음으로 (전투 소리만)
    const battle = id !== 'drum' && id !== 'step';
    if (battle && (dist > SOUND.ambientDist || Math.random() < this.zoom * 0.85)) {
      this.amb += SOUND.ambient.perHit; this.stats.ambient++;
      return;
    }
    if (dist > SOUND.maxDist) return;
    if (now - (this.last.get(id) ?? -9) < d.minGap * Math.max(1, this.pace)) { this.stats.dropped++; return; }
    const same = this.voices.filter((v) => v.id === id);
    if (same.length >= d.cap) {
      const far = same.reduce((a, b) => (b.dist > a.dist ? b : a));
      if (far.dist <= dist) { this.stats.dropped++; return; }
      this.stop(far);
    }
    if (this.voices.length >= SOUND.maxVoices) {
      const far = this.voices.reduce((a, b) => (b.dist > a.dist ? b : a));
      if (far.dist <= dist) { this.stats.dropped++; return; }
      this.stop(far);
    }
    const list = this.bufs.get(id)!;
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 2 * d.pitchJitter);
    const g = ctx.createGain();
    g.gain.value = d.vol * vol * (1 + (Math.random() - 0.5) * 2 * d.volJitter) * (1 - this.zoom * 0.5);
    const p = ctx.createPanner();
    p.panningModel = 'equalpower'; p.distanceModel = 'inverse';
    p.refDistance = SOUND.refDist; p.rolloffFactor = SOUND.rolloff; p.maxDistance = SOUND.maxDist;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    src.connect(g).connect(p).connect(this.master);
    src.start();
    const v: Voice = { src, dist, id, end: now + src.buffer.duration / src.playbackRate.value + 0.05 };
    src.onended = () => { g.disconnect(); p.disconnect(); };
    this.voices.push(v);
    this.last.set(id, now);
    this.stats.played++;
  }

  private stop(v: Voice) {
    try { v.src.stop(); } catch { /* 이미 멈춤 */ }
    this.voices = this.voices.filter((q) => q !== v);
  }
}
