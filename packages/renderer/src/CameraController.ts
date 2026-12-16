import * as THREE from 'three';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { angleDelta, type DisplayMotion } from './DisplayMotion.js';

export type CameraMode = 'free' | 'ground' | 'topdown' | 'follow' | 'orbit';

const { clamp } = THREE.MathUtils;
const damp = (a: number, b: number, weight: number) => (Math.abs(a - b) < 1e-6 ? b : a + (b - a) * weight);

export class CameraController {
  mode: CameraMode = 'free';
  readonly position = new THREE.Vector3(0, 72, 165);
  yaw = Math.PI;
  pitch = -0.38;
  followFormationIdx = 0;
  /** Opt-in squad tracking. A pan detaches without cancelling this pointer. */
  onManualPan?: () => void;
  squadTarget?: () => {x:number; z:number} | null;

  private readonly goal = this.position.clone();
  private goalYaw = this.yaw;
  private goalPitch = this.pitch;
  private readonly aim = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private tracked = -1;
  private trackedTick = -1;
  private adjustSeconds = 0;
  private lastMotion?: DisplayMotion;
  private cut = -1;
  private distanceFactor = 1;
  private offset = 0;
  private elevation = 0;
  private readonly keys = new Set<string>();
  private drag: 'look' | 'pan' | null = null;
  private lastX = 0;
  private lastY = 0;
  private readonly touches = new Map<number, { x: number; y: number }>();

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly domElement: HTMLElement,
  ) {
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', this.cancelInput);
    window.addEventListener('mousemove', this.mouseMove);
    window.addEventListener('mouseup', this.mouseUp);
    domElement.addEventListener('mousedown', this.mouseDown);
    domElement.addEventListener('wheel', this.wheel, { passive: false });
    domElement.addEventListener('contextmenu', this.noMenu);
    for (const type of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'lostpointercapture',
    ] as const)
      domElement.addEventListener(type, this.touch);
    domElement.addEventListener('touchstart', this.blockBrowserTouch, { passive: false });
    domElement.addEventListener('touchmove', this.blockBrowserTouch, { passive: false });
    this.snap();
  }

  get locked() {
    return this.mode === 'follow' || this.mode === 'orbit';
  }
  private readonly keyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) return;
    if (target?.closest?.('dialog')) return;
    if (/^(Key[WASD]|Arrow(Up|Left|Down|Right))$/.test(e.code)) this.beginPan();
    this.keys.add(e.code);
  };
  private readonly keyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private readonly cancelInput = () => {
    this.keys.clear();
    this.touches.clear();
    this.drag = null;
    this.goal.copy(this.position);
    this.goalPitch = this.pitch;
    this.goalYaw = this.mode === 'orbit' ? this.yaw - this.offset : this.yaw;
  };
  private readonly noMenu = (e: MouseEvent) => e.preventDefault();
  private readonly blockBrowserTouch = (e: TouchEvent) => {
    if (e.cancelable) e.preventDefault();
  };
  private readonly mouseDown = (e: MouseEvent) => {
    if (e.button !== 1 && e.button !== 2) return;
    e.preventDefault();
    this.drag = e.button === 2 ? 'look' : 'pan';
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };
  private readonly mouseUp = () => {
    this.drag = null;
  };
  private readonly mouseMove = (e: MouseEvent) => {
    if (!this.drag) return;
    const dx = e.clientX - this.lastX,
      dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.move(dx, dy, this.drag === 'look');
  };

  private beginPan() {
    if (this.mode !== 'follow' || !this.onManualPan) return;
    this.camera.getWorldDirection(this.direction);
    this.yaw = this.goalYaw = Math.atan2(this.direction.x, this.direction.z);
    this.pitch = this.goalPitch = Math.asin(clamp(this.direction.y, -1, 1));
    this.goal.copy(this.position);
    this.mode = 'free';
    this.tracked = -1;
    this.offset = this.elevation = 0;
    this.distanceFactor = 1;
    this.onManualPan();
  }
  private move(dx: number, dy: number, rotate: boolean) {
    if (!rotate && (dx || dy)) this.beginPan();
    if (this.locked) {
      this.adjustSeconds = 1.8;
      this.offset -= dx * 0.006;
      this.elevation = clamp(this.elevation + dy * 0.004, -0.18, 1);
    } else if (rotate) {
      this.goalYaw -= dx * 0.0042;
      this.goalPitch = clamp(this.goalPitch - dy * 0.0042, -1.5, 0.85);
    } else {
      const viewportSpan = Math.max(
        1,
        Math.min(
          this.domElement.clientWidth || this.domElement.clientHeight || 1,
          this.domElement.clientHeight || this.domElement.clientWidth || 1,
        ),
      );
      const fovScale = Math.tan(THREE.MathUtils.degToRad((this.camera.fov || 50) * 0.5)) * 2;
      const scale = (Math.max(12, this.goal.y) * fovScale) / viewportSpan;
      const c = Math.cos(this.yaw),
        s = Math.sin(this.yaw);
      this.goal.x += (dx * c + dy * s) * scale;
      this.goal.z += (-dx * s + dy * c) * scale;
    }
  }

  private zoom(factor: number) {
    // In overhead and tracked views the distance is already bounded. Keep
    // the actual ratio there, even when pointer moves are coalesced.
    if (this.locked) {
      this.adjustSeconds = 1.8;
      this.distanceFactor = clamp(this.distanceFactor * factor, 0.35, 3);
    } else if (this.mode === 'topdown') {
      this.goal.y = clamp(this.goal.y * factor, 35, 480);
    } else if (this.mode === 'free') {
      this.camera.getWorldDirection(this.direction);
      const step = Math.max(18, this.goal.y) * (1 - clamp(factor, 0.72, 1.38));
      const nextY = clamp(this.goal.y + this.direction.y * step, 10, 480);
      // A low ground camera switching to free can already be below the
      // zoom floor. Correct altitude without projecting the excess forward.
      const fraction = Math.abs(this.direction.y * step) > 1e-4
        ? clamp((nextY - this.goal.y) / (this.direction.y * step), 0, 1) : 1;
      const applied = step * fraction;
      this.goal.x += this.direction.x * applied;
      this.goal.y = nextY;
      this.goal.z += this.direction.z * applied;
    }
  }
  private readonly wheel = (e: WheelEvent) => {
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.domElement.clientHeight : 1);
    this.zoom(Math.exp(clamp(pixels, -360, 360) * 0.0018));
  };
  private readonly touch = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (e.type === 'pointerdown') {
      if (this.touches.size >= 2) return;
      try {
        this.domElement.setPointerCapture?.(e.pointerId);
      } catch {
        // Synthetic or detached pointers may throw on capture; still track cleanly.
      }
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    if (e.type !== 'pointermove') {
      this.touches.delete(e.pointerId);
      try {
        if (this.domElement.hasPointerCapture?.(e.pointerId)) {
          this.domElement.releasePointerCapture?.(e.pointerId);
        }
      } catch {
        // Ignore already-released capture.
      }
      return;
    }
    const p = this.touches.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (this.touches.size === 2) {
      for (const other of this.touches.values()) {
        if (other !== p) {
          const prevDx = p.x - other.x,
            prevDy = p.y - other.y;
          const nextDx = e.clientX - other.x,
            nextDy = e.clientY - other.y;
          const before = Math.hypot(prevDx, prevDy);
          const after = Math.hypot(nextDx, nextDy);
          if (Math.min(before, after) > 8) {
            this.zoom(before / after);
            const prevAngle = Math.atan2(prevDy, prevDx);
            const nextAngle = Math.atan2(nextDy, nextDx);
            const twist = angleDelta(prevAngle, nextAngle);
            if (Math.abs(twist) > 0.001 && Math.abs(twist) < 0.6) {
              if (this.locked) {
                this.adjustSeconds = 1.8;
                this.offset -= twist;
              } else if (this.mode !== 'topdown') {
                this.goalYaw -= twist;
              }
            }
          }
          // Two-finger vertical midpoint drag tilts camera pitch in free mode
          if (this.mode === 'free') {
            this.goalPitch = clamp(this.goalPitch - dy * 0.0024, -1.48, -0.08);
          } else if (this.locked) {
            this.adjustSeconds = 1.8;
            this.elevation = clamp(this.elevation + dy * 0.0025, -0.18, 1);
          }
        }
      }
    } else {
      this.move(dx, dy, this.mode === 'ground');
    }
    p.x = e.clientX;
    p.y = e.clientY;
  };

  setMode(mode: CameraMode, terrain: BattlefieldTerrain, sim?: BattleSimulation) {
    // Unlock the actual sight line. During a turn it can differ from the
    // target bearing. Resetting either height or pitch here loses the subject.
    if (mode === 'free' && this.locked) {
      this.camera.getWorldDirection(this.direction);
      this.yaw = Math.atan2(this.direction.x, this.direction.z);
      this.pitch = Math.asin(clamp(this.direction.y, -1, 1));
    }
    this.mode = mode;
    this.tracked = -1;
    this.offset = this.elevation = 0;
    this.distanceFactor = 1;
    if (mode === 'topdown') {
      this.position.set(0, Math.min(340, terrain.width * 0.56), 28);
      this.yaw = Math.PI;
      this.pitch = -1.42;
    } else if (mode === 'ground') {
      const x = this.position.x * 0.35,
        z = clamp(this.position.z * 0.4, -terrain.halfD * 0.45, terrain.halfD * 0.45);
      this.position.set(x, terrain.getHeight(x, z) + 1.85, z);
      this.pitch = -0.04;
    } else if (this.locked && sim && !sim.formations[this.followFormationIdx]) {
      this.followFormationIdx = 0;
    }
    this.snap();
  }

  frameScenario(terrain: BattlefieldTerrain) {
    const dist = Math.max(135, terrain.width * 0.32);
    this.mode = 'free';
    this.position.set(dist * 0.32, Math.max(62, terrain.width * 0.145), dist);
    this.yaw = Math.atan2(-this.position.x, -this.position.z);
    this.pitch = -0.4;
    this.snap();
  }

  focusPoint(x: number, z: number, terrain: BattlefieldTerrain) {
    if (this.locked) return; // Target selection alone drives tracking modes.
    const h = terrain.getHeight(x, z);
    if (this.mode === 'ground') {
      this.position.set(x, h + 1.85, z);
    } else {
      const top = this.mode === 'topdown';
      const height = top ? this.position.y : Math.max(h + 24, this.position.y);
      if (top) this.pitch = -1.42;
      const dist = top ? (height - h) / Math.tan(-this.pitch) : clamp(height * 1.4, 38, 110);
      this.position.set(x - Math.sin(this.yaw) * dist, height, z - Math.cos(this.yaw) * dist);
      if (!top) this.pitch = -Math.atan2(height - h, dist);
    }
    this.snap();
  }

  private updateTracking(
    dt: number,
    terrain: BattlefieldTerrain,
    sim: BattleSimulation,
    motion: DisplayMotion | undefined,
    playing: boolean,
  ) {
    const point = this.mode === 'follow' ? this.squadTarget?.() : undefined;
    if (point === null) {
      // An empty squad does not transfer the spectator to a stranger.
      this.beginPan();
      return;
    }
    let form = sim.formations[this.followFormationIdx];
    if (!form?.aliveCount) {
      const replacement = sim.formations.reduce<typeof form | undefined>(
        (best, f) => (f.aliveCount && (!best || f.engagedCount > best.engagedCount) ? f : best),
        undefined,
      );
      if (!replacement) return;
      form = replacement;
      this.followFormationIdx = form.index;
    }
    const rebase =
      this.tracked !== form.index || this.lastMotion !== motion || this.cut !== (motion?.cut ?? 0);
    if (!playing && !rebase && this.trackedTick === sim.tick && this.adjustSeconds <= 0) return;
    const step = !playing && this.trackedTick !== sim.tick;
    this.trackedTick = sim.tick;
    this.adjustSeconds = Math.max(0, this.adjustSeconds - dt);
    this.tracked = form.index;
    this.lastMotion = motion;
    this.cut = motion?.cut ?? 0;
    const center = motion?.centers[form.index];
    const x = point?.x ?? center?.x ?? form.centroidX,
      z = point?.z ?? center?.z ?? form.centroidZ;
    const orbit = this.mode === 'orbit';
    const h = terrain.getHeight(x, z);
    // Ease both ends of the sight line by elapsed time. No 4 Hz lookAt steps.
    const weight = rebase || step ? 1 : 1 - Math.exp(-dt * 12);
    this.aim.x = damp(this.aim.x, x, weight);
    this.aim.y = damp(this.aim.y, h + (orbit ? 1.4 : 2.2), weight);
    this.aim.z = damp(this.aim.z, z, weight);
    if (orbit) {
      if (playing) this.goalYaw += dt * 0.14;
    } else this.goalYaw = (center?.yaw ?? form.facing) - Math.PI * 0.22;
    const bearing = this.goalYaw + this.offset;
    const turn = angleDelta(this.yaw, bearing);
    this.yaw += Math.abs(turn) < 1e-6 ? turn : turn * (rebase || step ? 1 : 1 - Math.exp(-dt * 6));
    const radius =
      (orbit ? clamp(form.width * 0.7, 13, 52) : Math.max(24, form.width * 0.65)) * this.distanceFactor;
    const px = x - Math.sin(this.yaw) * radius,
      pz = z - Math.cos(this.yaw) * radius;
    const py = Math.max(
      terrain.getHeight(px, pz) + 3,
      h + (orbit ? radius * 0.28 : 14 * this.distanceFactor) + this.elevation * radius,
    );
    this.position.x = damp(this.position.x, px, weight);
    this.position.z = damp(this.position.z, pz, weight);
    this.position.y = Math.max(
      terrain.getHeight(this.position.x, this.position.z) + 2.6,
      damp(this.position.y, py, weight),
    );
    this.camera.position.copy(this.position);
    this.camera.lookAt(this.aim);
    this.pitch = Math.atan2(
      this.aim.y - this.position.y,
      Math.hypot(this.aim.x - this.position.x, this.aim.z - this.position.z),
    );
  }

  update(
    dt: number,
    terrain: BattlefieldTerrain,
    sim: BattleSimulation,
    motion?: DisplayMotion,
    playing = true,
  ) {
    if (this.locked) return this.updateTracking(dt, terrain, sim, motion, playing);
    const axis = (forward: string, back: string) =>
      Number(this.keys.has(forward)) - Number(this.keys.has(back));
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.4 : 1;
    const speed = (this.mode === 'ground' ? 12 : Math.max(28, this.goal.y * 0.95)) * boost * dt;
    const f = clamp(axis('KeyW', 'KeyS') + axis('ArrowUp', 'ArrowDown'), -1, 1);
    const r = clamp(axis('KeyD', 'KeyA') + axis('ArrowRight', 'ArrowLeft'), -1, 1);
    const weight = 1 - Math.exp(-dt * 21);
    this.yaw = damp(this.yaw, this.goalYaw, weight);
    this.pitch = damp(this.pitch, this.goalPitch, weight);
    this.goal.x = clamp(
      this.goal.x + (Math.sin(this.yaw) * f - Math.cos(this.yaw) * r) * speed,
      -terrain.halfW * 1.18,
      terrain.halfW * 1.18,
    );
    this.goal.z = clamp(
      this.goal.z + (Math.cos(this.yaw) * f + Math.sin(this.yaw) * r) * speed,
      -terrain.halfD * 1.18,
      terrain.halfD * 1.18,
    );
    this.position.x = damp(this.position.x, this.goal.x, weight);
    this.position.z = damp(this.position.z, this.goal.z, weight);
    const ground = terrain.getHeight(this.position.x, this.position.z);
    if (this.mode === 'ground') {
      this.position.y = Math.max(ground + 1, damp(this.position.y, ground + 1.85, 1 - Math.exp(-dt * 12)));
    } else {
      const floor = Math.max(ground + 1.85, this.mode === 'topdown' ? 35 : 0);
      this.goal.y = clamp(this.goal.y + axis('KeyE', 'KeyQ') * speed * 0.75, floor, 480);
      this.position.y = Math.max(floor, damp(this.position.y, this.goal.y, weight));
    }
    this.transform();
  }

  private snap() {
    this.cancelInput();
    this.transform();
  }
  private transform() {
    this.camera.position.copy(this.position);
    this.camera.lookAt(
      this.position.x + Math.sin(this.yaw) * Math.cos(this.pitch),
      this.position.y + Math.sin(this.pitch),
      this.position.z + Math.cos(this.yaw) * Math.cos(this.pitch),
    );
  }
  dispose() {
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    window.removeEventListener('blur', this.cancelInput);
    window.removeEventListener('mousemove', this.mouseMove);
    window.removeEventListener('mouseup', this.mouseUp);
    this.domElement.removeEventListener('mousedown', this.mouseDown);
    this.domElement.removeEventListener('wheel', this.wheel);
    this.domElement.removeEventListener('contextmenu', this.noMenu);
    for (const type of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'lostpointercapture',
    ] as const)
      this.domElement.removeEventListener(type, this.touch);
    this.domElement.removeEventListener('touchstart', this.blockBrowserTouch);
    this.domElement.removeEventListener('touchmove', this.blockBrowserTouch);
  }
}
