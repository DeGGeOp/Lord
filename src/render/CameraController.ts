import * as THREE from 'three';
import { clamp } from '../core/rng';
import { MAP } from '../data/map';

const NO_KEYS = new Set<string>();

/** 카메라가 딛는 땅 (게임 지형·한반도 지도) */
export interface CameraGround {
  readonly half: number;
  /** 세로로 긴 지도면 남북 반 길이 */
  readonly halfZ?: number;
  /** 지도 한가운데가 놓인 자리 (고을 좌표를 쓰는 한반도 지도) */
  readonly cx?: number;
  readonly cz?: number;
  heightAt(x: number, z: number): number;
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { x: number; y: number; z: number } | null;
}

export interface CameraLimits {
  minDistance: number;
  maxDistance: number;
  /** 수평에서 잰 각도(rad). 낮을수록 지평선 쪽 */
  minPitch: number;
  maxPitch: number;
}

/**
 * RTS 카메라.
 * - WASD/방향키 또는 화면 가장자리: 이동
 * - 마우스 휠: 줌 / Q·E: 회전 / 가운데 버튼 드래그: 회전·기울기
 * - 오른쪽 버튼 드래그: 지면 잡고 끌기
 * 목표값으로 부드럽게 수렴한다(감쇠).
 */
export class CameraController {
  /** 휠을 도구가 먼저 쓴다 (true면 확대·축소 안 함) */
  wheelHook: ((dy: number) => boolean) | null = null;
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  distance = 120;
  yaw = Math.PI * 0.25;
  pitch = 0.85;
  edgeScroll = true;
  /** 이동 속도 배율 (data/map MAP.camera.panSpeed) */
  panSpeed = 1;
  zoomSpeed = 1;
  /** 목표로 다가가는 빠르기 (클수록 빨리 — 멀리 날아갈 때 낮춘다) */
  ease = 10;
  /** 지도 보기 0~1: 위에서 곧게, 북쪽이 위로 (한반도 지도) */
  mapBlend = 0;
  /** false면 키·마우스·휠을 받지 않는다 (로비·멈춤 메뉴) */
  input = true;

  private goal = { x: 0, z: 0, distance: 120, yaw: Math.PI * 0.25, pitch: 0.85 };
  private keys = new Set<string>();
  private mouse = { x: -1, y: -1, inside: false };
  private drag: { button: number; x: number; y: number } | null = null;
  private limits: CameraLimits = {
    minDistance: MAP.camera.minDistance, maxDistance: 320,
    minPitch: THREE.MathUtils.degToRad(22), maxPitch: THREE.MathUtils.degToRad(80),
  };

  constructor(private terrain: CameraGround, private dom: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(45, 1, MAP.camera.near, 9000);
    this.bind();
    this.apply();
  }

  private bind() {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = null; });

    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => {
      if (!this.input) return;
      if (e.button === 1 || e.button === 2) {
        e.preventDefault();
        // 부대를 골라 둔 동안 오른쪽 단추는 이동·진형 명령 (main SquadInput)
        if (e.button === 2 && this.rightHook?.()) return;
        this.drag = { button: e.button, x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('mouseup', () => { this.drag = null; });
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.inside = true;
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX; this.drag.y = e.clientY;
      if (this.drag.button === 1) {
        this.goal.yaw -= dx * 0.005;
        this.goal.pitch = clamp(this.goal.pitch + dy * 0.004, this.limits.minPitch, this.limits.maxPitch);
      } else {
        // 화면 픽셀 → 지면 거리 환산 (거리 비례)
        const k = this.goal.distance * 0.0018;
        this.panLocal(-dx * k, dy * k / Math.sin(this.pitch));
      }
    });
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.input) return;
      if (this.wheelHook?.(e.deltaY)) return;
      this.pinned = null;
      const f = Math.exp(e.deltaY * 0.0012 * this.zoomSpeed);
      this.ease = 10;
      this.goal.distance = clamp(this.goal.distance * f, this.limits.minDistance, this.limits.maxDistance);
    }, { passive: false });
  }

  /** 오른쪽 단추를 다른 데 쓰는가 (참이면 화면 옮기기 안 함) */
  rightHook: (() => boolean) | null = null;

  /** 카메라 기준(화면 좌우/앞뒤)으로 목표를 이동 */
  private panLocal(right: number, forward: number) {
    const sin = Math.sin(this.viewYaw), cos = Math.cos(this.viewYaw);
    // 카메라는 목표에서 (sin, cos) 방향 뒤쪽에 있으므로 앞 = -(sin, cos)
    this.goal.x += right * cos - forward * sin;
    this.goal.z += -right * sin - forward * cos;
    const h = this.terrain.half - 10, hz = (this.terrain.halfZ ?? this.terrain.half) - 10;
    const cx = this.terrain.cx ?? 0, cz = this.terrain.cz ?? 0;
    this.goal.x = clamp(this.goal.x, cx - h, cx + h);
    this.goal.z = clamp(this.goal.z, cz - hz, cz + hz);
    this.ease = 10;
  }

  /** 가장 멀리 볼 수 있는 거리 (맵 크기에 맞춰 — data/map MAP.camera) */
  setMaxDistance(d: number) { this.limits.maxDistance = d; }

  lookAt(x: number, z: number) {
    this.goal.x = x; this.goal.z = z;
  }

  /** 줌·기울기·회전을 한 번에 지정 (instant면 감쇠 없이 바로) */
  setView(v: { distance?: number; pitch?: number; yaw?: number }, instant = false) {
    if (v.distance !== undefined) this.goal.distance = clamp(v.distance, this.limits.minDistance, this.limits.maxDistance);
    if (v.pitch !== undefined) this.goal.pitch = clamp(v.pitch, this.limits.minPitch, this.limits.maxPitch);
    if (v.yaw !== undefined) this.goal.yaw = v.yaw;
    if (instant) {
      this.distance = this.goal.distance; this.pitch = this.goal.pitch; this.yaw = this.goal.yaw;
      this.target.x = this.goal.x; this.target.z = this.goal.z;
    }
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** 카메라 충돌 (render/CameraGuard). 없으면 지면만 지킨다 */
  guard: {
    exit(t: THREE.Vector3, d: THREE.Vector3, dist: number): number;
    floor(x: number, z: number, t: THREE.Vector3): number;
  } | null = null;
  /** 충돌로 더 물러난 거리·올라간 높이 (나갈 때는 바로, 돌아올 때는 천천히) */
  private push = 0;
  private lift = 0;
  private readonly dir = new THREE.Vector3();

  /** 디버그 시점: 카메라를 이 자리에 붙박는다 (충돌 무시). 키·마우스로 움직이면 풀린다 */
  private pinned: { eye: THREE.Vector3; to: THREE.Vector3 } | null = null;
  pin(eye: THREE.Vector3, to: THREE.Vector3) { this.pinned = { eye: eye.clone(), to: to.clone() }; }
  unpin() { this.pinned = null; }

  update(dt: number) {
    if (this.pinned) {
      if (this.input && (this.drag || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((c) => this.keys.has(c)))) this.pinned = null;
      else {
        this.camera.position.copy(this.pinned.eye);
        this.camera.lookAt(this.pinned.to);
        return;
      }
    }
    const k = this.input ? this.keys : NO_KEYS;
    const speed = this.goal.distance * 1.1 * this.panSpeed * dt;
    let right = 0, fwd = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) right += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) right -= 1;
    if (this.input && this.edgeScroll && this.mouse.inside && !this.drag && document.hasFocus()) {
      const m = 10, w = window.innerWidth, h = window.innerHeight;
      if (this.mouse.x <= m) right -= 1;
      if (this.mouse.x >= w - m) right += 1;
      if (this.mouse.y <= m) fwd += 1;
      if (this.mouse.y >= h - m) fwd -= 1;
    }
    if (right || fwd) this.panLocal(right * speed, fwd * speed);
    if (k.has('KeyQ')) this.goal.yaw += 1.6 * dt;
    if (k.has('KeyE')) this.goal.yaw -= 1.6 * dt;
    if (k.has('PageUp')) this.goal.pitch = clamp(this.goal.pitch + dt, this.limits.minPitch, this.limits.maxPitch);
    if (k.has('PageDown')) this.goal.pitch = clamp(this.goal.pitch - dt, this.limits.minPitch, this.limits.maxPitch);

    // 감쇠 수렴 (프레임레이트 독립)
    const a = 1 - Math.exp(-dt * this.ease);
    this.target.x += (this.goal.x - this.target.x) * a;
    this.target.z += (this.goal.z - this.target.z) * a;
    this.distance += (this.goal.distance - this.distance) * a;
    this.yaw += (this.goal.yaw - this.yaw) * a;
    this.pitch += (this.goal.pitch - this.pitch) * a;
    this.apply(dt);
  }

  private apply(dt = 1) {
    const groundY = Math.max(this.terrain.heightAt(this.target.x, this.target.z), 0);
    // 목표 높이도 부드럽게 따라가 언덕 넘을 때 덜컥거리지 않게
    this.target.y += (groundY - this.target.y) * (1 - Math.exp(-dt * 6));
    const m = this.mapBlend, pitch = this.pitch + (Math.PI / 2 - 0.02 - this.pitch) * m;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), yaw = this.viewYaw;
    const cam = this.camera.position;
    this.dir.set(Math.sin(yaw) * cp, sp, Math.cos(yaw) * cp);
    const back = 1 - Math.exp(-dt * 4);
    const need = this.guard ? this.guard.exit(this.target, this.dir, this.distance) - this.distance : 0;
    this.push = need > this.push ? need : this.push + (need - this.push) * back;
    cam.copy(this.target).addScaledVector(this.dir, this.distance + this.push);
    // 지형 뚫고 들어가지 않게
    const floor = Math.max(this.terrain.heightAt(cam.x, cam.z), 0) + MAP.camera.minHeight;
    if (cam.y < floor) cam.y = floor;
    // 다른 건물 위로 넘어가기
    const up = this.guard ? Math.max(0, this.guard.floor(cam.x, cam.z, this.target) - cam.y) : 0;
    this.lift = up > this.lift ? up : this.lift + (up - this.lift) * back;
    cam.y += this.lift;
    this.camera.lookAt(this.target);
  }

  /** 지도 보기에서 북쪽이 위로 돌아간 방향 */
  private get viewYaw() { return this.yaw + (Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2 - this.yaw) * this.mapBlend; }
  /** 원점을 옮긴 장면: 화면 카메라 자리에 더할 값 (지도 좌표로) */
  readonly offset = new THREE.Vector3();
  get goalDistance() { return this.goal.distance; }

  /** 화면 좌표 → 지면 좌표 */
  pickGround(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const o = ray.ray.origin.add(this.offset), d = ray.ray.direction;
    const hit = this.terrain.raycast(o.x, o.y, o.z, d.x, d.y, d.z);
    return hit ? new THREE.Vector3(hit.x, hit.y, hit.z) : null;
  }

  get mousePos() { return this.mouse; }
}
