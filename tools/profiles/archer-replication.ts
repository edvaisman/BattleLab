/** Independent replays of a fixed subset of Gemini's 182-series. We chose
 * these cases before opening any Gemini result files. */
import assert from 'node:assert/strict';
import { compare, schedule, type Start } from './archer-battles.js';

export function controls(): Start[] {
  const grid = schedule().slice(0, 80);
  const tests: Start[] = [];
  for (const [offset, pair] of [
    [0, ['balanced-v1', 'disciplined-v1']],
    [7, ['daring-v1', 'economical-v1']],
  ] as const) {
    for (const g of grid) {
      if (!pair.every((profile) => g.generals.includes(profile))) continue;
      tests.push({ ...g, seed: g.seed + 100000 + offset });
    }
  }
  assert.equal(tests.length, 16);
  assert.equal(new Set(tests.map((t) => JSON.stringify(t))).size, tests.length);
  return tests;
}

if (process.argv[1]?.endsWith('/profiles/archer-replication.ts')) {
  const cases = controls();
  for (const [j, start] of cases.entries()) console.log(JSON.stringify({ j, ...compare(start) }));
}
