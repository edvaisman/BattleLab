/** Compare isolated validation rows (fitting protocol) with the same expert
 * histories read in order. This is imitation, not a win rate or a rollout. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { CONTEXT, GROUP, PLAN } from '../../../packages/simulation-core/src/v3/chain/features.js';
import type { Observation } from '../../../packages/simulation-core/src/v3/neural/network.js';
import { directory, infer, loadScale, names, sha256, type Size } from './pair.js';

const split = {
  train: ['22c0e7c8f9463505ef60d115a0662dfa51a5c64f9f0d55c97d026e87f406df5f', 756, 27],
  val: ['d8e89974469da48a7456b69799dd6c136c9cdab0c9101edf38e018801efe1791', 208, 9],
} as const;
type Role = 'general' | 'commander';
interface Label {
  map: string;
  seed: number;
  side: number;
  slot: number;
  role: Role;
  tick: number;
  expert: string;
  isV8: boolean;
  rules: string;
  obs: Observation;
  obsHash: string;
  nOptions: number;
  action: number;
  actionId: string;
  optionIds: string[];
}
function game(r: Label) {
  return [r.map, r.seed].join('/');
}
function key(r: Label) {
  return [game(r), r.side, r.slot].join('/');
}
function shape(v: number[], n: number) {
  assert(Array.isArray(v) && v.length === n && v.every(Number.isFinite));
}
function rows(part: keyof typeof split) {
  const data = gunzipSync(readFileSync(directory + part + '.jsonl.gz'), { maxOutputLength: 16_000_000 });
  const [hash, cases, games] = split[part];
  assert.equal(sha256(data), hash);
  assert.deepEqual(JSON.parse(readFileSync(directory + 'datasets.json', 'utf8'))[part], { hash, cases });
  const records: Label[] = data
    .toString('utf8')
    .trimEnd()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(records.length, cases);
  assert.equal(new Set(records.map(game)).size, games);
  assert.equal(new Set(records.map((r) => key(r) + '/' + r.tick)).size, cases);
  for (const r of records) {
    assert(Number.isInteger(r.seed) && r.seed >= 19270000 && r.seed < 19290000 && [0, 1].includes(r.side));
    assert(Number.isInteger(r.slot) && r.slot >= -1 && r.role === (r.slot < 0 ? 'general' : 'commander'));
    assert(r.tick > 0 && r.tick % 100 === 20 && r.rules === (r.isV8 ? 'profiles-v8' : 'none'));
    assert.equal(r.obsHash, createHash('sha1').update(JSON.stringify(r.obs)).digest('hex').slice(0, 12));
    assert(r.nOptions >= 2 && r.nOptions === r.obs.plans.length && r.nOptions === r.optionIds.length);
    assert(
      Number.isInteger(r.action) &&
        r.action >= 0 &&
        r.action < r.nOptions &&
        r.optionIds[r.action] === r.actionId,
    );
    shape(r.obs.context, CONTEXT);
    assert(r.obs.groups.length);
    for (const g of r.obs.groups) shape(g, GROUP);
    for (const p of r.obs.plans) shape(p, PLAN);
  }
  return records.sort((a, b) => a.tick - b.tick);
}

interface Result {
  role: Role;
  right: number;
  chosen: number;
  nll: number;
  entropy: number;
  confidence: number;
}
function score(r: Label, p: ReturnType<typeof infer>): Result {
  const top = Math.max(...p.logits);
  const logZ = top + Math.log(p.logits.reduce((s, x) => s + Math.exp(x - top), 0));
  const entropy = p.logits.reduce((s, x) => s + (logZ - x) * Math.exp(x - logZ), 0);
  return {
    role: r.role,
    right: Number(r.action === p.index),
    chosen: p.index,
    nll: logZ - p.logits[r.action],
    entropy,
    confidence: Math.exp(top - logZ),
  };
}
function metrics(values: Result[]) {
  const n = values.length;
  assert(n > 0);
  const bins = Array<number>(10).fill(0);
  let nll = 0,
    correct = 0,
    entropy = 0;
  for (const v of values) {
    nll += v.nll;
    correct += v.right;
    entropy += v.entropy;
    bins[Math.min(9, Math.floor(v.confidence * 10))] += v.confidence - v.right;
  }
  return {
    n,
    correct,
    acc: correct / n,
    nll: nll / n,
    entropy: entropy / n,
    ece: bins.reduce((s, x) => s + Math.abs(x), 0) / n,
  };
}
function summary(predictions: Result[]) {
  const general = metrics(predictions.filter((r) => r.role === 'general'));
  const commander = metrics(predictions.filter((r) => r.role === 'commander'));
  const pooled = metrics(predictions);
  // The submission defines combined calibration as the weighted mean of the two role errors.
  const ece = (general.n * general.ece + commander.n * commander.ece) / pooled.n;
  return { ...pooled, ece, general, commander };
}
function verify(actual: ReturnType<typeof metrics>, claim: ReturnType<typeof metrics>, where: string) {
  if (claim.n !== undefined) assert.equal(actual.n, claim.n);
  assert.equal(actual.acc, claim.acc, where + ' accuracy');
  for (const field of ['nll', 'entropy', 'ece'] as const) {
    // The original scores precede six-place export of the weights.
    assert(
      Math.abs(actual[field] - claim[field]) < 0.00005,
      where + ' ' + field + ' ' + actual[field] + ' vs ' + claim[field],
    );
  }
}
const keys = {
  small: 'small_46k',
  medium: 'medium_233k',
  large: 'large_1071k',
  smallTime: 'small_46k',
  mediumTime: 'medium_233k',
};
function check(name: Size, samples: Label[]) {
  const m = loadScale(name);
  const claims = JSON.parse(readFileSync(directory + 'scores.json', 'utf8'));
  const item = claims[name.endsWith('Time') ? 'equal_compute' : 'equal_data'][keys[name]];
  assert(m.params === item.params && m.armyH === item.armyH && m.cmdH === item.cmdH);
  const state = new Map<string, number[]>(),
    reset: Result[] = [],
    carry: Result[] = [];
  let corrected = 0,
    spoiled = 0,
    changed = 0;
  const examples: unknown[] = [];
  for (const r of samples) {
    const prior = state.get(key(r));
    const p = infer(m, r.obs, r.slot);
    const q = infer(m, r.obs, r.slot, prior);
    state.set(key(r), q.memory);
    const a = score(r, p),
      b = score(r, q);
    reset.push(a);
    carry.push(b);
    if (!prior) assert.deepEqual(p, q);
    if (a.chosen !== b.chosen) {
      changed++;
      corrected += b.right;
      spoiled += a.right;
      if (examples.length < 4)
        examples.push({ slot: key(r), tick: r.tick, expert: r.action, reset: a.chosen, carry: b.chosen });
    }
  }
  const isolated = summary(reset),
    sequence = summary(carry);
  verify(isolated, item.combined_val, name);
  for (const role of ['general', 'commander'] as const)
    verify(isolated[role], item.combined_val[role], name + '/' + role);
  assert.equal(isolated.correct + corrected - spoiled, sequence.correct);
  console.log(name, isolated.correct, sequence.correct, changed, corrected, spoiled);
  return { isolated, sequence, histories: state.size, changed, corrected, spoiled, examples };
}
const train = rows('train'),
  validation = rows('val'),
  all = [...train, ...validation];
assert.equal(new Set(all.map((r) => r.obsHash)).size, all.length);
assert.equal(new Set(all.map((r) => r.seed)).size, 36);
const teachers = (records: Label[]) =>
  Object.fromEntries(
    [...new Set(records.map((r) => r.expert))]
      .sort()
      .map((id) => [id, records.filter((r) => r.expert === id).length]),
  );
const report = {
  train: teachers(train),
  validation: teachers(validation),
  models: Object.fromEntries(names.map((name) => [name, check(name, validation)])),
};
const file = directory + 'heldout.json';
const encoded =
  JSON.stringify(report, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(7)) : v), 2) + '\n';
if (process.argv.includes('--write')) writeFileSync(file, encoded);
else assert.equal(readFileSync(file, 'utf8'), encoded);
