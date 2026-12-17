/** Keep the seed, army policy and opposing controller fixed. Change a
 * single commander's first tactical choice and release it thereafter. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { type Council, scripted } from '../../packages/simulation-core/src/v3/chain/review.js';

function run(tactic: 'near' | 'drive') {
  const game = loadGame('neon_salt_plain_standard')!;
  game.seed = 16100000;
  game.mission!.generals = ['command-rules', 'fair'];
  let interventions = 0;
  const override: Council = {
    fingerprint: 'test-only',
    pick(b, slot, duty, units, options, old) {
      const pick = scripted.pick(b, slot, duty, units, options, old);
      if (b.v.tick === 20 && slot === 0) {
        pick.index = options.findIndex((o) => o.id === tactic);
        assert(pick.index >= 0);
        interventions++;
      }
      return pick;
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, override);
  const s = w.mission!.current,
    x = w.formations[0],
    g = s.groups[0];
  const moments = [],
    decisions = [],
    poses = [];
  const i = 4 * x.startAgentIdx;
  let firstArrival = -1,
    firstHit = -1;
  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    w.step();
    const a = w.kinematicsA,
      t = w.tick,
      field = g.field!;
    if (t <= 120) poses.push([a[i], a[i + 1]]);
    if (t % 100 === 20) {
      const mem = s.generalDecision!.sides[0],
        c = mem.chain!;
      const cmd = c.commanders[0];
      if (t <= 20 || c.report || cmd.accepted)
        decisions.push({
          tick: t,
          army: c.directive,
          focus: c.focus,
          report: c.report ?? null,
          commander: cmd.tactic,
          units: cmd.members,
          orders: mem.recipients.filter((o) => cmd.members.includes(o.groupIndex)).map((r) => r.groupId),
        });
    }
    const arrived = firstArrival === -1 && field.inside > 0;
    const effect = firstHit === -1 && (field.stats.taken > 0 || field.stats.damage > 0);
    if (arrived) firstArrival = t;
    if (effect) firstHit = t;
    if (t === 20 || t === 110 || arrived || effect)
      moments.push({
        tick: t,
        order: field.order,
        leg: field.leg,
        method: g.intent,
        firstMember: [a[i], a[i + 1]],
        inside: field.inside,
        stock: g.tokens,
        damage: field.stats.damage,
        taken: field.stats.taken,
      });
  }
  assert(w.winnerArmyId >= 0 && interventions === 1);
  return {
    tactic,
    unit: x.id,
    firstArrival,
    firstHit,
    decisions,
    moments,
    poses,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: s.score.reason,
    points: s.score.controlTicks && controlPoints(s.score.controlTicks),
    digest: w.getStateDigest(),
  };
}
const [{ poses: a, ...near }, { poses: b, ...drive }] = [run('near'), run('drive')];
const firstMove = a.findIndex(([x, z], i) => x !== b[i][0] || z !== b[i][1]) + 1;
assert(firstMove >= 20 && firstMove < 120);
assert.equal(near.decisions[0].army, drive.decisions[0].army);
assert.deepEqual(near.decisions[0].units, drive.decisions[0].units);
assert.notDeepEqual(near.moments[1].firstMember, drive.moments[1].firstMember);
console.log(
  JSON.stringify({ id: 'neon_salt_plain_standard', seed: 16100000, firstMove, near, drive }, null, 2),
);
