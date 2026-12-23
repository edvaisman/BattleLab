import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { compile, THRESHOLD } from './value.js';
import { trial } from './trial.js';

const [path, player] = process.argv.slice(2);
const raw = readFileSync(path);
const weights = createHash('sha256').update(raw).digest('hex');
const record = JSON.parse(
  readFileSync('benchmarks/v3/chain/field-credit/missions/fits/selection.json', 'utf8'),
);
assert(weights === record.sha256 && record.threshold === THRESHOLD);
const chosen = record.runs.find((r: { name: string }) => r.name === record.selected);
assert(chosen.sha256 === weights && chosen.name === 'w' + chosen.width);
assert(player === 'learn' || player === 'once' || player === 'released');
const predict = compile(chosen.width, raw, weights);
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify({ weights, ...trial(JSON.parse(line), player, predict) }));
}
