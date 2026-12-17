/** Development controls only. Replay both field versions through the ordinary
 * profile runner. Never substitute the detached counterfactual in the game. */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { MOTION_RULES, profileGame, type ProfileRules } from '@battlelab/scenario-schema';
import { planCommand, scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Board } from '../../packages/simulation-core/src/v3/chain/types.js';
import { play } from '../profiles/trace.js';

function observe(id: string, swapped: boolean, field: ProfileRules) {
  const game = profileGame(id);
  assert(game?.mission?.generals, 'Expected a profile board');
  game.mission.commandRules = field;
  if (swapped) game.mission.generals.reverse();

  let world: BattleSimulation;
  const views = { choices: 0, warnings: 0, recentActions: 0, differentPlans: 0, differentOrders: 0 };
  function inspect(b: Board) {
    const { tick, side } = b.v;
    const state = world.mission!.current;
    assert.equal(tick, world.tick);
    views.choices++;
    const warned = b.units.filter((u) => u.available && !u.heldBack && u.stalled);
    views.warnings += warned.length;
    // Broad independent signal, including isolated shots that deliberately
    // don't clear a blockage. Count only actions observed by this review.
    const ids = new Set(
      warned
        .filter((u) => {
          const t = state.groups[u.index].field!.stats.lastAction;
          return t >= 0 && t >= tick - 120 && t <= tick;
        })
        .map((u) => u.index),
    );
    if (!ids.size) return;
    views.recentActions += ids.size;

    // onView supplies a detached fair board. Change only the warning in
    // both representations of the same friendly rows.
    const prior = state.generalDecision!.sides[side].chain;
    function proposal(input: Board) {
      const { chain, plan } = planCommand(input, prior, scripted);
      const orders = plan.assignments.map((o) => [
        o.groupIndex,
        o.task,
        o.method,
        o.partner,
        o.x,
        o.z,
        o.releaseReserve,
      ]);
      return { goal: [chain.directive, chain.focus], orders };
    }
    const baseline = proposal(b);
    for (const u of [...b.units, ...b.v.groups])
      if (u.relation === 'own' && ids.has(u.index)) u.stalled = false;
    const alternative = proposal(b);
    if (!isDeepStrictEqual(baseline.goal, alternative.goal)) views.differentPlans++;
    if (!isDeepStrictEqual(baseline.orders, alternative.orders)) views.differentOrders++;
  }

  const { reviews, effects, formations } = play(game, {
    before: (w) => {
      world = w;
    },
    onView: inspect,
  });
  // Receipt is not arrival. Count orders to take or replace a position
  // from outside, then require one continuous second of physical presence
  // at the profile runner's threshold before loss, interruption or expiry.
  const tasks = new Map(reviews.flatMap((r) => r.orders.map((o) => [r.tick + '/' + o.i, o.task] as const)));
  const attempts = effects.filter((e) => {
    const task = tasks.get(e.tick + '/' + e.i);
    return !e.inside && (task === 'secure' || task === 'relieve');
  });
  const w = world!;
  console.log(
    JSON.stringify({
      id,
      swapped,
      field,
      seed: game.seed,
      tick: w.tick,
      digest: w.getStateDigest(),
      ...views,
      orders: effects.length,
      attempts: attempts.length,
      arrivals: attempts.filter((e) => e.arrived !== undefined).length,
      longestQuietSeconds: Math.max(...formations.map((f) => f.idle)) / 20,
    }),
  );
}

const ids = process.argv.slice(2);
for (const id of ids.length ? ids : ['v3_contested_ridge', 'v3_mixed_crossing', 'v3_banner_250'])
  for (const swapped of [false, true])
    for (const field of ['profiles-v2', MOTION_RULES] as const) observe(id, swapped, field);
