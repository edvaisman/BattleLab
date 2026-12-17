/**
 * PR #106 CLI runner — Four Bells missing commands & legal opening alternatives study.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-bells/run.ts [--first-seed 15300000] [--count 12]
 */
import assert from 'node:assert/strict';
import {
  BELLS_LAYOUTS,
  getBellsWeightsSha256,
  runBellsMatch,
  runBellsNegativeControl,
  type BellsLayout,
  type BellsRunResult,
} from './audit.js';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const firstSeed = Number(arg('--first-seed', '15300000'));
const count = Number(arg('--count', '12'));
assert(firstSeed >= 15000000 && firstSeed + count - 1 <= 15999999, 'Seeds must stay in development split 15000000..15999999');

const weightsSha256 = getBellsWeightsSha256();
const optionIndices = [0, 1, 2, 3] as const; // keep, align-near, align-far, concentrate
const optionLabels = ['keep', 'align-near', 'align-far', 'concentrate'] as const;

// Verify unmodified deployed greedy play & exact duplicate on seed 15300000 (both layouts, seat 0).
const parityChecks = BELLS_LAYOUTS.map((layout) => {
  const deployed = runBellsMatch(layout, firstSeed, 0, null, { useSampler: false });
  const sampled = runBellsMatch(layout, firstSeed, 0, null, { useSampler: true });
  const duplicate = runBellsMatch(layout, firstSeed, 0, null, { useSampler: true });
  assert.equal(deployed.winner, sampled.winner);
  assert.deepEqual(deployed.points, sampled.points);
  assert.equal(deployed.endTick, sampled.endTick);
  assert.equal(deployed.acceptedOrdersDigest, sampled.acceptedOrdersDigest);
  assert.equal(sampled.acceptedOrdersDigest, duplicate.acceptedOrdersDigest);
  assert.equal(sampled.endTick, duplicate.endTick);
  return {
    layout,
    seed: firstSeed,
    deployedMatchesSampled: true,
    duplicateMatchesSampled: true,
    openingOptions: sampled.openingOptions,
  };
});

// Negative control (locked single formation & all-locked unavailable options).
const negativeControls = BELLS_LAYOUTS.map((layout) => {
  const nc = runBellsNegativeControl(layout, firstSeed, 0);
  assert.equal(nc.lockedOneNeverAccepted, true);
  assert.equal(nc.allLockedHadZeroAlternatives, true);
  assert.equal(nc.allLockedAcceptedZeroOrders, true);
  return nc;
});

// Full 12-seed study: 2 layouts × 2 seats × 12 seeds × 4 forced options.
const rows: BellsRunResult[] = [];
for (const layout of BELLS_LAYOUTS) {
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const seat of [0, 1] as const) {
      for (const optIdx of optionIndices) {
        rows.push(runBellsMatch(layout, seed, seat, optIdx));
      }
    }
  }
}

// Aggregate per layout × option × seat.
const summary: Record<string, unknown> = {};
const counterexamples: Array<{
  layout: BellsLayout;
  seed: number;
  seat: 0 | 1;
  option: string;
  keepOutcome: string;
  keepMargin: number;
  forcedOutcome: string;
  forcedMargin: number;
  marginDelta: number;
  firstSustainedPresenceTick: number | null;
}> = [];

for (const layout of BELLS_LAYOUTS) {
  const layoutSummary: Record<string, unknown> = {};
  for (let oi = 0; oi < optionIndices.length; oi++) {
    const key = optionLabels[oi];
    const sub = rows.filter((r) => r.layout === layout && r.forcedOptionIndex === oi);
    const agg = (list: BellsRunResult[]) => {
      const n = Math.max(1, list.length);
      const sustainedTicks = list
        .map((r) => r.firstSustainedPresenceTick)
        .filter((t): t is number => t !== null);
      return {
        n: list.length,
        wins: list.filter((r) => r.outcome === 'win').length,
        draws: list.filter((r) => r.outcome === 'draw').length,
        losses: list.filter((r) => r.outcome === 'loss').length,
        meanMargin: Number((list.reduce((s, r) => s + r.margin, 0) / n).toFixed(2)),
        meanReviews: Number((list.reduce((s, r) => s + r.reviews, 0) / n).toFixed(2)),
        meanKeepSoleOption: Number((list.reduce((s, r) => s + r.keepSoleOption, 0) / n).toFixed(2)),
        meanKeepOverAlt: Number((list.reduce((s, r) => s + r.keepOverAlternatives, 0) / n).toFixed(2)),
        meanProposalsDeclined: Number((list.reduce((s, r) => s + r.proposalsDeclined, 0) / n).toFixed(2)),
        meanOrdersAccepted: Number((list.reduce((s, r) => s + r.ordersAccepted, 0) / n).toFixed(2)),
        meanArrived: Number((list.reduce((s, r) => s + r.arrived, 0) / n).toFixed(2)),
        meanScoring: Number((list.reduce((s, r) => s + r.scoring, 0) / n).toFixed(2)),
        sustainedCount: sustainedTicks.length,
        meanFirstSustainedTick: sustainedTicks.length
          ? Number((sustainedTicks.reduce((s, t) => s + t, 0) / sustainedTicks.length).toFixed(1))
          : null,
      };
    };
    layoutSummary[key] = {
      all: agg(sub),
      seat0: agg(sub.filter((r) => r.seat === 0)),
      seat1: agg(sub.filter((r) => r.seat === 1)),
    };
  }
  summary[layout] = layoutSummary;

  // Find replayable counterexamples where forcing an alternative beats keep on winner or strongly on margin.
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const seat of [0, 1] as const) {
      const keepRow = rows.find(
        (r) => r.layout === layout && r.seed === seed && r.seat === seat && r.forcedOptionIndex === 0,
      )!;
      for (const oi of [1, 2, 3] as const) {
        const altRow = rows.find(
          (r) => r.layout === layout && r.seed === seed && r.seat === seat && r.forcedOptionIndex === oi,
        )!;
        if (
          (keepRow.outcome !== 'win' && altRow.outcome === 'win') ||
          (keepRow.outcome === 'win' && altRow.outcome !== 'win')
        ) {
          counterexamples.push({
            layout,
            seed,
            seat,
            option: optionLabels[oi],
            keepOutcome: keepRow.outcome,
            keepMargin: keepRow.margin,
            forcedOutcome: altRow.outcome,
            forcedMargin: altRow.margin,
            marginDelta: altRow.margin - keepRow.margin,
            firstSustainedPresenceTick: altRow.firstSustainedPresenceTick,
          });
        }
      }
    }
  }
}

console.log(
  JSON.stringify(
    {
      weightsSha256,
      firstSeed,
      count,
      parityChecks,
      negativeControls,
      summary,
      winnerFlipCounterexamples: counterexamples,
    },
    null,
    2,
  ),
);
