/** Supply Lines. Cross the public scoring schedule and connection bonus in
 * the General only, leaving the legal menu, unit capabilities, opponent,
 * combat and each commander's recurrent policy untouched. */
import assert from 'node:assert/strict';
import { profileGame, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import type { DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { scorePlans, type ObjectiveTreatment } from './objective-control.js';

const staff = 'neon-113-v2',
  local = policyFor(staff),
  old = policyFor('neural-v2');
assert(local !== scripted && old !== scripted);
const treatments = ['balanced', 'uniform', 'clock', 'link', 'both'] as const;
type General = ObjectiveTreatment | 'balanced' | 'neural-v2' | typeof staff;
function game(seed: number, side: ArmyId, treatment: General) {
  const setup = profileGame('v4_supply_lines', seed)!;
  setup.mission!.generals = side ? ['balanced-v1', staff] : [staff, 'balanced-v1'];
  let changes = 0,
    armyDecisions = 0;
  const plans: unknown[] = [];
  const policy: Council = {
    fingerprint: 'time-control-v1',
    pick(...args) {
      const [b, slot, , , options] = args;
      assert(b.v.vision === 'fair-reports' && b.v.supply === 'lines-v1' && b.profile === 'balanced-v1');
      if (b.v.side !== side) return scripted.pick(...args);
      if (slot >= 0) return local.pick(...args);
      const actors = options as DirectivePlan[];
      const baseline = scripted.pick(...args);
      const decide = (arm: ObjectiveTreatment) => {
        const logits = scorePlans(b, actors, arm);
        return { index: logits.indexOf(Math.max(...logits)), logits };
      };
      const result =
        treatment === 'balanced'
          ? baseline
          : treatment === 'neural-v2'
            ? old.pick(...args)
            : treatment === staff
              ? local.pick(...args)
              : decide(treatment);
      const selected = actors[result.index];
      assert(selected);
      changes += Number(result.index !== baseline.index);
      armyDecisions++;
      plans.push([
        b.v.tick,
        selected.id,
        selected.focus,
        selected.transfers.map((t) => [t.unit, t.from, t.to]),
      ]);
      return result;
    },
  };
  const world = new BattleSimulation(setup, false, undefined, undefined, policy);
  const transfers = [0, 0],
    phases = [0, 0, 0],
    orders: unknown[] = [];
  let accepted = 0,
    rejected = 0;
  let prefix = '',
    physical = '';
  while (world.winnerArmyId < 0 && world.tick < 3600) {
    world.step();
    const m = world.mission!.current;
    if (world.tick === 19) prefix = digestState(world.captureSnapshot());
    if (world.tick === 250) physical = digestState([world.kinematicsA, world.identityPacked]);
    const supply = m.score.supply!;
    phases[supply.phase] += supply.rate[side];
    if (world.tick % 100 !== 20) continue;
    const agent = m.generalDecision!.sides[side];
    assert(agent.vision === 'fair-reports' && !agent.neuralFallback && agent.chain);
    for (const t of agent.chain.transfers) if (t.from >= -1) transfers[Number(t.from >= 0)]++;
    for (const r of agent.recipients) {
      const g = m.groups[r.groupIndex];
      if (!r.accepted) {
        rejected++;
        continue;
      }
      assert(!g.lock && world.formations[r.groupIndex].armyId === side);
      orders.push([world.tick, r.groupIndex, r.post, g.field!.order.method]);
      accepted++;
    }
  }
  const score = world.mission!.current.score;
  assert(
    armyDecisions > 0 &&
      accepted > 0 &&
      score.reason &&
      world.winnerArmyId >= 0 &&
      !world.mission!.current.generalDecision!.sides.some((a) => a.neuralFallback),
  );
  const points = controlPoints(score.controlTicks!);
  assert.equal(points[side], Math.floor(phases.reduce((a, b) => a + b, 0) / 400));
  return {
    seed,
    side,
    treatment,
    commander: staff,
    opponent: 'balanced-v1',
    prefix,
    armyDecisions,
    changes,
    first: plans[0],
    decisions: digestState(plans),
    orders: digestState(orders),
    physical,
    accepted,
    rejected,
    transfers,
    phases,
    connected: score.supply!.connectedTicks[side],
    winner: world.winnerArmyId,
    points,
    remaining: score.present,
    end: score.reason,
    tick: world.tick,
    digest: world.getStateDigest(),
  };
}
const [from = '0', count = '16', set = 'earlier'] = process.argv.slice(2);
assert(set === 'earlier' || set === 'later');
assert(
  Number.isInteger(+from) && Number.isInteger(+count) && +from >= 0 && +count >= 1 && +count + +from <= 16,
);
for (let i = +from; i < +from + +count; i++) {
  const seed: number = (set === 'earlier' ? 67110001 : 68640000) + i;
  for (const side of [0, 1] as const) {
    const arms: General[] = set === 'earlier' ? [...treatments] : [...treatments, 'neural-v2', staff];
    const rows: ReturnType<typeof game>[] = arms.map((t) => game(seed, side, t));
    assert.equal(new Set(rows.map((r) => r.prefix)).size, 1);
    if (i === 0)
      assert.deepEqual(
        game(seed, side, 'both'),
        rows.find((r) => r.treatment === 'both'),
      );
    for (const r of rows) console.log(JSON.stringify(r));
  }
}
