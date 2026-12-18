/** Bounded reruns of the original failed holds. All strength tables remain frozen. */
import assert from 'node:assert/strict';
import { compareRoles, ListingFailure, transferCases, type Configuration } from './field-roles.js';
import { PROFILE_RULES, RALLY_FIELD } from '@battlelab/scenario-schema';
const args = process.argv.slice(2);
const field = args.includes('--rally') ? RALLY_FIELD : PROFILE_RULES;
const [board, actor, lo = '0', hi] = args.filter((x) => x !== '--rally');
const n = board === 'mixed' ? 16 : 40,
  begin = Number(lo),
  end = hi ? Number(hi) : n;
assert(['mixed', 'challenge', 'peer', 'shift'].includes(board));
assert(['pair', 'rules', 'general', 'commanders'].includes(actor));
assert(Number.isInteger(begin) && Number.isInteger(end) && begin >= 0 && end <= n && end > begin);
function observe<T>(run: () => T) {
  try {
    return run();
  } catch (err) {
    // Collect only explicit old physical failures. The opt-in repair is strict.
    if (field !== PROFILE_RULES || !(err instanceof ListingFailure)) throw err;
    return err.evidence;
  }
}

for (let i = begin; i < end; i++)
  for (const seat of [0, 1] as const) {
    if (board === 'shift') {
      assert(actor === 'pair' || actor === 'rules');
      const seed = 32000000 + i;
      const sample = observe(() => transferCases(seed, seat, actor, field));
      // If a single arm diverges still save both listings of all three.
      if ('failed' in sample) {
        const variants = ['normal', 'first', 'all'] as const;
        console.log(
          JSON.stringify(
            Object.fromEntries(
              variants.map((c) => [c, observe(() => compareRoles('peer', seed, seat, actor, c, field))]),
            ),
          ),
        );
      } else console.log(JSON.stringify(sample));
    } else
      console.log(
        JSON.stringify(
          observe(
            () => compareRoles(board, 31000000 + i, seat, actor as Configuration, undefined, field).base,
          ),
        ),
      );
  }
