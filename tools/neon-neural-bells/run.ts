/**
 * PR #106 CLI runner — Four Bells missing commands & legal opening alternatives study.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-bells/run.ts [--first-seed 15300000] [--count 12]
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BELLS_LAYOUTS,
  getBellsWeightsSha256,
  runBellsMatch,
  runBellsNegativeControl,
  type BellsLayout,
  type BellsRunResult,
} from './audit.js';

const { values } = parseArgs({
  options: {
    'first-seed': { type: 'string', default: '15300000' },
    count: { type: 'string', default: '12' },
    rows: { type: 'string' },
  },
});
const firstSeed = Number(values['first-seed']);
const count = Number(values.count);
assert(
  Number.isSafeInteger(firstSeed) &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    firstSeed >= 15300000 &&
    firstSeed + count <= 15300012,
  'Use only the assigned development seeds 15300000..15300011',
);

const weightsSha256 = getBellsWeightsSha256();
assert.equal(weightsSha256, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
const optionIndices = [0, 1, 2, 3] as const; // keep, align-near, align-far, concentrate
const optionLabels = ['keep', 'align-near', 'align-far', 'concentrate'] as const;

const negativeControls = BELLS_LAYOUTS.flatMap((layout) =>
  ([0, 1] as const).map((seat) => {
    const result = runBellsNegativeControl(layout, firstSeed, seat);
    assert(
      result.lockedOneNeverAccepted &&
        result.allLockedHadZeroAlternatives &&
        result.allLockedAcceptedZeroOrders,
    );
    return result;
  }),
);

// Keep the complete review schedule. The three alternative actions and keep
// share the opening observation and ordinary memory transition.
const rows: BellsRunResult[] = [];
const parityChecks: {
  layout: BellsLayout;
  seed: number;
  seat: 0 | 1;
  deployedDigest: string;
  duplicateDigest: string;
}[] = [];
const output: string[] = [];
for (const layout of BELLS_LAYOUTS) {
  for (let seed = firstSeed; seed < firstSeed + count; seed++) {
    for (const seat of [0, 1] as const) {
      const deployed = runBellsMatch(layout, seed, seat, null, { useSampler: false });
      const duplicate = runBellsMatch(layout, seed, seat);
      const arms = optionIndices.map((idx) => runBellsMatch(layout, seed, seat, idx));
      const keep = arms[0];
      assert.deepEqual(
        keep.openingOptions.map((o) => o.key),
        optionLabels,
      );
      assert(keep.openingMemory);
      assert.equal(keep.heldBackReservesAtStart, 0);
      for (const [i, row] of arms.entries()) {
        assert.equal(row.forcedOptionKey, optionLabels[i]);
        assert.equal(row.openingMemory, keep.openingMemory);
        assert.deepEqual(row.openingOptions, keep.openingOptions);
        assert.equal(row.choices[0].greedy, 0);
        assert.equal(row.choices[0].selected, i);
        assert(row.choices.slice(1).every((c) => c.greedy === c.selected));
        assert.equal(row.reviews, row.keepSoleOption + row.keepOverAlternatives + row.nonKeepChosen);
        assert.equal(row.choices.length + row.keepSoleOption, row.reviews);
        assert.equal(row.ordersAccepted + row.proposalsDeclined, row.openingOptions[i].assignments.length);
        assert(row.openingOptions[i].assignments.every((a) => !a.locked));
        rows.push(row);
      }
      // Only the offline marker can differ between deployed play and sampled keep.
      assert.equal(keep.digest, duplicate.digest);
      assert.equal(keep.reviewDigest, duplicate.reviewDigest);
      assert.equal(keep.comparisonDigest, deployed.comparisonDigest);
      assert.equal(keep.reviewDigest, deployed.reviewDigest);
      const proof = {
        layout,
        seed,
        seat,
        deployedDigest: deployed.digest,
        duplicateDigest: duplicate.digest,
      };
      parityChecks.push(proof);
      output.push(
        JSON.stringify({
          ...proof,
          openingOptions: keep.openingOptions,
          arms: arms.map(({ openingOptions, layout, seed, seat, ...row }) => row),
        }),
      );
    }
  }
}
if (values.rows) writeFileSync(values.rows, output.join('\n') + '\n');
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

  // Include all recorded changes in outcome, including draws in either direction.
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
        if (keepRow.winner !== altRow.winner) {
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
