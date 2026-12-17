/**
 * PR #104 CLI runner for the 4-condition matched opening × follow-up study.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-credit/run.ts [--first-seed 15100000] [--count 12] [--board v3_district] [--skip-controls]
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

assert(firstSeed >= 15000000 && firstSeed + count - 1 <= 15999999, 'Seeds must stay within development split 15000000..15999999');

const weightsSha256 = getCreditWeightsSha256();
const comparisons: SeedSeatComparison[] = [];

for (let i = 0; i < count; i++) {
  const seed = firstSeed + i;
  for (const seat of [0, 1] as const) {
    const cmp = compareSeedSeat(boardId, seed, seat);
    assert.equal(cmp.firstMemoryMatchedAllArms, true, `First recurrent transition diverged on ${seed} seat ${seat}`);
    comparisons.push(cmp);
  }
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
