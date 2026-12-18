/** Repeat the playable map checks without browser-specific or experimental options.
 * --orders writes the opening exchange on the default Wooded Valley setup.
 * --listing compares both roster orders through the end of all four mixed battles.
 */
import assert from 'node:assert/strict';
import { FIELD_RULES, profileGame } from '@battlelab/scenario-schema';
import { listing } from './listing.js';
import { play } from './trace.js';

function battle(id: string) {
  const game = profileGame(id)!;
  game.mission!.commandRules = FIELD_RULES;
  assert.deepEqual(game.mission!.generals, ['daring-v1', 'disciplined-v1']);
  assert.equal(
    game.formations.reduce((total, f) => total + f.count, 0),
    3000,
  );
  return game;
}

const mode = process.argv[2];
if (mode === '--listing') {
  for (const id of ['v4_wooded_valley', 'v4_open_steppe', 'v3_mixed_crossing', 'v3_contested_ridge']) {
    const row = listing(battle(id));
    console.log(JSON.stringify(row));
    assert.deepEqual(row.first, {}, id);
    assert(row.result[0].winner >= 0);
  }
} else if (mode === '--orders') {
  const game = battle('v4_wooded_valley');
  const { reviews, effects, summary } = play(game);
  const checks = [
    [620, 0, 2, 'push'],
    [620, 1, 12, 'brace'],
    [720, 0, 8, 'brace'],
    [720, 1, 18, 'brace'],
    [820, 1, 19, 'sweep'],
    [1220, 1, 18, 'brace'],
  ] as const;
  const exchange = checks.map(([tick, side, i, method]) => {
    const review = reviews.find((r) => r.tick === tick && r.side === side)!;
    const order = review.orders.find((o) => o.i === i)!;
    const input = review.input!;
    const contact = input.contact!;
    assert(contact.observed < contact.received && contact.received <= tick && tick - contact.observed < 120);
    assert.notDeepEqual(input.choice, input.noSight);
    assert.equal(order.method, method);
    const action = effects.find((e) => e.i === i && e.tick === tick)!;
    assert(action.moved && action.moved > tick);
    return {
      tick,
      side,
      formation: game.formations[i].id,
      contact,
      plan: input.choice,
      withoutSight: input.noSight,
      order,
      action,
    };
  });
  console.log(
    JSON.stringify(
      {
        id: game.id,
        seed: game.seed,
        field: summary.field,
        generals: summary.modes,
        tick: summary.tick,
        winner: summary.winner,
        points: summary.points,
        exchange,
      },
      null,
      2,
    ),
  );
} else {
  throw Error('Use --listing or --orders');
}
