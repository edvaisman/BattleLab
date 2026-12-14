import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { getDefaultScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { CameraController, DisplayMotion, angleDelta, overviewContrast } from '@battlelab/renderer';
import { Driver } from '../apps/web/src/driver';
import { Playback, type Frame, type Command } from '../apps/web/src/playback';

const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { PerspectiveCamera }: typeof import('three/src/cameras/PerspectiveCamera.js') = await import(
  renderer.resolve('three/src/cameras/PerspectiveCamera.js')
);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const scenario = getDefaultScenario();
  scenario.formations.forEach((f) => (f.count = 1));
  const sim = new BattleSimulation(scenario, false);
  vi.stubGlobal('window', new EventTarget());
  const canvas = Object.assign(new EventTarget(), { clientHeight: 720, setPointerCapture: () => {} });
  const camera = new PerspectiveCamera(52, 16 / 9, 0.4, 2400);
  const control = new CameraController(camera, canvas as unknown as HTMLElement);
  return { sim, control, camera, canvas };
}

it.each([30, 60, 120])('holds constant motion at %i Hz under alternating 8 ms delivery jitter', (hz) => {
  const { sim, control, camera } = setup();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  let recycled = 0;
  class WorkerStub {
    onmessage!: (e: { data: Frame }) => void;
    constructor() {
      client = this;
    }
    postMessage(m: Command) {
      if (m.type === 'recycle') recycled++;
    }
    terminate() {}
  }
  let client!: WorkerStub;
  vi.stubGlobal('Worker', WorkerStub);
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const driver = new Driver(
    () => {},
    () => {
      throw Error('Worker startup');
    },
  );
  let base!: Frame;
  const playback = new Playback((f) => {
    base = f;
  });
  playback.command({ type: 'init', generation: 1, scenario: sim.scenario, budget: 16777216 });
  driver.reset(sim);
  driver.action({ type: 'play', speed: 1 });
  control.setMode('topdown', sim.terrain, sim);
  const still = camera.position.clone();
  const send = (tick: number, sequence = 1) => {
    const buffer = base.buffer.slice(0),
      values = new Float32Array(buffer);
    values[0] = tick;
    values[1] = tick * 2;
    client.onmessage({ data: { ...base, buffer, sequence, serial: ++serial, tick } });
  };
  let serial = 0,
    next = 0,
    prev = 0;
  for (let i = 0; i < hz * 3; i++) {
    const time = (i * 1000) / hz;
    while (next * 50 + (next % 2) * 8 <= time) {
      now = next * 50 + (next % 2) * 8;
      send(next++);
    }
    now = time;
    const alpha = driver.sample(now);
    const x = sim.prevPose[0] + (sim.kinematicsA[0] - sim.prevPose[0]) * alpha;
    const height = driver.motion.previousHeight[0];
    expect(height + (sim.kinematicsB[0] - height) * alpha).toBeCloseTo(x * 2, 5);
    expect(driver.motion.centers[0].x).toBeCloseTo(x, 5);
    if (time > 300) expect(x - prev).toBeCloseTo(20 / hz, 5);
    prev = x;
    expect(serial - recycled).toBeLessThanOrEqual(1);
    control.update(1 / hz, sim.terrain, sim, driver.motion);
    expect(camera.position.equals(still)).toBe(true);
  }
  driver.action({ type: 'seek', tick: 2 });
  send(2, 2);
  expect(driver.sample()).toBe(1);
  expect(driver.motion.centers[0].x).toBe(2);
  expect(driver.motion.previousHeight[0]).toBe(4);
  expect(recycled).toBe(serial);
  expect(driver.motion.cut).toBe(1);
  control.dispose();
  playback.dispose();
});

it.each(['free', 'ground', 'topdown', 'follow', 'orbit'] as const)(
  'settles without paused drift in %s',
  (mode) => {
    const { sim, control, camera } = setup();
    const motion = new DisplayMotion(sim);
    control.setMode(mode, sim.terrain, sim);
    for (let i = 0; i < 200; i++) control.update(1 / 60, sim.terrain, sim, motion, false);
    camera.updateMatrixWorld();
    const initial = camera.matrixWorld.clone();
    for (let i = 0; i < 120; i++) {
      control.update(1 / 60, sim.terrain, sim, motion, false);
      camera.updateMatrixWorld();
      expect(camera.matrixWorld.equals(initial)).toBe(true);
    }
    control.dispose();
  },
);

it.each(['ground', 'topdown', 'follow', 'orbit'] as const)(
  'preserves the rendered viewpoint when unlocking %s',
  (mode) => {
    const { sim, control, camera } = setup();
    const motion = new DisplayMotion(sim);
    control.setMode(mode, sim.terrain, sim);
    for (let i = 0; i < 40; i++) control.update(1 / 60, sim.terrain, sim, motion, true);
    const last = camera.quaternion.clone();
    const position = camera.position.clone();
    control.setMode('free', sim.terrain, sim);
    for (let i = 0; i < 30; i++) control.update(1 / 60, sim.terrain, sim, motion, false);
    expect(camera.position.distanceTo(position)).toBeLessThan(1e-5);
    expect(camera.quaternion.angleTo(last)).toBeLessThan(1e-6);
    control.dispose();
  },
);

it.each(['follow', 'orbit'] as const)(
  'tracks interpolated positions and cuts cleanly on a seek in %s',
  (mode) => {
    const { sim, control, camera } = setup();
    const motion = new DisplayMotion(sim);
    control.setMode(mode, sim.terrain, sim);
    const form = sim.formations[0];
    let maximum = 0;
    for (let i = 0; i < 180; i++) {
      if (i % 15 === 0) form.centroidX += 0.85;
      motion.centers[0].x += 0.85 / 15;
      const last = camera.quaternion.clone();
      control.update(1 / 60, sim.terrain, sim, motion);
      if (i > 60) maximum = Math.max(maximum, (camera.quaternion.angleTo(last) * 180) / Math.PI);
    }
    expect(maximum).toBeLessThan(0.3);
    motion.centers[0].x += 120;
    motion.cut++;
    const last = camera.position.x;
    control.update(1 / 60, sim.terrain, sim, motion);
    expect(camera.position.x - last).toBeGreaterThan(118);
    form.aliveCount = 0;
    control.update(1 / 60, sim.terrain, sim, motion);
    expect(control.followFormationIdx).not.toBe(0);
    expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
    control.dispose();
  },
);

it('normalizes wheel units, cancels stale input, clamps zoom and resets the top-down grade', () => {
  const { sim, control, canvas } = setup();
  const update = () => control.update(1 / 60, sim.terrain, sim);
  const zoom = (deltaY: number, deltaMode: number) => {
    control.setMode('topdown', sim.terrain);
    canvas.dispatchEvent(Object.assign(new Event('wheel'), { deltaY, deltaMode }));
    for (let i = 0; i < 90; i++) update();
    return control.position.y;
  };
  expect(zoom(48, 0)).toBeCloseTo(zoom(3, 1));
  expect(zoom(1, 0) - Math.min(340, sim.terrain.width * 0.56)).toBeLessThan(1);
  expect(zoom(1, 2)).toBe(480);
  window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
  update();
  window.dispatchEvent(new Event('blur'));
  const held = control.position.clone();
  for (let i = 0; i < 60; i++) update();
  expect(held.equals(control.position)).toBe(true);
  expect(overviewContrast('topdown', 480)).toBe(1);
  expect(overviewContrast('topdown', 80)).toBe(0);
  expect(overviewContrast('free', 480)).toBe(0);
  expect(angleDelta(Math.PI - 0.01, -Math.PI + 0.01)).toBeCloseTo(0.02);
  control.dispose();
});

it.each([0.25, 0.5, 1, 2, 4])(
  'uses tick distance at %ix, clamps stalls and recovers after reset',
  async (speed) => {
    const { PresentationClock } = await import('../apps/web/src/presentation');
    const c = new PresentationClock();
    c.reset(40, 250, speed);
    const width = 50 / speed;
    const ticks = Math.ceil(30 / width);
    const duration = ticks * width;
    for (let n = 1; n < 6; n++) {
      const time = 250 + n * duration;
      c.advance(40 + n * ticks, time + (n % 2) * 8);
      expect(c.alpha(time + 20)).toBeCloseTo(0);
      expect(c.alpha(time + 20 + duration / 2)).toBeCloseTo(0.5);
      expect(c.alpha(time + 20 + duration)).toBeCloseTo(1);
    }
    expect(c.alpha(10000)).toBe(1);
    c.advance(40 + 6 * ticks, 10000);
    expect(c.alpha(10000)).toBe(0);
    expect(c.alpha(10000 + duration)).toBeCloseTo(1);
    c.reset(0, 15000, 1);
    expect(c.alpha(15000)).toBe(1);
  },
);

it('releases touch capture and preserves framing through a pinch, a pause and a new target', () => {
  const { control, canvas, camera, sim } = setup();
  const touch = (type: string, pointerId: number, clientX: number) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), { pointerType: 'touch', pointerId, clientX, clientY: 0 }),
    );
  control.setMode('topdown', sim.terrain, sim);
  touch('pointerdown', 1, 10);
  touch('pointerdown', 2, 70);
  touch('pointermove', 2, 130);
  touch('pointercancel', 1, 10);
  touch('lostpointercapture', 2, 130);
  touch('pointermove', 1, 900);
  for (let i = 0; i < 100; i++) control.update(1 / 60, sim.terrain, sim);
  expect(control.position.x).toBe(0);
  expect(control.position.y).toBeCloseTo(sim.terrain.width * 0.28);
  control.setMode('orbit', sim.terrain, sim);
  for (let i = 0; i < 100; i++) control.update(1 / 60, sim.terrain, sim);
  const pos = camera.position.clone();
  control.update(1 / 60, sim.terrain, sim, undefined, false);
  expect(camera.position.equals(pos)).toBe(true);
  control.followFormationIdx = 1;
  control.update(1 / 60, sim.terrain, sim, undefined, false);
  expect(camera.position.distanceTo(pos)).toBeGreaterThan(10);
  control.dispose();
});
