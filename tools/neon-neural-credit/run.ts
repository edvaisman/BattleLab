/**
 * PR #104 CLI runner for the 4-condition matched opening × follow-up study.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-credit/run.ts [--first-seed 15100000] [--count 12] [--board v3_district] [--skip-controls] [--jsonl]
 */
import assert from 'node:assert/strict';
import {
  compareSeedSeat,
  getCreditWeightsSha256,
  runLockRegression,
  runNullInterventionControl,
  summarizeComparisons,
  type SeedSeatComparison,
} from './study.js';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const boardId = arg('--board', 'v3_district');
const firstSeed = Number(arg('--first-seed', '15100000'));
const count = Number(arg('--count', '12'));
const skipControls = process.argv.includes('--skip-controls');

assert(
  Number.isSafeInteger(firstSeed) &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    firstSeed >= 15000000 &&
    firstSeed + Math.max(skipControls ? 0 : 1, count - 1) <= 15999999,
  'Seeds must stay within development split 15000000..15999999',
);

const weightsSha256 = getCreditWeightsSha256();
const comparisons: SeedSeatComparison[] = [];

for (let i = 0; i < count; i++) {
  const seed = firstSeed + i;
  for (const seat of [0, 1] as const) {
    const cmp = compareSeedSeat(boardId, seed, seat);
    assert.equal(
      cmp.firstMemoryMatchedAllArms,
      true,
      `First recurrent transition diverged on ${seed} seat ${seat}`,
    );
    if (boardId === 'v3_district') {
      assert(cmp.openingReleaseAvailable);
      assert(cmp.naturalTwin && cmp.naturalDigest);
    }
    comparisons.push(cmp);
  }
  console.error(i + 1 + '/' + count + ' seed pairs');
}

const summary = summarizeComparisons(comparisons);
const nullControl = skipControls ? [] : runNullInterventionControl([firstSeed, firstSeed + 1]);
const lockRegression = skipControls ? [] : runLockRegression(boardId, firstSeed);

for (const nc of nullControl) {
  assert.equal(nc.openingReleaseAvailable, false, `Expected unavailable opening release on ${nc.boardId}`);
  assert.equal(nc.firstMemoryMatchedAllArms, true);
  assert.equal(nc.keepArmsBitwiseIdentical, true);
  assert.equal(nc.policyArmsBitwiseIdentical, true);
}
for (const lr of lockRegression) {
  assert.equal(lr.lockedGroupNeverAccepted, true, `Locked reserve accepted on seat ${lr.seat} arm ${lr.arm}`);
  assert.equal(lr.lockRemainedIntact, true, `Lock cleared on seat ${lr.seat} arm ${lr.arm}`);
}

// Strip full acceptedOrders lists from stdout JSON to keep output compact while keeping first-diff and counts.
const compactPairs = comparisons.map((c) => ({
  boardId: c.boardId,
  seed: c.seed,
  seat: c.seat,
  openingReleaseAvailable: c.openingReleaseAvailable,
  firstMemoryMatchedAllArms: c.firstMemoryMatchedAllArms,
  naturalTwin: c.naturalTwin,
  naturalDigest: c.naturalDigest,
  firstDiffReleasePolicyVsReleaseKeep: c.firstDiffReleasePolicyVsReleaseKeep,
  firstDiffKeepPolicyVsKeepKeep: c.firstDiffKeepPolicyVsKeepKeep,
  winnerChangedReleasePolicyVsReleaseKeep: c.winnerChangedReleasePolicyVsReleaseKeep,
  winnerChangedKeepPolicyVsKeepKeep: c.winnerChangedKeepPolicyVsKeepKeep,
  winnerChangedReleaseKeepVsKeepKeep: c.winnerChangedReleaseKeepVsKeepKeep,
  followUpMarginDeltaAfterRelease: c.followUpMarginDeltaAfterRelease,
  followUpMarginDeltaAfterKeep: c.followUpMarginDeltaAfterKeep,
  interactionMargin: c.interactionMargin,
  arms: Object.fromEntries(
    Object.entries(c.arms).map(([k, v]) => [
      k,
      {
        winner: v.winner,
        outcome: v.outcome,
        points: v.points,
        margin: v.margin,
        endTick: v.endTick,
        reason: v.reason,
        digest: v.digest,
        firstMemoryDigest: v.firstMemoryDigest,
        reviews: v.reviews,
        policyChoices: v.policyChoices,
        openingPlan: v.openingPlan,
        policyPreferredOpening: v.policyPreferredOpening,
        accepted: v.accepted,
        newOrders: v.newOrders,
        arrived: v.arrived,
        scoring: v.scoring,
      },
    ]),
  ),
}));

if (process.argv.includes('--jsonl')) {
  for (const row of compactPairs) console.log(JSON.stringify(row));
} else {
  console.log(
    JSON.stringify(
      {
        weightsSha256,
        boardId,
        firstSeed,
        count,
        summary,
        nullControl,
        lockRegression,
        pairs: compactPairs,
      },
      null,
      2,
    ),
  );
}
