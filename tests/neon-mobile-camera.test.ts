import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { CameraController } from '../packages/renderer/src/CameraController.js';

class MockTouchElement {
  clientWidth = 390;
  clientHeight = 844;
  private listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, fn: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  setPointerCapture(_id: number) {
    throw new Error('Simulated mobile setPointerCapture failure');
  }
  dispatch(type: string, event: Record<string, unknown>) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, ...event });
  }
}

function createMockCamera() {
  const pos = {
    x: 0,
    y: 0,
    z: 0,
    copy(v: { x: number; y: number; z: number }) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    },
  };
  const target = { x: 0, y: 0, z: -1 };
  return {
    fov: 50,
    position: pos,
    lookAt(x: number | { x: number; y: number; z: number }, y?: number, z?: number) {
      if (typeof x === 'number') {
        target.x = x;
        target.y = y ?? 0;
        target.z = z ?? 0;
      } else {
        target.x = x.x;
        target.y = x.y;
        target.z = x.z;
      }
    },
    getWorldDirection(out: { x: number; y: number; z: number }) {
      const dx = target.x - pos.x;
      const dy = target.y - pos.y;
      const dz = target.z - pos.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      out.x = dx / len;
      out.y = dy / len;
      out.z = dz / len;
      return out;
    },
  };
}

describe('Mobile touch camera controls (CameraController)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('supports 1-finger pan, 2-finger pinch zoom + twist yaw + pitch tilt, and clean finger release on 390x844 portrait', () => {
    // Provide minimal window stub in Node test environment
    const winListeners = new Map<string, Set<unknown>>();
    vi.stubGlobal('window', {
      addEventListener: (t: string, f: unknown) => {
        if (!winListeners.has(t)) winListeners.set(t, new Set());
        winListeners.get(t)!.add(f);
      },
      removeEventListener: (t: string, f: unknown) => {
        winListeners.get(t)?.delete(f);
      },
    });

    const scenario = createMission('relay', { opponent: 'peer' });
    const sim = new BattleSimulation(scenario);
    const cam = createMockCamera();
    const dom = new MockTouchElement();
    const ctrl = new CameraController(cam as never, dom as unknown as HTMLElement);
    ctrl.frameScenario(sim.terrain);

    // 1. Single-finger drag pans smoothly even if setPointerCapture throws
    const startX = ctrl.position.x;
    const startZ = ctrl.position.z;
    dom.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 195, clientY: 420 });
    dom.dispatch('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 295, clientY: 520 });
    dom.dispatch('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 295, clientY: 520 });
    for (let i = 0; i < 15; i++) ctrl.update(1 / 60, sim.terrain, sim);
    const moved = Math.hypot(ctrl.position.x - startX, ctrl.position.z - startZ);
    expect(moved).toBeGreaterThan(10);

    // 2. Two-finger pinch-in zooms closer without diving underground
    const yBeforeZoom = ctrl.position.y;
    dom.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 150, clientY: 400 });
    dom.dispatch('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 240, clientY: 400 });
    dom.dispatch('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 90, clientY: 400 });
    dom.dispatch('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 300, clientY: 400 });
    for (let i = 0; i < 20; i++) ctrl.update(1 / 60, sim.terrain, sim);
    expect(ctrl.position.y).toBeLessThan(yBeforeZoom);
    expect(ctrl.position.y).toBeGreaterThanOrEqual(10);

    // 3. Two-finger twist rotates yaw & vertical drag tilts pitch in free mode
    const yawBefore = ctrl.yaw;
    const pitchBefore = ctrl.pitch;
    dom.dispatch('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 280, clientY: 480 });
    for (let i = 0; i < 20; i++) ctrl.update(1 / 60, sim.terrain, sim);
    expect(Math.abs(ctrl.yaw - yawBefore)).toBeGreaterThan(0.05);
    expect(Math.abs(ctrl.pitch - pitchBefore)).toBeGreaterThan(0.02);

    // 4. pointercancel clears touches cleanly without NaN
    dom.dispatch('pointercancel', { pointerType: 'touch', pointerId: 1 });
    dom.dispatch('pointercancel', { pointerType: 'touch', pointerId: 2 });
    ctrl.update(1 / 60, sim.terrain, sim);
    expect(Number.isFinite(ctrl.position.x)).toBe(true);
    expect(Number.isFinite(ctrl.position.y)).toBe(true);
    expect(Number.isFinite(ctrl.position.z)).toBe(true);

    // 5. touchstart / touchmove preventDefault blocks browser pinch-scroll hijack
    let prevented = false;
    dom.dispatch('touchstart', {
      cancelable: true,
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);

    // Reused pointer ids must work after focus loss and a capture cancellation.
    const touch = (type: string, id: number, x: number, y: number) =>
      dom.dispatch(type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y });
    touch('pointerdown', 5, 140, 380);
    touch('pointerdown', 6, 240, 380);
    for (const listener of winListeners.get('blur')!) (listener as () => void)();
    touch('pointerdown', 5, 130, 440);
    touch('lostpointercapture', 5, 130, 440);
    touch('pointerdown', 6, 175, 390);
    const oldX = ctrl.position.x,
      oldZ = ctrl.position.z;
    touch('pointermove', 6, 255, 390);
    touch('pointerup', 6, 255, 390);
    for (let i = 0; i < 40; i++) ctrl.update(1 / 60, sim.terrain, sim);
    expect(Math.hypot(ctrl.position.x - oldX, ctrl.position.z - oldZ)).toBeGreaterThan(2);
    ctrl.dispose();
    expect([...winListeners.values()].every((listeners) => !listeners.size)).toBe(true);
    let preventedAfterDispose = false;
    dom.dispatch('touchmove', {
      cancelable: true,
      preventDefault: () => {
        preventedAfterDispose = true;
      },
    });
    expect(preventedAfterDispose).toBe(false);
  });
});
