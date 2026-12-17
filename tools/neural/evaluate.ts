/** Re-run or check the published test split. No training code needed. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readLedger } from './ledger.js';
import { pairedDifference, summarize } from './summary.js';
import { checkDirectPair, checkContinuationPair, checkFixedPair } from './direct.js';
import type { PairResult } from './match.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    run: { type: 'string' },
    'check-openings': { type: 'boolean', default: false },
    workers: { type: 'string', default: '4' },
  },
});
const root = 'benchmarks/v3/neural',
  out = values.out ?? root;
const primaryFirst = 20000000;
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
const training = readLedger(join(root, 'training.json'));
const development = JSON.parse(readFileSync(join(root, 'development.json'), 'utf8'));
const profile = JSON.parse(readFileSync(join(root, 'profile.json'), 'utf8'));
assert.equal(profile.sha256, frozen, 'Inference profile is for a different model');
assert.equal(development.selected, training.selected, 'Checkpoint selection disagrees with training');
assert.equal(development.screen[0].sha256, training.initial_sha256);
for (const stage of [development.screen, development.finalists]) {
  const winner = stage.find((item: { update: number }) => item.update === development.selected);
  assert.equal(winner?.sha256, frozen, 'Selected actor missing from development results');
}
assert.equal(training.deployed_sha256, frozen, 'Run against the selected trained actor');
assert.equal(training.initial_sha256, sha(initial), 'Incorrect initial actor');

const series = [
  { name: 'fair', ids: maps, pairs: 100, candidate: 'neural-v1' },
  { name: 'full', ids: maps, pairs: 100, candidate: 'neural-v1', opponent: 'full-board' },
  {
    name: 'direct',
    ids: [district, 'neon_long_orchard_wooded'],
    pairs: 100,
    candidate: 'neural-v1',
    opponent: 'release-only',
    first: 22000000,
  },
  {
    name: 'continuation',
    ids: [district, 'neon_long_orchard_wooded'],
    pairs: 100,
    candidate: 'neural-v1',
    opponent: 'fair-after-release',
    first: 23000000,
  },
  {
    name: 'assisted',
    ids: [district, 'neon_long_orchard_wooded'],
    pairs: 100,
    candidate: 'release-then-fair',
  },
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
  if (id === 'fair' || id === 'release-only' || id === 'release-then-fair') return id;
  return { mode: id, sha256: frozen };
}
const selected = series.filter((s) => !values.run || values.run === 'all' || values.run === s.name);
assert(selected.length, 'Unknown evaluation series');
if (values['check-openings'])
  assert(
    selected.some((s) => ['direct', 'continuation', 'assisted'].includes(s.name)),
    'Use --check-openings with the direct, continuation or assisted comparison',
  );
const reference = new Map<string, PairResult[]>();
let games = 0;
for (const { name, ids, pairs, candidate, opponent = 'fair', first = primaryFirst } of selected) {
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
        opponent,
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
  if (name === 'same') {
    const original = readFileSync(join(root, 'same/original.txt'), 'utf8').trimEnd().split('\n');
    assert.deepEqual(
      rows.map((r) => [r.id, r.seed, r.games[0].digest].join(' ')),
      original,
      'Fair must match the pre-neural #91 baseline',
    );
  }
  const results = ids.map((id) => {
    const sample = rows.filter((r) => r.id === id);
    assert.equal(sample.length, pairs);
    for (const [i, r] of sample.entries()) {
      assert.equal(r.seed, first + i);
      if (name === 'direct') {
        const released = id === district ? 4 : 1;
        for (const game of r.games) {
          assert.equal(game.opening, 'reinforce');
          assert.equal(game.opponent.accepted, released);
          assert.equal(game.opponent.changed, 1);
          assert(game.candidate.accepted >= released);
        }
        if (values['check-openings']) checkDirectPair(r);
      }
      if (name === 'continuation') {
        assert.match(r.games[0].commonOpening ?? '', /^[0-9a-f]{16}$/);
        assert.equal(r.games[1].commonOpening, r.games[0].commonOpening);
        for (const game of r.games) {
          const released = id === district ? 4 : 1;
          assert.equal(game.opening, 'reinforce');
          assert.equal(game.opponent.policyChoices, 1);
          assert(game.candidate.accepted >= released && game.opponent.accepted >= released);
          assert(game.opponent.reviews > 1);
        }
        if (values['check-openings']) checkContinuationPair(r);
      }
      if (name === 'assisted') {
        const released = id === district ? 4 : 1;
        for (const game of r.games) {
          assert.match(game.fixedOpening ?? '', /^[0-9a-f]{16}$/);
          assert.equal(game.opening, 'reinforce');
          assert.equal(game.candidate.policyChoices, 1);
          assert.equal(game.opponent.policyChoices, 0);
          assert(game.candidate.accepted >= released && game.candidate.reviews > 1);
        }
        if (values['check-openings']) checkFixedPair(r);
      }
      if (candidate === 'fair') {
        const [a, b] = r.games;
        assert.equal(a.digest, b.digest, 'Fair self-match diverged');
        assert.equal(a.tick, b.tick);
        assert.equal(a.winner, b.winner);
        assert.equal(a.reason, b.reason);
        assert.deepEqual(a.points, b.points);
        assert.equal(a.orders, b.opponentOrders);
        assert.equal(b.orders, a.opponentOrders);
        assert.deepEqual(a.candidate, b.opponent);
        assert.deepEqual(a.opponent, b.candidate);
      }
    }
    const stats = summarize(sample);
    if (name === 'fair') reference.set(id, sample);
    const baseline = first === primaryFirst ? reference.get(id) : undefined;
    if (name === 'full' && baseline?.length === pairs)
      console.log('Fair opponent minus full-board opponent', id, pairedDifference(baseline, sample));
    else if (name !== 'fair' && baseline?.length === pairs)
      console.log('Trained minus', name, id, pairedDifference(baseline, sample));
    games += 2 * pairs;
    return stats;
  });
  const report = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
  assert.deepEqual(report, {
    config: { first, pairs, ids, candidate: identity(candidate), opponent },
    results,
  });
  console.log('Verified', name, rows.length, 'pairs');
  if (name === 'assisted' && values['check-openings'])
    console.log(
      'Verified fixed release against the deployed opening and unmodified Fair for',
      2 * rows.length,
      'games',
    );
  if (name === 'continuation' && values['check-openings'])
    console.log('Verified common full state through tick 20 for', 2 * rows.length, 'games');
  if (name === 'direct' && values['check-openings'])
    console.log('Verified identical openings and opponent order digests for', 2 * rows.length, 'games');
}
console.log('Verified', games, 'games. Actor SHA-256', frozen);
