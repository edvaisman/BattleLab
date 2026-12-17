/** CLI diagnostic for PR #126: measures what one actual already-deployed unit
 * transfer between two existing commands buys the receiving command across
 * North Market 40v40, Salt Plain, Four Bells standard, and Market District. */
import assert from 'node:assert/strict';
import {
  TRANSFER_BOARDS,
  TRANSFER_SEEDS,
  TRANSFER_SIDES,
  runTransferPair,
  type TransferPairResult,
} from './study.js';

function compactRow(r: TransferPairResult) {
  return {
    board: r.board,
    seed: r.seed,
    side: r.side,
    eligible: r.eligible,
    ineligibleReason: r.ineligibleReason,
    completed: r.completed,
    tick: r.interventionTick,
    naturalPickId: r.naturalPickId,
    transferPlanId: r.transferPlanId,
    moved: r.transfers?.map((t) => `${t.unitId}(${t.unitType}):${t.from}->${t.to}`),
    commonPrefixOk: r.commonPrefixIdentical,
    coupled: r.coupledChanges
      ? {
          dirChanged: r.coupledChanges.directiveChanged,
          focusChanged: r.coupledChanges.focusChanged,
          tacticSlots: r.coupledChanges.changedTacticSlots,
          acceptedCount: r.coupledChanges.changedAcceptedUnits.length,
          pureSingleUnit: r.coupledChanges.isPureSingleUnitEffect,
        }
      : undefined,
    firstMotion: r.firstMotionDivergence,
    tracking: r.movedUnitTracking,
    objectives: r.objectiveEffects,
    transferWin: r.transferArm.won,
    continueWin: r.continueArm.won,
    deltas: r.deltas,
  };
}

function main() {
  const rows: TransferPairResult[] = [];
  for (const board of TRANSFER_BOARDS) {
    for (const seed of TRANSFER_SEEDS) {
      for (const side of TRANSFER_SIDES) {
        const res = runTransferPair(board, seed, side, { mode: 'matched' });
        assert(res.commonPrefixIdentical, `Common prefix failed for ${board} ${seed} side ${side}`);
        assert(res.completed, 'Both games must finish');
        rows.push(res);
      }
    }
  }

  const eligible = rows.filter((r) => r.eligible);

  // Unchanged-choice duplicate + null-continue control on first eligible world (if any)
  let duplicateCheck: Record<string, unknown> | null = null;
  let nullControl: Record<string, unknown> | null = null;
  if (eligible.length > 0) {
    const first = eligible[0];
    const dup = runTransferPair(first.board, first.seed, first.side, { mode: 'matched' });
    assert.deepEqual(dup, first);
    duplicateCheck = {
      board: first.board,
      seed: first.seed,
      side: first.side,
      interventionTickIdentical: first.interventionTick === dup.interventionTick,
      transferDigestIdentical: first.transferArm.digest === dup.transferArm.digest,
      continueDigestIdentical: first.continueArm.digest === dup.continueArm.digest,
    };
    assert(
      duplicateCheck.interventionTickIdentical &&
        duplicateCheck.transferDigestIdentical &&
        duplicateCheck.continueDigestIdentical,
      'Duplicate check failed',
    );

    const nul = runTransferPair(first.board, first.seed, first.side, { mode: 'null-continue' });
    nullControl = {
      board: nul.board,
      seed: nul.seed,
      side: nul.side,
      digestsIdentical: nul.deltas?.digestsIdentical,
      firstMotionDivergence: nul.firstMotionDivergence,
    };
    assert.equal(nul.deltas?.digestsIdentical, true, 'Null continue control diverged');
    assert.equal(nul.firstMotionDivergence, null, 'Null continue control had motion diff');
  }

  const byBoard = TRANSFER_BOARDS.map((board) => {
    const group = rows.filter((r) => r.board === board);
    const el = group.filter((r) => r.eligible);
    const n = el.length;
    const avg = (fn: (r: TransferPairResult) => number) =>
      n ? Number((el.reduce((s, r) => s + fn(r), 0) / n).toFixed(2)) : 0;
    return {
      board,
      worlds: group.length,
      eligible: n,
      ineligible: group.length - n,
      transferWins: el.filter((r) => r.transferArm.won).length,
      continueWins: el.filter((r) => r.continueArm.won).length,
      transferOnlyWins: el.filter((r) => r.deltas!.winDelta === 1).length,
      continueOnlyWins: el.filter((r) => r.deltas!.winDelta === -1).length,
      sameWinner: el.filter((r) => r.transferArm.winner === r.continueArm.winner).length,
      sameZone: el.filter((r) => r.movedUnitTracking!.samePhysicalZone).length,
      alreadyInside: el.filter((r) => r.movedUnitTracking!.insideAtIssue > 0).length,
      sustainedFromOutside: el.filter(
        (r) => !r.movedUnitTracking!.insideAtIssue && r.movedUnitTracking!.sustainedAt !== null,
      ).length,
      meanPointMarginDelta: avg((r) => r.deltas!.pointMarginDelta),
      meanPersistenceTicks: avg((r) => r.movedUnitTracking!.persistenceTicks),
      reachedRecipientCount: el.filter((r) => r.movedUnitTracking!.reachedRecipientZone).length,
      meanRecipientHeldDelta: avg((r) => r.objectiveEffects!.recipientHeldTicksDelta),
      meanDonorHeldDelta: avg((r) => r.objectiveEffects!.donorHeldTicksDelta),
      pureSingleUnitCount: el.filter((r) => r.coupledChanges!.isPureSingleUnitEffect).length,
    };
  });

  const usefulMove =
    [...eligible].sort(
      (a, b) =>
        b.deltas!.winDelta - a.deltas!.winDelta || b.deltas!.pointMarginDelta - a.deltas!.pointMarginDelta,
    )[0] ?? null;

  const wastefulMove =
    [...eligible].sort(
      (a, b) =>
        a.deltas!.winDelta - b.deltas!.winDelta || a.deltas!.pointMarginDelta - b.deltas!.pointMarginDelta,
    )[0] ?? null;

  console.log(
    JSON.stringify(
      {
        study: 'neon-chain-transfers',
        totals: {
          worlds: rows.length,
          eligible: eligible.length,
          ineligible: rows.length - eligible.length,
          transferWins: eligible.filter((r) => r.transferArm.won).length,
          continueWins: eligible.filter((r) => r.continueArm.won).length,
          transferOnlyWins: eligible.filter((r) => r.deltas!.winDelta === 1).length,
          continueOnlyWins: eligible.filter((r) => r.deltas!.winDelta === -1).length,
          pureSingleUnitEffects: eligible.filter((r) => r.coupledChanges!.isPureSingleUnitEffect).length,
        },
        duplicateCheck,
        nullControl,
        byBoard,
        highlights: {
          bestObserved: usefulMove ? compactRow(usefulMove) : null,
          worstObserved: wastefulMove ? compactRow(wastefulMove) : null,
        },
        interpretation:
          'One change to the army decision. The new tactic, directive and roster are part of that change. Presence while leading does not establish individual credit. Leadership counts extend until each game ends. A single-zone map has the same donor and recipient ground.',
        rows,
      },
      null,
      2,
    ),
  );
}

main();
