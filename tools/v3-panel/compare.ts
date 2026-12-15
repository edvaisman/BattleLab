import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { matchTapes, readTape } from './matched.js';

const { values: v } = parseArgs({
  options: {
    left: { type: 'string' },
    right: { type: 'string' },
    html: { type: 'string' },
    out: { type: 'string' },
  },
});
assert.ok(v.left && v.right, 'Supply --left rule6.html and --right rule7.html');
const dir = 'benchmarks/v3/diagnostics/assembly/';
const json = (x: unknown) => JSON.stringify(x, (_, v) => (v instanceof Int32Array ? [...v] : v));
type Point = { tick: number; error: number; x: number; z: number; guideX: number; guideZ: number };
type Attempt = { group: number; start: Point; end: Point; next: string; rejoined: boolean };
function paired(file: string, base: string, checksum: string) {
  const tape = readTape(readFileSync(file, 'utf8'));
  const hash = createHash('sha256').update(json(tape)).digest('hex');
  // A recording alone cannot identify its simulation build. Bind it to the
  // independently archived audit, including the final tick and scores.
  assert.equal(hash, checksum, 'Unexpected motion stream for ' + base);
  const audit = JSON.parse(readFileSync(dir + base + '.json', 'utf8'));
  const { summary, revision } = audit;
  const attempts: Attempt[] = audit.attempts;
  const end = tape.frames.at(-1)!;
  assert.equal(summary.time * tape.rate, tape.end);
  assert.equal(summary.winner, end.winner);
  assert.equal(summary.digest, audit.result.digest);
  for (const key of ['present', 'inside', 'arrived'] as const)
    assert.deepEqual(end[key], audit.result.outcome[key]);
  assert.equal(attempts.length, summary.orders);
  assert.equal(attempts.filter((a) => a.rejoined).length, summary.joined);
  return { hash, revision, tape, summary, attempts };
}
const left = paired(v.left, 'R6full', '471337c832abb03c5a007400e3640a9dd2fbbc1ea4e954c88d69387b1930f43b');
const right = paired(v.right, 'R7fit', '6b5f66a2274d7fc881fda0574bc03cc7c953ac09ac1d27b3a7043ffaf263b088');
const matched = matchTapes(left.tape, right.tape);
const arms = [left, right];
const runs = arms.map(({ hash, revision, tape, summary, attempts }) => {
  const limit = matched.seconds * tape.rate;
  const resolved = attempts.filter((a) => a.end.tick <= limit);
  return {
    hash,
    revision,
    digest: summary.digest,
    seconds: summary.time,
    started: attempts.filter((a) => a.start.tick <= limit).length,
    ended: resolved.length,
    joined: resolved.filter((a) => a.rejoined).length,
  };
});
const report = { version: 1, runs, ...matched };
console.log({ ...report, byGroup: undefined });
if (v.out) writeFileSync(v.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (v.html) {
  const viewer = readFileSync('tools/v3-panel/compare.html', 'utf8');
  const token = '__MATCHED_TAPES__';
  assert.equal(viewer.split(token).length, 2);
  const data = json({ arms, report })
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  writeFileSync(
    v.html,
    viewer.replace(token, () => data),
    { flag: 'wx' },
  );
}
