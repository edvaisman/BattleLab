/** CLI diagnostic for PR #122: single-review `spread` vs `combine` matched pairs
 * across full completed games on District, Salt Plain, and Long Orchard clearing. */
import assert from 'node:assert/strict';
import {
  SPACING_BOARDS,
  SPACING_SEEDS,
  SPACING_SIDES,
  runSpacingPair,
  summarizeByBoard,
  summarizeByRole,
  type SpacingPairResult,
} from './study.js';

function compactRow(r: SpacingPairResult) {
  return {
    board: r.board,
    seed: r.seed,
    side: r.side,
    eligible: r.eligible,
    ineligibleReason: r.ineligibleReason,
    completed: r.completed,
    tick: r.interventionTick,
    slot: r.slot,
    duty: r.duty,
    naturalPick: r.naturalPick,
    invarianceOk: r.invariance ? Object.values(r.invariance).every(Boolean) : undefined,
    changedDims: r.frontage?.changedDimensions,
    spanX: r.frontage ? [r.frontage.spreadSpanX, r.frontage.combineSpanX] : undefined,
    spanZ: r.frontage ? [r.frontage.spreadSpanZ, r.frontage.combineSpanZ] : undefined,
    earliest: r.earliestDivergence
      ? {
          tick: r.earliestDivergence.tick,
          unit: r.earliestDivergence.unit,
          category: r.earliestDivergence.category,
        }
      : null,
    firstEvents: r.events
      ? {
          leg: r.events.leg?.tick ?? null,
          motion: r.events.motion?.tick ?? null,
          ammo: r.events.ammo?.tick ?? null,
          bracePair: r.events.bracePair?.tick ?? null,
          arrival: r.events.arrival?.tick ?? null,
          casualties: r.events.casualties?.tick ?? null,
        }
      : undefined,
    outcome: [r.spread, r.combine].map(({ winner, tick, reason, digest }) => ({
      winner,
      tick,
      reason,
      digest,
    })),
    preDigest: r.preDigest,
    spreadWin: r.spread.won,
    combineWin: r.combine.won,
    spreadPts: [r.spread.ownPoints, r.spread.enemyPoints],
    combinePts: [r.combine.ownPoints, r.combine.enemyPoints],
    deltas: r.deltas,
  };
}

function main() {
  const rows: SpacingPairResult[] = [];
  for (const board of SPACING_BOARDS) {
    for (const seed of SPACING_SEEDS) {
      for (const side of SPACING_SIDES) {
        const res = runSpacingPair(board, seed, side, { mode: 'matched' });
        if (res.eligible) {
          assert(res.completed, `Expected full completed game for ${board} ${seed} side ${side}`);
          assert(
            res.invariance && Object.values(res.invariance).every(Boolean),
            `Invariance failed for ${board} ${seed} side ${side}`,
          );
        }
        rows.push(res);
      }
    }
  }

  // Duplicate determinism check on v3_district seed 16800000 side 0
  const dupBase = rows[0];
  const dupRepeat = runSpacingPair('v3_district', 16800000, 0, { mode: 'matched' });
  const duplicateCheck = {
    board: 'v3_district',
    seed: 16800000,
    side: 0,
    interventionTickIdentical: dupBase.interventionTick === dupRepeat.interventionTick,
    spreadDigestIdentical: dupBase.spread.digest === dupRepeat.spread.digest,
    combineDigestIdentical: dupBase.combine.digest === dupRepeat.combine.digest,
    earliestIdentical:
      JSON.stringify(dupBase.earliestDivergence) === JSON.stringify(dupRepeat.earliestDivergence),
  };
  assert(
    Object.values(duplicateCheck)
      .filter((v) => typeof v === 'boolean')
      .every(Boolean),
    'Duplicate determinism check failed',
  );

  // Null controls (same choice on both arms -> 0 diff)
  const nullSpread = runSpacingPair('v3_district', 16800000, 0, { mode: 'null-spread' });
  const nullCombine = runSpacingPair('neon_salt_plain_standard', 16800000, 0, {
    mode: 'null-combine',
  });
  const nullControls = [nullSpread, nullCombine].map((n) => {
    assert.equal(n.deltas?.digestsIdentical, true, `Null control diverged for ${n.board}`);
    assert.equal(n.earliestDivergence, null, `Null control had divergence for ${n.board}`);
    assert.equal(n.frontage?.changedDimensions.length, 0, `Null control had order diffs for ${n.board}`);
    return {
      board: n.board,
      seed: n.seed,
      side: n.side,
      mode: n.mode,
      interventionTick: n.interventionTick,
      digestsIdentical: n.deltas?.digestsIdentical,
      orderDiffCount: n.frontage?.changedDimensions.length,
      earliestDivergence: n.earliestDivergence,
    };
  });

  // Natural-pick sensitivity check (also surfaces full-game ineligible cases where command-rules never naturally picks spread/combine)
  const naturalChecks: SpacingPairResult[] = [];
  for (const board of SPACING_BOARDS) {
    for (const seed of [16800000, 16800001]) {
      naturalChecks.push(runSpacingPair(board, seed, 0, { mode: 'natural-flip' }));
    }
  }

  const eligibleRows = rows.filter((r) => r.eligible);
  const byBoard = summarizeByBoard(rows);
  const byRole = summarizeByRole(rows);

  const spreadWinFlips = eligibleRows.filter((r) => r.deltas!.winDelta === 1);
  const combineWinFlips = eligibleRows.filter((r) => r.deltas!.winDelta === -1);
  const noWinnerFlip = eligibleRows.filter((r) => r.spread.winner === r.combine.winner);
  const smallestScoreEffect = [...noWinnerFlip].sort(
    (a, b) =>
      Math.abs(a.deltas!.pointMarginDelta) +
      Math.abs(a.deltas!.ownControlTicksDelta) / 1000 -
      (Math.abs(b.deltas!.pointMarginDelta) + Math.abs(b.deltas!.ownControlTicksDelta) / 1000),
  )[0];

  const output = {
    study: 'neon-chain-spacing',
    policy: 'command-rules vs fair (both seats)',
    note: 'A single tactic choice changes multiple order dimensions simultaneously (frontage width, echelon depth, task, method, and on 5-unit District slots partner assignment).',
    totals: {
      pairs: rows.length,
      eligible: eligibleRows.length,
      ineligible: rows.length - eligibleRows.length,
      invariancePassed: eligibleRows.filter((r) => r.invariance && Object.values(r.invariance).every(Boolean))
        .length,
      spreadWins: eligibleRows.filter((r) => r.spread.won).length,
      combineWins: eligibleRows.filter((r) => r.combine.won).length,
      spreadOnlyWins: spreadWinFlips.length,
      combineOnlyWins: combineWinFlips.length,
      sameWinner: noWinnerFlip.length,
    },
    duplicateCheck,
    nullControls,
    byBoard,
    byRole,
    highlights: {
      earliestExample: eligibleRows[0]
        ? {
            board: eligibleRows[0].board,
            seed: eligibleRows[0].seed,
            side: eligibleRows[0].side,
            interventionTick: eligibleRows[0].interventionTick,
            frontage: eligibleRows[0].frontage,
            orders: eligibleRows[0].orderDiffs,
            earliestDivergence: eligibleRows[0].earliestDivergence,
            events: eligibleRows[0].events,
          }
        : null,
      spreadWinFlips: spreadWinFlips.slice(0, 3).map(compactRow),
      combineWinFlips: combineWinFlips.slice(0, 3).map(compactRow),
      smallestScoreEffect: smallestScoreEffect ? compactRow(smallestScoreEffect) : null,
      naturalFlipCheck: naturalChecks.map(compactRow),
    },
    rows: rows.map(compactRow),
  };

  console.log(JSON.stringify(output, null, 2));
}

main();
