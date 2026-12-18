/** Swap the two complete army lists. The reading compares each original
 * formation ID rather than an ordinal-dependent serialized world digest. */
import assert from 'node:assert/strict';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import type { GeneralMode } from '@battlelab/scenario-schema';
import { listing } from './listing.js';

function check(id: string, seed: number, modes: [GeneralMode, GeneralMode]) {
  const s = loadGame(id)!;
  s.seed = seed;
  s.mission!.generals = modes;
  const result = listing(s);
  console.log(JSON.stringify(result));
  assert.deepEqual(result.first, {});
  const [a, b] = result.result;
  assert(a.winner >= 0 && b.winner >= 0);
  assert.deepEqual(a.points, b.points);
}
for (const seed of [15500000, 15500001, 15500002]) {
  check('v3_district', seed, ['neural-v2', 'fair']);
  check('v3_district', seed, ['fair', 'neural-v2']);
}
check('v3_contested_ridge', 8952000, ['daring-v1', 'neural-v2']);
check('v3_contested_ridge', 8952000, ['neural-v2', 'balanced-v1']);
