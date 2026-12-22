/** A single army-wide cooldown, preserving the frozen commander's private memory. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { reference, type Fixture } from '../field-menu.js';
import { matchField } from '../field-race.js';
import { choose } from '../forecast/value.js';
import { describe } from './input.js';
import { THRESHOLD, type compile } from './value.js';

type Predictor = ReturnType<typeof compile>;
type Player = 'learn' | 'once' | 'released';

export function trial(job: Fixture, player: Player, predict: Predictor) {
  const changes: {
    tick: number;
    slot: number;
    duty: string;
    before: string;
    after: string;
    normal: number;
    value: number;
    advantage: number;
    prior: number;
    next: number;
    observation: string;
    receipt?: string;
    assignments?: number;
  }[] = [];
  const opponent: unknown[] = [];
  let calls = 0,
    blocked = 0,
    largest = 0,
    at = -Infinity;
  let sent: number[] | undefined;
  const actor: Council = {
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [board, slot, duty, , options] = args;
      assert(slot >= 0 && board.v.side === job.seat && options.length >= 2 && player !== 'released');
      const normal = reference.pick(...args);
      const tick = board.v.tick;
      if (tick - at < 600) {
        blocked++;
        return normal;
      }
      const x = describe(args);
      const values = predict(x).map((p) => p.utility);
      assert.equal(values.length, options.length);
      const { index, lead } = choose(values, normal.index, THRESHOLD);
      largest = Math.max(largest, lead);
      calls++;
      if (index === normal.index) return normal;
      assert(!sent);
      at = tick;
      const former = options[normal.index],
        selected = options[index];
      assert('orders' in selected && 'orders' in former);
      sent = selected.orders.map((a) => a.groupIndex).sort((a, b) => a - b);
      changes.push({
        tick,
        slot,
        duty,
        before: former.id,
        after: selected.id,
        normal: values[normal.index],
        value: values[index],
        advantage: lead,
        prior: former.orders.length,
        next: sent.length,
        observation: digestState([x, normal.memory]),
      });
      return { ...normal, index };
    },
  };
  const game = matchField(job, actor, player, (tick, own, other) => {
    if (other.work.length) opponent.push([tick, other.work]);
    if (!sent) return;
    const latest = changes.at(-1)!;
    assert.equal(latest.tick, tick);
    const members = own.members![latest.slot];
    const addressed = own.work.filter((r) => members.includes(r.j));
    assert.deepEqual(
      addressed.map((r) => r.j),
      sent,
      'Proposal and accepted assignments differ',
    );
    latest.receipt = digestState(addressed);
    latest.assignments = addressed.length;
    sent = undefined;
  });
  assert(!sent);
  assert(!game.change === !changes.length);
  if (game.change) {
    const f = changes[0];
    assert(
      game.change.tick === f.tick &&
        game.change.slot === f.slot &&
        game.change.duty === f.duty &&
        game.change.from === f.before &&
        game.change.to === f.after,
    );
  }
  assert(player !== 'once' || changes.length <= 1);
  return { ...game, reply: digestState(opponent), forecast: { calls, blocked, largest, changes } };
}
