/** Headless, side-swapped tests. File identity and scenario settings accompany
 * each pair. A worker never reuses a world, action history or GRU state. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { duel, players, type Contest, type Player, type Pair } from './duel.js';

const { values } = parseArgs({ options: { weights: { type: 'string' } } });
const data = values.weights ? readFileSync(values.weights) : undefined;
const network = data ? council(JSON.parse(data.toString('utf8'))) : undefined;
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const base = sha(
  readFileSync(new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url)),
);
assert.equal(base, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
export type Row = Pair & { version: number; weights: string | null; v1: string };
const needs = (player: Player) => !['command-rules', 'fair', 'neural-v1'].includes(player);
for await (const line of createInterface({ input: process.stdin })) {
  const job: Contest = JSON.parse(line);
  assert(players.includes(job.candidate) && players.includes(job.opponent));
  assert(job.opening === 'release' || job.opening === 'free');
  assert(job.seed > 0 && Number.isSafeInteger(job.seed));
  assert.equal(needs(job.candidate) || needs(job.opponent), !!network, 'Unexpected weight configuration');
  const deployed = [job.candidate, job.opponent].includes('neural-v2');
  if (deployed) {
    const installed = readFileSync(
      new URL('../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url),
    );
    assert(data && installed.equals(data), 'Bench weights differ from deployed v2');
  }
  const row: Row = {
    version: 1,
    weights: data ? sha(data) : null,
    v1: base,
    ...duel(job, deployed ? undefined : network),
  };
  console.log(JSON.stringify(row));
}
