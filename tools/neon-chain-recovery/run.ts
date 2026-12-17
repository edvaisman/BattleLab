/** CLI diagnostic for PR #125: round-trip recovery across handovers, reserve
 * re-entries, and player hold/release cycles, plus validator mutation battery. */
import assert from 'node:assert/strict';
import {
  KNOWN_CONTROL_BOARD,
  KNOWN_CONTROL_SEED,
  RECOVERY_BOARDS,
  RECOVERY_SEEDS,
  discoverAuthorityChanges,
  runRecoveryTriplet,
  runValidatorMutationBattery,
} from './study.js';

function main() {
  // 1. Discover real mid-game authority changes across all 5 boards x seeds 17200000-17200003 + known control 16920000
  const discovered: Record<string, ReturnType<typeof discoverAuthorityChanges>> = {};
  discovered['control:neon_salt_plain_standard:16920000'] = discoverAuthorityChanges(
    KNOWN_CONTROL_BOARD,
    KNOWN_CONTROL_SEED,
    1400,
  );
  for (const board of RECOVERY_BOARDS) {
    for (const seed of RECOVERY_SEEDS) {
      discovered[`${board}:${seed}`] = discoverAuthorityChanges(board, seed, 1200);
    }
  }

  // 2. Round-trip recovery triplets (T-1, T, T+1) including:
  //    - Known control Salt Plain 16920000 (full completion + portable replay)
  //    - Small full-world case: Four Bells standard 17200000 (full completion)
  //    - Mixed full-world case: Ridge 17200000 with player hold+release + portable replay
  //    - Large case: North Market 40v40 17200000 & District 17200000
  const controlTick = 1020;

  const bellsEvents = discovered['neon_four_bells_standard:17200000'];
  const bellsTick = bellsEvents.find((e) => e.tick > 20)?.tick ?? 220;

  const nmEvents = discovered['neon_north_market_peer_40v40:17200000'];
  const nmTick = nmEvents.find((e) => e.tick > 20)?.tick ?? 220;

  const districtEvents = discovered['v3_district:17200000'];
  const districtTick = districtEvents.find((e) => e.tick > 20)?.tick ?? 220;

  const recoveryRuns = [
    ...runRecoveryTriplet(KNOWN_CONTROL_BOARD, KNOWN_CONTROL_SEED, controlTick, {
      label: 'known-control-salt-plain-16920000-full',
      fullCompletion: true,
      checkPortableReplay: true,
    }),
    ...runRecoveryTriplet('neon_four_bells_standard', 17200000, bellsTick, {
      label: 'small-full-world-four-bells',
      fullCompletion: true,
    }),
    ...runRecoveryTriplet('v3_ridge', 17200000, 220, {
      label: 'mixed-full-world-ridge-hold-release',
      fullCompletion: true,
      playerHold: { unitIndex: 0, holdAt: 60, releaseAt: 160 },
      checkPortableReplay: true,
    }),
    ...runRecoveryTriplet('neon_north_market_peer_40v40', 17200000, nmTick, {
      label: 'north-market-40v40-review',
      horizonTicks: 300,
    }),
    ...runRecoveryTriplet('v3_district', 17200000, districtTick, {
      label: 'district-review',
      horizonTicks: 300,
    }),
  ];

  for (const r of recoveryRuns) {
    assert(r.typedArraysSurvived, `Typed arrays failed structuredClone on ${r.label} offset ${r.offset}`);
    assert(r.digestMatch, `Digest mismatch on ${r.label} offset ${r.offset}`);
    assert(r.ownershipMatch, `Ownership mismatch on ${r.label} offset ${r.offset}`);
    assert(r.legsMatch, `Legs mismatch on ${r.label} offset ${r.offset}`);
    assert(r.movementMatch, `Movement mismatch on ${r.label} offset ${r.offset}`);
    assert(r.finalScoreMatch, `Final score mismatch on ${r.label} offset ${r.offset}`);
    if (r.portableReplayChecked) {
      assert(r.portableReplayMatch, `Portable replay mismatch on ${r.label}`);
    }
  }

  // 3. Validator mutation battery
  const mutations = runValidatorMutationBattery(KNOWN_CONTROL_BOARD, KNOWN_CONTROL_SEED, 1020);
  const falseAcceptances = mutations.filter((m) => m.classification === 'false-acceptance');
  const falseRejections = mutations.filter((m) => m.classification === 'false-rejection');
  const historyOnly = mutations.filter((m) => m.classification === 'history-dependent-accept');

  const discoverySummary = Object.entries(discovered).map(([key, evs]) => ({
    key,
    totalTransfers: evs.length,
    handovers: evs.filter((e) => e.kind === 'handover').length,
    reserveReentries: evs.filter((e) => e.kind === 'reserve-reentry').length,
    unavailableReentries: evs.filter((e) => e.kind === 'unavailable-reentry').length,
    firstPostOpening: evs.find((e) => e.tick > 20) ?? null,
  }));

  console.log(
    JSON.stringify(
      {
        study: 'neon-chain-recovery',
        interpretation:
          'A triplet checks recovery before, at and after a review. Only ownerChanges and transfersAtTarget establish actual changes. A quiet review serves as a negative control.',
        recoveryTotals: {
          reviewsCompared: recoveryRuns.reduce((a, r) => a + r.reviewsCompared, 0),
          targetsWithMovementBetweenCommands: recoveryRuns.filter(
            (r) => r.offset === 0 && r.transfersAtTarget.some((t) => t.from >= 0),
          ).length,
          targetsWithChangedRoster: recoveryRuns.filter((r) => r.offset === 0 && r.ownerChanges.length)
            .length,
          triplets: recoveryRuns.length / 3,
          checks: recoveryRuns.length,
          allDigestMatch: recoveryRuns.every((r) => r.digestMatch),
          allOwnershipMatch: recoveryRuns.every((r) => r.ownershipMatch),
          allTypedArraysSurvived: recoveryRuns.every((r) => r.typedArraysSurvived),
          portableReplaysChecked: recoveryRuns.filter((r) => r.portableReplayChecked).length,
          portableReplaysMatched: recoveryRuns.filter((r) => r.portableReplayMatch === true).length,
        },
        mutationTotals: {
          cases: mutations.length,
          falseAcceptances: falseAcceptances.map((m) => m.name),
          falseRejections: falseRejections.map((m) => m.name),
          historyDependentBlindSpots: historyOnly.map((m) => m.name),
        },
        recoveryRuns,
        mutations,
        discoverySummary,
      },
      null,
      2,
    ),
  );
}

main();
