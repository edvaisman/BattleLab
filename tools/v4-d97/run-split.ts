import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  D97_DEFAULT_BOOTSTRAP_RESAMPLES,
  D97_DEFAULT_COMMANDERS,
  D97_DEFAULT_DECISION_INTERVAL_TICKS,
  D97_DEFAULT_DEV_EVAL_SEEDS,
  D97_DEFAULT_MAX_TICKS,
  D97_DEFAULT_SEALED_EVAL_SEEDS,
  D97_DEFAULT_THEATERS,
  runLiveSplitTournament,
  type D97Split,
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
  const splitArg = process.argv[2];
  if (splitArg !== 'dev' && splitArg !== 'sealed') {
    throw new Error('Usage: run-split.ts <dev|sealed>');
  }
  const split: D97Split = splitArg;
  const seeds = split === 'dev' ? D97_DEFAULT_DEV_EVAL_SEEDS : D97_DEFAULT_SEALED_EVAL_SEEDS;
  const outDir = resolve('../evidence');
  mkdirSync(outDir, { recursive: true });

  const t0 = Date.now();
  const out = runLiveSplitTournament({
    split,
    seeds,
    commanders: D97_DEFAULT_COMMANDERS,
    theaters: D97_DEFAULT_THEATERS,
    maxTicks: D97_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D97_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D97_DEFAULT_BOOTSTRAP_RESAMPLES,
  });
  printSplitSummary(out.report);
  const outPath = resolve(outDir, `d97-${split}-report.json`);
  writeFileSync(outPath, JSON.stringify(out.report, null, 2));
  console.log(`Wrote ${outPath} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main();
