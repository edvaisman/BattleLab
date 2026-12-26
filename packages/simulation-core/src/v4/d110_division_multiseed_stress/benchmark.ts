import { runD110Division10kCampaign } from './campaign.js';
import {
  D110_INITIAL_BLUE_ROSTER,
  D110_INITIAL_ENEMY_PER_DAY,
  D110_PAIRED_SEEDS,
  D110_SEALED_MIN,
  D110_SEED_MAX,
  D110_SEED_MIN,
  D110_TOTAL_DIVISION_SOLDIERS,
  type D110CampaignResult,
  type D110FriendlyOpsMode,
  type D110ModeAggregate,
  type D110OpponentMode,
  type D110SeedPairComparison,
  type D110StatSummary,
  type D110StressMatrixReport,
  type D110StructuredCloneParityResult,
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

function summarize(values: number[], decimals = 3): D110StatSummary {
  if (values.length === 0) {
    return { mean: 0, min: 0, max: 0 };
  }
  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const round = (x: number) => Number(x.toFixed(decimals));
  return {
    mean: round(sum / values.length),
    min: round(min),
    max: round(max),
  };
}

function aggregateMode(
  friendlyOpsMode: D110FriendlyOpsMode,
  runs: D110CampaignResult[],
): D110ModeAggregate {
  const n = Math.max(1, runs.length);
  const sum = (fn: (r: D110CampaignResult) => number) => runs.reduce((a, r) => a + fn(r), 0);
  const max = (fn: (r: D110CampaignResult) => number) => runs.reduce((a, r) => Math.max(a, fn(r)), 0);

  return {
    friendlyOpsMode,
    runs: runs.length,
    simulatedCampaignDays: sum((r) => r.days.length),
    peakTotalSoldiersOnField: max((r) => r.peakTotalSoldiersOnField),
    veteranSurvivalPct: summarize(runs.map((r) => r.veteranSurvivalPct), 2),
    downedSoldiersRescued: summarize(runs.map((r) => r.totalRescues), 2),
    totalDownedSoldiersRescued: sum((r) => r.totalRescues),
    activeRefusalsTriggered: summarize(runs.map((r) => r.totalRefusals), 2),
    totalActiveRefusalsTriggered: sum((r) => r.totalRefusals),
    bridgeDeadlockTicks: summarize(runs.map((r) => r.totalBridgeDeadlockTicks), 2),
    totalBridgeDeadlockTicks: sum((r) => r.totalBridgeDeadlockTicks),
    supplyDeliveryRatio: summarize(runs.map((r) => r.supplyDeliveryRatio), 4),
    meanTickMs: summarize(runs.map((r) => r.meanTickMs), 3),
    p95TickMs: summarize(runs.map((r) => r.p95TickMs), 3),
    maxTickMs: Number(max((r) => r.maxTickMs).toFixed(3)),
    peakRssMb: summarize(runs.map((r) => r.peakRssMb), 2),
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

function totalViolationsOf(r: D110CampaignResult): number {
  return (
    r.totalSimConservationViolations +
    r.totalTrueDeadViolations +
    r.totalNonFiniteViolations +
    r.totalOutOfBoundsViolations +
    r.totalFogLeakViolations
  );
}

export function verifyD110StructuredCloneParity(
  seed = D110_PAIRED_SEEDS[0],
  opponentMode: D110OpponentMode = 'neural_nemesis',
  friendlyOpsMode: D110FriendlyOpsMode = 'mlp_v4_plus_rescue_logistics',
): D110StructuredCloneParityResult {
  const direct = runD110Division10kCampaign({
    seed,
    opponentMode,
    friendlyOpsMode,
    useStructuredCloneHandoff: false,
  });
  const cloned = runD110Division10kCampaign({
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

export function runD110StressMatrix(
  seeds: readonly number[] = D110_PAIRED_SEEDS,
  opponentMode: D110OpponentMode = 'neural_nemesis',
): D110StressMatrixReport {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const baselineRuns: D110CampaignResult[] = [];
  const combinedOpsRuns: D110CampaignResult[] = [];
  const pairedComparisons: D110SeedPairComparison[] = [];

  for (const seed of seeds) {
    const baseline = runD110Division10kCampaign({
      seed,
      opponentMode,
      friendlyOpsMode: 'rules_gate_no_rescue',
    });
    const combinedOps = runD110Division10kCampaign({
      seed,
      opponentMode,
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    baselineRuns.push(baseline);
    combinedOpsRuns.push(combinedOps);

    pairedComparisons.push({
      seed,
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
  const baselineAggregate = aggregateMode('rules_gate_no_rescue', baselineRuns);
  const combinedOpsAggregate = aggregateMode('mlp_v4_plus_rescue_logistics', combinedOpsRuns);

  const structuredCloneParity = verifyD110StructuredCloneParity(
    seeds[0] ?? D110_PAIRED_SEEDS[0],
    opponentMode,
    'mlp_v4_plus_rescue_logistics',
  );

  const peakRssBytes = allRuns.reduce((m, r) => Math.max(m, r.peakRssBytes), 0);
  const peakHeapUsedBytes = allRuns.reduce((m, r) => Math.max(m, r.peakHeapUsedBytes), 0);
  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    delivery: '110-division-10k-multiseed-stress',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedPartition: {
      min: D110_SEED_MIN,
      max: D110_SEED_MAX,
      sealedMin: D110_SEALED_MIN,
    },
    scale: {
      initialBlueRoster: D110_INITIAL_BLUE_ROSTER,
      enemyPerDay: D110_INITIAL_ENEMY_PER_DAY,
      totalDivisionSoldiers: D110_TOTAL_DIVISION_SOLDIERS,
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
      veteranSurvivalPp: summarize(
        pairedComparisons.map((p) => p.veteranSurvivalDeltaPp),
        2,
      ),
      downedRescued: summarize(
        pairedComparisons.map((p) => p.downedRescuedDelta),
        2,
      ),
      totalDownedRescuedDelta: pairedComparisons.reduce((a, p) => a + p.downedRescuedDelta, 0),
      refusalsTriggered: summarize(
        pairedComparisons.map((p) => p.refusalsTriggeredDelta),
        2,
      ),
      totalRefusalsTriggeredDelta: pairedComparisons.reduce(
        (a, p) => a + p.refusalsTriggeredDelta,
        0,
      ),
      bridgeDeadlocksEliminated: summarize(
        pairedComparisons.map((p) => p.bridgeDeadlocksEliminated),
        2,
      ),
      totalBridgeDeadlocksEliminated: pairedComparisons.reduce(
        (a, p) => a + p.bridgeDeadlocksEliminated,
        0,
      ),
      meanTickMs: summarize(
        pairedComparisons.map((p) => p.meanTickMsDelta),
        3,
      ),
      p95TickMs: summarize(
        pairedComparisons.map((p) => p.p95TickMsDelta),
        3,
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
