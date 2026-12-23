/** Standalone experiment. The deployed policy still advances its own hidden
 * state. Intervention changes only the index of an already legal choice. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import { initial } from '../../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { reference, type Fixture } from '../field-menu.js';
import { matchField } from '../field-race.js';
import { choose, type compile } from './value.js';

type Player = Parameters<typeof matchField>[2];
type Predictor = ReturnType<typeof compile>;
export function trial(job: Fixture, player: Player, estimate: Predictor) {
  const interventions: {
    tick: number;
    slot: number;
    duty: string;
    before: string;
    after: string;
    original: number;
    forecast: number;
    lead: number;
    proposals: number;
    receipt: string;
    assignmentChange: number;
  }[] = [];
  let calls = 0,
    largest = 0,
    maxPlans = 0;
  const actor: Council = {
    // Identity covers the deployed recurrence. The separate override, its
    // digest and all changes are recorded outside the simulation.
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [b, slot, duty, units, options, prior] = args;
      assert(b.v.side === job.seat && slot >= 0 && b.v.vision === 'fair-reports');
      assert(options.length >= 2 && (player === 'learn' || player === 'once'));
      const base = reference.pick(...args);
      const obs = observe(b, slot, duty, units, options);
      const forecast = estimate(obs, prior ?? initial(slot));
      assert.equal(forecast.length, options.length);
      const values = forecast.map((v) => v.utility);
      const { index, lead } = choose(values, base.index);
      calls++;
      largest = Math.max(largest, lead);
      maxPlans = Math.max(maxPlans, options.length);
      if (index === base.index) return base;
      const former = options[base.index],
        next = options[index];
      assert('orders' in former && 'orders' in next);
      const before = former.orders,
        after = next.orders;
      assert.notDeepEqual(before, after);
      for (const order of after) assert(units.some((u) => u.index === order.groupIndex));
      interventions.push({
        tick: b.v.tick,
        slot,
        duty,
        before: former.id,
        after: next.id,
        original: values[base.index],
        forecast: values[index],
        lead,
        proposals: options.length,
        receipt: digestState([obs, prior, base.memory]),
        assignmentChange: after.length - before.length,
      });
      return { ...base, index };
    },
  };
  const played = matchField(job, actor, player);
  assert((played.change !== undefined) === !!interventions.length);
  if (played.change) {
    assert.equal(played.change.input, interventions[0].receipt);
    assert.equal(played.change.tick, interventions[0].tick);
    assert.equal(played.change.slot, interventions[0].slot);
  }
  assert(player !== 'once' || interventions.length <= 1);
  return { ...played, forecast: { calls, largest, maxPlans, interventions } };
}
