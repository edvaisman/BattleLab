import { runD121Ashford8DayCampaign } from './campaign.js';
import { D121_DOCTRINE_METADATA, type D121DoctrineMetadata } from './neuralController.js';
import {
  D121_BOOTSTRAP_RESAMPLES,
  D121_DAYS_PER_CAMPAIGN,
  D121_ENEMY_DOCTRINES,
  D121_INITIAL_BLUE_ROSTER,
  D121_INITIAL_ENEMY_PER_DAY,
  D121_PAIRED_SEEDS,
  D121_SEALED_MIN,
  D121_SEED_MAX,
  D121_SEED_MIN,
  type D121CampaignResult,
  type D121OpponentMode,
} from './types.js';

export interface D121MetricSummary {
  mean: number;
  sd: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
}

export interface D121SeedDoctrineRecord {
  seed: number;
  scheduleDigest: string;
  doctrine: D121OpponentMode;
  survivalPct: number;
  finalBlueVeterans: number;
  permanentDeaths: number;
  rescuesRequired: number;
  rescuedCount: number;
  bleedoutDeaths: number;
  refusalsTriggered: number;
  totalBlueDecisions: number;
  refusalRatePct: number;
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

export interface D121DoctrineAggregate {
  doctrine: D121OpponentMode;
  rank: number;
  metadata: D121DoctrineMetadata;
  seeds: number[];
  survivalPct: D121MetricSummary;
  permanentDeaths: D121MetricSummary;
  rescuesRequired: D121MetricSummary;
  rescuedCount: D121MetricSummary;
  refusalsTriggered: D121MetricSummary;
  refusalRatePct: D121MetricSummary;
  enemyPressureIndex: D121MetricSummary;
  supplyDeliveryRatio: D121MetricSummary;
  bridgeDeadlocksTotal: number;
  meanTickLatencyMs: D121MetricSummary;
  p95TickLatencyMs: D121MetricSummary;
  peakRssMb: number;
  totalViolations: number;
  records: D121SeedDoctrineRecord[];
}

export interface D121ShowdownReport {
  delivery: 'D121';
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
    doctrinesCount: number;
    seedsCount: number;
    totalCampaigns: number;
    totalCampaignDays: number;
    bootstrapResamples: number;
  };
  pressureFormula: string;
  rankings: Array<{
    rank: number;
    doctrine: D121OpponentMode;
    paramCount: number;
    weightDigest: string;
    enemyPressureIndexMean: number;
    survivalPctMean: number;
    permanentDeathsMean: number;
    rescuesRequiredMean: number;
    refusalsTriggeredMean: number;
    supplyDeliveryRatioMean: number;
  }>;
  doctrines: D121DoctrineAggregate[];
  records: D121SeedDoctrineRecord[];
  totals: {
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

function summarizeWithBootstrap(values: number[], seed: number, resamples = D121_BOOTSTRAP_RESAMPLES): D121MetricSummary {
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
 *   50% normalized permanent casualties inflicted (deaths / initialBlue)
 *   30% normalized rescues required (totalDowns / initialBlue)
 *   20% normalized Blue refusal trigger rate (refusals / totalBlueDecisions)
 */
export function computeEnemyPressureIndex(
  permanentDeaths: number,
  rescuesRequired: number,
  refusalsTriggered: number,
  totalBlueDecisions: number,
  initialBlueRoster = D121_INITIAL_BLUE_ROSTER,
): number {
  const casualtyTerm = (permanentDeaths / Math.max(1, initialBlueRoster)) * 100 * 0.5;
  const rescueTerm = (rescuesRequired / Math.max(1, initialBlueRoster)) * 100 * 0.3;
  const refusalTerm = (refusalsTriggered / Math.max(1, totalBlueDecisions)) * 100 * 0.2;
  return round(casualtyTerm + rescueTerm + refusalTerm, 4);
}

function toSeedRecord(res: D121CampaignResult): D121SeedDoctrineRecord {
  const finalBlueVeterans = res.finalRoster.alive + res.finalRoster.evacuated;
  const permanentDeaths = res.initialBlueRoster - finalBlueVeterans;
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
    finalBlueVeterans,
    permanentDeaths,
    rescuesRequired,
    rescuedCount: res.totalRescues,
    bleedoutDeaths: res.totalBleedoutKia,
    refusalsTriggered: res.totalRefusals,
    totalBlueDecisions,
    refusalRatePct,
    enemyPressureIndex: computeEnemyPressureIndex(
      permanentDeaths,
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

export function runD121NemesisShowdown(
  seeds: readonly number[] = D121_PAIRED_SEEDS,
  doctrines: readonly D121OpponentMode[] = D121_ENEMY_DOCTRINES,
): D121ShowdownReport {
  const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const records: D121SeedDoctrineRecord[] = [];

  for (const doctrine of doctrines) {
    for (const seed of seeds) {
      const res = runD121Ashford8DayCampaign({
        seed,
        opponentMode: doctrine,
        friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      });
      records.push(toSeedRecord(res));
    }
  }

  const doctrineAggs: D121DoctrineAggregate[] = doctrines.map((doctrine, idx) => {
    const group = records.filter((r) => r.doctrine === doctrine);
    const bootSeed = 189_900_000 + idx * 101;
    return {
      doctrine,
      rank: 0,
      metadata: D121_DOCTRINE_METADATA[doctrine],
      seeds: group.map((r) => r.seed),
      survivalPct: summarizeWithBootstrap(group.map((r) => r.survivalPct), bootSeed + 1),
      permanentDeaths: summarizeWithBootstrap(group.map((r) => r.permanentDeaths), bootSeed + 2),
      rescuesRequired: summarizeWithBootstrap(group.map((r) => r.rescuesRequired), bootSeed + 3),
      rescuedCount: summarizeWithBootstrap(group.map((r) => r.rescuedCount), bootSeed + 4),
      refusalsTriggered: summarizeWithBootstrap(group.map((r) => r.refusalsTriggered), bootSeed + 5),
      refusalRatePct: summarizeWithBootstrap(group.map((r) => r.refusalRatePct), bootSeed + 6),
      enemyPressureIndex: summarizeWithBootstrap(group.map((r) => r.enemyPressureIndex), bootSeed + 7),
      supplyDeliveryRatio: summarizeWithBootstrap(group.map((r) => r.supplyDeliveryRatio), bootSeed + 8),
      bridgeDeadlocksTotal: group.reduce((a, r) => a + r.bridgeDeadlocks, 0),
      meanTickLatencyMs: summarizeWithBootstrap(group.map((r) => r.meanTickLatencyMs), bootSeed + 9),
      p95TickLatencyMs: summarizeWithBootstrap(group.map((r) => r.p95TickLatencyMs), bootSeed + 10),
      peakRssMb: round(Math.max(...group.map((r) => r.peakRssMb)), 2),
      totalViolations: group.reduce((a, r) => a + r.totalViolations, 0),
      records: group,
    };
  });

  // Sort by Enemy Pressure Index descending (Rank 1 = hardest pressure on Blue Combined-Ops)
  doctrineAggs.sort((a, b) => {
    if (b.enemyPressureIndex.mean !== a.enemyPressureIndex.mean) {
      return b.enemyPressureIndex.mean - a.enemyPressureIndex.mean;
    }
    if (a.survivalPct.mean !== b.survivalPct.mean) {
      return a.survivalPct.mean - b.survivalPct.mean;
    }
    return a.doctrine.localeCompare(b.doctrine);
  });
  doctrineAggs.forEach((d, i) => {
    d.rank = i + 1;
  });

  const elapsedMs = round(
    (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - t0,
    2,
  );

  return {
    delivery: 'D121',
    title: 'Cross-Doctrine 8-Day Ashford Valley Nemesis Showdown',
    seedPartition: {
      min: D121_SEED_MIN,
      max: D121_SEED_MAX,
      sealedMin: D121_SEALED_MIN,
      pairedSeeds: [...seeds],
      astraForbiddenUntouched: true,
    },
    scale: {
      initialBlueRoster: D121_INITIAL_BLUE_ROSTER,
      initialEnemyPerDay: D121_INITIAL_ENEMY_PER_DAY,
      soldiersPerDay: D121_INITIAL_BLUE_ROSTER + D121_INITIAL_ENEMY_PER_DAY,
      daysPerCampaign: D121_DAYS_PER_CAMPAIGN,
      doctrinesCount: doctrines.length,
      seedsCount: seeds.length,
      totalCampaigns: doctrines.length * seeds.length,
      totalCampaignDays: doctrines.length * seeds.length * D121_DAYS_PER_CAMPAIGN,
      bootstrapResamples: D121_BOOTSTRAP_RESAMPLES,
    },
    pressureFormula:
      '0.50*(permanentDeaths/1500*100) + 0.30*(rescuesRequired/1500*100) + 0.20*(refusalsTriggered/totalBlueDecisions*100)',
    rankings: doctrineAggs.map((d) => ({
      rank: d.rank,
      doctrine: d.doctrine,
      paramCount: d.metadata.paramCount,
      weightDigest: d.metadata.bundleWeightDigest,
      enemyPressureIndexMean: d.enemyPressureIndex.mean,
      survivalPctMean: d.survivalPct.mean,
      permanentDeathsMean: d.permanentDeaths.mean,
      rescuesRequiredMean: d.rescuesRequired.mean,
      refusalsTriggeredMean: d.refusalsTriggered.mean,
      supplyDeliveryRatioMean: d.supplyDeliveryRatio.mean,
    })),
    doctrines: doctrineAggs,
    records,
    totals: {
      bridgeDeadlocks: records.reduce((a, r) => a + r.bridgeDeadlocks, 0),
      totalViolations: records.reduce((a, r) => a + r.totalViolations, 0),
      peakRssMb: round(Math.max(...records.map((r) => r.peakRssMb)), 2),
      elapsedMs,
    },
  };
}
