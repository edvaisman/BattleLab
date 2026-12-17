/** Compare both candidates against one predeclared opponent opening. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { PLAZA_ORDERS, validateScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch } from '../neural/match.js';

const base = loadGame('v3_district')!;
base.seed = 15_450_000;
base.mission!.generals = ['neural-v1', 'fair'];
assert.equal(base.mission!.orders.length, 0);
const probe = new BattleSimulation(base, false);
const reserves = probe.formations.filter(
  (f) => f.armyId === 1 && !probe.mission!.current.groups[f.index].released,
);
assert.equal(reserves.length, 4);
const opening = structuredClone(base);
for (const [i, f] of reserves.entries())
  opening.mission!.orders.push({ tick: 1, group: f.id, order: PLAZA_ORDERS[i] });
for (const f of reserves) opening.mission!.orders.push({ tick: 121, group: f.id, order: 'release' });
assert(validateScenario(opening).ok);
const check = new BattleSimulation(opening, false);
while (check.tick < 121 && check.winnerArmyId === -1) {
  check.step();
  for (const [i, f] of reserves.entries()) {
    const g = check.mission!.current.groups[f.index];
    assert(g.released);
    assert.equal(g.lock, check.tick < 121 ? 'join' : null);
    if (check.tick === 20) assert.equal(g.post, i);
  }
}
assert.equal(check.mission!.current.delivered, 8);
for (const candidate of ['fair', 'neural-v1'] as const) {
  const game = playMatch(opening, 0, candidate, 'fair');
  console.log(
    JSON.stringify({
      candidate,
      tape: digestState(opening.mission!.orders),
      winner: game.winner,
      points: game.points,
      tick: game.tick,
      opening: game.opening,
      accepted: game.candidate.accepted,
      digest: game.digest,
    }),
  );
}
