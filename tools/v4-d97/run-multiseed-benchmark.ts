import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  D97_ATTENTION_V2_BUNDLE,
  D97_DEFAULT_BOOTSTRAP_RESAMPLES,
  D97_DEFAULT_COMMANDERS,
  D97_DEFAULT_DECISION_INTERVAL_TICKS,
  D97_DEFAULT_DEV_EVAL_SEEDS,
  D97_DEFAULT_MAX_TICKS,
  D97_DEFAULT_SEALED_EVAL_SEEDS,
  D97_DEFAULT_THEATERS,
  runLiveMatch,
  runLiveSplitTournament,
  type D97SplitReport,
} from '../../packages/simulation-core/src/v4/d97_selfplay_attention_v2/index.js';

function printSplitSummary(report: D97SplitReport): void {
  console.log(`\n=== D97 ${report.split.toUpperCase()} MULTI-SEED TOURNAMENT ===`);
  console.log(
    `Seeds (${report.seedsUsed.length}): ${report.seedsUsed.join(', ')} | Matches: ${report.decisiveMatches}/${report.totalMatches} decisive (${(report.decisiveRate * 100).toFixed(1)}%) | Decisions: ${report.totalDecisions}`,
  );
  console.log(
    `Violations: conservation=${report.conservationViolations}, trueDead=${report.trueDeadViolations}, fogLeak=${report.fogLeakViolations} | Seat-0 bias=${report.sideSwapFairness.seat0Bias.toFixed(4)} | Digest=${report.reportDigest}`,
  );
  console.log('Rank | Commander | Params | BT Elo [95% CI] | W-D-L | WR | Med ms | p95 ms');
  for (const row of report.ladder) {
    console.log(
      `${row.rank} | ${row.commanderId} | ${row.paramCount} | ${row.eloMle.toFixed(2)} [${row.eloCi95.low.toFixed(2)}, ${row.eloCi95.high.toFixed(2)}] | ${row.wins}-${row.draws}-${row.losses} | ${(row.winRate * 100).toFixed(1)}% | ${row.latency.medianMs.toFixed(4)} | ${row.latency.p95Ms.toFixed(4)}`,
    );
  }
  const h = report.directH2H;
  console.log(
    `Direct H2H (${h.challenger} vs ${h.baseline}): ${h.wins}-${h.draws}-${h.losses} (${(h.winRate * 100).toFixed(1)}% WR, scoreRate=${(h.scoreRate * 100).toFixed(1)}%, meanScoreDelta=${h.meanScoreDelta.toFixed(4)}, overallEloDiff=${h.eloDiffFromOverall >= 0 ? '+' : ''}${h.eloDiffFromOverall.toFixed(2)})`,
  );
  console.log('Per-Theater:');
  for (const t of report.perTheater) {
    const parts = report.commanders.map(
      (c) =>
        `${c}=${t.eloMle[c].toFixed(1)} (${(t.winRates[c] * 100).toFixed(1)}%, ${t.wdl[c].wins}-${t.wdl[c].draws}-${t.wdl[c].losses})`,
    );
    console.log(
      `  ${t.theater} (${t.decisiveMatches}/${t.matches}, bias=${t.seat0Bias.toFixed(4)}, avgDeaths=${t.avgTotalDeaths.toFixed(1)}): ${parts.join(' | ')}`,
    );
  }
}

function main(): void {
  const outDir = resolve('../evidence');
  mkdirSync(outDir, { recursive: true });

  // 1. V3 parity check: contestedRidge(133000010) tick 200
  const paritySim = new BattleSimulation(contestedRidge(133000010), false);
  for (let i = 0; i < 200; i += 1) {
    paritySim.step(undefined, false);
  }
  const v3ParityDigest = paritySim.getStateDigest();
  console.log(`V3 parity contestedRidge(133000010) tick 200 digest: ${v3ParityDigest}`);
  if (v3ParityDigest !== '261fe2f9743dce02') {
    throw new Error(`V3 parity mismatch: expected 261fe2f9743dce02, got ${v3ParityDigest}`);
  }

  // 2. Deterministic replay parity check on D97 dev match
  const r1 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D97_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v2',
    seat1: 'attention_memory_trained',
    maxTicks: D97_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D97_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const r2 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D97_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v2',
    seat1: 'attention_memory_trained',
    maxTicks: D97_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D97_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  if (r1.finalStateDigest !== r2.finalStateDigest) {
    throw new Error(`Replay parity mismatch: ${r1.finalStateDigest} !== ${r2.finalStateDigest}`);
  }
  console.log(`Replay parity digest: ${r1.finalStateDigest} (EXACT MATCH)`);

  // 3. Dev 108-match paired tournament
  const t0 = Date.now();
  const devOut = runLiveSplitTournament({
    split: 'dev',
    seeds: D97_DEFAULT_DEV_EVAL_SEEDS,
    commanders: D97_DEFAULT_COMMANDERS,
    theaters: D97_DEFAULT_THEATERS,
    maxTicks: D97_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D97_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D97_DEFAULT_BOOTSTRAP_RESAMPLES,
  });
  printSplitSummary(devOut.report);

  // 4. Sealed 108-match paired tournament
  const sealedOut = runLiveSplitTournament({
    split: 'sealed',
    seeds: D97_DEFAULT_SEALED_EVAL_SEEDS,
    commanders: D97_DEFAULT_COMMANDERS,
    theaters: D97_DEFAULT_THEATERS,
    maxTicks: D97_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D97_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D97_DEFAULT_BOOTSTRAP_RESAMPLES,
  });
  printSplitSummary(sealedOut.report);

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nCompleted 216 live matches in ${elapsedSec}s.`);

  const combined = {
    delivery: 97,
    name: '97-selfplay-attention-v2',
    v3ParityDigest,
    replayParityDigest: r1.finalStateDigest,
    elapsedSeconds: Number(elapsedSec),
    attentionV2Meta: {
      version: D97_ATTENTION_V2_BUNDLE.version,
      warmStartDigest: D97_ATTENTION_V2_BUNDLE.warmStartDigest,
      weightDigest: D97_ATTENTION_V2_BUNDLE.weightDigest,
      paramCount: D97_ATTENTION_V2_BUNDLE.paramCount,
      selectedGeneration: D97_ATTENTION_V2_BUNDLE.selectedGeneration,
      totalEsMatchesRun: D97_ATTENTION_V2_BUNDLE.totalEsMatchesRun,
      sealedSeedsAccessed: D97_ATTENTION_V2_BUNDLE.sealedSeedsAccessed,
      baselineValidationFitness: D97_ATTENTION_V2_BUNDLE.baselineValidationFitness,
      selectedValidationFitness: D97_ATTENTION_V2_BUNDLE.selectedValidationFitness,
    },
    dev: devOut.report,
    sealed: sealedOut.report,
  };

  writeFileSync(resolve(outDir, 'd97-dev-report.json'), JSON.stringify(devOut.report, null, 2));
  writeFileSync(resolve(outDir, 'd97-sealed-report.json'), JSON.stringify(sealedOut.report, null, 2));
  writeFileSync(resolve(outDir, 'd97-multiseed-benchmark-report.json'), JSON.stringify(combined, null, 2));
  console.log(`Wrote JSON reports to ${outDir}`);
}

main();
