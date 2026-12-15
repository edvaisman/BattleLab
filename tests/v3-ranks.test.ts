import { expect, it } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, unpackLifecycle } from '@battlelab/simulation-core';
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
