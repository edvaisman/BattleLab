/** #105 development starter. Inspect the actual training worker's two real trajectories. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import model from '../../packages/simulation-core/src/v3/neural/weights.json';
import { digestState } from '@battlelab/simulation-core';

const request = { id: 'neon_salt_plain_standard', seed: 15_400_000, sampleSeed: 15_400_900, model };
const output = spawnSync(process.execPath, ['--import', 'tsx', 'tools/neural/rollout.ts'], {
  input: JSON.stringify(request) + '\n',
  encoding: 'utf8',
  maxBuffer: 16 * 1024 ** 2,
  timeout: 120_000,
});
assert.ifError(output.error);
assert.equal(output.status, 0, output.stderr);
type Row = { tick: number; reward: number; action: number; logits: number[] };
const { id, seed, winner, reason, ticks, paths } = JSON.parse(output.stdout) as {
  id: string;
  seed: number;
  winner: number;
  reason: string;
  ticks: number;
  paths: Row[][];
};
assert.equal(seed, request.seed);
assert.equal(id, request.id);
assert.equal(paths.length, 2);
const seats = paths.map((rows, side) => {
  assert(rows.length);
  let t = 0;
  for (const row of rows) {
    assert(row.tick > t && row.tick <= ticks);
    assert(Number.isFinite(row.reward));
    assert(row.action >= 0 && row.action < row.logits.length);
    t = row.tick;
  }
  return {
    side,
    decisions: rows.length,
    first: rows[0].tick,
    last: t,
    undiscounted: rows.reduce((n, r) => n + r.reward, 0),
    trajectory: digestState(rows),
  };
});
console.log(JSON.stringify({ id, seed, winner, reason, ticks, seats }));
