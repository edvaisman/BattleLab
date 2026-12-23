import { expect, it } from 'vitest';
import { play } from '../tools/command-chain/opening/trial.js';

it('makes one legal change on North Market with a contrary result on an old example', () => {
  const match = play({ id: 'neon_north_market_peer_40v40', seed: 19020000, rival: 'fair', seat: 0 }, true);
  if (!('decision' in match)) throw Error('Missing North Market disagreement');
  const d = match.decision;
  expect(match.stock).toBe(match.base.digest);
  expect([d.tick, d.slot, d.names[d.selected], d.names[d.rule]]).toEqual([20, 0, 'combine', 'continue']);
  expect(match.branches.map((a) => a.name)).toEqual(d.names);
  expect(match.branches.map((a) => a.score)).toEqual([0, 0, 0, 1, 1]);
  expect(match.branches[d.selected].digest).toBe(match.base.digest);
  expect(new Set(match.branches.map((a) => a.earlyMotion)).size).toBe(5);
}, 120000);

it('keeps hidden rival identity out of the initial field choice even when endings diverge', () => {
  const [fair, rules] = (['fair', 'command-rules'] as const).map((rival) =>
    play({ id: 'neon_salt_plain_standard', seed: 19020000, seat: 1, rival }, true),
  );
  if (!('decision' in fair && 'decision' in rules)) throw Error('Missing Salt Plain disagreement');
  expect(fair.stock).toBe(fair.base.digest);
  expect(rules.stock).not.toBe(rules.base.digest);
  expect(fair.decision.features).toEqual(rules.decision.features);
  expect(fair.decision.next).toBe(rules.decision.next);
  expect(fair.branches.map((a) => a.work)).toEqual(rules.branches.map((a) => a.work));
  expect(fair.branches.map((a) => a.earlyMotion)).toEqual(rules.branches.map((a) => a.earlyMotion));
  expect(fair.branches[0].score).toBe(1);
  expect(rules.branches[0].score).toBe(0);
}, 120000);
