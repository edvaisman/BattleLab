import * as THREE from 'three';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import type { BattleSimulation } from '@battlelab/simulation-core';

export type CameraMode = 'free' | 'ground' | 'topdown' | 'follow' | 'orbit';

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'free';

  readonly position = new THREE.Vector3(0, 72, 165);
  yaw = Math.PI; // looking toward -Z (0,0,0)
  pitch = -0.38;
  followFormationIdx = 0;

  private readonly touches = new Map<number, { x: number; z: number }>();
  private readonly touch = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      this.touches.delete(e.pointerId);
      return;
    }
    const before = this.touches.get(e.pointerId);
    const next = { x: e.clientX, z: e.clientY };
    this.touches.set(e.pointerId, next);
    if (!before) {
      this.domElement.setPointerCapture(e.pointerId);
      return;
    }
    const dx = next.x - before.x,
      dz = next.z - before.z;
    const other = [...this.touches.values()].find((p) => p !== next);
    if (other && this.mode !== 'ground') {
      const old = Math.hypot(other.x - before.x, other.z - before.z);
      const ratio = old / Math.max(1, Math.hypot(other.x - next.x, other.z - next.z));
      if (old > 5) this.position.y = THREE.MathUtils.clamp(this.position.y * ratio, 4, 480);
    } else if (this.mode === 'ground') {
      this.yaw -= dx * 0.007;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dz * 0.007, -1.35, 0.75);
    } else {
      const scale = Math.max(8, this.position.y) / this.domElement.clientHeight;
      this.position.x += (dx * Math.cos(this.yaw) + dz * Math.sin(this.yaw)) * scale;
      this.position.z += (-dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) * scale;
    }
  };
  private readonly keys = new Set<string>();
  private isDraggingLook = false;
  private isDraggingPan = false;
  private lastX = 0;
  private lastY = 0;
  private readonly domElement: HTMLElement;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: () => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;

    this.onKeyDownBound = (e) => {
      if (isInputElement(e.target)) return;
      this.keys.add(e.code);
    };
    this.onKeyUpBound = (e) => {
      this.keys.delete(e.code);
    };
    this.onMouseDownBound = (e) => {
      if (e.button === 2) {
        this.isDraggingLook = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (e.button === 1) {
        this.isDraggingPan = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    };
    this.onMouseMoveBound = (e) => {
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.isDraggingLook) {
        this.yaw -= dx * 0.0042;
        this.pitch = Math.max(-1.45, Math.min(0.85, this.pitch - dy * 0.0042));
      } else if (this.isDraggingPan) {
        const panScale = Math.max(0.08, this.position.y * 0.0028);
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        this.position.x -= (rightX * dx - fwdX * dy) * panScale;
        this.position.z -= (rightZ * dx - fwdZ * dy) * panScale;
      }
    };
    this.onMouseUpBound = () => {
      this.isDraggingLook = false;
      this.isDraggingPan = false;
    };
    this.onWheelBound = (e) => {
      e.preventDefault();
      if (this.mode === 'ground') return;
      const zoomDir = Math.sign(e.deltaY);
      const step = Math.max(4, this.position.y * 0.14) * zoomDir;
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      if (this.mode === 'topdown') {
        this.position.y = Math.max(35, Math.min(480, this.position.y + step * 1.4));
      } else {
        this.position.addScaledVector(fwd, -step);
      }
    };
    this.onContextMenuBound = (e) => e.preventDefault();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    this.domElement.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
      this.domElement.addEventListener(type, this.touch);
    this.domElement.addEventListener('wheel', this.onWheelBound, { passive: false });
    this.domElement.addEventListener('contextmenu', this.onContextMenuBound);

    this.applyCameraTransform();
  }

  setMode(mode: CameraMode, terrain: BattlefieldTerrain, sim?: BattleSimulation): void {
    this.mode = mode;
    if (mode === 'topdown') {
      this.position.set(0, Math.min(340, terrain.width * 0.56), 28);
      this.yaw = Math.PI;
      this.pitch = -1.42;
    } else if (mode === 'ground') {
      const gx = this.position.x * 0.35;
      const gz = Math.max(-terrain.halfD * 0.45, Math.min(terrain.halfD * 0.45, this.position.z * 0.4));
      this.position.set(gx, terrain.getHeight(gx, gz) + 1.85, gz);
      this.pitch = -0.04;
    } else if (mode === 'free') {
      if (this.position.y < 14) this.position.y = 48;
      if (this.pitch < -1.1) this.pitch = -0.4;
    } else if (mode === 'follow' && sim && sim.formations.length > 0) {
      if (this.followFormationIdx < 0 || this.followFormationIdx >= sim.formations.length) {
        this.followFormationIdx = 0;
      }
    }
    this.applyCameraTransform();
  }

  frameScenario(terrain: BattlefieldTerrain): void {
    const dist = Math.max(135, terrain.width * 0.32);
    this.mode = 'free';
    this.position.set(dist * 0.32, Math.max(62, terrain.width * 0.145), dist);
    this.yaw = Math.atan2(-this.position.x, -this.position.z);
    this.pitch = -0.4;
    this.applyCameraTransform();
  }

  focusPoint(x: number, z: number, terrain: BattlefieldTerrain): void {
    const h = terrain.getHeight(x, z);
    if (this.mode === 'ground') {
      this.position.set(x, h + 1.85, z);
    } else if (this.mode === 'topdown') {
      this.position.set(x, this.position.y, z + 15);
    } else {
      const offsetDist = Math.max(38, Math.min(110, this.position.y * 1.4));
      this.position.set(
        x - Math.sin(this.yaw) * offsetDist,
        Math.max(h + 24, this.position.y),
        z - Math.cos(this.yaw) * offsetDist,
      );
    }
    this.applyCameraTransform();
  }

  update(dt: number, terrain: BattlefieldTerrain, sim: BattleSimulation): void {
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.4 : 1.0;

    if (this.mode === 'orbit') {
      const f = sim.formations[this.followFormationIdx] ?? sim.formations[0];
      this.yaw += dt * 0.14;
      const radius = THREE.MathUtils.clamp(f.width * 0.7, 13, 52);
      const x = f.centroidX - Math.sin(this.yaw) * radius,
        z = f.centroidZ - Math.cos(this.yaw) * radius;
      const h = terrain.getHeight(f.centroidX, f.centroidZ);
      this.position.set(
        x,
        Math.max(terrain.getHeight(x, z) + 3, h + radius * 0.28 + Math.sin(this.yaw * 2) * 1.5),
        z,
      );
      this.camera.position.copy(this.position);
      this.camera.lookAt(f.centroidX, h + 1.4, f.centroidZ);
      return;
    }
    if (this.mode === 'follow') {
      let form = sim.formations[this.followFormationIdx];
      if (!form || form.aliveCount === 0) {
        // Auto-select most intensely engaged living formation
        form =
          sim.formations.reduce<typeof form | undefined>((best, cur) => {
            if (cur.aliveCount === 0) return best;
            if (!best) return cur;
            return cur.engagedCount > best.engagedCount ? cur : best;
          }, undefined) ?? sim.formations[0];
        if (form) this.followFormationIdx = form.index;
      }
      if (form) {
        const y = terrain.getHeight(form.centroidX, form.centroidZ);
        const backDist = Math.max(24, form.width * 0.65);
        const sideAng = form.facing + Math.PI * 0.78;
        const desiredX = form.centroidX + Math.sin(sideAng) * backDist;
        const desiredZ = form.centroidZ + Math.cos(sideAng) * backDist;
        const desiredY = Math.max(terrain.getHeight(desiredX, desiredZ) + 7.5, y + 14);
        const lerpT = Math.min(1, dt * 3.5);
        this.position.x += (desiredX - this.position.x) * lerpT;
        this.position.y += (desiredY - this.position.y) * lerpT;
        this.position.z += (desiredZ - this.position.z) * lerpT;
        this.camera.position.copy(this.position);
        this.camera.lookAt(form.centroidX, y + 2.2, form.centroidZ);
        return;
      }
    }

    // Keyboard movement (WASD + Arrows + Q/E vertical)
    let moveFwd = 0;
    let moveRight = 0;
    let moveUp = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveFwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveFwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveRight -= 1;
    if (this.keys.has('KeyE')) moveUp += 1;
    if (this.keys.has('KeyQ')) moveUp -= 1;

    const baseSpeed = this.mode === 'ground' ? 12 : Math.max(28, this.position.y * 0.95);
    const speed = baseSpeed * boost * dt;

    if (moveFwd !== 0 || moveRight !== 0) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const rightX = -Math.cos(this.yaw);
      const rightZ = Math.sin(this.yaw);
      this.position.x += (fwdX * moveFwd + rightX * moveRight) * speed;
      this.position.z += (fwdZ * moveFwd + rightZ * moveRight) * speed;
    }

    if (this.mode !== 'ground' && moveUp !== 0) {
      this.position.y += moveUp * speed * 0.75;
    }

    // Clamp to playable horizon bounds and above ground surface
    const maxBound = terrain.halfW * 1.18;
    this.position.x = Math.max(-maxBound, Math.min(maxBound, this.position.x));
    this.position.z = Math.max(-maxBound, Math.min(maxBound, this.position.z));

    const groundY = terrain.getHeight(this.position.x, this.position.z);
    if (this.mode === 'ground') {
      const targetY = groundY + 1.85;
      this.position.y += (targetY - this.position.y) * Math.min(1, dt * 12);
    } else {
      this.position.y = Math.max(groundY + 2.6, Math.min(480, this.position.y));
    }

    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    this.camera.position.copy(this.position);
    const lookX = this.position.x + Math.sin(this.yaw) * Math.cos(this.pitch);
    const lookY = this.position.y + Math.sin(this.pitch);
    const lookZ = this.position.z + Math.cos(this.yaw) * Math.cos(this.pitch);
    this.camera.lookAt(lookX, lookY, lookZ);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
      this.domElement.removeEventListener(type, this.touch);
    this.domElement.removeEventListener('wheel', this.onWheelBound);
    this.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
  }
}

function isInputElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
