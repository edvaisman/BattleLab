import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  aggregateD130Tournament,
  D130_COMMANDERS,
  D130_DEFAULT_BOOTSTRAP_RESAMPLES,
  D130_DEFAULT_DECISION_INTERVAL_TICKS,
  D130_DEFAULT_MAX_TICKS,
  D130_SEALED_EVAL_SEEDS,
  D130_THEATERS,
  runD130LiveMatch,
  type D130MatchResult,
  type D130TournamentReport,
} from '../../packages/simulation-core/src/v4/d130_router_v2_tournament/index.js';

function printSummary(report: D130TournamentReport): void {
  console.log('\n=== D130 2-MODEL THEATER ROUTER V2 — 6-SEED SEALED PROMOTION-GATE TOURNAMENT (1,600 ticks/match) ===');
  console.log(
    `Seeds (${report.seedsUsed.length}): ${report.seedsUsed.join(', ')} | Matches: ${report.decisiveMatches}/${report.totalMatches} decisive (${(report.decisiveRate * 100).toFixed(1)}%) | Decisions: ${report.totalDecisions}`,
  );
  console.log(
    `Router v2: ${report.routerV2Policy.routerId} v${report.routerV2Policy.version} (digest=${report.routerV2Policy.routerDigest}, fallback=${report.routerV2Policy.fallbackCommander}) | Router v1 digest=${report.routerV1Digest}`,
  );
  console.log(
    `Violations: conservation=${report.conservationViolations}, trueDead=${report.trueDeadViolations}, fogLeak=${report.fogLeakViolations}, nan=${report.nanViolations} | Seat-0 bias=${report.sideSwapFairness.seat0Bias.toFixed(4)} | ReportDigest=${report.reportDigest}`,
  );
  console.log(
    `Frozen Weights: v3=${report.frozenWeights.v3Digest} (${report.frozenWeights.v3ParamCount}p), v2=${report.frozenWeights.v2Digest} (${report.frozenWeights.v2ParamCount}p)`,
  );
  console.log('\nRank | Commander | Params | BT Elo [95% CI] | W-D-L | WR | ScoreRate | MeanDelta | SeedsWon/Top2 | Med ms | p95 ms');
  for (const row of report.ladder) {
    console.log(
      `${row.rank} | ${row.commanderId} | ${row.paramCount} | ${row.eloMle.toFixed(2)} [${row.eloCi95.low.toFixed(2)}, ${row.eloCi95.high.toFixed(2)}] | ${row.wins}-${row.draws}-${row.losses} | ${(row.winRate * 100).toFixed(1)}% | ${(row.scoreRate * 100).toFixed(1)}% | ${row.meanScoreDelta >= 0 ? '+' : ''}${row.meanScoreDelta.toFixed(4)} | ${row.seedsWon}/${row.seedsTop2} | ${row.latency.medianMs.toFixed(4)} | ${row.latency.p95Ms.toFixed(4)}`,
    );
  }
  console.log('\nHead-to-Head vs rules_baseline (36 matches/pair, exact two-sided binomial p):');
  for (const h of report.vsRulesH2H) {
    console.log(
      `  ${h.challenger} vs rules_baseline: ${h.wins}-${h.draws}-${h.losses} (${(h.winRate * 100).toFixed(1)}% WR, scoreRate=${(h.scoreRate * 100).toFixed(1)}%, p=${h.binomialPValue.toFixed(6)}, eloDiff=${h.eloDiffFromOverall >= 0 ? '+' : ''}${h.eloDiffFromOverall.toFixed(2)}, ciSep=${h.overallCiSeparated}, delta=${h.meanScoreDelta >= 0 ? '+' : ''}${h.meanScoreDelta.toFixed(4)} [${h.scoreDeltaCi95.low >= 0 ? '+' : ''}${h.scoreDeltaCi95.low.toFixed(4)}, ${h.scoreDeltaCi95.high >= 0 ? '+' : ''}${h.scoreDeltaCi95.high.toFixed(4)}])`,
    );
  }
  console.log('\ntheater_meta_router_v2 Head-to-Head vs All Opponents:');
  for (const h of report.routerV2H2H) {
    console.log(
      `  ${h.challenger} vs ${h.baseline}: ${h.wins}-${h.draws}-${h.losses} (${(h.winRate * 100).toFixed(1)}% WR, p=${h.binomialPValue.toFixed(6)}, eloDiff=${h.eloDiffFromOverall >= 0 ? '+' : ''}${h.eloDiffFromOverall.toFixed(2)}, ciSep=${h.overallCiSeparated})`,
    );
  }
  console.log('\nPer-Seed Rankings:');
  for (const ps of report.perSeed) {
    const order = ps.rankings
      .map((r) => `${r.rank}.${r.commanderId}(${r.eloMle.toFixed(1)}, ${r.wins}-${r.draws}-${r.losses})`)
      .join(' | ');
    console.log(`  seed=${ps.seed} (${ps.decisiveMatches}/${ps.matches}, bias=${ps.seat0Bias.toFixed(4)}): ${order}`);
  }
  console.log('\nPer-Theater Results:');
  for (const t of report.perTheater) {
    const parts = report.commanders.map(
      (c) =>
        `${c}=${t.eloMle[c].toFixed(1)} (${(t.winRates[c] * 100).toFixed(1)}%, ${t.wdl[c].wins}-${t.wdl[c].draws}-${t.wdl[c].losses})`,
    );
    console.log(
      `  ${t.theater} [v2=${t.routedV2Doctrine}, v1=${t.routedV1Doctrine}] (${t.decisiveMatches}/${t.matches}, bias=${t.seat0Bias.toFixed(4)}, avgDeaths=${t.avgTotalDeaths.toFixed(1)}): ${parts.join(' | ')}`,
    );
  }
  console.log(`\nPROMOTION GATE VERDICT: ${report.promotionGate.summary}`);
}

function main(): void {
  const shardsDir = resolve('../evidence/shards');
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

  // 2. Deterministic replay check on first sealed match
  const r1 = runD130LiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D130_SEALED_EVAL_SEEDS[0],
    theater: 'v3_contested_ridge',
    seat0: 'theater_meta_router_v2',
    seat1: 'rules_baseline',
    maxTicks: D130_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D130_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const r2 = runD130LiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D130_SEALED_EVAL_SEEDS[0],
    theater: 'v3_contested_ridge',
    seat0: 'theater_meta_router_v2',
    seat1: 'rules_baseline',
    maxTicks: D130_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D130_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  if (r1.finalStateDigest !== r2.finalStateDigest) {
    throw new Error(`Replay parity mismatch: ${r1.finalStateDigest} !== ${r2.finalStateDigest}`);
  }
  console.log(`Replay parity digest: ${r1.finalStateDigest} (EXACT MATCH)`);

  // 3. Load and merge all 6 sealed seed shards
  const allMatches: D130MatchResult[] = [];
  for (let i = 0; i < D130_SEALED_EVAL_SEEDS.length; i += 1) {
    const seed = D130_SEALED_EVAL_SEEDS[i];
    const path = resolve(shardsDir, `d130-sealed-s${i}-${seed}.json`);
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
      seed: number;
      matches: D130MatchResult[];
    };
    if (parsed.seed !== seed) {
      throw new Error(`Shard seed mismatch at ${path}: expected ${seed}, got ${parsed.seed}`);
    }
    allMatches.push(...parsed.matches);
  }

  const report = aggregateD130Tournament({
    matches: allMatches,
    seeds: D130_SEALED_EVAL_SEEDS,
    commanders: D130_COMMANDERS,
    theaters: D130_THEATERS,
    maxTicks: D130_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D130_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: D130_DEFAULT_BOOTSTRAP_RESAMPLES,
    v3ParityDigest,
    replayParityDigest: r1.finalStateDigest,
  });

  printSummary(report);
  const outPath = resolve(outDir, 'd130-sealed-report.json');
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`\nWrote D130 sealed report to ${outPath}`);
}

main();
