/** Does the 2M policy need its memory on different maps?
 * Reuse the registered capacity schedule and full-memory runs.
 * Change one role's prior or both. The current observation still includes
 * every delivered report. Memory is the only variable. */
import assert from 'node:assert/strict';
import { playTrial } from './league.js';
import { loadTrials, scheduleSizes } from './scale.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const [path, offset = '0', stride = '1'] = process.argv.slice(2);
assert(
  Number.isInteger(+stride) && +stride > 0 && Number.isInteger(+offset) && +offset >= 0 && +offset < +stride,
);
const actor = loadTrials(path).clean360_both;
const arms = ['reset-hq', 'reset-field', 'reset-all'] as const;
const jobs = scheduleSizes()
  .filter((j) => j.candidate === 'clean360_both')
  .flatMap((j) => arms.map((candidate) => ({ ...j, candidate })));
for (let i = +offset; i < jobs.length; i += +stride) {
  const job = jobs[i],
    tag = job.candidate;
  const counts = [0, 0],
    changes = [0, 0];
  const policy: Council = {
    fingerprint: actor.fingerprint + '-' + tag,
    pick(...args) {
      const [b, slot, duty, units, plans, prior] = args;
      const role = Number(slot >= 0);
      const drop = tag === 'reset-all' || (tag === 'reset-hq' ? slot < 0 : slot >= 0);
      if (!drop || !prior) return actor.pick(...args);
      counts[role]++;
      const current = actor.pick(b, slot, duty, units, plans, undefined);
      // Check for changed choices on this very trajectory. The comparison
      // remembers just the immediately preceding step when resets recur.
      if (current.index !== actor.pick(...args).index) changes[role]++;
      return current;
    },
  };
  const { p95ms, ...result } = playTrial({ ...job, council: policy });
  console.log(JSON.stringify({ i, ...result, counts, changes }));
}
