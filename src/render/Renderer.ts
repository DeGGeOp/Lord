import { noteGpu } from '../core/perfProbe';
import * as THREE from 'three';

export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  noteGpu(r.getContext());
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  r.setSize(window.innerWidth, window.innerHeight);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NoToneMapping; // 팔레트 색을 그대로 쓰기 위해
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(r.domElement);
  return r;
}
