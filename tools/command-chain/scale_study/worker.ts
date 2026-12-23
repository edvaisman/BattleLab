/** Test on the same complete missions, reusing the timing study's dispatch audit.
 * No score, timing or observer data is supplied to either policy. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { reference, type Fixture } from '../field-menu.js';
import { teamFor, timingMatch } from '../timing-match.js';
import { actor } from './actor.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan } from '../../../packages/simulation-core/src/v3/chain/types.js';

const file = readFileSync(process.argv[2]);
const pin = createHash('sha256').update(file).digest('hex');
const name = process.argv[3];
const release = '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd';
assert((name === 'released') === (pin === release));
const research = name === 'released' ? reference : actor(name).team(JSON.parse(file.toString('utf8')), pin);

interface Job extends Fixture {
  commonGeneral: boolean;
  size: string;
  block: number;
  team: string;
}
function measure(job: Job) {
  assert(job.size === name && typeof job.commonGeneral === 'boolean');
  const general = job.commonGeneral ? reference : research;
  const p = teamFor(job, general, research);
  const seen = new Map<number, string>();
  const votes = [0, 0],
    repeat = [0, 0],
    micros = [0, 0];
  const timed: Council = {
    fingerprint: p.fingerprint,
    pick(...args) {
      const [board, slot, duty, , menu] = args;
      if (board.v.side !== job.seat) return p.pick(...args);
      const kind = slot < 0 ? 0 : 1;
      const before = performance.now();
      const result = p.pick(...args);
      micros[kind] += 1000 * (performance.now() - before);
      const selected = menu[result.index];
      // Consecutive eligible decisions in the same seat and command only.
      // For army decisions include the focus and complete transfer list.
      // Commander task identity is the tactic and duty, not assignment identity.
      const d = selected as DirectivePlan;
      const key =
        slot < 0 ? JSON.stringify([d.id, d.focus, d.transfers]) : JSON.stringify([duty, selected.id]);
      votes[kind]++;
      if (seen.get(slot) === key) repeat[kind]++;
      seen.set(slot, key);
      return result;
    },
  };
  const out = timingMatch(job, timed);
  for (const [i, c] of [out.plans, out.tactics].entries())
    assert.equal(
      votes[i],
      Object.values(c).reduce((a, b) => a + b, 0),
    );
  return {
    ...out,
    weights: pin,
    general: job.commonGeneral ? release : pin,
    votes,
    repeat,
    micros: micros.map(Math.round),
  };
}
for await (const line of createInterface({ input: process.stdin })) {
  const job: Job = JSON.parse(line);
  const { micros, ...game } = measure(job);
  // Replay two seats per opponent type and board. Exclude clock readings.
  const duplicate = job.seed % 1000 === 0;
  if (duplicate) {
    const { micros: _, ...again } = measure(job);
    assert.deepEqual(game, again);
  }
  console.log(JSON.stringify({ ...game, duplicate, micros }));
}
