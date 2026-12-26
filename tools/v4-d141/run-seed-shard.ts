import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  D141_DEFAULT_DECISION_INTERVAL_TICKS,
  D141_DEFAULT_MAX_TICKS,
  runD141SeedShard,
} from '../../packages/simulation-core/src/v4/d141_true_symmetric_tournament/index.js';

function getArg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const seedRaw = getArg('--seed');
const outRaw = getArg('--out');
const maxTicks = Number(getArg('--max-ticks', String(D141_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  getArg('--decision-interval', String(D141_DEFAULT_DECISION_INTERVAL_TICKS)),
);

if (!seedRaw || !outRaw) {
  console.error('Usage: run-seed-shard.ts --seed <seed> --out <path> [--max-ticks 1600]');
  process.exit(1);
}

const seed = Number(seedRaw);
const outPath = resolve(outRaw);
const t0 = Date.now();
const matches = runD141SeedShard(seed, {
  maxTicks,
  decisionIntervalTicks,
  symmetricExecution: true,
});
const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
const violations = matches.reduce(
  (acc, m) =>
    acc +
    m.conservationViolations +
    m.trueDeadViolations +
    m.fogLeakViolations +
    m.nanViolations,
  0,
);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(
  outPath,
  JSON.stringify(
    {
      delivery: 141,
      seed,
      symmetricExecution: true,
      maxTicks,
      decisionIntervalTicks,
      matches,
    },
    null,
    2,
  ),
  'utf8',
);

console.log(
  `[d141-shard] seed=${seed} matches=${matches.length} violations=${violations} elapsed=${elapsedSec}s out=${outPath}`,
);
