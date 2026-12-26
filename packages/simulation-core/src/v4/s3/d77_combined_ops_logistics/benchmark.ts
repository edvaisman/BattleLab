import { runCombinedOpsTheater } from './theater.js';
import type { TheaterMetrics, TheaterMode } from './types.js';

export const D77_DEV_SEEDS: readonly number[] = Object.freeze([
  145000001,
  145000002,
  145000003,
  145000004,
  145000005,
  145000006,
  145000007,
  145000008,
  145000009,
  145000010,
]);

export const D77_SEALED_SEEDS: readonly number[] = Object.freeze([
  145850001,
  145850002,
  145850003,
  145850004,
  145850005,
  145850006,
]);

export interface SplitSummary {
  split: 'dev' | 'sealed';
  mode: TheaterMode;
  runs: number;
  meanSupplyThroughput: number;
  meanSupplyDeliveryRatio: number;
  meanStarvationRate: number;
  headOnDeadlockRate: number;
  meanDeadlockTicks: number;
  totalDeadlockTicks: number;
  bridgeRepairCompletion: number;
  convoyRecoveryCompletion: number;
  maxConservationDrift: number;
  meanWaitTicks: number;
  meanOpposingConflicts: number;
  totalWaveSwitches: number;
  totalStarvationSwitches: number;
  totalFordDiversions: number;
  meanEngineerWorkTicks: number;
  meanEngineerThreatTicks: number;
  meanEngineerInterrupts: number;
  deterministicReplayPassRate: number;
}

export interface D77BenchmarkReport {
  delivery: string;
  baseCommit: string;
  seedAllocation: {
    allocatedRange: [number, number];
    devRange: [number, number];
    sealedRange: [number, number];
    devSeeds: number[];
    sealedSeeds: number[];
  };
  processEnvFlagsAdded: 0;
  summaries: {
    devNaive: SplitSummary;
    devCombinedOps: SplitSummary;
    sealedNaive: SplitSummary;
    sealedCombinedOps: SplitSummary;
  };
  perRun: {
    dev: { naive: TheaterMetrics[]; combined: TheaterMetrics[] };
    sealed: { naive: TheaterMetrics[]; combined: TheaterMetrics[] };
  };
  deterministicReplayVerified: boolean;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(4));
}

function summarize(
  split: 'dev' | 'sealed',
  mode: TheaterMode,
  runs: TheaterMetrics[],
  replayMatches: boolean[],
): SplitSummary {
  return {
    split,
    mode,
    runs: runs.length,
    meanSupplyThroughput: mean(runs.map((r) => r.supplyThroughput)),
    meanSupplyDeliveryRatio: mean(runs.map((r) => r.supplyDeliveryRatio)),
    meanStarvationRate: mean(runs.map((r) => r.starvationRate)),
    headOnDeadlockRate: mean(runs.map((r) => r.headOnDeadlockRate)),
    meanDeadlockTicks: mean(runs.map((r) => r.headOnDeadlockTicks)),
    totalDeadlockTicks: runs.reduce((a, r) => a + r.headOnDeadlockTicks, 0),
    bridgeRepairCompletion: mean(runs.map((r) => r.bridgeRepairCompletion)),
    convoyRecoveryCompletion: mean(runs.map((r) => r.convoyRecoveryCompletion)),
    maxConservationDrift: Math.max(...runs.map((r) => r.conservationDrift), 0),
    meanWaitTicks: mean(runs.map((r) => r.meanWaitTicks)),
    meanOpposingConflicts: mean(runs.map((r) => r.opposingMouthConflicts)),
    totalWaveSwitches: runs.reduce((a, r) => a + r.waveSwitches, 0),
    totalStarvationSwitches: runs.reduce((a, r) => a + r.starvationSwitches, 0),
    totalFordDiversions: runs.reduce((a, r) => a + r.fordDiversions, 0),
    meanEngineerWorkTicks: mean(runs.map((r) => r.engineerWorkTicks)),
    meanEngineerThreatTicks: mean(runs.map((r) => r.engineerThreatTicks)),
    meanEngineerInterrupts: mean(runs.map((r) => r.engineerInterrupts)),
    deterministicReplayPassRate: mean(replayMatches.map((ok) => (ok ? 1 : 0))),
  };
}

export function runD77Benchmark(): D77BenchmarkReport {
  const devNaive: TheaterMetrics[] = [];
  const devCombined: TheaterMetrics[] = [];
  const sealedNaive: TheaterMetrics[] = [];
  const sealedCombined: TheaterMetrics[] = [];
  const devNaiveReplay: boolean[] = [];
  const devCombinedReplay: boolean[] = [];
  const sealedNaiveReplay: boolean[] = [];
  const sealedCombinedReplay: boolean[] = [];

  for (const seed of D77_DEV_SEEDS) {
    const n1 = runCombinedOpsTheater(seed, 'naive_baseline').metrics;
    const n2 = runCombinedOpsTheater(seed, 'naive_baseline').metrics;
    devNaive.push(n1);
    devNaiveReplay.push(n1.digest === n2.digest);

    const c1 = runCombinedOpsTheater(seed, 'combined_ops_v4').metrics;
    const c2 = runCombinedOpsTheater(seed, 'combined_ops_v4').metrics;
    devCombined.push(c1);
    devCombinedReplay.push(c1.digest === c2.digest);
  }

  for (const seed of D77_SEALED_SEEDS) {
    const n1 = runCombinedOpsTheater(seed, 'naive_baseline').metrics;
    const n2 = runCombinedOpsTheater(seed, 'naive_baseline').metrics;
    sealedNaive.push(n1);
    sealedNaiveReplay.push(n1.digest === n2.digest);

    const c1 = runCombinedOpsTheater(seed, 'combined_ops_v4').metrics;
    const c2 = runCombinedOpsTheater(seed, 'combined_ops_v4').metrics;
    sealedCombined.push(c1);
    sealedCombinedReplay.push(c1.digest === c2.digest);
  }

  const allReplaysOk = [
    ...devNaiveReplay,
    ...devCombinedReplay,
    ...sealedNaiveReplay,
    ...sealedCombinedReplay,
  ].every(Boolean);

  return {
    delivery: '77-combined-ops-bridge-logistics',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedAllocation: {
      allocatedRange: [145000000, 145999999],
      devRange: [145000000, 145849999],
      sealedRange: [145850000, 145999999],
      devSeeds: [...D77_DEV_SEEDS],
      sealedSeeds: [...D77_SEALED_SEEDS],
    },
    processEnvFlagsAdded: 0,
    summaries: {
      devNaive: summarize('dev', 'naive_baseline', devNaive, devNaiveReplay),
      devCombinedOps: summarize('dev', 'combined_ops_v4', devCombined, devCombinedReplay),
      sealedNaive: summarize('sealed', 'naive_baseline', sealedNaive, sealedNaiveReplay),
      sealedCombinedOps: summarize('sealed', 'combined_ops_v4', sealedCombined, sealedCombinedReplay),
    },
    perRun: {
      dev: { naive: devNaive, combined: devCombined },
      sealed: { naive: sealedNaive, combined: sealedCombined },
    },
    deterministicReplayVerified: allReplaysOk,
  };
}
