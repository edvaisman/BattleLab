import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  D113_DEFAULT_COMMANDERS,
  D113_DEFAULT_DECISION_INTERVAL_TICKS,
  D113_DEFAULT_DEV_EVAL_SEEDS,
  D113_DEFAULT_MAX_TICKS,
  D113_DEFAULT_SEALED_EVAL_SEEDS,
  D113_DEFAULT_THEATERS,
  runLiveMatch,
  type D113MatchResult,
  type D113Split,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';

function main(): void {
  const split = (process.argv[2] ?? 'dev') as D113Split;
  const seedIdx = Number(process.argv[3] ?? '0');
  if (split !== 'dev' && split !== 'sealed') {
    throw new Error(`Invalid split: ${split}`);
  }
  const seeds = split === 'dev' ? D113_DEFAULT_DEV_EVAL_SEEDS : D113_DEFAULT_SEALED_EVAL_SEEDS;
  const seed = seeds[seedIdx];
  if (seed === undefined) {
    throw new Error(`Invalid seedIdx ${seedIdx} for split ${split}`);
  }

  const t0 = Date.now();
  const matches: D113MatchResult[] = [];
  const commanders = D113_DEFAULT_COMMANDERS;
  const theaters = D113_DEFAULT_THEATERS;

  for (const theater of theaters) {
    for (let i = 0; i < commanders.length; i += 1) {
      for (let j = i + 1; j < commanders.length; j += 1) {
        const c0 = commanders[i];
        const c1 = commanders[j];
        const pairId = `${split}-${theater}-${seed}-${c0}-vs-${c1}`;
        matches.push(
          runLiveMatch({
            pairId,
            isSwapped: false,
            seed,
            split,
            theater,
            seat0: c0,
            seat1: c1,
            maxTicks: D113_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
        matches.push(
          runLiveMatch({
            pairId,
            isSwapped: true,
            seed,
            split,
            theater,
            seat0: c1,
            seat1: c0,
            maxTicks: D113_DEFAULT_MAX_TICKS,
            decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
          }),
        );
      }
    }
  }

  const outDir = resolve('../evidence/shards');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `d113-${split}-s${seedIdx}-${seed}.json`);
  writeFileSync(outPath, JSON.stringify({ split, seed, matches }));
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Shard ${split}[${seedIdx}] seed=${seed}: ${matches.length} matches in ${elapsed}s -> ${outPath}`);
}

main();
