import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD165Report,
  buildD165Schedule,
  D165_BOOTSTRAP_SEED,
  D165_DEFAULT_BOOTSTRAP_REPLICATES,
  D165_DEFAULT_DECISION_INTERVAL_TICKS,
  D165_DEFAULT_MAX_TICKS,
  D165_SEEDS,
  runD165Match,
  type D165EliteChampionshipReport,
  type D165MatchResult,
} from '../../packages/simulation-core/src/v4/d165_elite_4way_championship/index.js';

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function writeJson(filePath: string, data: unknown): void {
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function printSummary(report: D165EliteChampionshipReport): void {
  console.log(
    `[D165 ELITE 4-WAY] digest=${report.reportDigest} matches=${report.matchCount} seeds=${report.seeds.length} symmetricExecution=${report.symmetricExecution}`,
  );
  console.log(
    `[D165] v3Parity=${report.v3Parity.digest} (expected=${report.v3Parity.expected}, pass=${report.v3Parity.pass}) violations=${JSON.stringify(report.violations)}`,
  );
  console.log(
    `[D165] Overall Seat0Bias=${report.overallSeatBias.seat0Bias.toFixed(4)} [${report.overallSeatBias.seat0BiasCi95.lower.toFixed(4)}, ${report.overallSeatBias.seat0BiasCi95.upper.toFixed(4)}] (S0=${report.overallSeatBias.seat0Wins}, D=${report.overallSeatBias.draws}, S1=${report.overallSeatBias.seat1Wins})`,
  );
  console.log('[D165] Standings (Dual-Anchored Bradley-Terry Elo, 10,000-resample cluster bootstrap):');
  for (const s of report.standings) {
    console.log(
      `  ${s.commander}: ${s.wins}-${s.draws}-${s.losses} WR=${(s.scoreRate * 100).toFixed(2)}% [${(s.overallWinRateCi95.lower * 100).toFixed(2)}%, ${(s.overallWinRateCi95.upper * 100).toFixed(2)}%] | Rules1500=${s.eloRules1500.toFixed(2)} [${s.eloRules1500Ci95.lower.toFixed(2)}, ${s.eloRules1500Ci95.upper.toFixed(2)}] | Mean1500=${s.eloMean1500.toFixed(2)} [${s.eloMean1500Ci95.lower.toFixed(2)}, ${s.eloMean1500Ci95.upper.toFixed(2)}] | s0Bias=${s.seat0Bias.toFixed(4)}`,
    );
  }
  console.log('[D165] Head-to-Head Pairs:');
  for (const h of report.headToHead) {
    console.log(
      `  ${h.commanderA} vs ${h.commanderB}: ${h.winsA}-${h.draws}-${h.winsB} (${(h.scoreRateA * 100).toFixed(2)}% [${(h.winRateACi95.lower * 100).toFixed(2)}%, ${(h.winRateACi95.upper * 100).toFixed(2)}%]) EloDiff=${h.eloDiffAminusB.toFixed(2)} [${h.eloDiffAminusBCi95.lower.toFixed(2)}, ${h.eloDiffAminusBCi95.upper.toFixed(2)}] p=${h.exactBinomialP.toFixed(6)}`,
    );
  }
  console.log('[D165] Astra Promotion Gates vs rules_baseline:');
  for (const gate of [
    report.promotionGatesVsRules.theater_meta_router_v4,
    report.promotionGatesVsRules.theater_meta_router_v4_v3,
  ]) {
    console.log(
      `  ${gate.candidate}: ${gate.verdict} (${gate.gatesCleared}/${gate.totalAstraGates})`,
    );
  }
  const gp = report.secondaryGrandPooled60Seed;
  console.log(
    `[D165 SECONDARY 60-SEED POOLED] ${gp.commanderA} vs ${gp.commanderB}: ${gp.wins}-${gp.draws}-${gp.losses} (n=${gp.totalH2HMatches}) WR=${(gp.scoreRate * 100).toFixed(2)}% Wilson=[${(gp.wilson95ScoreRate[0] * 100).toFixed(2)}%, ${(gp.wilson95ScoreRate[1] * 100).toFixed(2)}%] Elo=${gp.eloRulesAnchored.toFixed(2)} p=${gp.exactBinomialP.toFixed(6)}`,
  );
}

function main(): void {
  const args = process.argv.slice(2);
  const mergeArg = getArg(args, '--merge');
  const reportOut = getArg(args, '--report-out') ?? 'evidence/d165-elite-championship-report.json';
  const replicates = Number(
    getArg(args, '--replicates') ?? String(D165_DEFAULT_BOOTSTRAP_REPLICATES),
  );
  const maxTicks = Number(getArg(args, '--max-ticks') ?? String(D165_DEFAULT_MAX_TICKS));
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? String(D165_DEFAULT_DECISION_INTERVAL_TICKS),
  );

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedMatches: D165MatchResult[] = [];
    for (const file of files) {
      const parsed = JSON.parse(readFileSync(resolve(file), 'utf8')) as {
        matches: D165MatchResult[];
      };
      mergedMatches.push(...parsed.matches);
    }
    const report = aggregateD165Report({
      matches: mergedMatches,
      seeds: D165_SEEDS,
      replicates,
      rngSeed: D165_BOOTSTRAP_SEED,
      maxTicks,
      decisionIntervalTicks,
    });
    writeJson(reportOut, report);
    printSummary(report);
    return;
  }

  const seedStart = Number(getArg(args, '--seed-start') ?? '0');
  const seedEnd = Number(getArg(args, '--seed-end') ?? String(D165_SEEDS.length));
  const shardOut = getArg(args, '--shard-out');

  const selectedSeeds = D165_SEEDS.slice(seedStart, seedEnd);
  const schedule = buildD165Schedule({
    seeds: selectedSeeds,
    maxTicks,
    decisionIntervalTicks,
  });

  const t0 = Date.now();
  const matches: D165MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const req = schedule[i];
    matches.push(runD165Match(req, i));
    if ((i + 1) % 36 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D165 SHARD ${seedStart}..${seedEnd}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
      );
    }
  }

  if (shardOut) {
    writeJson(shardOut, {
      delivery: 'D165_SHARD',
      seedStart,
      seedEnd,
      seeds: selectedSeeds,
      matchCount: matches.length,
      matches,
    });
    return;
  }

  const report = aggregateD165Report({
    matches,
    seeds: selectedSeeds,
    replicates,
    rngSeed: D165_BOOTSTRAP_SEED,
    maxTicks,
    decisionIntervalTicks,
  });
  writeJson(reportOut, report);
  printSummary(report);
}

main();
