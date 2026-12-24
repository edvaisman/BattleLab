import { runD118BattalionCampaign } from './campaign.js';
import { serializeCheckpoint } from './checkpoint.js';
import { runAdversarialCheckpointFuzz } from './fuzz.js';
import {
  D118_DEFAULT_SEED,
  D118_DELIVERY_ID,
  D118_INITIAL_BLUE_ROSTER,
  D118_INITIAL_ENEMY_PER_DAY,
  D118_SEALED_MIN,
  D118_SEED_MAX,
  D118_SEED_MIN,
  D118_TOTAL_BATTALION_SOLDIERS,
  type D118AuditReport,
  type D118ComponentDigests,
  type D118ParityComparison,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function compareDigests(
  label: string,
  ref: D118ComponentDigests,
  cand: D118ComponentDigests,
): D118ParityComparison {
  const rosterMatch = ref.roster === cand.roster;
  const supplyMatch = ref.supply === cand.supply;
  const bridgeMatch = ref.bridge === cand.bridge;
  const refusalsMatch = ref.refusals === cand.refusals;
  const rescuesMatch = ref.rescues === cand.rescues;
  const campaignMatch = ref.campaign === cand.campaign;
  return {
    label,
    referenceDigests: ref,
    candidateDigests: cand,
    rosterMatch,
    supplyMatch,
    bridgeMatch,
    refusalsMatch,
    rescuesMatch,
    campaignMatch,
    bitExactMatch:
      rosterMatch && supplyMatch && bridgeMatch && refusalsMatch && rescuesMatch && campaignMatch,
  };
}

/**
 * Runs the full Delivery 118 Crash-Recovery, Worker structuredClone Parity & Determinism Audit
 * at 3,000-soldier battalion scale (1,500 Blue vs 1,500 Red, 4 days, 240 ticks/campaign).
 */
export function runD118CrashRecoveryAudit(seed: number = D118_DEFAULT_SEED): D118AuditReport {
  const tStart = nowMs();

  // 1) Uninterrupted 4-day 3,000-soldier baseline run
  const uninterrupted = runD118BattalionCampaign({
    seed,
    opponentMode: 'neural_nemesis',
    friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    useStructuredCloneHandoff: false,
  });

  // 2) Mid-campaign checkpoint save & resume after Day 1, Day 2, and Day 3
  const runCheckpointRoundtrip = (stopDay: 1 | 2 | 3) => {
    const firstHalf = runD118BattalionCampaign({
      seed,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      stopAfterDay: stopDay,
    });
    if (!firstHalf.checkpoint) {
      throw new Error(`Expected checkpoint after day ${stopDay}`);
    }
    const serialized = serializeCheckpoint(firstHalf.checkpoint);
    const resumed = runD118BattalionCampaign({
      seed,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      resumeFromCheckpoint: serialized,
    });
    return {
      checkpoint: firstHalf.checkpoint,
      checkpointBytes: serialized.length,
      resumed,
      comparison: compareDigests(`resume_after_day_${stopDay}`, uninterrupted.digests, resumed.digests),
    };
  };

  const day1 = runCheckpointRoundtrip(1);
  const day2 = runCheckpointRoundtrip(2);
  const day3 = runCheckpointRoundtrip(3);

  // 3) Worker structuredClone parity (direct vs full structuredClone boundary handoff)
  const cloned = runD118BattalionCampaign({
    seed,
    opponentMode: 'neural_nemesis',
    friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    useStructuredCloneHandoff: true,
  });
  const structuredCloneParity = {
    ...compareDigests('structured_clone_worker_parity', uninterrupted.digests, cloned.digests),
    directElapsedMs: uninterrupted.elapsedMs,
    clonedElapsedMs: cloned.elapsedMs,
  };

  // 4) Adversarial corrupted-checkpoint fuzzing (>= 150 payloads)
  const fuzzing = runAdversarialCheckpointFuzz(day2.checkpoint);

  const allRuns = [uninterrupted, day1.resumed, day2.resumed, day3.resumed, cloned];
  const totalViolations = {
    simConservation: allRuns.reduce((s, r) => s + r.totalSimConservationViolations, 0),
    trueDead: allRuns.reduce((s, r) => s + r.totalTrueDeadViolations, 0),
    nonFinite: allRuns.reduce((s, r) => s + r.totalNonFiniteViolations, 0),
    outOfBounds: allRuns.reduce((s, r) => s + r.totalOutOfBoundsViolations, 0),
    fogLeak: allRuns.reduce((s, r) => s + r.totalFogLeakViolations, 0),
    maxRosterDrift: Math.max(...allRuns.map((r) => r.maxRosterDrift)),
    maxSupplyDrift: Math.max(...allRuns.map((r) => r.maxSupplyDrift)),
  };

  const peakRssBytes = Math.max(...allRuns.map((r) => r.peakRssBytes));
  const peakRssMb = Number((peakRssBytes / (1024 * 1024)).toFixed(2));
  const violationsZero =
    totalViolations.simConservation === 0 &&
    totalViolations.trueDead === 0 &&
    totalViolations.nonFinite === 0 &&
    totalViolations.outOfBounds === 0 &&
    totalViolations.fogLeak === 0 &&
    totalViolations.maxRosterDrift === 0 &&
    totalViolations.maxSupplyDrift === 0;

  const allChecksPassed =
    day1.comparison.bitExactMatch &&
    day2.comparison.bitExactMatch &&
    day3.comparison.bitExactMatch &&
    structuredCloneParity.bitExactMatch &&
    fuzzing.totalCases >= 150 &&
    fuzzing.silentAcceptCount === 0 &&
    fuzzing.uncaughtCrashCount === 0 &&
    violationsZero;

  return {
    delivery: D118_DELIVERY_ID,
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seed,
    seedPartition: { min: D118_SEED_MIN, max: D118_SEED_MAX, sealedMin: D118_SEALED_MIN },
    scale: {
      initialBlueRoster: D118_INITIAL_BLUE_ROSTER,
      enemyPerDay: D118_INITIAL_ENEMY_PER_DAY,
      totalBattalionSoldiers: D118_TOTAL_BATTALION_SOLDIERS,
      days: 4,
      ticksPerDay: 60,
      totalTicksPerCampaign: 240,
    },
    stack: {
      commander: 'attention_memory_v3',
      commanderWeightDigest: uninterrupted.commanderWeightDigest,
      refusalGateCheckpointSha256: uninterrupted.refusalGateCheckpointSha256,
      rescueEnabled: true,
      bridgeArbitrationEnabled: true,
    },
    uninterrupted: {
      digests: uninterrupted.digests,
      veteranSurvivalPct: uninterrupted.veteranSurvivalPct,
      totalRefusals: uninterrupted.totalRefusals,
      totalRescues: uninterrupted.totalRescues,
      totalBridgeDeadlockTicks: uninterrupted.totalBridgeDeadlockTicks,
      supplyDeliveryRatio: uninterrupted.supplyDeliveryRatio,
      elapsedMs: uninterrupted.elapsedMs,
      peakRssMb: uninterrupted.peakRssMb,
      violations: {
        simConservation: uninterrupted.totalSimConservationViolations,
        trueDead: uninterrupted.totalTrueDeadViolations,
        nonFinite: uninterrupted.totalNonFiniteViolations,
        outOfBounds: uninterrupted.totalOutOfBoundsViolations,
        fogLeak: uninterrupted.totalFogLeakViolations,
        maxRosterDrift: uninterrupted.maxRosterDrift,
        maxSupplyDrift: uninterrupted.maxSupplyDrift,
      },
    },
    checkpointParity: {
      afterDay1: {
        ...day1.comparison,
        checkpointBytes: day1.checkpointBytes,
        checkpointChecksum: day1.checkpoint.checksum,
      },
      afterDay2: {
        ...day2.comparison,
        checkpointBytes: day2.checkpointBytes,
        checkpointChecksum: day2.checkpoint.checksum,
      },
      afterDay3: {
        ...day3.comparison,
        checkpointBytes: day3.checkpointBytes,
        checkpointChecksum: day3.checkpoint.checksum,
      },
    },
    structuredCloneParity,
    fuzzing,
    totalViolations,
    allChecksPassed,
    peakRssBytes,
    peakRssMb,
    totalElapsedMs: Number((nowMs() - tStart).toFixed(2)),
  };
}
