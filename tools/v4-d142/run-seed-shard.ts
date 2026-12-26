import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  assertD142Seed,
  buildD142TournamentPairs,
  D142_COMMANDER_IDS,
  D142_DEFAULT_DECISION_INTERVAL_TICKS,
  D142_DEFAULT_MAX_TICKS,
  D142_TRUE_SYMMETRIC_ARENAS,
  runD142TournamentMatch,
  type D142MatchResult,
} from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const seed = Number(parseArg('seed', '211600001'));
assertD142Seed(seed);
const outPath = parseArg('out', `evidence/shards/d142-seed-${seed}.json`);
const maxTicks = Number(parseArg('max-ticks', String(D142_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  parseArg('decision-interval', String(D142_DEFAULT_DECISION_INTERVAL_TICKS)),
);

const pairs = buildD142TournamentPairs(D142_COMMANDER_IDS);
const matches: D142MatchResult[] = [];
const t0 = Date.now();

for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
  for (const [seat0, seat1] of pairs) {
    matches.push(
      runD142TournamentMatch({
        arena,
        seed,
        seat0,
        seat1,
        maxTicks,
        decisionIntervalTicks,
      }),
    );
  }
}

const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
mkdirSync(dirname(resolve(outPath)), { recursive: true });
writeFileSync(
  resolve(outPath),
  JSON.stringify({ delivery: 142, seed, matchCount: matches.length, matches }, null, 2) + '\n',
  'utf8',
);

console.log(`Seed ${seed}: ${matches.length} matches completed in ${elapsedSec}s -> ${resolve(outPath)}`);
