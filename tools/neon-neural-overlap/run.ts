/** Reproduce the first positional discrepancy in #110 without patching the game. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

function inspect(reversed: boolean) {
  const setup = loadGame('v3_district')!;
  setup.seed = 15_500_001;
  setup.mission!.generals = ['fair', 'neural-v1'];
  if (reversed) setup.formations.sort((a, b) => b.armyId - a.armyId);
  const w = new BattleSimulation(setup, false);
  const f = w.formations.find((g) => g.id === 'side0_2')!;
  const i = f.startAgentIdx + 3;
  const j = f.startAgentIdx + 6;
  const pose = (m: number) => [...w.kinematicsA.slice(m * 4, m * 4 + 4)];
  while (w.tick < 672) w.step();
  const start = pose(i);
  const other = pose(j);
  const distance = Math.hypot(start[0] - other[0], start[1] - other[1]);
  assert(distance <= 1e-4);
  w.step();
  assert.equal(w.tick, 673);
  return { i, j, start, other, distance, degrees: ((i * 2654435761) >>> 0) % 360, end: pose(i) };
}
const normal = inspect(false),
  reversed = inspect(true);
assert.deepEqual(normal.start, reversed.start);
assert.deepEqual(normal.other, reversed.other);
assert.notEqual(normal.i, reversed.i);
assert.notDeepEqual(normal.end, reversed.end);
for (const [axis, trig] of [Math.cos, Math.sin].entries()) {
  const delta =
    0.15 * 0.25 * (trig((normal.degrees * Math.PI) / 180) - trig((reversed.degrees * Math.PI) / 180));
  assert(Math.abs(normal.end[axis] - reversed.end[axis] - delta) < 8e-6);
}
console.log({ normal, reversed });
