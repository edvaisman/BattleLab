/** Independent replay of Neon's commander-only treatments. The observer
 * follows accepted dispatches through execution, including one-option reviews. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { type ArmyId, FIELD_RULES } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { council, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { atReview, type Edge } from './arrival-edge.js';
import { reference, dispatch, result } from './field-menu.js';

const pins = {
  released: '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd',
  legacy: '7bd876c1e64cafd981189dc28d058d6cccc1aae1a7899685f3bd4d0142022f4b',
  corrected: '98691ad017f41c328ac92664351b822639de1acd3460a5520077e810e7e219ce',
  terminal: '84169f1f7a6d19879075311a1ca8fc576b77750642bce72e6956310b943e722d',
};
export type Name = keyof typeof pins;
type Game = {
  id: string;
  seed: number;
  seat: ArmyId;
  rival: 'command-rules' | 'fair' | 'neural-v2' | 'balanced-v1';
};
const boards = [
  'neon_north_market_peer_40v40',
  'neon_salt_plain_standard',
  'neon_four_bells_standard',
  'v3_court',
];
const fields = ['v3_contested_ridge', 'v4_open_steppe', 'v4_wooded_valley'];
const root = 'benchmarks/v3/chain/field-credit/neon-timing/';
function load(name: Name) {
  assert(Object.hasOwn(pins, name));
  const data =
    name === 'released'
      ? readFileSync('packages/simulation-core/src/v3/chain/weights.json')
      : gunzipSync(readFileSync(root + name + '.json.gz'), { maxOutputLength: 600000 });
  assert.equal(createHash('sha256').update(data).digest('hex'), pins[name]);
  return parseBundle(JSON.parse(data.toString('utf8')));
}
const deployed = load('released');
assert.equal(council(deployed).fingerprint, reference.fingerprint);

type Goal = { x: number; z: number; start: number; arrived: boolean; inside: boolean; closer: boolean };
function stats() {
  return {
    accepted: 0,
    settled: 0,
    alreadyClose: 0,
    fromOutside: 0,
    reached: 0,
    advanced: 0,
    reachedAndInside: 0,
    interrupted: 0,
    superseded: 0,
    unfinished: 0,
    everInside: 0,
  };
}

export function team(name: Name) {
  const pair = load(name);
  assert.deepEqual(pair.general, deployed.general);
  const player = council(pair);
  return function game(job: Game, events?: Edge[]) {
    const { seat, id, seed, rival } = job,
      field = fields.includes(id);
    assert((seat === 0 || seat === 1) && Number.isSafeInteger(seed));
    assert(
      field
        ? rival === 'balanced-v1'
        : boards.includes(id) && ['command-rules', 'fair', 'neural-v2'].includes(rival),
    );
    const s = loadGame(id);
    assert(s?.mission);
    s.seed = seed;
    if (field) {
      assert.equal(FIELD_RULES, 'profiles-v8');
      assert.equal(
        s.formations.reduce((n, f) => n + f.count, 0),
        3000,
      );
      s.mission.commandRules = FIELD_RULES;
    } else {
      s.mission.engine = 'command-v1';
      assert(!s.mission.commandRules);
    }
    // Use actual deployed labels. They share the same menus as the source
    // worker's command-rules and balanced-v1 stand-ins.
    s.mission.generals = seat === 0 ? ['neural-v2', rival] : [rival, 'neural-v2'];
    const votes: Record<string, number> = {},
      orders: unknown[] = [],
      tally = stats();
    const open = new Map<number, Goal>();
    let first = '',
      proposed = 0,
      trials = 0;
    const controller: Council = {
      fingerprint: player.fingerprint,
      pick(...args) {
        const [b, slot, , , options] = args;
        assert.equal(b.v.vision, 'fair-reports');
        if (field) assert.equal(b.fieldRevision, FIELD_RULES);
        if (b.v.side !== seat) return (rival === 'neural-v2' ? reference : scripted).pick(...args);
        if (slot < 0) return reference.pick(...args);
        const vote = player.pick(...args),
          choice = options[vote.index];
        assert('orders' in choice);
        votes[choice.id] = (votes[choice.id] ?? 0) + 1;
        proposed += choice.orders.length;
        trials++;
        return vote;
      },
    };
    function settle(j: number, reason: 'interrupted' | 'superseded' | 'unfinished') {
      const task = open.get(j);
      if (!task) return;
      tally.settled++;
      if (task.start <= 12) tally.alreadyClose++;
      else {
        tally.fromOutside++;
        if (task.arrived) tally.reached++;
        else tally[reason]++;
        if (task.closer) tally.advanced++;
        if (task.inside) tally.everInside++;
        if (task.arrived && task.inside) tally.reachedAndInside++;
      }
      open.delete(j);
    }
    const w = new BattleSimulation(s, false, undefined, undefined, controller, () => {
      const a = w.mission!.current.generalDecision!.sides[seat],
        c = a.chain!;
      const work = dispatch(w, seat).work;
      if (!first)
        first = digestState([
          c.focus,
          c.directive,
          c.memory,
          c.transfers,
          c.commanders.map((k) => k.members),
        ]);
      if (work.length) orders.push([w.tick, work]);
      for (const { j, x, z } of work) {
        const previous = open.get(j);
        if (previous && !previous.arrived) atReview(events, w.tick, w.formations[j], previous, 'replaced');
        settle(j, 'superseded');
        const f = w.formations[j],
          start = Math.hypot(x - f.centroidX, z - f.centroidZ);
        assert(Number.isFinite(start));
        open.set(j, { x, z, start, arrived: start <= 12, inside: false, closer: false });
        tally.accepted++;
      }
    });
    while (w.tick < s.mission.seconds * 20 && w.winnerArmyId < 0) {
      w.step();
      const groups = w.mission!.current.groups;
      for (const [j, goal] of open) {
        const f = w.formations[j],
          g = groups[j];
        if (g.lock || !g.released || f.isRouting || !f.aliveCount) {
          settle(j, 'interrupted');
          continue;
        }
        const distance = Math.hypot(goal.x - f.centroidX, goal.z - f.centroidZ);
        goal.arrived ||= distance <= 12;
        goal.closer ||= distance < goal.start - 1;
        goal.inside ||= g.field!.inside > 0;
      }
    }
    for (const j of open.keys()) settle(j, 'unfinished');
    assert(tally.accepted === tally.settled && tally.fromOutside + tally.alreadyClose === tally.accepted);
    assert(tally.fromOutside === tally.reached + tally.interrupted + tally.superseded + tally.unfinished);
    assert(first && trials && trials === Object.values(votes).reduce((x, y) => x + y, 0));
    return {
      ...job,
      team: name,
      weights: pins[name],
      rules: field ? FIELD_RULES : 'command-v1',
      votes,
      trials,
      proposed,
      first,
      tally,
      orders: digestState(orders),
      base: result(w, seat),
    };
  };
}
