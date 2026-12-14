import { it, expect, vi } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { getDefaultScenario } from '@battlelab/scenario-schema';
import { FixedClock, Playback, applyFrame, type Frame } from '../apps/web/src/playback';

it('accounts for real stalls and bounds catchup independently of display rate', () => {
  const clock = new FixedClock();
  clock.set(0, 2);
  expect(clock.advance(1000)).toBe(true);
  expect(clock.dropped).toBeCloseTo(0.875);
  expect(clock.debt).toBeCloseTo(0.2);
  expect(clock.factor).toBeCloseTo(0.05);
  clock.set(1000, 0);
  expect(clock.advance(3000)).toBe(false);
});

it('recycles two transferable buffers, keeps the last pending tick and replays headlessly', () => {
  const scenario = getDefaultScenario();
  scenario.formations.forEach((f) => (f.count = 4));
  const view = new BattleSimulation(scenario, false);
  const reference = new BattleSimulation(scenario);
  const frames: Frame[] = [];
  const backend = new Playback((frame) => frames.push(structuredClone(frame, { transfer: [frame.buffer] })));
  backend.command({ type: 'init', scenario, generation: 7, budget: 16777216 });
  for (let i = 1; i <= 120; i++) {
    backend.command({ type: 'step', sequence: i });
    reference.step();
  }
  expect(frames.length).toBe(2);
  backend.command({ type: 'recycle', buffer: frames.shift()!.buffer });
  const current = frames.pop()!;
  expect(current.generation).toBe(7);
  expect(current.sequence).toBe(120);
  applyFrame(view, current, true);
  expect(view.getStateHash()).toEqual(reference.getStateHash());
  expect(view.getArmySummaries()).toEqual(reference.getArmySummaries());
  backend.command({ type: 'seek', tick: 8, sequence: 121 });
  backend.command({ type: 'recycle', buffer: current.buffer });
  expect(frames.at(-1)?.stats.last).toBe(120);
  expect(frames.at(-1)?.tick).toBe(8);
  backend.command({ type: 'recycle', buffer: frames.shift()!.buffer });
  backend.command({ type: 'step', sequence: 122 });
  expect(frames.at(-1)?.stats.last).toBe(9);
  backend.dispose();
});
it('stops the scheduler on reset', () => {
  vi.useFakeTimers();
  try {
    const engine = new Playback(() => {});
    engine.command({ type: 'init', scenario: getDefaultScenario(), generation: 1, budget: 16777216 });
    engine.command({ type: 'play', speed: 4, sequence: 1 });
    engine.dispose();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('discards late frame sequences and messages from a previous reset generation', async () => {
  const { Driver } = await import('../apps/web/src/driver');
  const scenario = getDefaultScenario();
  scenario.formations.forEach((f) => (f.count = 3));
  const frames: Frame[] = [];
  const engine = new Playback((f) => frames.push(f));
  const workers: MockWorker[] = [];
  class MockWorker {
    onmessage?: (e: { data: Frame }) => void;
    constructor() {
      workers.push(this);
    }
    postMessage() {}
    terminate() {}
  }
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('location', { search: '' });
  try {
    const changed = vi.fn();
    const driver = new Driver(changed, () => {
      throw Error('unexpected fallback');
    });
    const view = new BattleSimulation(scenario, false);
    engine.command({ type: 'init', scenario, generation: 1, budget: 16777216 });
    engine.command({ type: 'step', sequence: 1 });
    driver.reset(view);
    driver.action({ type: 'step' });
    workers[0].onmessage!({ data: frames[1] });
    workers[0].onmessage!({ data: frames[0] });
    expect(view.tick).toBe(1);
    driver.reset(new BattleSimulation(scenario, false));
    workers[0].onmessage!({ data: frames[1] });
    expect(changed).toHaveBeenCalledTimes(1);
  } finally {
    engine.dispose();
    vi.unstubAllGlobals();
  }
});

it('advances the march clock by actual distance, including while accelerating', async () => {
  const { FOOT_STRIDE_METRES } = await import('@battlelab/simulation-core');
  const s = getDefaultScenario();
  s.formations.forEach((f) => (f.count = 3));
  s.formations[0].stance = 'advance';
  s.formations[0].unitType = 'sword_cohort';
  const sim = new BattleSimulation(s, false);
  let checked = 0;
  for (let i = 0; i < 60; i++) {
    const phase = sim.animLive[1],
      x = sim.kinematicsA[0],
      z = sim.kinematicsA[1];
    sim.step();
    if (![1, 2, 6].includes(sim.animLive[0])) continue;
    const distance = Math.hypot(sim.kinematicsA[0] - x, sim.kinematicsA[1] - z);
    expect(sim.animLive[1] - phase).toBeCloseTo((distance * 2 * Math.PI) / FOOT_STRIDE_METRES, 4);
    checked++;
  }
  expect(checked).toBeGreaterThan(20);
});

it('blends moving poses in the display copy and drops the transition when seeking', () => {
  const scenario = getDefaultScenario();
  scenario.formations.forEach((f) => (f.count = 3));
  const view = new BattleSimulation(scenario, false);
  let current!: Frame;
  const backend = new Playback((frame) => {
    current = frame;
  });
  backend.command({ type: 'init', scenario, generation: 1, budget: 16777216 });
  applyFrame(view, current, true);
  for (let i = 1; i <= 5; i++) {
    backend.command({ type: 'recycle', buffer: current.buffer });
    backend.command({ type: 'step', sequence: i });
    new Float32Array(current.buffer)[4] = i === 5 ? 3 : 1;
    applyFrame(view, current, i === 5);
    expect(view.animLive[2]).toBeCloseTo(Math.max(0, 0.5 - (i - 1) / 6), 5);
  }
  expect(view.animLive[0]).toBe(3);
  backend.dispose();
});
