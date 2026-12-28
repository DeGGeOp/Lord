import * as THREE from 'three';
import { PERF, WORLD_SIZES, type WorldSize } from '../data/worldSizes';
import { Noise2D } from './rng';
import { setSetting, settings, type PerfResult } from './Settings';

/** 그래픽 카드 없이 CPU로 그리는가 (게임 그림판을 만들 때 한 번 본다) */
let software = false, card = '';
/** 그래픽카드 이름 (브라우저가 알려 주는 대로) */
export const gpuName = () => card || '알 수 없음';
export function noteGpu(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  card = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  software = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(card);
}

/** 게임 그림판을 만들기 전에: 웹 그래픽을 쓸 수 있는가, 그래픽 카드가 그리는가 */
export function probeGpu(): 'none' | 'software' | 'ok' {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'none';
  noteGpu(gl); gl.getExtension('WEBGL_lose_context')?.loseContext();
  return software ? 'software' : 'ok';
}

/**
 * 첫 실행 성능 측정: 지형 조각 몇 장과 나무를 따로 만든 작은 그림판에 그려 보고 걸린 시간을 잰다 (1초 안팎).
 * 결과는 사용자 설정에 남겨 다음부터는 다시 재지 않는다. WebGL이 안 되면 가장 낮은 사양으로 본다.
 */
export function measure(): PerfResult {
  const P = PERF, noise = new Noise2D(7);
  let sink = 0;
  const c0 = performance.now();
  for (let i = 0; i < P.noise; i++) sink += noise.fbm(i * 0.013, i * 0.007, 3);
  const cpuMs = Math.round((performance.now() - c0) * 10) / 10;
  const memGB = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;   // 알려 주지 않는 브라우저는 막지 않는다
  let gpuMs = 999;
  // CPU로 그리는 컴퓨터: 가장 낮은 사양이 뻔하고, 재려면 밀린 그림이 끝나기를 기다리느라 화면이 30초 넘게 굳는다
  if (software) return { gpuMs, cpuMs: Number.isFinite(sink) ? cpuMs : 999, memGB };
  let r: THREE.WebGLRenderer | null = null;
  const junk: { dispose(): void }[] = [];
  try {
    r = new THREE.WebGLRenderer({ antialias: true });
    r.setSize(P.view[0], P.view[1], false);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, P.view[0] / P.view[1], 1, 3000), S = 128, half = (P.chunks * S) / 2;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x888877, 1.2), new THREE.DirectionalLight(0xffffff, 1.5));
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa67a }); junk.push(mat);
    for (let j = 0; j < P.chunks; j++) for (let i = 0; i < P.chunks; i++) {
      const g = new THREE.PlaneGeometry(S, S, P.quads, P.quads).rotateX(-Math.PI / 2), a = g.attributes.position;
      const ox = (i + 0.5) * S - half, oz = (j + 0.5) * S - half;
      for (let k = 0; k < a.count; k++) a.setY(k, noise.fbm((a.getX(k) + ox) * 0.01, (a.getZ(k) + oz) * 0.01, 2) * 18);
      g.computeVertexNormals(); junk.push(g);
      const m = new THREE.Mesh(g, mat); m.position.set(ox, 0, oz); scene.add(m);
    }
    const cone = new THREE.ConeGeometry(2, 7, 6), tm = new THREE.MeshStandardMaterial({ color: 0x55704a }), trees = new THREE.InstancedMesh(cone, tm, P.trees), M = new THREE.Matrix4();
    for (let k = 0; k < P.trees; k++) trees.setMatrixAt(k, M.makeTranslation(((k * 0.618034) % 1) * half * 2 - half, 6, ((k * 0.754878) % 1) * half * 2 - half));
    junk.push(cone, tm, trees); scene.add(trees);
    cam.position.set(0, 230, 380); cam.lookAt(0, 0, 0);
    // 한 점을 읽어 와야 그래픽 카드가 정말 다 그릴 때까지 기다린다
    const gl = r.getContext(), px = new Uint8Array(4), draw = () => { r!.render(scene, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    draw();   // 첫 장은 셰이더를 엮느라 느리다 — 버린다
    const t0 = performance.now(); let n = 0;
    do { draw(); n++; } while (n < 60 && performance.now() - t0 < P.budgetMs);
    gpuMs = Math.round(((performance.now() - t0) / n) * 10) / 10;
  } catch { /* 그리지 못하면 가장 낮은 사양 */ }
  for (const j of junk) j.dispose();
  if (r) { r.dispose(); r.forceContextLoss(); }
  return { gpuMs, cpuMs: Number.isFinite(sink) ? cpuMs : 999, memGB };
}

/** 저장해 둔 결과, 없으면 한 번 재서 저장한다 */
export function perfResult(): PerfResult {
  if (!settings.perf) setSetting('perf', measure());
  return settings.perf!;
}
/** 이 컴퓨터에 맞는 가장 큰 크기 */
export function recommend(p: PerfResult): WorldSize {
  const ok = WORLD_SIZES.filter((s) => p.gpuMs <= s.need.gpuMs && p.cpuMs <= s.need.cpuMs && p.memGB >= s.need.memGB);
  return ok.sort((a, b) => a.den - b.den)[0] ?? WORLD_SIZES[0];
}
/** 이 컴퓨터에서 첫 불러오기 어림 (초) */
export const loadSeconds = (s: WorldSize, p: PerfResult) => Math.max(1, Math.round(s.loadSec * Math.max(0.5, Math.min(6, p.cpuMs / PERF.refCpu))));
