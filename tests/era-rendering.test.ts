import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import type { InstancedMesh, Mesh, InstancedBufferGeometry } from 'three';
import { getPresetById, type UnitTypeId } from '@battlelab/scenario-schema';
import { AnimClipId, BattleSimulation, MAX_PROJECTILES } from '@battlelab/simulation-core';
import { DisplayMotion, EffectsAndBanners, isArenaPulse } from '@battlelab/renderer';
import { Crowd } from '../packages/renderer/src/Crowd';
import type { Model } from '../packages/renderer/src/HistoricalModels';
import { encode, applyFrame, type Frame } from '../apps/web/src/playback';

const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { PerspectiveCamera, BoxGeometry, DataTexture, Texture }: typeof import('three') = renderer('three');
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
afterEach(() => vi.restoreAllMocks());

function sample(unit: UnitTypeId) {
  const s = getPresetById('era_encounter')!;
  for (const f of s.formations) {
    f.unitType = unit;
    f.count = 2;
  }
  return new BattleSimulation(s, false);
}

function fakeKit() {
  const atlas = new Texture();
  const models: Model[] = [0, 1, 2].map(() => ({
    geometry: new BoxGeometry(),
    motion: new DataTexture(),
    atlas,
  }));
  const freed = [atlas, ...models.flatMap((m) => [m.geometry, m.motion])].map((obj) =>
    vi.spyOn(obj, 'dispose'),
  );
  return { models, check: (n: number) => freed.forEach((spy) => expect(spy).toHaveBeenCalledTimes(n)) };
}

it('coalesces overlapping loads, releases abandoned kits and keeps only active models across resets', async () => {
  const old = sample('egyptian_infantry'),
    active = sample('modern_light_infantry');
  const pending: ((m: Model[]) => void)[] = [];
  const load = vi.fn(() => new Promise<Model[]>((r) => pending.push(r)));
  const crowd = new Crowd(load);
  crowd.load(old, true);
  crowd.load(active, true);
  crowd.load(old, true);
  expect(load).toHaveBeenCalledTimes(2);
  const a = fakeKit(),
    b = fakeKit();
  pending[1](b.models);
  pending[0](a.models);
  await settle();
  a.check(0);
  b.check(1);
  expect(crowd.group.children).toHaveLength(4);
  crowd.load(old, true);
  expect(load).toHaveBeenCalledTimes(2);
  a.check(0);
  crowd.load(active, false);
  expect(crowd.group.children).toHaveLength(2);
  a.check(1);
  expect(load).toHaveBeenCalledTimes(2);
  crowd.load(active, true);
  const late = fakeKit();
  crowd.dispose();
  pending[2](late.models);
  await settle();
  late.check(1);
  expect(crowd.group.children).toHaveLength(0);
});

it('keeps a procedural fallback and retries failed kits on the next setup change', async () => {
  const kit = fakeKit(),
    sim = sample('han_archers');
  const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(kit.models);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const crowd = new Crowd(load);
  crowd.load(sim, true);
  await settle();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(crowd.group.children).toHaveLength(2);
  crowd.load(sim, true);
  await settle();
  expect(load).toHaveBeenCalledTimes(2);
  expect(crowd.group.children).toHaveLength(4);
  crowd.dispose();
  kit.check(1);
});

it('separates arena pulses from other effects and disposes its batch on the next scenario', () => {
  const s = getPresetById('modern_arena')!;
  s.formations[1].unitType = 'han_archers';
  const sim = new BattleSimulation(s, false);
  const effects = new EffectsAndBanners();
  effects.rebuildForScenario(sim, s);
  for (let i = 0; i < 35; i++) sim.step();
  const total = Array.from({ length: sim.projCount }, (_, i) => isArenaPulse(sim, i)).filter(Boolean).length;
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThan(sim.projCount);
  effects.update(0, sim.time, sim, 0.5, 0);
  const pulses = effects.group.getObjectByName('Arena pulses') as InstancedMesh;
  expect(pulses.count).toBe(total);
  expect(pulses.instanceColor?.updateRanges[0].count).toBe(total * 3);
  const reset = sample('han_archers');
  const release = vi.spyOn(pulses, 'dispose');
  effects.rebuildForScenario(reset, reset.scenario);
  expect(release).toHaveBeenCalledTimes(1);
  expect(effects.group.getObjectByName('Arena pulses')).toBeUndefined();
  effects.dispose();
});

function publish(
  view: BattleSimulation,
  sim: BattleSimulation,
  motion: DisplayMotion,
  snap = false,
  continuous = !snap,
) {
  const buffer = new ArrayBuffer(4 * (sim.agentCount * 11 + MAX_PROJECTILES * 10));
  const bytes = encode(sim, buffer, sim.tick - view.tick);
  expect(bytes).toBe(4 * (sim.agentCount * 11 + sim.projCount * 10));
  const frame = {
    buffer,
    tick: sim.tick,
    formation: sim.captureFormations(),
    projectiles: sim.projCount,
    walls: sim.terrain.cloneFortificationHp(),
    winner: sim.winnerArmyId,
    rng: sim.rng.getState(),
  } as Frame;
  applyFrame(view, frame, snap, motion, continuous);
}

it('interpolates across every skipped tick for a moving effect without increasing transferred bytes', () => {
  const sim = sample('modern_light_infantry'),
    view = sample('modern_light_infantry');
  const motion = new DisplayMotion(view);
  while (!sim.projCount && sim.tick < 50) sim.step();
  expect(sim.projCount).toBeGreaterThan(0);
  publish(view, sim, motion, true);
  const prev = sim.projPos.slice(0, 3);
  for (let i = 0; i < 4; i++) sim.step();
  publish(view, sim, motion);
  for (let k = 0; k < 3; k++) {
    expect(view.projPrev[k]).toBeCloseTo(prev[k], 4);
    expect(view.projPos[k]).toBe(sim.projPos[k]);
  }
});

it('preserves a one-tick gesture between publications, holds on pause and clears when seeking', () => {
  const sim = sample('modern_heavy_infantry'),
    view = sample('modern_heavy_infantry');
  const motion = new DisplayMotion(view);
  const crowd = new Crowd();
  crowd.load(view, false);
  const camera = new PerspectiveCamera(70, 1, 0.4, 1200);
  camera.position.set(0, 56, 2);
  camera.lookAt(0, 0, 0);
  publish(view, sim, motion, true);
  const start = sim.ammo[0];
  while (start === sim.ammo[0] && sim.tick < 50) sim.step();
  expect(sim.ammo[0]).toBe(start - 1);
  expect(sim.animLive[0]).toBe(AnimClipId.SHOOT);
  sim.step();
  expect(sim.animLive[0]).not.toBe(AnimClipId.SHOOT);
  publish(view, sim, motion);
  const sync = () => crowd.sync(view, camera, 1, 'balanced', false, motion);
  sync();
  const mesh = crowd.group.children[0] as Mesh<InstancedBufferGeometry>;
  const anim = mesh.geometry.getAttribute('aAnim');
  expect(anim.getX(0)).toBe(AnimClipId.SHOOT);
  expect(anim.getW(0)).toBeLessThan(0);
  const phase = anim.getW(0);
  sync();
  expect(anim.getW(0)).toBe(phase);
  expect(crowd.upload).toBe(0);
  publish(view, sim, motion, true, true); // pause packet sampled at this same tick
  expect(motion.gestureStart?.[0]).toBeGreaterThanOrEqual(0);
  publish(view, sim, motion, true);
  motion.cut++;
  sync();
  expect(anim.getX(0)).not.toBe(AnimClipId.SHOOT);
  expect(motion.gestureStart?.[0]).toBe(-Infinity);
  crowd.dispose();
});
