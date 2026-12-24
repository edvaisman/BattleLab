import fs from 'node:fs';
import path from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  D84_TRAINED_WEIGHTS,
  D90_DEFAULT_COMMANDERS,
  D90_DEFAULT_DECISION_INTERVAL_TICKS,
  D90_DEFAULT_DEV_EVAL_SEEDS,
  D90_DEFAULT_MAX_TICKS,
  D90_DEFAULT_SEALED_EVAL_SEEDS,
  D90_DEFAULT_THEATERS,
  D90_DEV_SEED_MAX,
  D90_DEV_SEED_MIN,
  D90_DISTILLED_V2_BUNDLE,
  D90_SEALED_SEED_MAX,
  D90_SEALED_SEED_MIN,
  D90_SEED_MAX,
  D90_SEED_MIN,
  runLiveMatch,
  runLiveSplitTournament,
  type D90BenchmarkReport,
  type D90SplitReport,
} from '../../packages/simulation-core/src/v4/d90_long_horizon_neural_sim/index.js';

const EXPECTED_V3_PARITY_DIGEST = '261fe2f9743dce02';
const V3_PARITY_SEED = 133_000_010;
const V3_PARITY_TICK = 200;

function computeV3ParityDigest(): string {
  const sim = new BattleSimulation(contestedRidge(V3_PARITY_SEED), false);
  for (let t = 0; t < V3_PARITY_TICK; t += 1) {
    sim.step(undefined, false);
  }
  return sim.getStateDigest();
}

function printSplitTable(label: string, r: D90SplitReport): void {
  console.log(
    `\n--- ${label} (${r.totalMatches} matches, ${r.decisiveMatches} decisive [${(r.decisiveRate * 100).toFixed(1)}%], ${r.totalDecisions} decisions) ---`,
  );
  for (const row of r.ladder) {
    console.log(
      `#${row.rank} ${row.commanderId.padEnd(26)} Elo=${row.eloMle.toFixed(2).padStart(7)} ` +
        `W-D-L=${row.wins}-${row.draws}-${row.losses} WR=${(row.winRate * 100).toFixed(1).padStart(5)}% ` +
        `medMs=${row.latency.medianMs.toFixed(4)} meanMs=${row.latency.meanMs.toFixed(4)} p95Ms=${row.latency.p95Ms.toFixed(4)}`,
    );
  }
  console.log(`Seat-0 bias: ${r.sideSwapFairness.seat0Bias.toFixed(4)} | maxCmdSeatBias: ${r.sideSwapFairness.maxCommanderSeatBiasAbs.toFixed(4)}`);
  for (const th of r.perTheater) {
    console.log(
      `  [${th.theater}] ${th.decisiveMatches}/${th.matches} decisive (${(th.decisiveRate * 100).toFixed(1)}%), ` +
        `avgTicks=${th.avgTicksPlayed}, avgDeaths=${th.avgTotalDeaths}, seat0Bias=${th.seat0Bias.toFixed(4)}`,
    );
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const splitArgIdx = args.indexOf('--split');
  const onlySplit = splitArgIdx >= 0 ? args[splitArgIdx + 1] : null;
  const doMerge = args.includes('--merge');

  const outDir = path.resolve(process.cwd(), 'evidence');
  fs.mkdirSync(outDir, { recursive: true });

  if (onlySplit === 'dev') {
    const devOut = runLiveSplitTournament({
      split: 'dev',
      seeds: D90_DEFAULT_DEV_EVAL_SEEDS,
      commanders: D90_DEFAULT_COMMANDERS,
      theaters: D90_DEFAULT_THEATERS,
      maxTicks: D90_DEFAULT_MAX_TICKS,
      decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
      decisionBudgetMs: 0.5,
    });
    fs.writeFileSync(
      path.join(outDir, 'd90-dev-report.json'),
      JSON.stringify(devOut.report, null, 2),
      'utf8',
    );
    printSplitTable('DEV', devOut.report);
    return;
  }

  if (onlySplit === 'sealed') {
    const sealedOut = runLiveSplitTournament({
      split: 'sealed',
      seeds: D90_DEFAULT_SEALED_EVAL_SEEDS,
      commanders: D90_DEFAULT_COMMANDERS,
      theaters: D90_DEFAULT_THEATERS,
      maxTicks: D90_DEFAULT_MAX_TICKS,
      decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
      decisionBudgetMs: 0.5,
    });
    fs.writeFileSync(
      path.join(outDir, 'd90-sealed-report.json'),
      JSON.stringify(sealedOut.report, null, 2),
      'utf8',
    );
    printSplitTable('SEALED', sealedOut.report);
    return;
  }

  let devReport: D90SplitReport;
  let sealedReport: D90SplitReport;

  if (doMerge) {
    devReport = JSON.parse(
      fs.readFileSync(path.join(outDir, 'd90-dev-report.json'), 'utf8'),
    ) as D90SplitReport;
    sealedReport = JSON.parse(
      fs.readFileSync(path.join(outDir, 'd90-sealed-report.json'), 'utf8'),
    ) as D90SplitReport;
  } else {
    const devOut = runLiveSplitTournament({
      split: 'dev',
      seeds: D90_DEFAULT_DEV_EVAL_SEEDS,
      commanders: D90_DEFAULT_COMMANDERS,
      theaters: D90_DEFAULT_THEATERS,
      maxTicks: D90_DEFAULT_MAX_TICKS,
      decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
      decisionBudgetMs: 0.5,
    });
    const sealedOut = runLiveSplitTournament({
      split: 'sealed',
      seeds: D90_DEFAULT_SEALED_EVAL_SEEDS,
      commanders: D90_DEFAULT_COMMANDERS,
      theaters: D90_DEFAULT_THEATERS,
      maxTicks: D90_DEFAULT_MAX_TICKS,
      decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
      decisionBudgetMs: 0.5,
    });
    devReport = devOut.report;
    sealedReport = sealedOut.report;
    fs.writeFileSync(
      path.join(outDir, 'd90-dev-report.json'),
      JSON.stringify(devReport, null, 2),
      'utf8',
    );
    fs.writeFileSync(
      path.join(outDir, 'd90-sealed-report.json'),
      JSON.stringify(sealedReport, null, 2),
      'utf8',
    );
  }

  const actualV3Digest = computeV3ParityDigest();
  const v3Exact = actualV3Digest === EXPECTED_V3_PARITY_DIGEST;

  const replayA = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D90_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v4_supply_lines',
    seat0: 'attention_memory_trained',
    seat1: 'distilled_45k_v2',
    maxTicks: 600,
    decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const replayB = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D90_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v4_supply_lines',
    seat0: 'attention_memory_trained',
    seat1: 'distilled_45k_v2',
    maxTicks: 600,
    decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const replayExact = replayA.finalStateDigest === replayB.finalStateDigest;

  const report: D90BenchmarkReport = {
    delivery: '90-long-horizon-neural-sim',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    weightsBundleVersion: D84_TRAINED_WEIGHTS.version,
    weightsDigest: D84_TRAINED_WEIGHTS.weightDigest,
    distilledV2Version: D90_DISTILLED_V2_BUNDLE.version,
    distilledV2Digest: D90_DISTILLED_V2_BUNDLE.weightDigest,
    distilledV2Calibration: {
      devCalibrationSeeds: D90_DISTILLED_V2_BUNDLE.devCalibrationSeeds,
      sealedSeedsAccessed: false,
      samplesCollected: D90_DISTILLED_V2_BUNDLE.samplesCollected,
      epochs: D90_DISTILLED_V2_BUNDLE.epochs,
      paramCount: D90_DISTILLED_V2_BUNDLE.paramCount,
      preCalibrationAgreementWithAttention:
        D90_DISTILLED_V2_BUNDLE.preCalibrationAgreementWithAttention,
      postCalibrationAgreementWithAttention:
        D90_DISTILLED_V2_BUNDLE.postCalibrationAgreementWithAttention,
    },
    seedRange: {
      min: D90_SEED_MIN,
      max: D90_SEED_MAX,
      devMin: D90_DEV_SEED_MIN,
      devMax: D90_DEV_SEED_MAX,
      sealedMin: D90_SEALED_SEED_MIN,
      sealedMax: D90_SEALED_SEED_MAX,
    },
    horizonTicks: D90_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D90_DEFAULT_DECISION_INTERVAL_TICKS,
    envFlagsUsed: 0,
    dev: devReport,
    sealed: sealedReport,
    overallConservationViolations:
      devReport.conservationViolations + sealedReport.conservationViolations,
    overallTrueDeadViolations:
      devReport.trueDeadViolations + sealedReport.trueDeadViolations,
    overallFogLeakViolations:
      devReport.fogLeakViolations + sealedReport.fogLeakViolations,
    v3ParityCheck: {
      scenario: 'v3_contested_ridge',
      seed: V3_PARITY_SEED,
      tick: V3_PARITY_TICK,
      expectedDigest: EXPECTED_V3_PARITY_DIGEST,
      actualDigest: actualV3Digest,
      exactMatch: v3Exact,
    },
    replayDeterminismCheck: {
      scenario: 'v4_supply_lines',
      seed: D90_DEFAULT_DEV_EVAL_SEEDS[0],
      seat0: 'attention_memory_trained',
      seat1: 'distilled_45k_v2',
      digestRunA: replayA.finalStateDigest,
      digestRunB: replayB.finalStateDigest,
      exactMatch: replayExact,
    },
  };

  fs.writeFileSync(
    path.join(outDir, 'd90-long-horizon-benchmark-report.json'),
    JSON.stringify(report, null, 2),
    'utf8',
  );

  console.log('=== D90 LONG-HORIZON LIVE NEURAL COMMANDER BENCHMARK COMPLETE ===');
  console.log(
    `Horizon=${D90_DEFAULT_MAX_TICKS} ticks (${(D90_DEFAULT_MAX_TICKS / 20).toFixed(0)}s sim), interval=${D90_DEFAULT_DECISION_INTERVAL_TICKS} ticks`,
  );
  console.log(
    `distilled_45k_v2: params=${D90_DISTILLED_V2_BUNDLE.paramCount}, digest=${D90_DISTILLED_V2_BUNDLE.weightDigest}, ` +
      `agree=${(D90_DISTILLED_V2_BUNDLE.preCalibrationAgreementWithAttention * 100).toFixed(1)}% -> ${(D90_DISTILLED_V2_BUNDLE.postCalibrationAgreementWithAttention * 100).toFixed(1)}%`,
  );
  console.log(
    `V3 parity contestedRidge(${V3_PARITY_SEED}) tick ${V3_PARITY_TICK}: ${actualV3Digest} (expected ${EXPECTED_V3_PARITY_DIGEST}) match=${v3Exact}`,
  );
  console.log(
    `Replay determinism: ${replayA.finalStateDigest} === ${replayB.finalStateDigest} match=${replayExact}`,
  );
  console.log(
    `Violations: conservation=${report.overallConservationViolations}, trueDead=${report.overallTrueDeadViolations}, fogLeak=${report.overallFogLeakViolations}`,
  );
  printSplitTable('DEV', devReport);
  printSplitTable('SEALED', sealedReport);
}

main();
