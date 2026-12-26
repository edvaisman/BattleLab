import {
  D132_ABLATION_CONFIG_MAP,
  D132_DAYS_PER_CAMPAIGN,
  D132_INITIAL_BLUE_ROSTER,
  D132_INITIAL_ENEMY_PER_DAY,
  D132_TICKS_PER_DAY,
  D132_V3_NEMESIS_EXPECTED_DIGEST,
  D132_V3_NEMESIS_EXPECTED_PARAMS,
  type D132AblationConfigId,
  type D132CampaignResult,
} from './types.js';

export interface D132SeedConfigRecord {
  seed: number;
  configId: D132AblationConfigId;
  enableRefusalGate: boolean;
  enableRescue: boolean;
  enableBridgeArbitration: boolean;
  nemesisWeightDigest: string;
  nemesisParamCount: number;
  survivalPct: number;
  trueBlueVeteranSurvivors: number;
  totalPermanentLosses: number;
  permanentKia: number;
  bleedoutDeaths: number;
  nonEvacuatedWounded: number;
  downs: number;
  rescuesCompleted: number;
  evacuationsCompleted: number;
  rescuesAndEvacTotal: number;
  rescueRate: number;
  refusalsTriggered: number;
  totalDecisions: number;
  bridgeDeadlocks: number;
  bridgeRepairCompleted: boolean;
  supplyDeliveryRatio: number;
  enemyKia: number;
  exchangeRatio: number;
  peakEngagedCount: number;
  elapsedMs: number;
  meanTickMs: number;
  p95TickMs: number;
  peakRssMb: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalViolations: number;
  campaignDigest: string;
}

export function toD132SeedRecord(r: D132CampaignResult): D132SeedConfigRecord {
  const totalViolations =
    r.totalSimConservationViolations +
    r.totalTrueDeadViolations +
    r.totalNonFiniteViolations +
    r.totalOutOfBoundsViolations +
    r.totalFogLeakViolations +
    r.maxRosterDrift +
    r.maxSupplyDrift;

  return {
    seed: r.seed,
    configId: r.configId,
    enableRefusalGate: r.flags.enableRefusalGate,
    enableRescue: r.flags.enableRescue,
    enableBridgeArbitration: r.flags.enableBridgeArbitration,
    nemesisWeightDigest: r.nemesisWeightDigest,
    nemesisParamCount: r.nemesisParamCount,
    survivalPct: r.veteranSurvivalPct,
    trueBlueVeteranSurvivors: r.finalRoster.trueBlueVeteranSurvivors,
    totalPermanentLosses: r.totalPermanentLosses,
    permanentKia: r.totalPermanentKia,
    bleedoutDeaths: r.totalBleedoutDeaths,
    nonEvacuatedWounded: r.totalNonEvacuatedWounded,
    downs: r.totalDowns,
    rescuesCompleted: r.totalRescues,
    evacuationsCompleted: r.totalEvacuations,
    rescuesAndEvacTotal: r.totalRescuesAndEvacuations,
    rescueRate: r.rescueRate,
    refusalsTriggered: r.totalRefusals,
    totalDecisions: r.totalDecisions,
    bridgeDeadlocks: r.totalBridgeDeadlockTicks,
    bridgeRepairCompleted: r.bridgeRepairCompleted,
    supplyDeliveryRatio: r.supplyDeliveryRatio,
    enemyKia: r.totalEnemySimDeaths,
    exchangeRatio: r.exchangeRatio,
    peakEngagedCount: r.peakEngagedCount,
    elapsedMs: r.elapsedMs,
    meanTickMs: r.meanTickMs,
    p95TickMs: r.p95TickMs,
    peakRssMb: r.peakRssMb,
    maxRosterDrift: r.maxRosterDrift,
    maxSupplyDrift: r.maxSupplyDrift,
    totalViolations,
    campaignDigest: r.campaignDigest,
  };
}

export interface D132MetricStats {
  mean: number;
  sd: number;
  min: number;
  max: number;
}

function stats(vals: number[], decimals = 2): D132MetricStats {
  if (vals.length === 0) return { mean: 0, sd: 0, min: 0, max: 0 };
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  const sd = Math.sqrt(variance);
  const f = (x: number) => Number(x.toFixed(decimals));
  return {
    mean: f(mean),
    sd: f(sd),
    min: f(Math.min(...vals)),
    max: f(Math.max(...vals)),
  };
}

export interface D132ConfigAggregate {
  configId: D132AblationConfigId;
  label: string;
  enableRefusalGate: boolean;
  enableRescue: boolean;
  enableBridgeArbitration: boolean;
  seedCount: number;
  survivalPct: D132MetricStats;
  totalPermanentLosses: D132MetricStats;
  permanentKia: D132MetricStats;
  bleedoutDeaths: D132MetricStats;
  nonEvacuatedWounded: D132MetricStats;
  rescuesCompleted: D132MetricStats;
  evacuationsCompleted: D132MetricStats;
  rescuesAndEvacTotal: D132MetricStats;
  refusalsTriggered: D132MetricStats;
  bridgeDeadlocks: D132MetricStats;
  supplyDeliveryRatio: D132MetricStats;
  enemyKia: D132MetricStats;
  exchangeRatio: D132MetricStats;
  meanTickMs: number;
  p95TickMs: number;
  elapsedMsMean: number;
  peakRssMb: number;
  totalViolations: number;
}

export interface D132MarginalLift {
  subsystem: string;
  ablatedConfigId: D132AblationConfigId;
  survivalPctLift: number;
  totalLossesDelta: number;
  permanentKiaDelta: number;
  bleedoutDeathsDelta: number;
  nonEvacuatedWoundedDelta: number;
  rescuesCompletedDelta: number;
  refusalsTriggeredDelta: number;
  bridgeDeadlocksDelta: number;
  supplyDeliveryRatioLift: number;
  enemyKiaDelta: number;
  exchangeRatioLift: number;
}

export interface D132SynergyResidual {
  totalLiftFullMinusBaseline: {
    survivalPct: number;
    totalLosses: number;
    permanentKia: number;
    bleedoutDeaths: number;
    nonEvacuatedWounded: number;
    rescuesCompleted: number;
    bridgeDeadlocks: number;
    supplyDeliveryRatio: number;
    enemyKia: number;
    exchangeRatio: number;
  };
  sumOfMarginals: {
    survivalPct: number;
    totalLosses: number;
    permanentKia: number;
    bleedoutDeaths: number;
    nonEvacuatedWounded: number;
    rescuesCompleted: number;
    bridgeDeadlocks: number;
    supplyDeliveryRatio: number;
    enemyKia: number;
    exchangeRatio: number;
  };
  residual: {
    survivalPct: number;
    totalLosses: number;
    permanentKia: number;
    bleedoutDeaths: number;
    nonEvacuatedWounded: number;
    rescuesCompleted: number;
    bridgeDeadlocks: number;
    supplyDeliveryRatio: number;
    enemyKia: number;
    exchangeRatio: number;
  };
}

export interface D132AblationReport {
  delivery: 'D132';
  title: string;
  nemesis: {
    doctrine: 'attention_memory_v3';
    paramCount: number;
    weightDigest: string;
  };
  scale: {
    bluePerCampaign: number;
    enemyPerDay: number;
    soldiersPerDay: number;
    daysPerCampaign: number;
    ticksPerDay: number;
    configs: number;
    pairedSeeds: number;
    totalCampaigns: number;
    totalBattleDays: number;
    totalLiveSimTicks: number;
  };
  seeds: readonly number[];
  configs: D132ConfigAggregate[];
  marginalLifts: D132MarginalLift[];
  synergyResidual: D132SynergyResidual;
  records: D132SeedConfigRecord[];
  totals: {
    totalLiveSimTicks: number;
    totalViolations: number;
    elapsedMs: number;
    peakRssMb: number;
  };
}

function round(v: number, decimals = 4): number {
  return Number(v.toFixed(decimals));
}

export function buildD132AblationReport(
  records: D132SeedConfigRecord[],
  seeds: readonly number[],
  configOrder: readonly D132AblationConfigId[],
  elapsedMs: number,
): D132AblationReport {
  const byConfig = new Map<D132AblationConfigId, D132ConfigAggregate>();
  const configAggs: D132ConfigAggregate[] = [];

  for (const cid of configOrder) {
    const spec = D132_ABLATION_CONFIG_MAP[cid];
    const recs = records.filter((r) => r.configId === cid);
    const agg: D132ConfigAggregate = {
      configId: cid,
      label: spec.label,
      enableRefusalGate: spec.enableRefusalGate,
      enableRescue: spec.enableRescue,
      enableBridgeArbitration: spec.enableBridgeArbitration,
      seedCount: recs.length,
      survivalPct: stats(recs.map((r) => r.survivalPct), 2),
      totalPermanentLosses: stats(recs.map((r) => r.totalPermanentLosses), 2),
      permanentKia: stats(recs.map((r) => r.permanentKia), 2),
      bleedoutDeaths: stats(recs.map((r) => r.bleedoutDeaths), 2),
      nonEvacuatedWounded: stats(recs.map((r) => r.nonEvacuatedWounded), 2),
      rescuesCompleted: stats(recs.map((r) => r.rescuesCompleted), 2),
      evacuationsCompleted: stats(recs.map((r) => r.evacuationsCompleted), 2),
      rescuesAndEvacTotal: stats(recs.map((r) => r.rescuesAndEvacTotal), 2),
      refusalsTriggered: stats(recs.map((r) => r.refusalsTriggered), 2),
      bridgeDeadlocks: stats(recs.map((r) => r.bridgeDeadlocks), 2),
      supplyDeliveryRatio: stats(recs.map((r) => r.supplyDeliveryRatio), 4),
      enemyKia: stats(recs.map((r) => r.enemyKia), 2),
      exchangeRatio: stats(recs.map((r) => r.exchangeRatio), 4),
      meanTickMs: round(
        recs.reduce((a, b) => a + b.meanTickMs, 0) / Math.max(1, recs.length),
        3,
      ),
      p95TickMs: round(
        recs.reduce((a, b) => a + b.p95TickMs, 0) / Math.max(1, recs.length),
        3,
      ),
      elapsedMsMean: round(
        recs.reduce((a, b) => a + b.elapsedMs, 0) / Math.max(1, recs.length),
        2,
      ),
      peakRssMb: round(Math.max(0, ...recs.map((r) => r.peakRssMb)), 2),
      totalViolations: recs.reduce((a, b) => a + b.totalViolations, 0),
    };
    byConfig.set(cid, agg);
    configAggs.push(agg);
  }

  const full = byConfig.get('full_combined_ops')!;
  const base = byConfig.get('baseline_none')!;
  const makeLift = (subsystem: string, ablatedConfigId: D132AblationConfigId): D132MarginalLift => {
    const ab = byConfig.get(ablatedConfigId)!;
    return {
      subsystem,
      ablatedConfigId,
      survivalPctLift: round(full.survivalPct.mean - ab.survivalPct.mean, 2),
      totalLossesDelta: round(full.totalPermanentLosses.mean - ab.totalPermanentLosses.mean, 2),
      permanentKiaDelta: round(full.permanentKia.mean - ab.permanentKia.mean, 2),
      bleedoutDeathsDelta: round(full.bleedoutDeaths.mean - ab.bleedoutDeaths.mean, 2),
      nonEvacuatedWoundedDelta: round(full.nonEvacuatedWounded.mean - ab.nonEvacuatedWounded.mean, 2),
      rescuesCompletedDelta: round(full.rescuesCompleted.mean - ab.rescuesCompleted.mean, 2),
      refusalsTriggeredDelta: round(full.refusalsTriggered.mean - ab.refusalsTriggered.mean, 2),
      bridgeDeadlocksDelta: round(full.bridgeDeadlocks.mean - ab.bridgeDeadlocks.mean, 2),
      supplyDeliveryRatioLift: round(full.supplyDeliveryRatio.mean - ab.supplyDeliveryRatio.mean, 4),
      enemyKiaDelta: round(full.enemyKia.mean - ab.enemyKia.mean, 2),
      exchangeRatioLift: round(full.exchangeRatio.mean - ab.exchangeRatio.mean, 4),
    };
  };

  const marginalLifts: D132MarginalLift[] = [
    makeLift('MLP v4 Refusal Gate', 'ablate_no_refusal'),
    makeLift('Medic Rescue', 'ablate_no_rescue'),
    makeLift('Bidirectional Bridge Arbitration', 'ablate_no_bridge'),
  ];

  const sumOf = (fn: (m: D132MarginalLift) => number, decimals = 2) =>
    round(marginalLifts.reduce((acc, m) => acc + fn(m), 0), decimals);

  const totalLift = {
    survivalPct: round(full.survivalPct.mean - base.survivalPct.mean, 2),
    totalLosses: round(full.totalPermanentLosses.mean - base.totalPermanentLosses.mean, 2),
    permanentKia: round(full.permanentKia.mean - base.permanentKia.mean, 2),
    bleedoutDeaths: round(full.bleedoutDeaths.mean - base.bleedoutDeaths.mean, 2),
    nonEvacuatedWounded: round(full.nonEvacuatedWounded.mean - base.nonEvacuatedWounded.mean, 2),
    rescuesCompleted: round(full.rescuesCompleted.mean - base.rescuesCompleted.mean, 2),
    bridgeDeadlocks: round(full.bridgeDeadlocks.mean - base.bridgeDeadlocks.mean, 2),
    supplyDeliveryRatio: round(full.supplyDeliveryRatio.mean - base.supplyDeliveryRatio.mean, 4),
    enemyKia: round(full.enemyKia.mean - base.enemyKia.mean, 2),
    exchangeRatio: round(full.exchangeRatio.mean - base.exchangeRatio.mean, 4),
  };

  const sumMarginals = {
    survivalPct: sumOf((m) => m.survivalPctLift, 2),
    totalLosses: sumOf((m) => m.totalLossesDelta, 2),
    permanentKia: sumOf((m) => m.permanentKiaDelta, 2),
    bleedoutDeaths: sumOf((m) => m.bleedoutDeathsDelta, 2),
    nonEvacuatedWounded: sumOf((m) => m.nonEvacuatedWoundedDelta, 2),
    rescuesCompleted: sumOf((m) => m.rescuesCompletedDelta, 2),
    bridgeDeadlocks: sumOf((m) => m.bridgeDeadlocksDelta, 2),
    supplyDeliveryRatio: sumOf((m) => m.supplyDeliveryRatioLift, 4),
    enemyKia: sumOf((m) => m.enemyKiaDelta, 2),
    exchangeRatio: sumOf((m) => m.exchangeRatioLift, 4),
  };

  const residual = {
    survivalPct: round(totalLift.survivalPct - sumMarginals.survivalPct, 2),
    totalLosses: round(totalLift.totalLosses - sumMarginals.totalLosses, 2),
    permanentKia: round(totalLift.permanentKia - sumMarginals.permanentKia, 2),
    bleedoutDeaths: round(totalLift.bleedoutDeaths - sumMarginals.bleedoutDeaths, 2),
    nonEvacuatedWounded: round(totalLift.nonEvacuatedWounded - sumMarginals.nonEvacuatedWounded, 2),
    rescuesCompleted: round(totalLift.rescuesCompleted - sumMarginals.rescuesCompleted, 2),
    bridgeDeadlocks: round(totalLift.bridgeDeadlocks - sumMarginals.bridgeDeadlocks, 2),
    supplyDeliveryRatio: round(totalLift.supplyDeliveryRatio - sumMarginals.supplyDeliveryRatio, 4),
    enemyKia: round(totalLift.enemyKia - sumMarginals.enemyKia, 2),
    exchangeRatio: round(totalLift.exchangeRatio - sumMarginals.exchangeRatio, 4),
  };

  const totalCampaigns = configOrder.length * seeds.length;
  const totalBattleDays = totalCampaigns * D132_DAYS_PER_CAMPAIGN;
  const totalLiveSimTicks = totalBattleDays * D132_TICKS_PER_DAY;

  return {
    delivery: 'D132',
    title: 'Bicentennial 10,000-Soldier Division-Scale (400-Tick/Day) Combined-Ops Subsystem Ablation vs attention_memory_v3 Nemesis',
    nemesis: {
      doctrine: 'attention_memory_v3',
      paramCount: D132_V3_NEMESIS_EXPECTED_PARAMS,
      weightDigest: D132_V3_NEMESIS_EXPECTED_DIGEST,
    },
    scale: {
      bluePerCampaign: D132_INITIAL_BLUE_ROSTER,
      enemyPerDay: D132_INITIAL_ENEMY_PER_DAY,
      soldiersPerDay: D132_INITIAL_BLUE_ROSTER + D132_INITIAL_ENEMY_PER_DAY,
      daysPerCampaign: D132_DAYS_PER_CAMPAIGN,
      ticksPerDay: D132_TICKS_PER_DAY,
      configs: configOrder.length,
      pairedSeeds: seeds.length,
      totalCampaigns,
      totalBattleDays,
      totalLiveSimTicks,
    },
    seeds,
    configs: configAggs,
    marginalLifts,
    synergyResidual: {
      totalLiftFullMinusBaseline: totalLift,
      sumOfMarginals: sumMarginals,
      residual,
    },
    records,
    totals: {
      totalLiveSimTicks,
      totalViolations: records.reduce((a, b) => a + b.totalViolations, 0),
      elapsedMs: round(elapsedMs, 2),
      peakRssMb: round(Math.max(0, ...records.map((r) => r.peakRssMb)), 2),
    },
  };
}
