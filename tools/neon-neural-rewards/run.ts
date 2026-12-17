/**
 * PR #108 CLI runner — Self-play reward timing and terminal credit audit across
 * Salt Plain (point-scoring), Market District (point-scoring), Court (non-point-scoring hold),
 * and Bellstone (non-point-scoring occupation) using development seeds 15400000..15409999.
 */
import assert from 'node:assert/strict';
import {
  getRewardsWeightsSha256,
  invokeRolloutWorker,
  runNegativeRewardControl,
  verifyRolloutAgainstReplay,
} from './audit.js';

const weightsSha256 = getRewardsWeightsSha256();
assert.equal(weightsSha256, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
let wrongSeed;

const CASES = [
  { id: 'neon_salt_plain_standard', seed: 15_400_000, sampleSeed: 15_400_900 },
  { id: 'neon_salt_plain_standard', seed: 15_400_001, sampleSeed: 15_400_901 },
  { id: 'v3_district', seed: 15_400_000, sampleSeed: 15_400_910 },
  { id: 'v3_court', seed: 15_400_000, sampleSeed: 15_400_920 },
  { id: 'v3_court', seed: 15_400_001, sampleSeed: 15_400_921 },
  { id: 'v3_bellstone', seed: 15_400_000, sampleSeed: 15_400_930 },
] as const;

const results = [];
let duplicateMatch = false;
let negativeControlResult: ReturnType<typeof runNegativeRewardControl> | null = null;

for (let i = 0; i < CASES.length; i++) {
  const c = CASES[i];
  const rollout = invokeRolloutWorker(c.id, c.seed, c.sampleSeed);
  const audit = verifyRolloutAgainstReplay(rollout, c.sampleSeed);
  assert.equal(
    audit.exactMatch,
    true,
    `Replay mismatch on ${c.id} seed ${c.seed}: ${JSON.stringify(audit.firstMismatch)}`,
  );
  results.push(audit);

  if (i === 0) {
    const dup = invokeRolloutWorker(c.id, c.seed, c.sampleSeed);
    const dupAudit = verifyRolloutAgainstReplay(dup, c.sampleSeed);
    duplicateMatch = audit.trajectoryDigest === dupAudit.trajectoryDigest && dupAudit.exactMatch;
    assert.equal(duplicateMatch, true, 'Duplicate worker rollout diverged');
    wrongSeed = verifyRolloutAgainstReplay(rollout, c.sampleSeed + 1).firstMismatch;
    assert.equal(wrongSeed?.field, 'sampledAction');
    negativeControlResult = runNegativeRewardControl(rollout, c.sampleSeed);
    assert.equal(negativeControlResult.caughtMutation, true, 'Negative reward swap control was not caught');
  }
}

console.log(
  JSON.stringify(
    {
      weightsSha256,
      duplicateMatch,
      wrongSeed,
      negativeControl: negativeControlResult,
      games: results,
    },
    null,
    2,
  ),
);
