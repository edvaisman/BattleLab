import { runD124LongHorizonCampaign } from './campaign.js';
import { D124_DOCTRINE_METADATA, type D124DoctrineMetadata } from './neuralController.js';
import {
  D124_BOOTSTRAP_RESAMPLES,
  D124_DAYS_PER_CAMPAIGN,
  D124_ENEMY_DOCTRINES,
  D124_INITIAL_BLUE_ROSTER,
  D124_INITIAL_ENEMY_PER_DAY,
  D124_PAIRED_SEEDS,
  D124_SEALED_MIN,
  D124_SEED_MAX,
  D124_SEED_MIN,
  D124_TICKS_PER_DAY,
  type D124CampaignResult,
  type D124OpponentMode,
} from './types.js';

export interface D124MetricSummary {
  mean: number;
  sd: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
}

export interface D124SeedDoctrineRecord {
  seed: number;
  scheduleDigest: string;
  doctrine: D124OpponentMode;
  survivalPct: number;
  trueBlueVeteranSurvivors: number;
  blueAliveEnd: number;
  blueEvacuated: number;
  permanentKia: number;
  bleedoutDeaths: number;
  nonEvacuatedWounded: number;
  totalPermanentLosses: number;
  combatKiaWhileDowned: number;
  rescuesRequired: number;
  rescuedCount: number;
  refusalsTriggered: number;
  totalBlueDecisions: number;
  refusalRatePct: number;
  enemySimDeaths: number;
  peakEngagedCount: number;
  enemyStanceCounts: Record<string, number>;
  enemyPressureIndex: number;
  supplyDeliveryRatio: number;
  bridgeDeadlocks: number;
  meanTickLatencyMs: number;
  p95TickLatencyMs: number;
  peakRssMb: number;
  simConservationViolations: number;
  trueDeadViolations: number;
  nonFiniteViolations: number;
  outOfBoundsViolations: number;
  fogLeakViolations: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalViolations: number;
  campaignDigest: string;
}

export interface D124DoctrineAggregate {
  doctrine: D124OpponentMode;
  rank: number;
  metadata: D124DoctrineMetadata;
  seeds: number[];
  survivalPct: D124MetricSummary;
  permanentKia: D124MetricSummary;
  bleedoutDeaths: D124MetricSummary;
  nonEvacuatedWounded: D124MetricSummary;
  totalPermanentLosses: D124MetricSummary;
  rescuesRequired: D124MetricSummary;
  rescuedCount: D124MetricSummary;
  evacuatedCount: D124MetricSummary;
  refusalsTriggered: D124MetricSummary;
  refusalRatePct: D124MetricSummary;
  enemySimDeaths: D124MetricSummary;
  peakEngagedCount: D124MetricSummary;
  enemyPressureIndex: D124MetricSummary;
  supplyDeliveryRatio: D124MetricSummary;
  bridgeDeadlocksTotal: number;
  meanTickLatencyMs: D124MetricSummary;
  p95TickLatencyMs: D124MetricSummary;
  peakRssMb: number;
  totalViolations: number;
  enemyStanceCountsTotal: Record<string, number>;
  records: D124SeedDoctrineRecord[];
}

export interface D124ShowdownReport {
  delivery: 'D124';
  title: string;
  seedPartition: {
    min: number;
    max: number;
    sealedMin: number;
    pairedSeeds: number[];
    astraForbiddenUntouched: true;
  };
  scale: {
    initialBlueRoster: number;
    initialEnemyPerDay: number;
    soldiersPerDay: number;
    daysPerCampaign: number;
    ticksPerDay: number;
    doctrinesCount: number;
    seedsCount: number;
    totalCampaigns: number;
    totalCampaignDays: number;
    totalLiveSimTicks: number;
    bootstrapResamples: number;
  };
  pressureFormula: string;
  distinctPressureCount: number;
  doctrinesSeparated: boolean;
  rankings: Array<{
    rank: number;
    doctrine: D124OpponentMode;
    paramCount: number;
    weightDigest: string;
    enemyPressureIndexMean: number;
    survivalPctMean: number;
    permanentKiaMean: number;
    bleedoutDeathsMean: number;
    nonEvacuatedWoundedMean: number;
    totalPermanentLossesMean: number;
    rescuesRequiredMean: number;
    rescuedCountMean: number;
    refusalsTriggeredMean: number;
    enemySimDeathsMean: number;
    peakEngagedMean: number;
    supplyDeliveryRatioMean: number;
  }>;
  doctrines: D124DoctrineAggregate[];
  records: D124SeedDoctrineRecord[];
  totals: {
    totalLiveSimTicks: number;
    bridgeDeadlocks: number;
    totalViolations: number;
    peakRssMb: number;
    elapsedMs: number;
  };
}

function round(v: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function createMulberry32(seed: number): () => number {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarizeWithBootstrap(
  values: number[],
  seed: number,
  resamples = D124_BOOTSTRAP_RESAMPLES,
): D124MetricSummary {
  const n = values.length;
  if (n === 0) {
    return { mean: 0, sd: 0, min: 0, max: 0, ci95Low: 0, ci95High: 0 };
  }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? values.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  const sorted = [...values].sort((a, b) => a - b);
  const rng = createMulberry32(seed);
  const bootMeans: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += values[Math.floor(rng() * n)];
    }
    bootMeans.push(sum / n);
  }
  bootMeans.sort((a, b) => a - b);
  const loIdx = Math.max(0, Math.floor(0.025 * (resamples - 1)));
  const hiIdx = Math.min(resamples - 1, Math.ceil(0.975 * (resamples - 1)));
  return {
    mean: round(mean, 4),
    sd: round(sd, 4),
    min: round(sorted[0], 4),
    max: round(sorted[n - 1], 4),
    ci95Low: round(bootMeans[loIdx], 4),
    ci95High: round(bootMeans[hiIdx], 4),
  };
}

/**
 * Transparent composite Enemy Pressure Index (0-100 scale):
 *   50% normalized total permanent losses (permanentKia + bleedoutDeaths + nonEvacuatedWounded) / initialBlue
 *   30% normalized rescues required (totalDowns / initialBlue)
 *   20% normalized Blue refusal trigger rate (refusals / totalBlueDecisions)
 */
export function computeEnemyPressureIndex(
  totalPermanentLosses: number,
  rescuesRequired: number,
  refusalsTriggered: number,
  totalBlueDecisions: number,
  initialBlueRoster = D124_INITIAL_BLUE_ROSTER,
): number {
  const casualtyTerm = (totalPermanentLosses / Math.max(1, initialBlueRoster)) * 100 * 0.5;
  const rescueTerm = (rescuesRequired / Math.max(1, initialBlueRoster)) * 100 * 0.3;
  const refusalTerm = (refusalsTriggered / Math.max(1, totalBlueDecisions)) * 100 * 0.2;
  return round(casualtyTerm + rescueTerm + refusalTerm, 4);
}

export function toD124SeedRecord(res: D124CampaignResult): D124SeedDoctrineRecord {
  const rescuesRequired = res.totalDowns;
  const totalBlueDecisions = Math.max(1, Math.floor(res.totalDecisions / 2));
  const refusalRatePct = round((res.totalRefusals / totalBlueDecisions) * 100, 4);
  const totalViolations =
    res.totalSimConservationViolations +
    res.totalTrueDeadViolations +
    res.totalNonFiniteViolations +
    res.totalOutOfBoundsViolations +
    res.totalFogLeakViolations +
    res.maxRosterDrift +
    res.maxSupplyDrift;

  return {
    seed: res.seed,
    scheduleDigest: res.scheduleDigest,
    doctrine: res.opponentMode,
    survivalPct: round(res.veteranSurvivalPct, 4),
    trueBlueVeteranSurvivors: res.finalRoster.trueBlueVeteranSurvivors,
    blueAliveEnd: res.finalRoster.alive,
    blueEvacuated: res.finalRoster.evacuated,
    permanentKia: res.finalRoster.permanentKia,
    bleedoutDeaths: res.finalRoster.bleedoutDeaths,
    nonEvacuatedWounded: res.finalRoster.nonEvacuatedWounded,
    totalPermanentLosses: res.finalRoster.totalPermanentLosses,
    combatKiaWhileDowned: res.finalRoster.combatKiaWhileDownedCumulative,
    rescuesRequired,
    rescuedCount: res.totalRescues,
    refusalsTriggered: res.totalRefusals,
    totalBlueDecisions,
    refusalRatePct,
    enemySimDeaths: res.totalEnemySimDeaths,
    peakEngagedCount: res.peakEngagedCount,
    enemyStanceCounts: { ...res.enemyStanceCounts },
    enemyPressureIndex: computeEnemyPressureIndex(
      res.finalRoster.totalPermanentLosses,
      rescuesRequired,
      res.totalRefusals,
      totalBlueDecisions,
      res.initialBlueRoster,
    ),
    supplyDeliveryRatio: round(res.supplyDeliveryRatio, 4),
    bridgeDeadlocks: res.totalBridgeDeadlockTicks,
    meanTickLatencyMs: round(res.meanTickMs, 3),
    p95TickLatencyMs: round(res.p95TickMs, 3),
    peakRssMb: round(res.peakRssMb, 2),
    simConservationViolations: res.totalSimConservationViolations,
    trueDeadViolations: res.totalTrueDeadViolations,
    nonFiniteViolations: res.totalNonFiniteViolations,
    outOfBoundsViolations: res.totalOutOfBoundsViolations,
    fogLeakViolations: res.totalFogLeakViolations,
    maxRosterDrift: res.maxRosterDrift,
    maxSupplyDrift: res.maxSupplyDrift,
    totalViolations,
    campaignDigest: res.campaignDigest,
  };
}

export function buildD124ShowdownReport(
  records: D124SeedDoctrineRecord[],
  seeds: readonly number[],
  doctrines: readonly D124OpponentMode[],
  elapsedMs: number,
): D124ShowdownReport {
  const doctrineAggs: D124DoctrineAggregate[] = doctrines.map((doctrine, idx) => {
    const group = records.filter((r) => r.doctrine === doctrine);
    const bootSeed = 192_900_000 + idx * 101;
    const stanceTotals: Record<string, number> = {};
    for (const rec of group) {
      for (const [k, v] of Object.entries(rec.enemyStanceCounts)) {
        stanceTotals[k] = (stanceTotals[k] ?? 0) + v;
      }
    }
    return {
      doctrine,
      rank: 0,
      metadata: D124_DOCTRINE_METADATA[doctrine],
      seeds: group.map((r) => r.seed),
      survivalPct: summarizeWithBootstrap(group.map((r) => r.survivalPct), bootSeed + 1),
      permanentKia: summarizeWithBootstrap(group.map((r) => r.permanentKia), bootSeed + 2),
      bleedoutDeaths: summarizeWithBootstrap(group.map((r) => r.bleedoutDeaths), bootSeed + 3),
      nonEvacuatedWounded: summarizeWithBootstrap(
        group.map((r) => r.nonEvacuatedWounded),
        bootSeed + 4,
      ),
      totalPermanentLosses: summarizeWithBootstrap(
        group.map((r) => r.totalPermanentLosses),
        bootSeed + 5,
      ),
      rescuesRequired: summarizeWithBootstrap(group.map((r) => r.rescuesRequired), bootSeed + 6),
      rescuedCount: summarizeWithBootstrap(group.map((r) => r.rescuedCount), bootSeed + 7),
      evacuatedCount: summarizeWithBootstrap(group.map((r) => r.blueEvacuated), bootSeed + 8),
      refusalsTriggered: summarizeWithBootstrap(group.map((r) => r.refusalsTriggered), bootSeed + 9),
      refusalRatePct: summarizeWithBootstrap(group.map((r) => r.refusalRatePct), bootSeed + 10),
      enemySimDeaths: summarizeWithBootstrap(group.map((r) => r.enemySimDeaths), bootSeed + 11),
      peakEngagedCount: summarizeWithBootstrap(group.map((r) => r.peakEngagedCount), bootSeed + 12),
      enemyPressureIndex: summarizeWithBootstrap(
        group.map((r) => r.enemyPressureIndex),
        bootSeed + 13,
      ),
      supplyDeliveryRatio: summarizeWithBootstrap(
        group.map((r) => r.supplyDeliveryRatio),
        bootSeed + 14,
      ),
      bridgeDeadlocksTotal: group.reduce((a, r) => a + r.bridgeDeadlocks, 0),
      meanTickLatencyMs: summarizeWithBootstrap(
        group.map((r) => r.meanTickLatencyMs),
        bootSeed + 15,
      ),
      p95TickLatencyMs: summarizeWithBootstrap(
        group.map((r) => r.p95TickLatencyMs),
        bootSeed + 16,
      ),
      peakRssMb: round(Math.max(...group.map((r) => r.peakRssMb)), 2),
      totalViolations: group.reduce((a, r) => a + r.totalViolations, 0),
      enemyStanceCountsTotal: stanceTotals,
      records: group,
    };
  });

  doctrineAggs.sort((a, b) => {
    if (b.enemyPressureIndex.mean !== a.enemyPressureIndex.mean) {
      return b.enemyPressureIndex.mean - a.enemyPressureIndex.mean;
    }
    if (a.survivalPct.mean !== b.survivalPct.mean) {
      return a.survivalPct.mean - b.survivalPct.mean;
    }
    if (b.totalPermanentLosses.mean !== a.totalPermanentLosses.mean) {
      return b.totalPermanentLosses.mean - a.totalPermanentLosses.mean;
    }
    return a.doctrine.localeCompare(b.doctrine);
  });
  doctrineAggs.forEach((d, i) => {
    d.rank = i + 1;
  });

  const distinctPressures = new Set(doctrineAggs.map((d) => d.enemyPressureIndex.mean));
  const totalLiveSimTicks =
    doctrines.length * seeds.length * D124_DAYS_PER_CAMPAIGN * D124_TICKS_PER_DAY;

  return {
    delivery: 'D124',
    title: 'Long-Horizon (800-Tick/Day) Ashford Valley 4-Doctrine Nemesis Showdown',
    seedPartition: {
      min: D124_SEED_MIN,
      max: D124_SEED_MAX,
      sealedMin: D124_SEALED_MIN,
      pairedSeeds: [...seeds],
      astraForbiddenUntouched: true,
    },
    scale: {
      initialBlueRoster: D124_INITIAL_BLUE_ROSTER,
      initialEnemyPerDay: D124_INITIAL_ENEMY_PER_DAY,
      soldiersPerDay: D124_INITIAL_BLUE_ROSTER + D124_INITIAL_ENEMY_PER_DAY,
      daysPerCampaign: D124_DAYS_PER_CAMPAIGN,
      ticksPerDay: D124_TICKS_PER_DAY,
      doctrinesCount: doctrines.length,
      seedsCount: seeds.length,
      totalCampaigns: doctrines.length * seeds.length,
      totalCampaignDays: doctrines.length * seeds.length * D124_DAYS_PER_CAMPAIGN,
      totalLiveSimTicks,
      bootstrapResamples: D124_BOOTSTRAP_RESAMPLES,
    },
    pressureFormula:
      '0.50*((permanentKia+bleedoutDeaths+nonEvacuatedWounded)/600*100) + 0.30*(rescuesRequired/600*100) + 0.20*(refusalsTriggered/totalBlueDecisions*100)',
    distinctPressureCount: distinctPressures.size,
    doctrinesSeparated: distinctPressures.size > 1,
    rankings: doctrineAggs.map((d) => ({
      rank: d.rank,
      doctrine: d.doctrine,
      paramCount: d.metadata.paramCount,
      weightDigest: d.metadata.bundleWeightDigest,
      enemyPressureIndexMean: d.enemyPressureIndex.mean,
      survivalPctMean: d.survivalPct.mean,
      permanentKiaMean: d.permanentKia.mean,
      bleedoutDeathsMean: d.bleedoutDeaths.mean,
      nonEvacuatedWoundedMean: d.nonEvacuatedWounded.mean,
      totalPermanentLossesMean: d.totalPermanentLosses.mean,
      rescuesRequiredMean: d.rescuesRequired.mean,
      rescuedCountMean: d.rescuedCount.mean,
      refusalsTriggeredMean: d.refusalsTriggered.mean,
      enemySimDeathsMean: d.enemySimDeaths.mean,
      peakEngagedMean: d.peakEngagedCount.mean,
      supplyDeliveryRatioMean: d.supplyDeliveryRatio.mean,
    })),
    doctrines: doctrineAggs,
    records,
    totals: {
      totalLiveSimTicks,
      bridgeDeadlocks: records.reduce((a, r) => a + r.bridgeDeadlocks, 0),
      totalViolations: records.reduce((a, r) => a + r.totalViolations, 0),
      peakRssMb: round(Math.max(...records.map((r) => r.peakRssMb)), 2),
      elapsedMs: round(elapsedMs, 2),
    },
  };
}

export function runD124NemesisShowdown(
  seeds: readonly number[] = D124_PAIRED_SEEDS,
  doctrines: readonly D124OpponentMode[] = D124_ENEMY_DOCTRINES,
): D124ShowdownReport {
  const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const records: D124SeedDoctrineRecord[] = [];

  for (const doctrine of doctrines) {
    for (const seed of seeds) {
      const res = runD124LongHorizonCampaign({
        seed,
        opponentMode: doctrine,
        friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      });
      records.push(toD124SeedRecord(res));
    }
  }

  const elapsedMs =
    (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0;
  return buildD124ShowdownReport(records, seeds, doctrines, elapsedMs);
}
