import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  D123_COMMANDERS,
  D123_DEFAULT_DECISION_INTERVAL_TICKS,
  D123_DEFAULT_MAX_TICKS,
  D123_SEALED_EVAL_SEEDS,
  D123_THEATERS,
  runD123LiveMatch,
  type D123MatchResult,
} from '../../packages/simulation-core/src/v4/d123_theater_meta_router/index.js';

function main(): void {
  const seedIdx = Number(process.argv[2] ?? '0');
  const seed = D123_SEALED_EVAL_SEEDS[seedIdx];
  if (seed === undefined) {
    throw new Error(`Invalid seedIdx ${seedIdx}; expected 0..${D123_SEALED_EVAL_SEEDS.length - 1}`);
  }

  const t0 = Date.now();
  const matches: D123MatchResult[] = [];
  const commanders = D123_COMMANDERS;
  const theaters = D123_THEATERS;

  for (const theater of theaters) {
    for (let i = 0; i < commanders.length; i += 1) {
      for (let j = i + 1; j < commanders.length; j += 1) {
        const c0 = commanders[i];
        const c1 = commanders[j];
        const pairId = `sealed-${theater}-${seed}-${c0}-vs-${c1}`;
        matches.push(
          runD123LiveMatch({
            pairId,
            isSwapped: false,
            seed,
            theater,
            seat0: c0,
            seat1: c1,
            maxTicks: D123_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D123_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
        matches.push(
          runD123LiveMatch({
            pairId,
            isSwapped: true,
            seed,
            theater,
            seat0: c1,
            seat1: c0,
            maxTicks: D123_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D123_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
      }
    }
  }

  const outDir = resolve('../evidence/shards');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `d123-sealed-s${seedIdx}-${seed}.json`);
  writeFileSync(outPath, JSON.stringify({ seedIdx, seed, matches }));
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Shard s${seedIdx} seed=${seed}: ${matches.length} matches in ${elapsed}s -> ${outPath}`);
}

main();
