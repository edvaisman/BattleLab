/** Working contract example on the existing Ridge. Replace the diagnostic
 * input with the authored encounter as specified in the assignment. */
import assert from 'node:assert/strict';
import { createMission, parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
const game = createMission('ridge', { outriders: true });
game.seed = 18010000;
game.mission!.engine = 'command-v1';
game.mission!.commandRules = 'profiles-v1';
game.mission!.generals = ['daring-v1', 'disciplined-v1'];
const portable = parseScenarioJson(serializeScenario(game));
assert(portable.value, portable.errors.join(', '));
const w = new BattleSimulation(portable.value, false);
while (w.tick < 20) w.step();
const s = w.mission!.current;
console.log(
  JSON.stringify(
    s.generalDecision!.sides.map((m) => ({
      mode: m.mode,
      commanders: m.chain!.commanders.map((c) => ({
        slot: c.slot,
        duty: c.duty,
        tactic: c.tactic,
        accepted: c.accepted,
      })),
      orders: m.recipients,
    })),
  ),
);
