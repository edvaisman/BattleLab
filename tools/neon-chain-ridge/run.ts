/** Working contract example on the existing Ridge. Replace the diagnostic
 * input with the authored encounter as specified in the assignment. */
import assert from 'node:assert/strict';
import { createMission, parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
const game = createMission('ridge', { outriders: true });
game.seed = 18000000;
game.mission!.engine = 'command-v1';
game.mission!.commandRules = 'profiles-v1';
game.mission!.generals = ['daring-v1', 'disciplined-v1'];
const portable = parseScenarioJson(serializeScenario(game));
assert(portable.value, portable.errors.join(', '));
const w = new BattleSimulation(portable.value, false);
while (w.tick < 20) w.step();
const s = w.mission!.current;
console.log(
  JSON.stringify({
    id: w.scenario.id,
    terrain: w.scenario.terrain.preset,
    rosters: [0, 1].map((side) => {
      const units = w.formations.filter((f) => f.armyId === side);
      return {
        people: units.reduce((sum, f) => sum + f.initialCount, 0),
        roles: units.map((f) => s.groups[f.index].profile.role),
        reserves: s.generalDecision!.sides[side].chain!.reserves,
      };
    }),
  }),
);
