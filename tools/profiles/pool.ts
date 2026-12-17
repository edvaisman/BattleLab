/** Read the same immutable field, proposal mode and opponent list for
 * every CPU learner process. The learner never sees its opponent's ID. */
import assert from 'node:assert/strict';
import { PROFILE_MODES, PROFILE_RULES, RULES_REVISION, generalPreferences } from '@battlelab/scenario-schema';
import { rulesKey } from './league.js';

export function fieldManifest() {
  assert.deepEqual(Object.keys(generalPreferences).sort(), [...PROFILE_MODES].sort());
  return { field: PROFILE_RULES, rules: RULES_REVISION, sha256: rulesKey(), profiles: PROFILE_MODES };
}
if (process.argv[1]?.endsWith('/profiles/pool.ts')) console.log(JSON.stringify(fieldManifest()));
