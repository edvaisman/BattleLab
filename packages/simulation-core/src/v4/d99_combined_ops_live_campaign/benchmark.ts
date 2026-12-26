import { runD99CombinedOpsCampaign } from './campaign.js';
import {
  D99_DEV_SEEDS,
  D99_SEALED_SEEDS,
  D99_SEALED_MIN,
  D99_SEED_MAX,
  D99_SEED_MIN,
  type D99BenchmarkReport,
  type D99CampaignResult,
  type D99FriendlyOpsMode,
  type D99MatrixCellSummary,
  type D99OpponentMode,
  type D99SeedSplit,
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

function summarizeCell(
  split: D99SeedSplit,
  opponentMode: D99OpponentMode,
  friendlyOpsMode: D99FriendlyOpsMode,
  runs: D99CampaignResult[],
): D99MatrixCellSummary {
  const n = Math.max(1, runs.length);
  let survivalSum = 0;
  let aliveSum = 0;
  let killedSum = 0;
  let woundedSum = 0;
  let evacuatedSum = 0;
  let totalDowns = 0;
  let totalRescues = 0;
  let totalRefusals = 0;
  let totalDecisions = 0;
  let supplyRatioSum = 0;
  let maxRosterDrift = 0;
  let maxSupplyDrift = 0;
  let totalSimConservationViolations = 0;
  let totalTrueDeadViolations = 0;
  let totalNonFiniteViolations = 0;
  let totalOutOfBoundsViolations = 0;
  let totalFogLeakViolations = 0;
  let totalBridgeDeadlockTicks = 0;
  let repairsCompleted = 0;

  for (const r of runs) {
    survivalSum += r.veteranSurvivalRate;
    aliveSum += r.finalRoster.alive;
    killedSum += r.finalRoster.killed;
    woundedSum += r.finalRoster.wounded;
    evacuatedSum += r.finalRoster.evacuated;
    totalDowns += r.totalDowns;
    totalRescues += r.totalRescues;
    totalRefusals += r.totalRefusals;
    totalDecisions += r.totalDecisions;
    supplyRatioSum += r.supplyDeliveryRatio;
    if (r.maxRosterDrift > maxRosterDrift) maxRosterDrift = r.maxRosterDrift;
    if (r.maxSupplyDrift > maxSupplyDrift) maxSupplyDrift = r.maxSupplyDrift;
    totalSimConservationViolations += r.totalSimConservationViolations;
    totalTrueDeadViolations += r.totalTrueDeadViolations;
    totalNonFiniteViolations += r.totalNonFiniteViolations;
    totalOutOfBoundsViolations += r.totalOutOfBoundsViolations;
    totalFogLeakViolations += r.totalFogLeakViolations;
    totalBridgeDeadlockTicks += r.totalBridgeDeadlockTicks;
    if (r.bridgeRepairCompleted) repairsCompleted++;
  }

  return {
    split,
    opponentMode,
    friendlyOpsMode,
    runs: runs.length,
    meanVeteranSurvivalRate: Number((survivalSum / n).toFixed(4)),
    meanAlive: Number((aliveSum / n).toFixed(2)),
    meanKilled: Number((killedSum / n).toFixed(2)),
    meanWounded: Number((woundedSum / n).toFixed(2)),
    meanEvacuated: Number((evacuatedSum / n).toFixed(2)),
    totalDowns,
    totalRescues,
    totalRefusals,
    totalDecisions,
    meanSupplyDeliveryRatio: Number((supplyRatioSum / n).toFixed(4)),
    maxRosterDrift,
    maxSupplyDrift,
    totalSimConservationViolations,
    totalTrueDeadViolations,
    totalNonFiniteViolations,
    totalOutOfBoundsViolations,
    totalFogLeakViolations,
    totalBridgeDeadlockTicks,
    bridgeRepairCompletionRate: Number((repairsCompleted / n).toFixed(4)),
    cellDigest: fnv1aHex(runs.map((r) => r.campaignDigest).join(',')),
  };
}

export function runD99BenchmarkMatrix(
  devSeeds: readonly number[] = D99_DEV_SEEDS,
  sealedSeeds: readonly number[] = D99_SEALED_SEEDS,
): D99BenchmarkReport {
  const opponents: readonly D99OpponentMode[] = ['rules_baseline', 'neural_nemesis'];
  const friendlyModes: readonly D99FriendlyOpsMode[] = [
    'rules_gate_no_rescue',
    'mlp_v4_plus_rescue_logistics',
  ];
  const splits: Array<{ split: D99SeedSplit; seeds: readonly number[] }> = [
    { split: 'dev', seeds: devSeeds },
    { split: 'sealed', seeds: sealedSeeds },
  ];

  const allRuns: D99CampaignResult[] = [];
  const matrixSummary: D99MatrixCellSummary[] = [];

  for (const { split, seeds } of splits) {
    for (const opponentMode of opponents) {
      for (const friendlyOpsMode of friendlyModes) {
        const cellRuns: D99CampaignResult[] = [];
        for (const seed of seeds) {
          const res = runD99CombinedOpsCampaign({
            seed,
            opponentMode,
            friendlyOpsMode,
          });
          cellRuns.push(res);
          allRuns.push(res);
        }
        matrixSummary.push(summarizeCell(split, opponentMode, friendlyOpsMode, cellRuns));
      }
    }
  }

  const getRate = (
    split: D99SeedSplit,
    opponentMode: D99OpponentMode,
    friendlyOpsMode: D99FriendlyOpsMode,
  ): number =>
    matrixSummary.find(
      (c) =>
        c.split === split &&
        c.opponentMode === opponentMode &&
        c.friendlyOpsMode === friendlyOpsMode,
    )?.meanVeteranSurvivalRate ?? 0;

  return {
    seedPartition: {
      min: D99_SEED_MIN,
      max: D99_SEED_MAX,
      sealedMin: D99_SEALED_MIN,
    },
    devSeeds: [...devSeeds],
    sealedSeeds: [...sealedSeeds],
    matrixSummary,
    survivalLift: {
      devVsRulesBaselinePp: Number(
        (
          (getRate('dev', 'rules_baseline', 'mlp_v4_plus_rescue_logistics') -
            getRate('dev', 'rules_baseline', 'rules_gate_no_rescue')) *
          100
        ).toFixed(2),
      ),
      devVsNeuralNemesisPp: Number(
        (
          (getRate('dev', 'neural_nemesis', 'mlp_v4_plus_rescue_logistics') -
            getRate('dev', 'neural_nemesis', 'rules_gate_no_rescue')) *
          100
        ).toFixed(2),
      ),
      sealedVsRulesBaselinePp: Number(
        (
          (getRate('sealed', 'rules_baseline', 'mlp_v4_plus_rescue_logistics') -
            getRate('sealed', 'rules_baseline', 'rules_gate_no_rescue')) *
          100
        ).toFixed(2),
      ),
      sealedVsNeuralNemesisPp: Number(
        (
          (getRate('sealed', 'neural_nemesis', 'mlp_v4_plus_rescue_logistics') -
            getRate('sealed', 'neural_nemesis', 'rules_gate_no_rescue')) *
          100
        ).toFixed(2),
      ),
    },
    runs: allRuns,
  };
}
