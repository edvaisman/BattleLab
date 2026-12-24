import { runAshfordCampaign } from './engine.js';
import { getSharedMlpRefusalGateV4 } from './mlpRefusalGateV4.js';
import { digestHex64, getNemesisMetadata } from './neuralNemesis.js';
import {
  D89_DEV_SEEDS,
  D89_SEALED_SEEDS,
  D89_SEED_MAX,
  D89_SEED_MIN,
  type CampaignRunResult,
  type D89BenchmarkReport,
  type D89SeedSplit,
  type GateMode,
  type MatrixCellSummary,
  type OpponentMode,
} from './types.js';

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

const OPPONENT_MODES: readonly OpponentMode[] = ['scripted_opponent', 'neural_nemesis'];
const GATE_MODES: readonly GateMode[] = ['rules_gate', 'mlp_v4_gate'];

function summarizeCell(
  split: D89SeedSplit,
  opponentMode: OpponentMode,
  gateMode: GateMode,
  runs: readonly CampaignRunResult[],
): MatrixCellSummary {
  const n = Math.max(1, runs.length);
  const victories = runs.filter((r) => r.outcome === 'victory').length;
  const tp = runs.reduce((s, r) => s + r.tp, 0);
  const fp = runs.reduce((s, r) => s + r.fp, 0);
  const tn = runs.reduce((s, r) => s + r.tn, 0);
  const fn = runs.reduce((s, r) => s + r.fn, 0);
  const refusalPrecision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const refusalRecall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const refusalF1 =
    refusalPrecision + refusalRecall > 0
      ? (2 * refusalPrecision * refusalRecall) / (refusalPrecision + refusalRecall)
      : 0;
  const totalSuicidalLossesPrevented = runs.reduce((s, r) => s + r.suicidalLossesPrevented, 0);

  return {
    split,
    opponentMode,
    gateMode,
    campaigns: runs.length,
    victories,
    victoryRate: round4(victories / n),
    meanDaysWon: round4(runs.reduce((s, r) => s + r.daysWon, 0) / n),
    meanFinalAlive: round4(runs.reduce((s, r) => s + r.finalAlive, 0) / n),
    meanFinalKilled: round4(runs.reduce((s, r) => s + r.finalKilled, 0) / n),
    meanFinalWounded: round4(runs.reduce((s, r) => s + r.finalWounded, 0) / n),
    meanFinalEvacuated: round4(runs.reduce((s, r) => s + r.finalEvacuated, 0) / n),
    veteranSurvivalRate: round4(runs.reduce((s, r) => s + r.veteranSurvivalRate, 0) / n),
    maxConservationDrift: Math.max(0, ...runs.map((r) => r.maxConservationDrift)),
    totalFogLeaks: runs.reduce((s, r) => s + r.fogLeakCount, 0),
    tp,
    fp,
    tn,
    fn,
    refusalPrecision: round4(refusalPrecision),
    refusalRecall: round4(refusalRecall),
    refusalF1: round4(refusalF1),
    totalSuicidalLossesPrevented,
    meanSuicidalLossesPrevented: round4(totalSuicidalLossesPrevented / n),
    splitDigest: digestHex64(runs.map((r) => r.digest).join('|')),
  };
}

export function runD89Benchmark(
  devSeeds: readonly number[] = D89_DEV_SEEDS,
  sealedSeeds: readonly number[] = D89_SEALED_SEEDS,
): D89BenchmarkReport {
  const gate = getSharedMlpRefusalGateV4();
  const nemesisMeta = getNemesisMetadata();

  const runs: CampaignRunResult[] = [];
  const matrix: MatrixCellSummary[] = [];

  for (const split of ['dev', 'sealed'] as const) {
    const seeds = split === 'dev' ? devSeeds : sealedSeeds;
    for (const opponentMode of OPPONENT_MODES) {
      for (const gateMode of GATE_MODES) {
        const cellRuns: CampaignRunResult[] = [];
        for (const seed of seeds) {
          const res = runAshfordCampaign({ seed, split, opponentMode, gateMode });
          cellRuns.push(res);
          runs.push(res);
        }
        matrix.push(summarizeCell(split, opponentMode, gateMode, cellRuns));
      }
    }
  }

  // Determinism re-check on first dev and first sealed seed under neural_nemesis + mlp_v4_gate
  const devRunA = runAshfordCampaign({
    seed: devSeeds[0],
    split: 'dev',
    opponentMode: 'neural_nemesis',
    gateMode: 'mlp_v4_gate',
  });
  const devRunB = runAshfordCampaign({
    seed: devSeeds[0],
    split: 'dev',
    opponentMode: 'neural_nemesis',
    gateMode: 'mlp_v4_gate',
  });
  const sealedRunA = runAshfordCampaign({
    seed: sealedSeeds[0],
    split: 'sealed',
    opponentMode: 'neural_nemesis',
    gateMode: 'mlp_v4_gate',
  });
  const sealedRunB = runAshfordCampaign({
    seed: sealedSeeds[0],
    split: 'sealed',
    opponentMode: 'neural_nemesis',
    gateMode: 'mlp_v4_gate',
  });

  const determinismVerified =
    devRunA.digest === devRunB.digest && sealedRunA.digest === sealedRunB.digest;

  return {
    delivery: 'D89',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRange: `${D89_SEED_MIN}-${D89_SEED_MAX}`,
    devSeeds,
    sealedSeeds,
    nemesisModel: nemesisMeta.model,
    nemesisParams: nemesisMeta.paramCount,
    nemesisWeightDigest: nemesisMeta.weightDigest,
    gateModel: 'MlpRefusalGateV4',
    gateParams: gate.paramCount,
    gateThreshold: gate.refuseThreshold,
    gateCheckpointSha256: gate.checkpointSha256,
    gateCalibration: gate.calibration,
    envFlagsUsed: 0,
    v2v3DefaultsModified: false,
    totalCampaigns: runs.length,
    totalDaysSimulated: runs.reduce((s, r) => s + r.daysPlayed, 0),
    maxConservationDrift: Math.max(0, ...runs.map((r) => r.maxConservationDrift)),
    totalFogLeaks: runs.reduce((s, r) => s + r.fogLeakCount, 0),
    determinismVerified,
    devDeterminismDigest: devRunA.digest,
    sealedDeterminismDigest: sealedRunA.digest,
    matrix,
    runs,
  };
}
