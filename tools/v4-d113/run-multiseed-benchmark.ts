import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  D113_ATTENTION_V3_BUNDLE,
  D113_DEFAULT_BOOTSTRAP_RESAMPLES,
  D113_DEFAULT_COMMANDERS,
  D113_DEFAULT_DECISION_INTERVAL_TICKS,
  D113_DEFAULT_DEV_EVAL_SEEDS,
  D113_DEFAULT_MAX_TICKS,
  D113_DEFAULT_SEALED_EVAL_SEEDS,
  D113_DEFAULT_THEATERS,
  runLiveMatch,
  runLiveSplitTournament,
  type D113DirectH2HSummary,
  type D113SplitReport,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';

function fmtH2H(h: D113DirectH2HSummary): string {
  return `  H2H ${h.challenger} vs ${h.baseline}: ${h.wins}-${h.draws}-${h.losses} (${(h.winRate * 100).toFixed(1)}% WR, scoreRate=${(h.scoreRate * 100).toFixed(1)}%, meanScoreDelta=${h.meanScoreDelta.toFixed(4)}, overallEloDiff=${h.eloDiffFromOverall >= 0 ? '+' : ''}${h.eloDiffFromOverall.toFixed(2)})`;
}

function printSplitSummary(report: D113SplitReport): void {
  console.log(`\n=== D113 ${report.split.toUpperCase()} MULTI-SEED TOURNAMENT (1,600 ticks/match) ===`);
  console.log(
    `Seeds (${report.seedsUsed.length}): ${report.seedsUsed.join(', ')} | Matches: ${report.decisiveMatches}/${report.totalMatches} decisive (${(report.decisiveRate * 100).toFixed(1)}%) | Decisions: ${report.totalDecisions}`,
  );
  console.log(
    `Violations: conservation=${report.conservationViolations}, trueDead=${report.trueDeadViolations}, fogLeak=${report.fogLeakViolations}, nan=${report.nanViolations} | Seat-0 bias=${report.sideSwapFairness.seat0Bias.toFixed(4)} | Digest=${report.reportDigest}`,
  );
  console.log('Rank | Commander | Params | BT Elo [95% CI] | W-D-L | WR | Med ms | p95 ms');
  for (const row of report.ladder) {
    console.log(
      `${row.rank} | ${row.commanderId} | ${row.paramCount} | ${row.eloMle.toFixed(2)} [${row.eloCi95.low.toFixed(2)}, ${row.eloCi95.high.toFixed(2)}] | ${row.wins}-${row.draws}-${row.losses} | ${(row.winRate * 100).toFixed(1)}% | ${row.latency.medianMs.toFixed(4)} | ${row.latency.p95Ms.toFixed(4)}`,
    );
  }
  console.log(fmtH2H(report.h2hVsV2));
  console.log(fmtH2H(report.h2hVsV1));
  console.log(fmtH2H(report.h2hVsDistilled));
  console.log(fmtH2H(report.h2hVsRules));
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

  // 2. Deterministic replay parity check on D113 dev match
  const r1 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v3',
    seat1: 'attention_memory_v2',
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const r2 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v3',
    seat1: 'attention_memory_v2',
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  if (r1.finalStateDigest !== r2.finalStateDigest) {
    throw new Error(`Replay parity mismatch: ${r1.finalStateDigest} !== ${r2.finalStateDigest}`);
  }
  console.log(`Replay parity digest: ${r1.finalStateDigest} (EXACT MATCH)`);

  // 3. Dev 180-match paired tournament
  const t0 = Date.now();
  const devOut = runLiveSplitTournament({
    split: 'dev',
    seeds: D113_DEFAULT_DEV_EVAL_SEEDS,
    commanders: D113_DEFAULT_COMMANDERS,
    theaters: D113_DEFAULT_THEATERS,
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D113_DEFAULT_BOOTSTRAP_RESAMPLES,
  });
  printSplitSummary(devOut.report);

  // 4. Sealed 180-match paired tournament
  const sealedOut = runLiveSplitTournament({
    split: 'sealed',
    seeds: D113_DEFAULT_SEALED_EVAL_SEEDS,
    commanders: D113_DEFAULT_COMMANDERS,
    theaters: D113_DEFAULT_THEATERS,
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D113_DEFAULT_BOOTSTRAP_RESAMPLES,
  });
  printSplitSummary(sealedOut.report);

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nCompleted 360 live matches in ${elapsedSec}s.`);

  const combined = {
    delivery: 113,
    name: '113-attention-memory-v3',
    v3ParityDigest,
    replayParityDigest: r1.finalStateDigest,
    elapsedSeconds: Number(elapsedSec),
    attentionV3Meta: {
      version: D113_ATTENTION_V3_BUNDLE.version,
      warmStartDigest: D113_ATTENTION_V3_BUNDLE.warmStartDigest,
      weightDigest: D113_ATTENTION_V3_BUNDLE.weightDigest,
      paramCount: D113_ATTENTION_V3_BUNDLE.paramCount,
      selectedGeneration: D113_ATTENTION_V3_BUNDLE.selectedGeneration,
      totalEsMatchesRun: D113_ATTENTION_V3_BUNDLE.totalEsMatchesRun,
      sealedSeedsAccessed: D113_ATTENTION_V3_BUNDLE.sealedSeedsAccessed,
      baselineValidationFitness: D113_ATTENTION_V3_BUNDLE.baselineValidationFitness,
      selectedValidationFitness: D113_ATTENTION_V3_BUNDLE.selectedValidationFitness,
    },
    dev: devOut.report,
    sealed: sealedOut.report,
  };

  writeFileSync(resolve(outDir, 'd113-dev-report.json'), JSON.stringify(devOut.report, null, 2));
  writeFileSync(resolve(outDir, 'd113-sealed-report.json'), JSON.stringify(sealedOut.report, null, 2));
  writeFileSync(resolve(outDir, 'd113-multiseed-benchmark-report.json'), JSON.stringify(combined, null, 2));
  console.log(`Wrote JSON reports to ${outDir}`);
}

main();
