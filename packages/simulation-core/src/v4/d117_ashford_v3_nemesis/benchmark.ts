import { runD117Ashford8DayCampaign } from './campaign.js';
import { D117_NEMESIS_METADATA } from './neuralController.js';
import {
  D117_BOOTSTRAP_RESAMPLES,
  D117_DAYS_PER_CAMPAIGN,
  D117_INITIAL_BLUE_ROSTER,
  D117_INITIAL_ENEMY_PER_DAY,
  D117_PAIRED_SEEDS,
  D117_SEALED_MIN,
  D117_SEED_MAX,
  D117_SEED_MIN,
  D117_TOTAL_DIVISION_SOLDIERS,
  D117_V3_NEMESIS_EXPECTED_DIGEST,
  D117_V3_NEMESIS_EXPECTED_PARAMS,
  type D117AshfordMatrixReport,
  type D117CampaignResult,
  type D117FriendlyOpsMode,
  type D117ModeAggregate,
  type D117OpponentMode,
  type D117SeedPairComparison,
  type D117StatSummary,
  type D117StructuredCloneParityResult,
} from './types.js';

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function createMulberry32(seed: number): () => number {
  let state = (seed ^ 0xa5a5a5a5) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes mean, sample std dev, min, max, and deterministic 1,000-resample
 * percentile bootstrap 95% confidence interval.
 */
export function summarizeWithBootstrap(
  values: number[],
  decimals = 3,
  bootstrapSeed = 185_000_999,
  resamples = D117_BOOTSTRAP_RESAMPLES,
): D117StatSummary {
  const n = values.length;
  if (n === 0) {
    return {
      mean: 0,
      stdDev: 0,
      min: 0,
      max: 0,
      ci95Low: 0,
      ci95High: 0,
      bootstrapResamples: resamples,
    };
  }
  const round = (x: number) => Number(x.toFixed(decimals));
  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = sum / n;
  let varianceSum = 0;
  for (const v of values) {
    const d = v - mean;
    varianceSum += d * d;
  }
  const stdDev = n > 1 ? Math.sqrt(varianceSum / (n - 1)) : 0;

  const rng = createMulberry32(bootstrapSeed);
  const bootMeans: number[] = new Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let bSum = 0;
    for (let i = 0; i < n; i++) {
      bSum += values[Math.floor(rng() * n)];
    }
    bootMeans[b] = bSum / n;
  }
  bootMeans.sort((a, b) => a - b);
  const loIdx = Math.max(0, Math.floor(0.025 * (resamples - 1)));
  const hiIdx = Math.min(resamples - 1, Math.ceil(0.975 * (resamples - 1)));

  return {
    mean: round(mean),
    stdDev: round(stdDev),
    min: round(min),
    max: round(max),
    ci95Low: round(bootMeans[loIdx]),
    ci95High: round(bootMeans[hiIdx]),
    bootstrapResamples: resamples,
  };
}

function aggregateMode(
  friendlyOpsMode: D117FriendlyOpsMode,
  runs: D117CampaignResult[],
  seedSalt: number,
): D117ModeAggregate {
  const n = Math.max(1, runs.length);
  const sum = (fn: (r: D117CampaignResult) => number) => runs.reduce((a, r) => a + fn(r), 0);
  const max = (fn: (r: D117CampaignResult) => number) => runs.reduce((a, r) => Math.max(a, fn(r)), 0);

  return {
    friendlyOpsMode,
    runs: runs.length,
    simulatedCampaignDays: sum((r) => r.days.length),
    peakTotalSoldiersOnField: max((r) => r.peakTotalSoldiersOnField),
    veteranSurvivalPct: summarizeWithBootstrap(
      runs.map((r) => r.veteranSurvivalPct),
      2,
      seedSalt + 1,
    ),
    downedSoldiersRescued: summarizeWithBootstrap(
      runs.map((r) => r.totalRescues),
      2,
      seedSalt + 2,
    ),
    totalDownedSoldiersRescued: sum((r) => r.totalRescues),
    activeRefusalsTriggered: summarizeWithBootstrap(
      runs.map((r) => r.totalRefusals),
      2,
      seedSalt + 3,
    ),
    totalActiveRefusalsTriggered: sum((r) => r.totalRefusals),
    bridgeDeadlockTicks: summarizeWithBootstrap(
      runs.map((r) => r.totalBridgeDeadlockTicks),
      2,
      seedSalt + 4,
    ),
    totalBridgeDeadlockTicks: sum((r) => r.totalBridgeDeadlockTicks),
    supplyDeliveryRatio: summarizeWithBootstrap(
      runs.map((r) => r.supplyDeliveryRatio),
      4,
      seedSalt + 5,
    ),
    meanTickMs: summarizeWithBootstrap(
      runs.map((r) => r.meanTickMs),
      3,
      seedSalt + 6,
    ),
    p95TickMs: summarizeWithBootstrap(
      runs.map((r) => r.p95TickMs),
      3,
      seedSalt + 7,
    ),
    maxTickMs: Number(max((r) => r.maxTickMs).toFixed(3)),
    peakRssMb: summarizeWithBootstrap(
      runs.map((r) => r.peakRssMb),
      2,
      seedSalt + 8,
    ),
    totalSimConservationViolations: sum((r) => r.totalSimConservationViolations),
    totalTrueDeadViolations: sum((r) => r.totalTrueDeadViolations),
    totalNonFiniteViolations: sum((r) => r.totalNonFiniteViolations),
    totalOutOfBoundsViolations: sum((r) => r.totalOutOfBoundsViolations),
    totalFogLeakViolations: sum((r) => r.totalFogLeakViolations),
    maxRosterDrift: max((r) => r.maxRosterDrift),
    maxSupplyDrift: max((r) => r.maxSupplyDrift),
    bridgeRepairCompletionRate: Number(
      (sum((r) => (r.bridgeRepairCompleted ? 1 : 0)) / n).toFixed(4),
    ),
    cellDigest: fnv1aHex(runs.map((r) => r.campaignDigest).join('|')),
  };
}

function totalViolationsOf(r: D117CampaignResult): number {
  return (
    r.totalSimConservationViolations +
    r.totalTrueDeadViolations +
    r.totalNonFiniteViolations +
    r.totalOutOfBoundsViolations +
    r.totalFogLeakViolations
  );
}

export function verifyD117StructuredCloneParity(
  seed = D117_PAIRED_SEEDS[0],
  opponentMode: D117OpponentMode = 'attention_memory_v3',
  friendlyOpsMode: D117FriendlyOpsMode = 'mlp_v4_plus_rescue_logistics',
): D117StructuredCloneParityResult {
  const direct = runD117Ashford8DayCampaign({
    seed,
    opponentMode,
    friendlyOpsMode,
    useStructuredCloneHandoff: false,
  });
  const cloned = runD117Ashford8DayCampaign({
    seed,
    opponentMode,
    friendlyOpsMode,
    useStructuredCloneHandoff: true,
  });

  const rosterMatch = JSON.stringify(direct.finalRoster) === JSON.stringify(cloned.finalRoster);
  const bridgeMatch = JSON.stringify(direct.finalBridge) === JSON.stringify(cloned.finalBridge);
  const supplyMatch = JSON.stringify(direct.finalSupply) === JSON.stringify(cloned.finalSupply);
  const refusalsMatch = direct.totalRefusals === cloned.totalRefusals;
  const rescuesMatch = direct.totalRescues === cloned.totalRescues;
  const bitExactMatch =
    direct.campaignDigest === cloned.campaignDigest &&
    rosterMatch &&
    bridgeMatch &&
    supplyMatch &&
    refusalsMatch &&
    rescuesMatch;

  return {
    seed,
    opponentMode,
    friendlyOpsMode,
    directCampaignDigest: direct.campaignDigest,
    clonedCampaignDigest: cloned.campaignDigest,
    bitExactMatch,
    rosterMatch,
    bridgeMatch,
    supplyMatch,
    refusalsMatch,
    rescuesMatch,
  };
}

export function runD117Ashford8DayMatrix(
  seeds: readonly number[] = D117_PAIRED_SEEDS,
  opponentMode: D117OpponentMode = 'attention_memory_v3',
): D117AshfordMatrixReport {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const baselineRuns: D117CampaignResult[] = [];
  const combinedOpsRuns: D117CampaignResult[] = [];
  const pairedComparisons: D117SeedPairComparison[] = [];

  for (const seed of seeds) {
    const baseline = runD117Ashford8DayCampaign({
      seed,
      opponentMode,
      friendlyOpsMode: 'rules_gate_no_rescue',
    });
    const combinedOps = runD117Ashford8DayCampaign({
      seed,
      opponentMode,
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    baselineRuns.push(baseline);
    combinedOpsRuns.push(combinedOps);

    const totalScheduledAmbushDowns = combinedOps.schedule.days.reduce(
      (a, d) => a + d.ambushDownTarget,
      0,
    );

    pairedComparisons.push({
      seed,
      scheduleDigest: combinedOps.scheduleDigest,
      demolitionDay1Tick: combinedOps.schedule.demolitionDay1Tick,
      bridgeRepairTarget: combinedOps.schedule.bridgeRepairTarget,
      convoyDispatchInterval: combinedOps.schedule.convoyDispatchInterval,
      convoyArrivalInterval: combinedOps.schedule.convoyArrivalInterval,
      totalScheduledAmbushDowns,
      baselineCampaignDigest: baseline.campaignDigest,
      combinedOpsCampaignDigest: combinedOps.campaignDigest,
      baselineVeteranSurvivalPct: baseline.veteranSurvivalPct,
      combinedOpsVeteranSurvivalPct: combinedOps.veteranSurvivalPct,
      veteranSurvivalDeltaPp: Number(
        (combinedOps.veteranSurvivalPct - baseline.veteranSurvivalPct).toFixed(2),
      ),
      baselineDownedRescued: baseline.totalRescues,
      combinedOpsDownedRescued: combinedOps.totalRescues,
      downedRescuedDelta: combinedOps.totalRescues - baseline.totalRescues,
      baselineRefusalsTriggered: baseline.totalRefusals,
      combinedOpsRefusalsTriggered: combinedOps.totalRefusals,
      refusalsTriggeredDelta: combinedOps.totalRefusals - baseline.totalRefusals,
      baselineBridgeDeadlocks: baseline.totalBridgeDeadlockTicks,
      combinedOpsBridgeDeadlocks: combinedOps.totalBridgeDeadlockTicks,
      bridgeDeadlocksEliminated:
        baseline.totalBridgeDeadlockTicks - combinedOps.totalBridgeDeadlockTicks,
      baselineSupplyDeliveryRatio: baseline.supplyDeliveryRatio,
      combinedOpsSupplyDeliveryRatio: combinedOps.supplyDeliveryRatio,
      supplyDeliveryRatioDelta: Number(
        (combinedOps.supplyDeliveryRatio - baseline.supplyDeliveryRatio).toFixed(4),
      ),
      baselineMeanTickMs: baseline.meanTickMs,
      combinedOpsMeanTickMs: combinedOps.meanTickMs,
      meanTickMsDelta: Number((combinedOps.meanTickMs - baseline.meanTickMs).toFixed(3)),
      baselineP95TickMs: baseline.p95TickMs,
      combinedOpsP95TickMs: combinedOps.p95TickMs,
      p95TickMsDelta: Number((combinedOps.p95TickMs - baseline.p95TickMs).toFixed(3)),
      baselinePeakRssMb: baseline.peakRssMb,
      combinedOpsPeakRssMb: combinedOps.peakRssMb,
      baselineViolationsTotal: totalViolationsOf(baseline),
      combinedOpsViolationsTotal: totalViolationsOf(combinedOps),
    });
  }

  const allRuns = [...baselineRuns, ...combinedOpsRuns];
  const baselineAggregate = aggregateMode('rules_gate_no_rescue', baselineRuns, 185_100_000);
  const combinedOpsAggregate = aggregateMode(
    'mlp_v4_plus_rescue_logistics',
    combinedOpsRuns,
    185_200_000,
  );

  const structuredCloneParity = verifyD117StructuredCloneParity(
    seeds[0] ?? D117_PAIRED_SEEDS[0],
    opponentMode,
    'mlp_v4_plus_rescue_logistics',
  );

  const peakRssBytes = allRuns.reduce((m, r) => Math.max(m, r.peakRssBytes), 0);
  const peakHeapUsedBytes = allRuns.reduce((m, r) => Math.max(m, r.peakHeapUsedBytes), 0);
  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    delivery: '117-ashford-8day-v3-nemesis',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedPartition: {
      min: D117_SEED_MIN,
      max: D117_SEED_MAX,
      sealedMin: D117_SEALED_MIN,
    },
    nemesis: {
      modelId: 'attention_memory_v3',
      paramCount: D117_NEMESIS_METADATA.paramCount ?? D117_V3_NEMESIS_EXPECTED_PARAMS,
      weightDigest: D117_NEMESIS_METADATA.bundleWeightDigest ?? D117_V3_NEMESIS_EXPECTED_DIGEST,
    },
    bootstrapResamples: D117_BOOTSTRAP_RESAMPLES,
    scale: {
      initialBlueRoster: D117_INITIAL_BLUE_ROSTER,
      enemyPerDay: D117_INITIAL_ENEMY_PER_DAY,
      totalDivisionSoldiers: D117_TOTAL_DIVISION_SOLDIERS,
      daysPerCampaign: D117_DAYS_PER_CAMPAIGN,
      pairedSeeds: seeds.length,
      totalCampaigns: allRuns.length,
      totalSimulatedCampaignDays: allRuns.reduce((a, r) => a + r.days.length, 0),
    },
    seeds: [...seeds],
    opponentMode,
    pairedComparisons,
    baselineAggregate,
    combinedOpsAggregate,
    deltaAggregate: {
      veteranSurvivalPp: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.veteranSurvivalDeltaPp),
        2,
        185_300_001,
      ),
      downedRescued: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.downedRescuedDelta),
        2,
        185_300_002,
      ),
      totalDownedRescuedDelta: pairedComparisons.reduce((a, p) => a + p.downedRescuedDelta, 0),
      refusalsTriggered: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.refusalsTriggeredDelta),
        2,
        185_300_003,
      ),
      totalRefusalsTriggeredDelta: pairedComparisons.reduce(
        (a, p) => a + p.refusalsTriggeredDelta,
        0,
      ),
      bridgeDeadlocksEliminated: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.bridgeDeadlocksEliminated),
        2,
        185_300_004,
      ),
      totalBridgeDeadlocksEliminated: pairedComparisons.reduce(
        (a, p) => a + p.bridgeDeadlocksEliminated,
        0,
      ),
      supplyDeliveryRatio: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.supplyDeliveryRatioDelta),
        4,
        185_300_005,
      ),
      meanTickMs: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.meanTickMsDelta),
        3,
        185_300_006,
      ),
      p95TickMs: summarizeWithBootstrap(
        pairedComparisons.map((p) => p.p95TickMsDelta),
        3,
        185_300_007,
      ),
    },
    structuredCloneParity,
    totalViolations: {
      simConservation: allRuns.reduce((a, r) => a + r.totalSimConservationViolations, 0),
      trueDead: allRuns.reduce((a, r) => a + r.totalTrueDeadViolations, 0),
      nonFinite: allRuns.reduce((a, r) => a + r.totalNonFiniteViolations, 0),
      outOfBounds: allRuns.reduce((a, r) => a + r.totalOutOfBoundsViolations, 0),
      fogLeak: allRuns.reduce((a, r) => a + r.totalFogLeakViolations, 0),
      maxRosterDrift: allRuns.reduce((m, r) => Math.max(m, r.maxRosterDrift), 0),
      maxSupplyDrift: allRuns.reduce((m, r) => Math.max(m, r.maxSupplyDrift), 0),
    },
    peakRssBytes,
    peakRssMb: Number((peakRssBytes / (1024 * 1024)).toFixed(2)),
    peakHeapUsedBytes,
    totalElapsedMs: Number((tEnd - tStart).toFixed(2)),
    runs: allRuns,
  };
}
