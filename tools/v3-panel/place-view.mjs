// Package observations into a self-contained, script-free data block.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
const [input, output] = process.argv.slice(2);
assert(input && output, 'Supply places.json and a new output.html');
const reference = JSON.parse(readFileSync('benchmarks/v3/diagnostics/intent/classic8.json', 'utf8'));
const record = JSON.parse(readFileSync(input, 'utf8'));
assert.equal(record.digest, reference.summary.digest);
const attempts = reference.attempts.filter(
  (a) => a.group >= 1 && a.group <= 9 && !reference.people[a.group].specialist,
);
const expected = new Set([
  ...attempts.map((a) => [a.group, a.end.tick - 1].join('/')),
  '1/8358',
  '6/8358',
  '1/9590',
  '6/9590',
]);
for (const s of record.samples) {
  assert(expected.delete(s.group + '/' + s.tick));
  assert.equal(s.name, reference.people[s.group].name);
  const event = attempts.find((a) => a.group === s.group && a.end.tick === s.tick + 1);
  assert.equal(s.finished, event?.rejoined);
  assert.equal(s.raw.length, s.n);
  for (const k of ['same', 'ally', 'other', 'clear'])
    assert(Number.isSafeInteger(s.tally[k]) && s.tally[k] >= 0);
  assert(s.beyond <= s.n);
  assert.equal(
    Object.values(s.who).reduce((a, b) => a + b, 0),
    s.beyond - s.tally.clear,
  );
  assert.equal(new Set(s.raw.map((r) => r[0])).size, s.n);
  assert.equal(new Set(s.raw.map((r) => r[1])).size, s.n);
  assert.equal(
    Object.values(s.tally).reduce((a, b) => a + b, 0),
    s.beyond,
  );
  assert(s.n > 0 && s.n <= reference.people[s.group].n);
  let total = 0;
  for (const row of s.raw) {
    assert.equal(row.length, 6);
    assert(row.every(Number.isFinite));
    const [, , x, z, u, v] = row;
    total += Math.min(50, Math.hypot(u - x, v - z));
  }
  assert(Math.abs(s.mean - total / s.n) < 0.025, 'Incorrect mean error');
}
assert.equal(expected.size, 0);
const template = readFileSync('tools/v3-panel/places.html', 'utf8');
const token = '__PLACE_SAMPLES__';
assert.equal(template.split(token).length, 2);
const data = JSON.stringify(record)
  .replaceAll('<', '\\u003c')
  .replaceAll('>', '\\u003e')
  .replaceAll('&', '\\u0026');
writeFileSync(
  output,
  template.replace(token, () => data),
  { flag: 'wx' },
);
console.log(
  'Verified',
  record.samples.length,
  'snapshots and',
  record.samples.reduce((n, s) => n + s.n, 0),
  'assignments',
);
