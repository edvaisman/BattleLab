import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { compile } from './forecast.js';
import { battle, DELAY, GAIN } from './trial.js';

const [path, stage] = process.argv.slice(2);
const raw = readFileSync(path);
const weights = createHash('sha256').update(raw).digest('hex');
const dir = 'benchmarks/v3/chain/field-credit/general/fit/';
const selection = JSON.parse(readFileSync(dir + 'selection.json', 'utf8'));
const parity = JSON.parse(readFileSync(dir + 'parity.json', 'utf8'));
assert(stage === 'primary' || stage === 'transfer');
assert(weights === selection.sha256 && parity.sha256 === weights);
assert(selection.protocol.repeatGain === GAIN && selection.protocol.repeatDelay === DELAY);
const chosen = selection.runs.find((v: { name: string }) => v.name === selection.selected);
assert(chosen.sha256 === weights && chosen.name === 'w' + chosen.width);
const net = compile(raw, chosen.width);
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify({ weights, ...battle(JSON.parse(line), net, stage === 'transfer') }));
}
