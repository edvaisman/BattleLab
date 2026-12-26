import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD135Tournament,
  computeD135V3ParityDigest,
  D135_DEFAULT_BOOTSTRAP_RESAMPLES,
  D135_DEFAULT_DECISION_INTERVAL_TICKS,
  D135_DEFAULT_MAX_TICKS,
  D135_SEALED_SEEDS,
  D135_V3_PARITY_EXPECTED_DIGEST,
  type D135MatchResult,
} from '../../packages/simulation-core/src/v4/d135_seat_bias_audit/index.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const shardsDir = resolve(getArg('--shards-dir', 'artifacts/d135'));
const outPath = resolve(getArg('--out', 'artifacts/d135/d135-tournament-report.json'));
const bootstrapResamples = Number(
  getArg('--bootstrap', String(D135_DEFAULT_BOOTSTRAP_RESAMPLES)),
);
const maxTicks = Number(getArg('--max-ticks', String(D135_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  getArg('--decision-interval', String(D135_DEFAULT_DECISION_INTERVAL_TICKS)),
);
const seedsArg = getArg('--seeds', '');
const seeds = seedsArg
  ? seedsArg.split(',').map((s) => Number(s.trim()))
  : D135_SEALED_SEEDS;

const allMatches: D135MatchResult[] = [];
for (const seed of seeds) {
  const shardFile = resolve(shardsDir, `shard-${seed}.json`);
  const raw = JSON.parse(readFileSync(shardFile, 'utf8')) as { matches: D135MatchResult[] };
  allMatches.push(...raw.matches);
}

const v3ParityDigest = computeD135V3ParityDigest();
if (v3ParityDigest !== D135_V3_PARITY_EXPECTED_DIGEST) {
  throw new Error(
    `V3 parity mismatch: expected ${D135_V3_PARITY_EXPECTED_DIGEST}, got ${v3ParityDigest}`,
  );
}

const report = aggregateD135Tournament({
  matches: allMatches,
  seeds,
  maxTicks,
  decisionIntervalTicks,
  bootstrapResamples,
  v3ParityDigest,
});

mkdirSync(dirname(outPath), { recursive: true });
const compactReport = {
  ...report,
  matches: report.matches.map(({ seat0LatenciesMs: _a, seat1LatenciesMs: _b, ...rest }) => rest),
};
writeFileSync(outPath, `${JSON.stringify(compactReport, null, 2)}\n`, 'utf8');

console.log(`D135 Tournament merged: ${report.totalMatches} matches, ${report.decisiveMatches} decisive`);
console.log(`V3 Parity Digest: ${report.v3ParityDigest} (EXACT MATCH)`);
console.log(`Report Digest: ${report.reportDigest}`);
console.log(`Overall Seat-0 Bias: ${report.overallSeat0Bias.toFixed(4)}`);
console.log(
  `Violations: conservation=${report.violations.conservation} trueDead=${report.violations.trueDead} fogLeak=${report.violations.fogLeak} nan=${report.violations.nan}`,
);
console.log('\nOverall Ladder (BT MLE Elo, 95% CI):');
for (const e of report.ladder) {
  console.log(
    `  #${e.rank} ${e.commander.padEnd(24)} Elo=${e.btElo.toFixed(2)} [${e.ciLow.toFixed(2)}, ${e.ciHigh.toFixed(2)}] ` +
      `WDL=${e.wins}-${e.draws}-${e.losses} WR=${(e.winRate * 100).toFixed(1)}% ScoreRate=${(e.scoreRate * 100).toFixed(1)}%`,
  );
}
console.log('\nPer-Arena Summary:');
for (const a of report.perArena) {
  console.log(
    `  ${a.arena.padEnd(24)} decisive=${a.decisiveMatches}/${a.matches} seat0Bias=${a.seat0Bias.toFixed(4)}`,
  );
}
console.log(`\nNeural Separation: ${report.neuralSeparationObserved} — ${report.neuralSeparationSummary}`);
console.log(`Output: ${outPath}`);
