/** Measure the TypeScript actors on the observations of complete reviews.
 * Timings exclude observation construction, plans, physics, rendering and I/O. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { finished } from 'node:stream/promises';
import { infer, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import { capture, type Sample } from './capture.js';

const { values } = parseArgs({
  options: {
    weights: { type: 'string', default: 'packages/simulation-core/src/v3/chain/weights.json' },
    game: { type: 'string', multiple: true },
    seed: { type: 'string', default: '17490000' },
    ticks: { type: 'string', default: '620' },
    iterations: { type: 'string', default: '200' },
    samples: { type: 'string' },
  },
});
const seed = Number(values.seed),
  ticks = Number(values.ticks),
  iterations = Number(values.iterations);
assert(Number.isSafeInteger(seed) && seed > 0 && Number.isSafeInteger(ticks) && ticks >= 20);
assert(Number.isSafeInteger(iterations) && iterations >= 0);
const data = readFileSync(values.weights);
const model = parseBundle(JSON.parse(data.toString()));
const hash = createHash('sha256').update(data).digest('hex');
const output = values.samples ? createWriteStream(values.samples, { flags: 'wx' }) : undefined;
const count = (layers: typeof model.general) => Object.values(layers).reduce((a, b) => a + b.length, 0);
const params = { general: count(model.general), commander: count(model.commander) };
const time = (s: Sample) => infer(model, s.slot, s.obs, s.prior);
function measure(list: Sample[][]) {
  if (!iterations || !list.length) return;
  const run = (cases: Sample[]) => {
    const begin = performance.now();
    let checksum = 0;
    for (const s of cases) {
      const x = time(s);
      checksum += x.logits[s.selected];
    }
    const elapsed = (performance.now() - begin) * 1000;
    assert(Number.isFinite(checksum));
    return elapsed;
  };
  for (let i = 0; i < 40; i++) run(list[i % list.length]);
  const values = [];
  for (let i = 0; i < iterations; i++) for (const cases of list) values.push(run(cases));
  values.sort((a, b) => a - b);
  return {
    calls: values.length,
    medianUs: values[Math.ceil(values.length / 2) - 1],
    p95Us: values[Math.ceil(values.length * 0.95) - 1],
  };
}
const records = [];
for (const id of values.game ?? ['neon_salt_plain_standard', 'peer', 'v3_district', 'mixed', 'v3_grand']) {
  const { samples, ...record } = capture(model, id, seed, ticks);
  const batches = new Map<number, Sample[]>();
  for (const s of samples) {
    assert.deepEqual(time(s), { memory: s.memory, logits: s.scores });
    output?.write(JSON.stringify({ weights: hash, id, seed, ...s }) + '\n');
    if (!batches.has(s.tick)) batches.set(s.tick, []);
    batches.get(s.tick)!.push(s);
  }
  const role = (army: boolean) => {
    const rows = samples.filter((s) => s.slot < 0 === army);
    return {
      decisions: rows.length,
      groups: Math.max(0, ...rows.map((s) => s.obs.groups.length)),
      proposals: Math.max(0, ...rows.map((s) => s.scores.length)),
      time: measure(rows.map((s) => [s])),
    };
  };
  records.push({
    ...record,
    general: role(true),
    commander: role(false),
    activeReviews: batches.size,
    allDecisionsAtReview: measure([...batches.values()]),
  });
}
if (output) {
  output.end();
  await finished(output);
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      cpu: cpus()[0].model,
      params,
      sha256: hash,
      jsonBytes: data.length,
      gzipBytes: gzipSync(data).length,
      iterations,
      records,
    },
    null,
    2,
  ),
);
