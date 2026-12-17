/** Reuse the #116 capability and #119 one-placement interventions. */
import assert from 'node:assert/strict';
import { profileGame } from '@battlelab/scenario-schema';
import { comparePlacement } from '../command-chain/variations.js';
const seed = 18100000,
  limit = 1800;
const board = profileGame('v3_contested_ridge', seed)!;
for (const side of [0, 1] as const) {
  if (process.argv[2] !== undefined && Number(process.argv[2]) !== side) continue;
  const j = board.formations.findIndex(
    (u) => u.armyId === side && u.unitType === 'spear_phalanx' && u.x === 0 && u.duty !== 'reserve',
  );
  assert(j >= 0);
  for (const variant of ['label', 'protection', 'drill'] as const) {
    const result = comparePlacement(board, j, variant, limit);
    const [a, b] = result.changes;
    assert.equal(a.type, b.type);
    assert.equal(a.role, b.role);
    if (variant === 'protection') {
      assert.equal(a.drill, b.drill);
      assert(b.gear.armor > a.gear.armor && b.gear.pace < a.gear.pace);
    }
    if (variant === 'drill') {
      assert.notEqual(a.drill, b.drill);
      assert.deepEqual(a.gear, b.gear);
    }
    console.log(JSON.stringify(result));
  }
}
