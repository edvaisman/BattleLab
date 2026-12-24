import { runD120DivisionCampaign } from './campaign.js';
import { parseAndValidateCheckpoint, serializeCheckpoint } from './checkpoint.js';
import { runAdversarialCheckpointFuzz } from './fuzz.js';
import {
  D120_DEFAULT_SEED,
  D120_DELIVERY_ID,
  D120_INITIAL_BLUE_ROSTER,
  D120_INITIAL_ENEMY_PER_DAY,
  D120_SEALED_MIN,
  D120_SEED_MAX,
  D120_SEED_MIN,
  D120_TOTAL_DIVISION_SOLDIERS,
  type D120AuditReport,
  type D120CheckpointDayAudit,
  type D120ComponentDigests,
  type D120ParityComparison,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function compareDigests(
  label: string,
  ref: D120ComponentDigests,
  cand: D120ComponentDigests,
): D120ParityComparison {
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
 * Runs the full Delivery 120 Division-Scale (10,000-soldier: 5,000 vs 5,000)
 * Crash-Recovery, Checkpoint Serialization & Worker structuredClone Parity Audit
 * on attention_memory_v3 + MLP v4 + rescue + bridge arbitration.
 */
export function runD120DivisionCrashRecoveryAudit(seed: number = D120_DEFAULT_SEED): D120AuditReport {
  const tStart = nowMs();

  // 1) Uninterrupted 4-day 10,000-soldier division baseline run
  const uninterrupted = runD120DivisionCampaign({
    seed,
    opponentMode: 'neural_nemesis',
    friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    useStructuredCloneHandoff: false,
  });

  // 2) Mid-campaign checkpoint save & resume after Day 1, Day 2, and Day 3 with latency measurement
  const runCheckpointRoundtrip = (stopDay: 1 | 2 | 3) => {
    const firstHalf = runD120DivisionCampaign({
      seed,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      stopAfterDay: stopDay,
    });
    if (!firstHalf.checkpoint) {
      throw new Error(`Expected checkpoint after day ${stopDay}`);
    }

    const serT0 = nowMs();
    const serialized = serializeCheckpoint(firstHalf.checkpoint);
    const serializeMs = Number((nowMs() - serT0).toFixed(3));

    const deserT0 = nowMs();
    const validated = parseAndValidateCheckpoint(serialized);
    const deserializeMs = Number((nowMs() - deserT0).toFixed(3));
    if (!validated.ok) {
      throw new Error(`Day ${stopDay} checkpoint failed roundtrip validation [${validated.code}]: ${validated.message}`);
    }

    const resumed = runD120DivisionCampaign({
      seed,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      resumeFromCheckpoint: serialized,
    });

    const comparison = compareDigests(
      `resume_after_day_${stopDay}`,
      uninterrupted.digests,
      resumed.digests,
    );
    const audit: D120CheckpointDayAudit = {
      ...comparison,
      checkpointBytes: Buffer.byteLength(serialized, 'utf8'),
      checkpointChecksum: firstHalf.checkpoint.checksum,
      serializeMs,
      deserializeMs,
      firstHalfElapsedMs: firstHalf.elapsedMs,
      resumedElapsedMs: resumed.elapsedMs,
    };

    return {
      checkpoint: firstHalf.checkpoint,
      resumed,
      audit,
    };
  };

  const day1 = runCheckpointRoundtrip(1);
  const day2 = runCheckpointRoundtrip(2);
  const day3 = runCheckpointRoundtrip(3);

  // 3) Worker structuredClone parity (direct vs full structuredClone boundary handoff)
  const cloned = runD120DivisionCampaign({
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

  // 4) Adversarial corrupted-checkpoint fuzzing (>= 200 payloads)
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
    day1.audit.bitExactMatch &&
    day2.audit.bitExactMatch &&
    day3.audit.bitExactMatch &&
    structuredCloneParity.bitExactMatch &&
    fuzzing.totalCases >= 200 &&
    fuzzing.silentAcceptCount === 0 &&
    fuzzing.uncaughtCrashCount === 0 &&
    violationsZero;

  return {
    delivery: D120_DELIVERY_ID,
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seed,
    seedPartition: { min: D120_SEED_MIN, max: D120_SEED_MAX, sealedMin: D120_SEALED_MIN },
    scale: {
      initialBlueRoster: D120_INITIAL_BLUE_ROSTER,
      enemyPerDay: D120_INITIAL_ENEMY_PER_DAY,
      totalDivisionSoldiers: D120_TOTAL_DIVISION_SOLDIERS,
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
      peakTotalSoldiersOnField: uninterrupted.peakTotalSoldiersOnField,
      veteranSurvivalPct: uninterrupted.veteranSurvivalPct,
      totalRefusals: uninterrupted.totalRefusals,
      totalRescues: uninterrupted.totalRescues,
      totalBridgeDeadlockTicks: uninterrupted.totalBridgeDeadlockTicks,
      supplyDeliveryRatio: uninterrupted.supplyDeliveryRatio,
      elapsedMs: uninterrupted.elapsedMs,
      meanTickMs: uninterrupted.meanTickMs,
      p95TickMs: uninterrupted.p95TickMs,
      maxTickMs: uninterrupted.maxTickMs,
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
      afterDay1: day1.audit,
      afterDay2: day2.audit,
      afterDay3: day3.audit,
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
