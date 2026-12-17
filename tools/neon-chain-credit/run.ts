/** CLI diagnostic for PR #124: verifies temporal credit assignment in
 * `tools/command-chain/rollout.ts` across Salt Plain, Courtyard, North Market
 * 40v40, and Market District (`17100000`–`17100003`, both seats). */
import assert from 'node:assert/strict';
import {
  CREDIT_BOARDS,
  CREDIT_SEEDS,
  reconstructCredit,
  runLiveCreditAudit,
  type CreditTickRecord,
  type LiveCreditAuditResult,
} from './study.js';

function compactRun(r: LiveCreditAuditResult) {
  const t = r.reconstruction.totals;
  return {
    board: r.board,
    seed: r.seed,
    sameOpening: r.sameOpening,
    completed: r.completed,
    ticks: r.reconstruction.totalTicks,
    winner: r.reconstruction.winner,
    offCycleEnd: r.reconstruction.offCycleEnd,
    forcedOpeningPicks: r.reconstruction.forcedOpeningPicks,
    skippedSingleOptionReviews: r.skippedSingleOptionReviews,
    paths: t.pathCount,
    transitions: t.totalTransitions,
    boundaries: r.reconstruction.boundaries,
    nonzeroShifts: t.nonzeroShifts,
    sumSignedShift: t.sumSignedShift,
    sumAbsShift: t.sumAbsShift,
    maxAbsShift: t.maxAbsShift,
    allSumsValid: t.allCurrentSumsValid && t.allClosedSumsValid,
    longGapPaths: t.longGapPaths,
    lateStartPaths: t.lateStartPaths,
    duplicationFactors: [t.duplicationFactorSide0, t.duplicationFactorSide1],
    firstExactDiff: r.reconstruction.firstExactDiff,
  };
}

function main() {
  // 1. Live games across all 4 boards x 4 seeds (scripted opening) + 4 forced-opening (`sameOpening: true`) runs
  const liveRuns: LiveCreditAuditResult[] = [];
  for (const board of CREDIT_BOARDS) {
    for (const seed of CREDIT_SEEDS) {
      const res = runLiveCreditAudit(board, seed, { sameOpening: false });
      assert(res.completed, `Expected completed game for ${board} ${seed}`);
      assert(res.reconstruction.totals.allCurrentSumsValid, 'Current path sums mismatch');
      assert(res.reconstruction.totals.allClosedSumsValid, 'Closed path sums mismatch');
      liveRuns.push(res);
    }
  }
  const forcedOpeningRuns: LiveCreditAuditResult[] = [];
  for (const board of CREDIT_BOARDS) {
    const res = runLiveCreditAudit(board, 17100000, { sameOpening: true });
    assert(res.completed, `Expected completed forced-opening game for ${board}`);
    assert(res.reconstruction.totals.allCurrentSumsValid, 'Forced current sums mismatch');
    assert(res.reconstruction.totals.allClosedSumsValid, 'Forced closed sums mismatch');
    forcedOpeningRuns.push(res);
  }

  // 2. Synthetic positive & negative controls
  const synthPreStepBleed: CreditTickRecord[] = [
    {
      tick: 20,
      prePotential: 0,
      postPotential: 0,
      winner: -1,
      picks: [
        { side: 0, slot: -1, duty: 'deploy', choice: 'deploy', optionsCount: 2 },
        { side: 1, slot: -1, duty: 'deploy', choice: 'deploy', optionsCount: 2 },
      ],
      forcedOpeningPicks: 0,
    },
    { tick: 100, prePotential: 0, postPotential: 0, winner: -1, picks: [], forcedOpeningPicks: 0 },
    // Potential rises to +0.50 BEFORE the tick 120 review!
    {
      tick: 120,
      prePotential: 0.5,
      postPotential: 0.5,
      winner: -1,
      picks: [
        { side: 0, slot: -1, duty: 'press', choice: 'drive', optionsCount: 2 },
        { side: 1, slot: -1, duty: 'protect', choice: 'near', optionsCount: 2 },
      ],
      forcedOpeningPicks: 0,
    },
    // Match ends off-cycle at tick 137 with side 0 winning
    { tick: 137, prePotential: 0.6, postPotential: 0.6, winner: 0, picks: [], forcedOpeningPicks: 0 },
  ];
  const bleedRec = reconstructCredit(synthPreStepBleed);
  assert.equal(bleedRec.offCycleEnd, true);
  assert.equal(bleedRec.totals.nonzeroShifts, 4);

  const synthZeroBleed: CreditTickRecord[] = [
    {
      tick: 20,
      prePotential: 0,
      postPotential: 0.1,
      winner: -1,
      picks: [{ side: 0, slot: -1, duty: 'deploy', choice: 'deploy', optionsCount: 2 }],
      forcedOpeningPicks: 0,
    },
    { tick: 100, prePotential: 0.1, postPotential: 0.1, winner: -1, picks: [], forcedOpeningPicks: 0 },
    // Zero change between 100 and pre-120; change happens only on tick 120 itself
    {
      tick: 120,
      prePotential: 0.1,
      postPotential: 0.25,
      winner: 0,
      picks: [{ side: 0, slot: -1, duty: 'press', choice: 'drive', optionsCount: 2 }],
      forcedOpeningPicks: 0,
    },
  ];
  const zeroBleedRec = reconstructCredit(synthZeroBleed);
  assert.equal(zeroBleedRec.totals.nonzeroShifts, 0);

  // Aggregate by board
  const byBoard = CREDIT_BOARDS.map((board) => {
    const group = liveRuns.filter((r) => r.board === board);
    const sum = (fn: (r: LiveCreditAuditResult) => number) => group.reduce((a, r) => a + fn(r), 0);
    return {
      board,
      games: group.length,
      offCycleEnds: group.filter((r) => r.reconstruction.offCycleEnd).length,
      totalPaths: sum((r) => r.reconstruction.totals.pathCount),
      totalTransitions: sum((r) => r.reconstruction.totals.totalTransitions),
      nonzeroShifts: sum((r) => r.reconstruction.totals.nonzeroShifts),
      sumAbsShift: Number(sum((r) => r.reconstruction.totals.sumAbsShift).toFixed(6)),
      maxAbsShift: Number(Math.max(...group.map((r) => r.reconstruction.totals.maxAbsShift)).toFixed(6)),
      skippedSingleOptionReviews: sum((r) => r.skippedSingleOptionReviews),
      longGapPaths: sum((r) => r.reconstruction.totals.longGapPaths),
      lateStartPaths: sum((r) => r.reconstruction.totals.lateStartPaths),
    };
  });

  console.log(
    JSON.stringify(
      {
        study: 'neon-chain-credit',
        summary: {
          trajectory:
            'Scripted choices on deterministic worlds. Each event represents an eligible decision. No gradients or sampled policies are used.',
          bookkeepingError:
            'The original interval mode assigns the change since the previous 20-tick score to the new action, including up to 19 ticks before the decision.',
          intendedDesignChoice:
            'Each open stream receives the shared team change and any terminal prize. A commander can start later or skip reviews.',
          boundary:
            'Decision mode closes the prior action on the last available score before each choice. Each stream is independently checked at every transition.',
        },
        byBoard,
        syntheticControls: {
          preStepBleedPositive: {
            offCycleEnd: bleedRec.offCycleEnd,
            nonzeroShifts: bleedRec.totals.nonzeroShifts,
            maxAbsShift: bleedRec.totals.maxAbsShift,
            side0Path0FirstDiff: bleedRec.paths[0].firstDiff,
          },
          zeroBleedNegative: {
            nonzeroShifts: zeroBleedRec.totals.nonzeroShifts,
            sumAbsShift: zeroBleedRec.totals.sumAbsShift,
          },
        },
        forcedOpeningRuns: forcedOpeningRuns.map(compactRun),
        liveRuns: liveRuns.map(compactRun),
      },
      null,
      2,
    ),
  );
}

main();
