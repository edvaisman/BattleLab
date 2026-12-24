import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  D84_TRAINED_WEIGHTS,
  D88_DEFAULT_COMMANDERS,
  D88_DEFAULT_THEATERS,
  D88_DEV_SEED_MAX,
  D88_DEV_SEED_MIN,
  D88_DEV_SEEDS,
  D88_SEALED_SEED_MAX,
  D88_SEALED_SEED_MIN,
  D88_SEALED_SEEDS,
  D88_SEED_MAX,
  D88_SEED_MIN,
  runLiveMatch,
  runLiveSplitTournament,
  type D88BenchmarkReport,
} from '../../packages/simulation-core/src/v4/d88_live_neural_commander/index.js';

const EXPECTED_V3_DIGEST = '261fe2f9743dce02';
const MAX_TICKS = 600;
const DECISION_INTERVAL = 100;
const BUDGET_MS = 0.5;

const outDir = resolve(process.argv[2] ?? 'evidence');
mkdirSync(outDir, { recursive: true });

// 1. V3 contestedRidge(133000010) tick 200 bit-exact parity check
const v3Sim = new BattleSimulation(contestedRidge(133000010), false);
for (let i = 0; i < 200; i += 1) v3Sim.step(undefined, false);
const v3Actual = v3Sim.getStateDigest();

// 2. Deterministic replay parity check on live neural match
const replayA = runLiveMatch({
  pairId: 'replay-check',
  isSwapped: false,
  seed: D88_DEV_SEEDS[0],
  split: 'dev',
  theater: 'v3_contested_ridge',
  seat0: 'attention_memory_trained',
  seat1: 'rules_baseline',
  maxTicks: 400,
  decisionIntervalTicks: DECISION_INTERVAL,
  decisionBudgetMs: BUDGET_MS,
});
const replayB = runLiveMatch({
  pairId: 'replay-check',
  isSwapped: false,
  seed: D88_DEV_SEEDS[0],
  split: 'dev',
  theater: 'v3_contested_ridge',
  seat0: 'attention_memory_trained',
  seat1: 'rules_baseline',
  maxTicks: 400,
  decisionIntervalTicks: DECISION_INTERVAL,
  decisionBudgetMs: BUDGET_MS,
});

// 3. Dev live tournament (156,000,000 - 156,849,999) — 2 seeds x 3 theaters x 6 side-swapped matches = 36
const devOut = runLiveSplitTournament({
  split: 'dev',
  seeds: D88_DEV_SEEDS.slice(0, 2),
  commanders: D88_DEFAULT_COMMANDERS,
  theaters: D88_DEFAULT_THEATERS,
  maxTicks: MAX_TICKS,
  decisionIntervalTicks: DECISION_INTERVAL,
  decisionBudgetMs: BUDGET_MS,
});

// 4. Sealed live tournament (156,850,000 - 156,999,999) — 2 seeds x 3 theaters x 6 side-swapped matches = 36
const sealedOut = runLiveSplitTournament({
  split: 'sealed',
  seeds: D88_SEALED_SEEDS.slice(0, 2),
  commanders: D88_DEFAULT_COMMANDERS,
  theaters: D88_DEFAULT_THEATERS,
  maxTicks: MAX_TICKS,
  decisionIntervalTicks: DECISION_INTERVAL,
  decisionBudgetMs: BUDGET_MS,
});

const fullReport: D88BenchmarkReport = {
  delivery: '88-live-neural-commander-sim',
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
  weightsBundleVersion: D84_TRAINED_WEIGHTS.version,
  weightsDigest: D84_TRAINED_WEIGHTS.weightDigest,
  seedRange: {
    min: D88_SEED_MIN,
    max: D88_SEED_MAX,
    devMin: D88_DEV_SEED_MIN,
    devMax: D88_DEV_SEED_MAX,
    sealedMin: D88_SEALED_SEED_MIN,
    sealedMax: D88_SEALED_SEED_MAX,
  },
  envFlagsUsed: 0,
  dev: devOut.report,
  sealed: sealedOut.report,
  overallConservationViolations:
    devOut.report.conservationViolations + sealedOut.report.conservationViolations,
  overallTrueDeadViolations:
    devOut.report.trueDeadViolations + sealedOut.report.trueDeadViolations,
  overallFogLeakViolations:
    devOut.report.fogLeakViolations + sealedOut.report.fogLeakViolations,
  v3ParityCheck: {
    scenario: 'v3_contested_ridge',
    seed: 133000010,
    tick: 200,
    expectedDigest: EXPECTED_V3_DIGEST,
    actualDigest: v3Actual,
    exactMatch: v3Actual === EXPECTED_V3_DIGEST,
  },
  replayDeterminismCheck: {
    scenario: 'v3_contested_ridge',
    seed: D88_DEV_SEEDS[0],
    seat0: 'attention_memory_trained',
    seat1: 'rules_baseline',
    digestRunA: replayA.finalStateDigest,
    digestRunB: replayB.finalStateDigest,
    exactMatch: replayA.finalStateDigest === replayB.finalStateDigest,
  },
};

writeFileSync(resolve(outDir, 'd88-live-benchmark-report.json'), JSON.stringify(fullReport, null, 2));
writeFileSync(resolve(outDir, 'd88-dev-report.json'), JSON.stringify(devOut.report, null, 2));
writeFileSync(resolve(outDir, 'd88-sealed-report.json'), JSON.stringify(sealedOut.report, null, 2));

console.log('=== D88 LIVE NEURAL COMMANDER BENCHMARK COMPLETE ===');
console.log(
  `V3 parity contestedRidge(133000010) tick 200: ${v3Actual} (expected ${EXPECTED_V3_DIGEST}) match=${v3Actual === EXPECTED_V3_DIGEST}`,
);
console.log(
  `Replay determinism: ${replayA.finalStateDigest} === ${replayB.finalStateDigest} match=${replayA.finalStateDigest === replayB.finalStateDigest}`,
);
console.log(
  `Violations: conservation=${fullReport.overallConservationViolations}, trueDead=${fullReport.overallTrueDeadViolations}, fogLeak=${fullReport.overallFogLeakViolations}`,
);
for (const splitReport of [devOut.report, sealedOut.report]) {
  console.log(`\n--- ${splitReport.split.toUpperCase()} (${splitReport.totalMatches} matches, ${splitReport.totalDecisions} decisions) ---`);
  for (const row of splitReport.ladder) {
    console.log(
      `#${row.rank} ${row.commanderId.padEnd(26)} Elo=${row.eloMle.toFixed(2).padStart(7)} W-D-L=${row.wins}-${row.draws}-${row.losses} WR=${(row.winRate * 100).toFixed(1)}% medMs=${row.latency.medianMs.toFixed(4)} meanMs=${row.latency.meanMs.toFixed(4)} p95Ms=${row.latency.p95Ms.toFixed(4)}`,
    );
  }
}
