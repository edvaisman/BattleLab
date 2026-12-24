import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  D130_COMMANDERS,
  D130_DEFAULT_DECISION_INTERVAL_TICKS,
  D130_DEFAULT_MAX_TICKS,
  D130_SEALED_EVAL_SEEDS,
  D130_THEATERS,
  runD130LiveMatch,
  type D130MatchResult,
} from '../../packages/simulation-core/src/v4/d130_router_v2_tournament/index.js';

function main(): void {
  const seedIdx = Number(process.argv[2] ?? '0');
  const seed = D130_SEALED_EVAL_SEEDS[seedIdx];
  if (seed === undefined) {
    throw new Error(`Invalid seedIdx ${seedIdx}; expected 0..${D130_SEALED_EVAL_SEEDS.length - 1}`);
  }

  const t0 = Date.now();
  const matches: D130MatchResult[] = [];
  const commanders = D130_COMMANDERS;
  const theaters = D130_THEATERS;

  for (const theater of theaters) {
    for (let i = 0; i < commanders.length; i += 1) {
      for (let j = i + 1; j < commanders.length; j += 1) {
        const c0 = commanders[i];
        const c1 = commanders[j];
        const pairId = `sealed-${theater}-${seed}-${c0}-vs-${c1}`;
        matches.push(
          runD130LiveMatch({
            pairId,
            isSwapped: false,
            seed,
            theater,
            seat0: c0,
            seat1: c1,
            maxTicks: D130_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D130_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
        matches.push(
          runD130LiveMatch({
            pairId,
            isSwapped: true,
            seed,
            theater,
            seat0: c1,
            seat1: c0,
            maxTicks: D130_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D130_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
      }
    }
  }

  const outDir = resolve('../evidence/shards');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `d130-sealed-s${seedIdx}-${seed}.json`);
  writeFileSync(outPath, JSON.stringify({ seedIdx, seed, matches }));
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Shard s${seedIdx} seed=${seed}: ${matches.length} matches in ${elapsed}s -> ${outPath}`);
}

main();
