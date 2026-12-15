import { expect, it } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, unpackLifecycle } from '@battlelab/simulation-core';
import { applyFrame, Playback, type Frame } from '../apps/web/src/playback.js';
import { Audit } from '../tools/v3-lab/audit.js';

function lineup() {
  const s = createMission('crossroads'),
    g = s.formations[0],
    o = s.formations.at(-1)!;
  Object.assign(g, {
    x: 0,
    z: 10,
    unitType: 'sword_cohort',
    count: 91,
    facing: Math.PI,
    shape: 'column',
    duty: 'line',
    drill: 'bold',
  });
  Object.assign(o, {
    x: 0,
    z: -10,
    unitType: 'archers',
    count: 64,
    facing: 0,
    shape: 'line',
    duty: 'line',
    drill: 'bold',
  });
  s.formations = [g, o];
  s.mission!.orders = [
    { tick: 1, group: g.id, order: 'hold' },
    { tick: 1, group: o.id, order: 'hold' },
  ];
  expect(validateScenario(s).errors).toEqual([]);
  return new BattleSimulation(s);
}
it('closes real vacancies one rank per second within the same file and never duplicates a slot', () => {
  const w = lineup(),
    f = w.formations[0],
    cols = f.cols,
    n = f.initialCount;
  expect(n % cols).toBe(0);
  const owners = w.slotIndex.slice(0, n),
    set = Array.from({ length: n }, (_, i) => i);
  let fills = 0;
  for (let tick = 1; tick <= 320; tick++) {
    w.step();
    if (tick % 20) {
      if (!owners.every((id, i) => id === w.slotIndex[i]))
        throw Error('Unexpected slot change at tick ' + tick);
      continue;
    }
    expect([...w.slotIndex.slice(0, n)].sort((a, b) => a - b)).toEqual(set);
    for (let i = 0; i < n; i++)
      if (w.slotIndex[i] !== owners[i]) {
        if (!unpackLifecycle(w.identityPacked[i])) {
          expect(owners[i] - w.slotIndex[i]).toBe(cols);
          fills++;
        }
        owners[i] = w.slotIndex[i];
      }
  }
  expect(f.deaths).toBeGreaterThan(5);
  expect(f.aliveCount).toBeGreaterThan(5);
  expect(fills).toBeGreaterThan(10);
  expect(f.deaths + f.aliveCount).toBe(n);
  const digest = w.getStateDigest();
  w.seek(97);
  w.seek(320);
  expect(w.getStateDigest()).toBe(digest);
  expect(w.slotIndex.slice(0, n)).toEqual(owners);
});

it('reports duplicate slot ownership even when every person and both totals are intact', () => {
  const w = lineup(),
    audit = new Audit(w);
  w.step();
  w.slotIndex[1] = w.slotIndex[0];
  audit.step();
  const r = audit.finish();
  expect(r.failures['slot owner']).toBeDefined();
  expect(r.failures['slot timing']).toBeDefined();
  expect(r.failures['identity/lifecycle']).toBeUndefined();
});

it('keeps inspected ownership and clip identity across Worker frames, actual rank changes and seeking', () => {
  const reference = lineup(),
    scenario = structuredClone(reference.scenario);
  const display = new BattleSimulation(scenario, false);
  const first = reference.slotIndex.slice();
  let frame!: Frame;
  const service = new Playback((message) => {
    frame = structuredClone(message, { transfer: [message.buffer] });
    applyFrame(display, frame, true);
  });
  service.command({ type: 'init', scenario, generation: 1, budget: 16 << 20 });
  const check = () => {
    const hash = display.getStateDigest();
    expect(display.tick).toBe(reference.tick);
    expect(display.slotIndex).toEqual(reference.slotIndex);
    const seats = display.inspectSlots(0);
    expect(seats).toEqual(reference.inspectSlots(0));
    expect(new Set(seats.map((p) => p.slot)).size).toBe(display.formations[0].aliveCount);
    for (let i = 0; i < display.agentCount; i++)
      expect(display.animLive[i * 4]).toBe(reference.animLive[i * 4]);
    expect(display.getStateDigest()).toBe(hash);
  };
  check();
  for (let i = 1; i <= 320; i++) {
    reference.step();
    service.command({ type: 'recycle', buffer: frame.buffer });
    service.command({ type: 'step', sequence: i });
  }
  expect(reference.slotIndex).not.toEqual(first);
  check();
  for (const tick of [97, 320]) {
    service.command({ type: 'recycle', buffer: frame.buffer });
    service.command({ type: 'seek', tick, sequence: tick === 97 ? 321 : 322 });
    reference.seek(tick);
    check();
  }
  service.dispose();
});
