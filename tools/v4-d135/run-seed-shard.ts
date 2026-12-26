import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D135_DEFAULT_DECISION_INTERVAL_TICKS,
  D135_DEFAULT_MAX_TICKS,
  runD135SeedShard,
} from '../../packages/simulation-core/src/v4/d135_seat_bias_audit/index.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const seed = Number(getArg('--seed', '0'));
const outPath = resolve(getArg('--out', `artifacts/d135/shard-${seed}.json`));
const maxTicks = Number(getArg('--max-ticks', String(D135_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  getArg('--decision-interval', String(D135_DEFAULT_DECISION_INTERVAL_TICKS)),
);

const t0 = Date.now();
const matches = runD135SeedShard(seed, { maxTicks, decisionIntervalTicks });
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify({ seed, maxTicks, decisionIntervalTicks, matches }, null, 2)}\n`, 'utf8');

console.log(
  `D135 shard seed=${seed}: ${matches.length} matches completed in ${elapsedSec}s -> ${outPath}`,
);
