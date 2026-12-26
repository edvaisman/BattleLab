import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  assertD145Seed,
  buildD145TournamentPairs,
  D145_ARENAS,
  D145_COMMANDER_IDS,
  D145_DEFAULT_DECISION_INTERVAL_TICKS,
  D145_DEFAULT_MAX_TICKS,
  runD145TournamentMatch,
  type D145MatchResult,
} from '../../packages/simulation-core/src/v4/d145_12seed_trilogy_championship/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const seed = Number(parseArg('seed', '214500001'));
assertD145Seed(seed);
const outPath = parseArg('out', `evidence/shards/d145-seed-${seed}.json`);
const maxTicks = Number(parseArg('max-ticks', String(D145_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  parseArg('decision-interval', String(D145_DEFAULT_DECISION_INTERVAL_TICKS)),
);

const pairs = buildD145TournamentPairs(D145_COMMANDER_IDS);
const matches: D145MatchResult[] = [];
const t0 = Date.now();

for (const arena of D145_ARENAS) {
  for (const [seat0, seat1] of pairs) {
    matches.push(
      runD145TournamentMatch({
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
  JSON.stringify({ delivery: 145, seed, matchCount: matches.length, matches }, null, 2) + '\n',
  'utf8',
);

console.log(
  `Seed ${seed}: ${matches.length} matches completed in ${elapsedSec}s -> ${resolve(outPath)}`,
);
