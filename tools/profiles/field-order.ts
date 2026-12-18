/** Rerun the hold missions where the earlier command engine used file
 * order for the spawn draws. Each original army assignment gets two
 * versions of the same field. Only the order of listing the armies differs.
 * This measures the current rules separately from the frozen command trial.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PROFILE_RULES, type ArmyId, type GeneralMode } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { fieldSetup } from '../command-chain/field.js';
import { listing } from './listing.js';

const weights = createHash('sha256')
  .update(readFileSync(new URL('../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url)))
  .digest('hex');
assert.equal(weights, '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd');
assert.equal(PROFILE_RULES, 'profiles-v4');
const sides = [0, 1] as const;
const [board, first = '0', end] = process.argv.slice(2);
assert(['peer', 'challenge', 'mixed'].includes(board));
const count = board === 'mixed' ? 16 : 40;
const lo = Number(first),
  hi = end ? Number(end) : count;
assert(Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && lo >= 0 && hi > lo && hi <= count);

function play(seed: number, seat: ArmyId) {
  const s = fieldSetup(board, seed, 'command-rules');
  const m = s.mission!;
  assert(m.kind === 'hold' && !m.scoring);
  const modes: [GeneralMode, GeneralMode] = seat === 0 ? ['neural-v2', 'fair'] : ['fair', 'neural-v2'];
  m.commandRules = PROFILE_RULES;
  m.generals = modes;
  const people = sides.map((i) =>
    s.formations.filter((f) => f.armyId === i).reduce((n, f) => n + f.count, 0),
  );
  assert.deepEqual(people, board === 'mixed' ? [3000, 2000] : [board === 'peer' ? 40 : 250, 40]);
  const orders = [0, 0];
  let differingReview: number | undefined;
  function decisions(w: BattleSimulation) {
    const state = w.mission!.current;
    return sides.map((i) => {
      const r = state.generalDecision!.sides[i];
      assert(
        r.lastReviewTick === w.tick &&
          r.mode === modes[i] &&
          r.vision === 'fair-reports' &&
          !r.neuralFallback,
      );
      assert.equal(!!r.chain, seat === i);
      const id = (index: number) => w.formations[index]?.id ?? '';
      const accepted = r.recipients
        .filter((x) => x.accepted)
        .map((x) => {
          const j = x.groupIndex,
            g = state.groups[j],
            a = g.field!.order;
          assert(w.formations[j].armyId === i && !g.lock && g.assignedAt === w.tick);
          assert(!r.chain || (a.issuer && r.chain.commanders[a.issuer.slot].members.includes(j)));
          return [id(j), x.task, x.post, a.x, a.z, a.method, id(a.partner), a.issuer];
        });
      const members = r.chain?.commanders.map((c) => [c.slot, c.tactic, c.members.map(id)]);
      return { plan: r.planId, focus: r.chain?.focus, accepted, members };
    });
  }
  const comparison = listing(s, undefined, (a, b) => {
    const l = decisions(a),
      r = decisions(b);
    if (JSON.stringify(l) !== JSON.stringify(r)) differingReview ??= a.tick;
    sides.forEach((i) => (orders[i] += l[i].accepted.length));
  });
  assert(comparison.result.every((x) => x.winner >= 0));
  return { board, seat, weights, people, orders, differingReview, ...comparison };
}
for (let n = lo; n < hi; n++) for (const i of sides) console.log(JSON.stringify(play(31000000 + n, i)));
