/** Re-run or check the published test split. No training code needed. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { interval95, summarize } from './summary.js';
import type { PairResult } from './match.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    run: { type: 'string' },
    workers: { type: 'string', default: '4' },
  },
});
const root = 'benchmarks/v3/neural',
  out = values.out ?? root;
const first = 20000000;
const district = 'v3_district',
  salt = 'neon_salt_plain_standard';
const maps = [
  district,
  'neon_four_bells_standard',
  'neon_four_bells_mirrored',
  salt,
  'neon_long_orchard_wooded',
];
const initial = join(root, 'initial.json');
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const frozen = sha('packages/simulation-core/src/v3/neural/weights.json');
const training = JSON.parse(readFileSync(join(root, 'training.json'), 'utf8'));
assert.equal(training.deployed_sha256, frozen, 'Run against the selected trained actor');
assert.equal(training.initial_sha256, sha(initial), 'Incorrect initial actor');
assert(training.games === training.config.batch * training.updates.length);
assert(training.config.first + training.games <= 10000000);
assert(!training.by_map.neon_four_bells_mirrored && !training.by_map.neon_long_orchard_wooded);

const series = [
  { name: 'fair', ids: maps, pairs: 100, candidate: 'neural-v1' },
  { name: 'initial', ids: maps, pairs: 100, candidate: initial },
  { name: 'opening', ids: [district], pairs: 100, candidate: 'release-only' },
  { name: 'memory', ids: [district, salt], pairs: 100, candidate: 'zero-memory' },
  { name: 'same', ids: maps, pairs: 12, candidate: 'fair' },
  {
    name: 'transfer',
    ids: ['neon_reed_crossing', 'neon_valley_seals', 'v3_relay', 'v3_bellstone'],
    pairs: 12,
    candidate: 'neural-v1',
  },
  { name: 'large', ids: ['v3_crossroads', 'v3_ridge', 'v3_grand'], pairs: 4, candidate: 'neural-v1' },
];
function identity(id: string) {
  if (id === initial) return { mode: 'neural-v1', sha256: sha(initial) };
  if (id === 'fair' || id === 'release-only') return id;
  return { mode: id, sha256: frozen };
}
function score(pair: PairResult) {
  return pair.games.reduce((sum, g) => sum + (g.side === g.winner ? 1 : g.winner === 2 ? 0.5 : 0), 0) / 2;
}
function compare(target: PairResult[], control: PairResult[]) {
  const diff = target.map((r, i) => score(r) - score(control[i]));
  const changed = (field: 'orders' | 'winner') =>
    target.reduce(
      (sum, r, i) => sum + r.games.filter((g, j) => g[field] !== control[i].games[j][field]).length,
      0,
    );
  return {
    delta: diff.reduce((a, b) => a + b, 0) / diff.length,
    interval95: interval95(diff),
    ordersDiffer: changed('orders'),
    winnerDiffers: changed('winner'),
  };
}
const selected = series.filter((s) => !values.run || values.run === 'all' || values.run === s.name);
assert(selected.length, 'Unknown evaluation series');
const reference = new Map<string, PairResult[]>();
let games = 0;
for (const { name, ids, pairs, candidate } of selected) {
  const dir = join(out, name);
  if (values.run) {
    assert(values.out && !existsSync(dir), 'Provide --out with a fresh destination for each series');
    execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'tools/neural/bench.ts',
        '--first',
        String(first),
        '--pairs',
        String(pairs),
        '--candidate',
        candidate,
        '--opponent',
        'fair',
        '--workers',
        values.workers,
        '--out',
        dir,
        ...ids,
      ],
      { stdio: 'inherit' },
    );
  }
  const rows: PairResult[] = readFileSync(join(dir, 'pairs.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, ids.length * pairs);
  const results = ids.map((id) => {
    const sample = rows.filter((r) => r.id === id);
    assert.equal(sample.length, pairs);
    for (const [i, r] of sample.entries()) {
      assert.equal(r.seed, first + i);
      for (const g of r.games) {
        assert(g.tick > 0 && g.reason && g.digest && g.orders && g.opponentOrders);
        for (const c of [g.candidate, g.opponent]) {
          assert(c.reviews >= c.changed && c.accepted >= c.changed && c.accepted >= c.newOrders);
          assert(c.policyChoices >= 0 && c.policyChoices <= c.reviews);
          assert(c.newOrders >= c.arrived && c.arrived >= c.scoring);
        }
      }
      if (candidate === 'fair') {
        const [a, b] = r.games;
        assert.equal(a.digest, b.digest, 'Fair self-match diverged');
        assert.equal(a.orders, b.opponentOrders);
        assert.equal(b.orders, a.opponentOrders);
        assert.deepEqual(a.candidate, b.opponent);
        assert.deepEqual(a.opponent, b.candidate);
      }
    }
    const stats = summarize(sample);
    if (name === 'fair') reference.set(id, sample);
    const baseline = reference.get(id);
    if (name !== 'fair' && baseline?.length === pairs)
      console.log('Trained minus', name, id, compare(baseline, sample));
    games += 2 * pairs;
    return stats;
  });
  const report = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
  assert.deepEqual(report, {
    config: { first, pairs, ids, candidate: identity(candidate), opponent: 'fair' },
    results,
  });
  console.log('Verified', name, rows.length, 'pairs');
}
console.log('Verified', games, 'games. Actor SHA-256', frozen);
