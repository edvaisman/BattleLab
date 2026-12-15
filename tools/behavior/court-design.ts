import { recipe, type Recipe } from './arena.js';
import { seedSet } from './release.js';

export type Runtime = 'recoil' | 'battlelab';
export type Run = { input: Recipe; engine: Runtime; delay: number; repeat: number };
export function describe(job: Run) {
  const { mode, seed, mirror, protection, interrupt } = job.input;
  const variation = mirror ? 'mirror' : !protection ? 'no-ward' : !interrupt ? 'no-recall' : mode;
  return [job.engine, seed, variation, job.delay, job.repeat].join('-');
}

export function courtDesign(n: number, withNative = true) {
  const jobs: Run[] = [];
  for (const [index, seed] of seedSet(n, 'court/v1/paired').entries()) {
    const original = recipe(seed);
    const variants = [
      original,
      recipe(seed, 'gate'),
      recipe(seed, 'open'),
      recipe(seed, 'sealed'),
      recipe(seed, 'intact', { mirror: true }),
      recipe(seed, 'intact', { protection: false }),
      recipe(seed, 'intact', { interrupt: false }),
    ];
    for (const engine of (withNative ? ['recoil', 'battlelab'] : ['battlelab']) as Runtime[]) {
      const delay = engine === 'battlelab' ? 0 : 1;
      for (const input of variants) jobs.push({ input, engine, delay, repeat: 0 });
      if (engine === 'recoil')
        for (const extra of [0, 6]) jobs.push({ input: original, engine, delay: extra, repeat: 0 });
      if (index < 4) jobs.push({ input: original, engine, delay, repeat: 1 });
    }
  }
  return jobs;
}
