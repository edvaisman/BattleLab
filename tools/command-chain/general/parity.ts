import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { compile, firstBest, type Memory } from './forecast.js';
import { ACTION, STATE } from './features.js';

const model = compile(readFileSync(process.argv[2]), Number(process.argv[3]));
function bytes(row: string, n: number) {
  const v = Int8Array.from(Buffer.from(row, 'base64'));
  assert.equal(v.length, n);
  return v;
}
for await (const line of createInterface({ input: process.stdin })) {
  const { earlier, current, options }: { earlier: string[]; current: string; options: string[] } =
    JSON.parse(line);
  let prior: Memory | undefined;
  for (const old of earlier) {
    const row = bytes(old, STATE + ACTION);
    prior = { hidden: model.advance(row.subarray(0, STATE), prior), chosen: row.subarray(STATE) };
  }
  const hidden = model.advance(bytes(current, STATE), prior);
  const menu = options.map((s) => model.score(hidden, bytes(s, ACTION)));
  console.log(JSON.stringify({ hidden: Array.from(hidden), menu, chosen: firstBest(menu) }));
}
