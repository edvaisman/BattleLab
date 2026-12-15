import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { matchTapes, readTape } from './matched.js';

const { values: v } = parseArgs({
  options: {
    classic: { type: 'boolean' },
    space: { type: 'boolean' },
    before: { type: 'string' },
    after: { type: 'string' },
    left: { type: 'string' },
    right: { type: 'string' },
    html: { type: 'string' },
    out: { type: 'string' },
  },
});
assert.ok(v.left && v.right, 'Supply --left and --right recordings');
assert(!(v.classic && v.space), 'Choose either --classic or --space');
const root = 'benchmarks/v3/diagnostics/';
const dir = root + (v.classic || v.space ? 'intent/' : 'assembly/');
assert(
  v.classic || v.space ? v.before && v.after : !v.before && !v.after,
  'Use --classic or --space with --before and --after position files',
);
const json = (x: unknown) => JSON.stringify(x, (_, v) => (v instanceof Int32Array ? [...v] : v));
type Point = { tick: number; error: number; x: number; z: number; guideX: number; guideZ: number };
type Attempt = { group: number; start: Point; end: Point; next: string; rejoined: boolean };
function paired(file: string, base: string, checksum: string, positions?: string, positionHash?: string) {
  const tape = readTape(readFileSync(file, 'utf8'));
  const hash = createHash('sha256').update(json(tape)).digest('hex');
  // A recording alone cannot identify its simulation build. Bind it to the
  // independently archived audit, including the final tick and scores.
  assert.equal(hash, checksum, 'Unexpected motion stream for ' + base);
  const audit = JSON.parse(readFileSync(dir + base + '.json', 'utf8'));
  const revision = audit.revision ?? audit.summary.revision;
  const summary = positions
    ? { ...audit.summary, ...audit.summary.totals, time: audit.summary.tick / tape.rate }
    : audit.summary;
  let stills;
  if (positions) {
    const bytes = readFileSync(positions);
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      positionHash,
      'Unexpected positions for ' + base,
    );
    const snapshots = JSON.parse(bytes.toString('utf8'));
    for (const key of ['revision', 'scenarioHash', 'digest']) assert.equal(snapshots[key], summary[key]);
    stills = snapshots.stills;
    assert.deepEqual(
      stills.map((s: { frame: { tick: number } }) => s.frame.tick),
      v.space ? [1200, 2400, 3600, 4800, 6000, 7200, 8358, 9590] : [2400, 4800, 7200, 8358, 9590],
    );
    for (const { frame, bodies, inner, gate, places } of stills) {
      const picture = audit.pictures.find((p: { tick: number }) => p.tick === frame.tick);
      assert.deepEqual(gate, picture.gate);
      assert.deepEqual(inner, picture.inner);
      assert.deepEqual(frame.present, picture.present);
      assert.deepEqual(frame.inside, picture.inside);
      assert.equal(bodies.length, tape.groups.length);
      if (v.space) assert.equal(places.length, bodies.length);
      assert.equal(frame.buffer.length, tape.frames[0].buffer.length);
      for (const [i, coordinates] of bodies.entries()) {
        assert(coordinates.length % 2 === 0 && coordinates.length <= 2 * tape.groups[i].initial);
        assert(coordinates.every(Number.isSafeInteger));
        if (v.space) {
          const values: number[] = places[i];
          assert.equal(2 * values.length, 3 * coordinates.length);
          assert(values.every((n, j) => Number.isSafeInteger(n) && (j % 3 !== 2 || (n >= 0 && n <= 3))));
        }
      }
      if (frame.tick % tape.interval === 0)
        assert.equal(json(tape.frames[frame.tick / tape.interval]), json(frame));
    }
  }
  const attempts: Attempt[] = audit.attempts;
  const end = tape.frames.at(-1)!;
  assert.equal(summary.time * tape.rate, tape.end);
  assert.equal(summary.winner, end.winner);
  if (positions) {
    const final = audit.pictures.at(-1);
    assert.equal(end.tick, final.tick);
    for (const key of ['present', 'inside'] as const) assert.deepEqual(end[key], final[key]);
  } else {
    assert.equal(summary.digest, audit.result.digest);
    for (const key of ['present', 'inside', 'arrived'] as const)
      assert.deepEqual(end[key], audit.result.outcome[key]);
  }
  assert.equal(attempts.length, summary.orders);
  assert.equal(attempts.filter((a) => a.rejoined).length, summary.joined);
  return { hash, revision, tape, summary, attempts, stills };
}
const r8 = '77707451e3d9ad794171a12d1986bb0937f306cc661ba020c6838cc16fe83a7e';
const left = v.space
  ? paired(
      v.left,
      'classic8',
      r8,
      v.before,
      '7fc71948dfe730cf210789c8a96a81d309832ff1cbf5462123273cee1581efe8',
    )
  : v.classic
    ? paired(
        v.left,
        'classic7',
        'c268926a8e5fa521989a9cda3b9c9ea3ca516f360c21c6cc5c3750a522a965d1',
        v.before,
        '976fade1ca631ea8d913b70c50bed9eebe449858ec83d06e9d726866e32e63ad',
      )
    : paired(v.left, 'R6full', '471337c832abb03c5a007400e3640a9dd2fbbc1ea4e954c88d69387b1930f43b');
const right = v.space
  ? paired(
      v.right,
      '../space/classic9',
      '17dcb63a9e80d94b1974c8d0c23eaf3707c3cc6a4da9d7d51a6c967d6fc61d70',
      v.after,
      'fc8598baf0e990d92f0910d22e61af65f9763f9a0885c7c4b4527b0a6ceb511d',
    )
  : v.classic
    ? paired(
        v.right,
        'classic8',
        r8,
        v.after,
        '01d93e78e92dd55c41f38745bc5f0c6d46c06ec44d25dc7433acb7ea060df54c',
      )
    : paired(v.right, 'R7fit', '6b5f66a2274d7fc881fda0574bc03cc7c953ac09ac1d27b3a7043ffaf263b088');
if (v.classic || v.space) assert.equal(left.summary.scenarioHash, right.summary.scenarioHash);
const space = v.space ? JSON.parse(readFileSync(root + 'space/1000001.json', 'utf8')) : undefined;
if (space) {
  assert.equal(space.scenarioHash, left.summary.scenarioHash);
  for (const [i, arm] of [left, right].entries()) {
    assert.equal(space.runs[i].revision, arm.revision);
    assert.equal(space.runs[i].digest, arm.summary.digest);
    assert.equal(space.runs[i].tick, arm.summary.tick);
  }
}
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
  const data = json({ arms, report, space })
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
