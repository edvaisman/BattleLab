// Offline only. Exercise the launcher's real combinations, including both
// directions of asymmetric matchups, in the ordinary fixed-step simulation.
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { boards, boardTemplate, newGame, sideOptions } from '../../apps/web/src/battleSetup.js';

const sweep = process.argv.includes('--all');
const watchdog = 45 * 60 * 20; // diagnostic failure only, never a match rule
const failures: string[] = [];
let count = 0,
  longest = 0;
for (const board of boards) {
  const source = boardTemplate(board);
  const left = sweep ? [...sideOptions(source, 0).keys()] : ['default'];
  const right = sweep ? [...sideOptions(source, 1).keys()] : ['default'];
  for (const a of left)
    for (const b of right) {
      const scenario = newGame(board, [a, b], 'deathmatch');
      const w = new BattleSimulation(scenario, false);
      const score = w.mission!.current.score;
      const key = board.id + '/' + a + '/' + b;
      assert.equal(score.zones.length, 0, key);
      const start = performance.now();
      while (w.winnerArmyId === -1 && w.tick < watchdog) w.step();
      const winner = w.winnerArmyId;
      const { generalDecision, rallyCounts } = w.mission!.current;
      assert.equal(
        generalDecision?.sides.every((g) => g.reviewCount > 0),
        true,
        key,
      );
      assert.ok(rallyCounts, key);
      const complete =
        (winner === 2 && !score.present[0] && !score.present[1] && score.reason === 'disengaged') ||
        ((winner === 0 || winner === 1) &&
          score.reason === 'last-standing' &&
          score.present[winner] > 0 &&
          !score.present[winner ^ 1]);
      if (!complete) failures.push(key);
      count++;
      longest = Math.max(longest, w.tick);
      console.log(
        JSON.stringify({
          key,
          seed: scenario.seed,
          people: w.agentCount,
          tick: w.tick,
          reason: score.reason,
          winner,
          active: score.present,
          withdrawn: score.withdrawn,
          breaks: rallyCounts.broke,
          returns: rallyCounts.returned,
          decisions: generalDecision!.sides.map((g) => g.reviewCount),
          changes: generalDecision!.sides.map((g) => g.replanCount),
          ms: Math.round(performance.now() - start),
        }),
      );
    }
}
console.log(JSON.stringify({ count, longest, failures }));
assert.deepEqual(failures, [], 'No match may end on a timer or remain active at the diagnostic limit');
