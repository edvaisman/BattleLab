/** Repeat every production pair in #100 under two isolated changes to sight.
 * Write JSONL to stdout. No saved timings or external input are needed. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getWeightsFingerprint, type StudySeedRow } from '../neon-neural-transfer/control.js';
import { compact, runPairCounterfactual, type runVisibilityStudy } from './study.js';

type Trial = ReturnType<typeof compact>;
type Entry = Pick<StudySeedRow, 'id' | 'seed' | 'matchup' | 'side'> & {
  current: Trial;
  filterSight: Trial;
  twoList: Trial;
};
const weights = getWeightsFingerprint();
assert.equal(weights.sha256, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
const reference: StudySeedRow[] = readFileSync(
  new URL('../neon-neural-transfer/roster-order.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const key = ({ id, seed, matchup, side }: StudySeedRow | Entry) => JSON.stringify([id, seed, matchup, side]);
assert.equal(new Set(reference.map(key)).size, 96);
assert.equal(reference.length, 96);
function check(entry: Entry, r: StudySeedRow) {
  const { current: a, filterSight: b, twoList: c } = entry;
  assert.equal(key(entry), key(r));
  assert.deepEqual(a.digests, [r.normalDigest, r.reorderedDigest]);
  assert.deepEqual(a.ticks, [r.normalTick, r.reorderedTick]);
  assert.deepEqual(a.points, [r.normalPoints, r.reorderedPoints]);
  assert.deepEqual(a.winners, [r.normalWinner, r.reorderedWinner]);
  assert.deepEqual(
    a.orders,
    [r.normalOrders, r.reorderedOrders].map((jobs) => (r.side === 0 ? jobs : [...jobs].reverse())),
  );
  // Compare full digests within a listing. Across listings the digest
  // includes storage order, so compare semantic observations and results.
  const { sight: scansB, ...resultB } = b,
    { sight: scansC, ...resultC } = c;
  assert.deepEqual(resultB, resultC);
  for (const [i, metrics] of scansC.entries()) {
    assert.equal(scansB[i].entriesDelivered, metrics.entriesDelivered);
    assert.equal(scansB[i].sightQueries, metrics.sightQueries);
    assert.equal(metrics.wastedScans, 0);
    assert(metrics.maxCellScans <= 6);
  }
  for (const [trial, expected] of [
    [a, 'current'],
    [b, 'filter-sight'],
    [c, 'two-list'],
  ] as const) {
    for (const field of [
      trial.sight,
      trial.digests,
      trial.ticks,
      trial.orders,
      trial.points,
      trial.reasons,
      trial.winners,
    ])
      assert.equal(field.length, 2);
    for (const metrics of trial.sight) {
      assert.equal(metrics.mode, expected);
      assert.equal(metrics.entriesScanned, metrics.entriesDelivered + metrics.wastedScans);
      assert(metrics.sightQueries > 0 && metrics.entriesDelivered > 0);
    }
  }
}
const args = process.argv.slice(2);
const verify = args.length === 0;
const prior: Entry[] = verify
  ? readFileSync(new URL('./visibility.jsonl', import.meta.url), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  : [];
if (verify) assert.equal(prior.length, reference.length);
else
  assert(
    args[0] === '--run' && (args.length === 1 || (args.length === 3 && args[1] === '--fair' && args[2])),
    'Expected --run [--fair path-to-study.json]',
  );
const fair: ReturnType<typeof runVisibilityStudy> | undefined = args[2]
  ? JSON.parse(readFileSync(args[2], 'utf8'))
  : undefined;
if (fair) {
  assert.deepEqual(fair.weights, weights);
  assert(fair.duplicateControl.identical && fair.duplicateControl.digestMatch);
  assert.equal(fair.rows.length, 24);
}
const all: Entry[] = [];
for (const r of reference) {
  const { id, seed, matchup, side } = r;
  const neuralSide =
    matchup === 'neural-vs-neural' ? 'both' : matchup === 'neural-vs-fair' ? side : undefined;
  const run = (mode: Parameters<typeof runPairCounterfactual>[2]) =>
    compact(runPairCounterfactual(id, seed, mode, { neuralSide }));
  const cached =
    matchup === 'fair-vs-fair' ? fair?.rows.find((row) => row.id === id && row.seed === seed) : undefined;
  if (fair && matchup === 'fair-vs-fair') assert(cached, 'Missing cached Fair pair');
  const row = verify
    ? prior[all.length]
    : {
        id,
        seed,
        matchup,
        side,
        current: cached?.current ?? run('current'),
        filterSight: cached?.filterSight ?? run('filter-sight'),
        twoList: cached?.twoList ?? run('two-list'),
      };
  check(row, r);
  all.push(row);
  if (!verify) console.log(JSON.stringify(row));
}
for (const id of [...new Set(all.map((r) => r.id))]) {
  for (const matchup of [...new Set(all.map((r) => r.matchup))]) {
    const rows = all.filter((r) => r.id === id && r.matchup === matchup);
    for (const mode of ['current', 'filterSight', 'twoList'] as const) {
      const trials = rows.map((r) => r[mode]);
      const different = (x: unknown[]) => JSON.stringify(x[0]) !== JSON.stringify(x[1]);
      const scans = trials.flatMap((t) => t.sight);
      console.error(
        id,
        matchup,
        mode,
        JSON.stringify({
          pairs: rows.length,
          first: trials.filter((t) => t.firstTick !== null).length,
          orders: trials.filter((t) => different(t.orders)).length,
          timing: trials.filter((t) => different(t.ticks)).length,
          scores: trials.filter((t) => different(t.points)).length,
          winners: trials.filter((t) => different(t.winners)).length,
          maxCellScans: Math.max(...scans.map((s) => s.maxCellScans)),
          extraBytes: Math.max(...scans.map((s) => s.extraBytes)),
          scans: scans.reduce((s, x) => s + x.entriesScanned, 0),
          wasted: scans.reduce((s, x) => s + x.wastedScans, 0),
        }),
      );
    }
  }
}
