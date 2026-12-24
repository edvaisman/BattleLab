import { runD105Division10kCampaign } from './campaign.js';
import {
  D105_DEV_SEEDS,
  D105_INITIAL_BLUE_ROSTER,
  D105_INITIAL_ENEMY_PER_DAY,
  D105_SEALED_MIN,
  D105_SEALED_SEEDS,
  D105_SEED_MAX,
  D105_SEED_MIN,
  D105_TOTAL_DIVISION_SOLDIERS,
  type D105BenchmarkReport,
  type D105CampaignResult,
  type D105FriendlyOpsMode,
  type D105MatrixCellSummary,
  type D105OpponentMode,
  type D105SeedSplit,
  type D105StructuredCloneParityResult,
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
  split: D105SeedSplit,
  opponentMode: D105OpponentMode,
  friendlyOpsMode: D105FriendlyOpsMode,
  runs: D105CampaignResult[],
): D105MatrixCellSummary {
  const n = Math.max(1, runs.length);
  const sum = (fn: (r: D105CampaignResult) => number) => runs.reduce((a, r) => a + fn(r), 0);
  const max = (fn: (r: D105CampaignResult) => number) => runs.reduce((a, r) => Math.max(a, fn(r)), 0);

  return {
    split,
    opponentMode,
    friendlyOpsMode,
    runs: runs.length,
    peakTotalSoldiersOnField: max((r) => r.peakTotalSoldiersOnField),
    meanVeteranSurvivalRate: Number((sum((r) => r.veteranSurvivalRate) / n).toFixed(4)),
    meanAlive: Number((sum((r) => r.finalRoster.alive) / n).toFixed(2)),
    meanKilled: Number((sum((r) => r.finalRoster.killed) / n).toFixed(2)),
    meanWounded: Number((sum((r) => r.finalRoster.wounded) / n).toFixed(2)),
    meanEvacuated: Number((sum((r) => r.finalRoster.evacuated) / n).toFixed(2)),
    totalDowns: sum((r) => r.totalDowns),
    totalRescues: sum((r) => r.totalRescues),
    totalRefusals: sum((r) => r.totalRefusals),
    totalDecisions: sum((r) => r.totalDecisions),
    meanSupplyDeliveryRatio: Number((sum((r) => r.supplyDeliveryRatio) / n).toFixed(4)),
    maxRosterDrift: max((r) => r.maxRosterDrift),
    maxSupplyDrift: max((r) => r.maxSupplyDrift),
    totalSimConservationViolations: sum((r) => r.totalSimConservationViolations),
    totalTrueDeadViolations: sum((r) => r.totalTrueDeadViolations),
    totalNonFiniteViolations: sum((r) => r.totalNonFiniteViolations),
    totalOutOfBoundsViolations: sum((r) => r.totalOutOfBoundsViolations),
    totalFogLeakViolations: sum((r) => r.totalFogLeakViolations),
    totalBridgeDeadlockTicks: sum((r) => r.totalBridgeDeadlockTicks),
    bridgeRepairCompletionRate: Number((sum((r) => (r.bridgeRepairCompleted ? 1 : 0)) / n).toFixed(4)),
    meanCampaignElapsedMs: Number((sum((r) => r.elapsedMs) / n).toFixed(2)),
    meanTickMs: Number((sum((r) => r.meanTickMs) / n).toFixed(3)),
    maxTickMs: Number(max((r) => r.maxTickMs).toFixed(3)),
    peakRssBytes: max((r) => r.peakRssBytes),
    cellDigest: fnv1aHex(runs.map((r) => r.campaignDigest).join('|')),
  };
}

export function verifyD105StructuredCloneParity(
  seed = D105_DEV_SEEDS[0],
  opponentMode: D105OpponentMode = 'neural_nemesis',
  friendlyOpsMode: D105FriendlyOpsMode = 'mlp_v4_plus_rescue_logistics',
): D105StructuredCloneParityResult {
  const direct = runD105Division10kCampaign({
    seed,
    opponentMode,
    friendlyOpsMode,
    useStructuredCloneHandoff: false,
  });
  const cloned = runD105Division10kCampaign({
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

export function runD105BenchmarkMatrix(
  devSeeds: readonly number[] = D105_DEV_SEEDS,
  sealedSeeds: readonly number[] = D105_SEALED_SEEDS,
): D105BenchmarkReport {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const opponentModes: readonly D105OpponentMode[] = ['neural_nemesis'];
  const friendlyModes: readonly D105FriendlyOpsMode[] = [
    'rules_gate_no_rescue',
    'mlp_v4_plus_rescue_logistics',
  ];

  const runs: D105CampaignResult[] = [];
  const matrixSummary: D105MatrixCellSummary[] = [];

  const runSplit = (split: D105SeedSplit, seeds: readonly number[]) => {
    for (const opponentMode of opponentModes) {
      for (const friendlyOpsMode of friendlyModes) {
        const cellRuns: D105CampaignResult[] = [];
        for (const seed of seeds) {
          const res = runD105Division10kCampaign({ seed, opponentMode, friendlyOpsMode });
          runs.push(res);
          cellRuns.push(res);
        }
        matrixSummary.push(summarizeCell(split, opponentMode, friendlyOpsMode, cellRuns));
      }
    }
  };

  runSplit('dev', devSeeds);
  runSplit('sealed', sealedSeeds);

  const findSurvival = (
    split: D105SeedSplit,
    opponentMode: D105OpponentMode,
    friendlyOpsMode: D105FriendlyOpsMode,
  ): number => {
    const cell = matrixSummary.find(
      (c) =>
        c.split === split &&
        c.opponentMode === opponentMode &&
        c.friendlyOpsMode === friendlyOpsMode,
    );
    return cell ? cell.meanVeteranSurvivalRate : 0;
  };

  const pp = (a: number, b: number) => Number(((a - b) * 100).toFixed(2));
  const structuredCloneParity = verifyD105StructuredCloneParity(
    devSeeds[0] ?? D105_DEV_SEEDS[0],
    'neural_nemesis',
    'mlp_v4_plus_rescue_logistics',
  );

  const peakRssBytes = runs.reduce((m, r) => Math.max(m, r.peakRssBytes), 0);
  const peakHeapUsedBytes = runs.reduce((m, r) => Math.max(m, r.peakHeapUsedBytes), 0);
  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    seedPartition: {
      min: D105_SEED_MIN,
      max: D105_SEED_MAX,
      sealedMin: D105_SEALED_MIN,
    },
    scale: {
      initialBlueRoster: D105_INITIAL_BLUE_ROSTER,
      enemyPerDay: D105_INITIAL_ENEMY_PER_DAY,
      totalDivisionSoldiers: D105_TOTAL_DIVISION_SOLDIERS,
    },
    devSeeds: [...devSeeds],
    sealedSeeds: [...sealedSeeds],
    matrixSummary,
    survivalLift: {
      devVsNeuralNemesisPp: pp(
        findSurvival('dev', 'neural_nemesis', 'mlp_v4_plus_rescue_logistics'),
        findSurvival('dev', 'neural_nemesis', 'rules_gate_no_rescue'),
      ),
      sealedVsNeuralNemesisPp: pp(
        findSurvival('sealed', 'neural_nemesis', 'mlp_v4_plus_rescue_logistics'),
        findSurvival('sealed', 'neural_nemesis', 'rules_gate_no_rescue'),
      ),
    },
    structuredCloneParity,
    peakRssBytes,
    peakHeapUsedBytes,
    totalElapsedMs: Number((tEnd - tStart).toFixed(2)),
    runs,
  };
}
