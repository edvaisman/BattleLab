import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD137Tournament,
  computeD137V3ParityDigest,
  D137_DEFAULT_BOOTSTRAP_RESAMPLES,
  D137_DEFAULT_DECISION_INTERVAL_TICKS,
  D137_DEFAULT_MAX_TICKS,
  D137_SEALED_SEEDS,
  D137_V3_PARITY_EXPECTED_DIGEST,
  type D137MatchResult,
  type D137TournamentReport,
} from '../../packages/simulation-core/src/v4/d137_12seed_symmetric_tournament/index.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

function compactReport(report: D137TournamentReport): D137TournamentReport {
  return {
    ...report,
    matches: report.matches.map(({ seat0LatenciesMs: _a, seat1LatenciesMs: _b, ...rest }) => rest),
  };
}

function printReport(title: string, report: D137TournamentReport): void {
  console.log(`\n=== ${title} ===`);
  console.log(`Matches: ${report.totalMatches}, Decisive: ${report.decisiveMatches}`);
  console.log(`V3 Parity Digest: ${report.v3ParityDigest} (${report.v3ParityDigest === D137_V3_PARITY_EXPECTED_DIGEST ? 'EXACT MATCH' : 'MISMATCH'})`);
  console.log(`Report Digest: ${report.reportDigest}`);
  console.log(`Overall Seat-0 Bias: ${report.overallSeat0Bias.toFixed(4)}`);
  console.log(
    `Violations: conservation=${report.violations.conservation} trueDead=${report.violations.trueDead} fogLeak=${report.violations.fogLeak} nan=${report.violations.nan}`,
  );
  console.log('\nOverall Ladder (BT MLE Elo, 95% CI):');
  for (const e of report.ladder) {
    console.log(
      `  #${e.rank} ${e.commander.padEnd(24)} Elo=${e.btElo.toFixed(2)} [${e.ciLow.toFixed(2)}, ${e.ciHigh.toFixed(2)}] ` +
        `WDL=${e.wins}-${e.draws}-${e.losses} WR=${(e.winRate * 100).toFixed(1)}% ScoreRate=${(e.scoreRate * 100).toFixed(1)}% ` +
        `Med=${e.medianLatencyMs.toFixed(4)}ms p95=${e.p95LatencyMs.toFixed(4)}ms`,
    );
  }
  console.log('\nH2H vs rules_baseline:');
  for (const h of report.h2hVsRules) {
    console.log(
      `  ${h.challenger.padEnd(24)} WDL=${h.wins}-${h.draws}-${h.losses} WR=${(h.winRate * 100).toFixed(1)}% ` +
        `EloDiff=${h.eloDiff >= 0 ? '+' : ''}${h.eloDiff.toFixed(2)} p=${h.binomialP.toFixed(6)} CIsep=${h.ciSeparated}`,
    );
  }
  console.log('\nPer-Arena Summary:');
  for (const a of report.perArena) {
    console.log(
      `  ${a.arena.padEnd(24)} decisive=${a.decisiveMatches}/${a.matches} seat0Bias=${a.seat0Bias.toFixed(4)} ` +
        `v2=${(a.byCommander.attention_memory_v2.winRate * 100).toFixed(1)}% ` +
        `router_v2=${(a.byCommander.theater_meta_router_v2.winRate * 100).toFixed(1)}% ` +
        `v3=${(a.byCommander.attention_memory_v3.winRate * 100).toFixed(1)}% ` +
        `rules=${(a.byCommander.rules_baseline.winRate * 100).toFixed(1)}%`,
    );
  }
  console.log(`\nPromotion Gate: ${report.promotionGate.verdict} — ${report.promotionGate.rationale}`);
}

const shardsDir = resolve(getArg('--shards-dir', 'artifacts/d137'));
const d135ReportArg = getArg('--d135-report', '');
const outPath = resolve(getArg('--out', 'artifacts/d137/d137-tournament-report.json'));
const pooledOutPath = resolve(getArg('--pooled-out', 'artifacts/d137/d137-pooled-18seed-report.json'));
const bootstrapResamples = Number(
  getArg('--bootstrap', String(D137_DEFAULT_BOOTSTRAP_RESAMPLES)),
);
const maxTicks = Number(getArg('--max-ticks', String(D137_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  getArg('--decision-interval', String(D137_DEFAULT_DECISION_INTERVAL_TICKS)),
);
const seedsArg = getArg('--seeds', '');
const seeds = seedsArg
  ? seedsArg.split(',').map((s) => Number(s.trim()))
  : D137_SEALED_SEEDS;

const d137Matches: D137MatchResult[] = [];
for (const seed of seeds) {
  const shardFile = resolve(shardsDir, `shard-${seed}.json`);
  const raw = JSON.parse(readFileSync(shardFile, 'utf8')) as { matches: D137MatchResult[] };
  d137Matches.push(...raw.matches);
}

const v3ParityDigest = computeD137V3ParityDigest();
if (v3ParityDigest !== D137_V3_PARITY_EXPECTED_DIGEST) {
  throw new Error(
    `V3 parity mismatch: expected ${D137_V3_PARITY_EXPECTED_DIGEST}, got ${v3ParityDigest}`,
  );
}

const report12 = aggregateD137Tournament({
  matches: d137Matches,
  seeds,
  label: '12-seed-symmetric-d137',
  maxTicks,
  decisionIntervalTicks,
  bootstrapResamples,
  v3ParityDigest,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(compactReport(report12), null, 2)}\n`, 'utf8');
printReport('D137 12-Seed Symmetric Tournament', report12);
console.log(`Output: ${outPath}`);

if (d135ReportArg) {
  const d135Raw = JSON.parse(readFileSync(resolve(d135ReportArg), 'utf8')) as {
    seeds: number[];
    matches: D137MatchResult[];
  };
  const pooledSeeds = [...d135Raw.seeds, ...seeds];
  const pooledMatches = [...d135Raw.matches, ...d137Matches];
  const report18 = aggregateD137Tournament({
    matches: pooledMatches,
    seeds: pooledSeeds,
    label: '18-seed-pooled-symmetric-d135-d137',
    maxTicks,
    decisionIntervalTicks,
    bootstrapResamples,
    v3ParityDigest,
  });
  mkdirSync(dirname(pooledOutPath), { recursive: true });
  writeFileSync(pooledOutPath, `${JSON.stringify(compactReport(report18), null, 2)}\n`, 'utf8');
  printReport('Pooled 18-Seed Symmetric Tournament (D135 + D137)', report18);
  console.log(`Output: ${pooledOutPath}`);
}
