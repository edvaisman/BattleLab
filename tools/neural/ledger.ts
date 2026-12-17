import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

interface TrainingLedger {
  config: { first: number; batch: number; seed: number };
  games: number;
  decisions: number;
  selected: number;
  selected_games: number;
  selected_decisions: number;
  initial_sha256: string;
  deployed_sha256: string;
  by_map: Record<string, number>;
  by_finish: Record<string, number>;
  updates: { step: number; decisions: number; max_logit_error: number; after: string }[];
}

/** Check the published ledger without Python. training_log.py also validates
 * the raw actors, exact game seeds and chained hashes at export. */
export function readLedger(path: string): TrainingLedger {
  const log: TrainingLedger = JSON.parse(readFileSync(path, 'utf8'));
  const { config, updates, selected } = log;
  assert(Number.isSafeInteger(selected) && selected > 0 && selected <= updates.length);
  assert.equal(log.games, config.batch * updates.length);
  assert.equal(log.selected_games, config.batch * selected);
  assert(config.first > 0 && config.first + log.games <= 10000000);
  assert(!log.by_map.neon_four_bells_mirrored && !log.by_map.neon_long_orchard_wooded);
  for (const counts of [log.by_map, log.by_finish]) {
    const values = Object.values(counts);
    assert(values.every((count) => Number.isSafeInteger(count) && count > 0));
    assert.equal(
      values.reduce((a, b) => a + b, 0),
      log.games,
    );
  }
  let choices = 0;
  for (const [i, update] of updates.entries()) {
    assert.equal(update.step, i + 1);
    assert(Number.isSafeInteger(update.decisions) && update.decisions > 0);
    assert(update.max_logit_error >= 0 && update.max_logit_error <= 2e-5);
    assert.match(update.after, /^[0-9a-f]{64}$/);
    choices += update.decisions;
    if (update.step === selected) assert.equal(choices, log.selected_decisions);
  }
  assert.equal(choices, log.decisions);
  return log;
}
