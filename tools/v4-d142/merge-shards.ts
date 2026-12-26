import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD142Tournament,
  D142_DEFAULT_DECISION_INTERVAL_TICKS,
  D142_DEFAULT_MAX_TICKS,
  D142_TOURNAMENT_SEEDS,
  type D142MatchResult,
} from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const shardDir = parseArg('shard-dir', 'evidence/shards');
const outPath = parseArg('out', 'evidence/d142-tournament-report.json');
const maxTicks = Number(parseArg('max-ticks', String(D142_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  parseArg('decision-interval', String(D142_DEFAULT_DECISION_INTERVAL_TICKS)),
);

const allMatches: D142MatchResult[] = [];
for (const seed of D142_TOURNAMENT_SEEDS) {
  const p = resolve(shardDir, `d142-seed-${seed}.json`);
  const parsed = JSON.parse(readFileSync(p, 'utf8')) as { matches: D142MatchResult[] };
  allMatches.push(...parsed.matches);
}

const report = aggregateD142Tournament({
  matches: allMatches,
  seeds: D142_TOURNAMENT_SEEDS,
  maxTicks,
  decisionIntervalTicks,
});

mkdirSync(dirname(resolve(outPath)), { recursive: true });
writeFileSync(resolve(outPath), JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log('=== BattleLab D142 6-Seed 5-Commander True-Symmetric Tournament ===');
console.log(`Matches       : ${report.matchCount}`);
console.log(`RouterV3 Dig  : ${report.routerV3Digest}`);
console.log(`Report Digest : ${report.reportDigest}`);
console.log(`V3 Parity     : ${report.v3Parity.digest} -> ${report.v3Parity.pass ? 'PASS' : 'FAIL'}`);
console.log(
  `Violations    : cons=${report.violations.conservation} td=${report.violations.trueDead} fog=${report.violations.fogLeak} nan=${report.violations.nan}`,
);
console.log('--- Standings ---');
for (const s of report.standings) {
  console.log(
    `${s.commander.padEnd(24)} | Elo=${s.elo.toFixed(2)} [${s.eloCi95[0].toFixed(1)}, ${s.eloCi95[1].toFixed(1)}] | WR=${(s.winRate * 100).toFixed(2)}% | W-D-L=${s.wins}-${s.draws}-${s.losses} | seat0Bias=${s.seat0Bias.toFixed(4)}`,
  );
}
console.log('--- Arena Seat Bias ---');
for (const [arena, b] of Object.entries(report.arenaSeatBias)) {
  console.log(
    `${arena.padEnd(28)} | n=${b.games} S0-D-S1=${b.seat0Wins}-${b.draws}-${b.seat1Wins} | seat0Bias=${b.seat0Bias.toFixed(4)}`,
  );
}
console.log('--- Promotion Gate ---');
console.log(`OVERALL: ${report.promotionGate.pass ? 'PASS' : 'FAIL'}`);
for (const c of report.promotionGate.checks) {
  console.log(`  [${c.pass ? 'PASS' : 'FAIL'}] ${c.name}: ${c.value} (req: ${c.threshold})`);
}
console.log(`Saved report  : ${resolve(outPath)}`);
