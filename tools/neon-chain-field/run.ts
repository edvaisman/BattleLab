import assert from 'node:assert/strict';
import { contestedRidge } from '../../packages/scenario-schema/src/contested.js';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
const game = contestedRidge(18010000);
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

while (w.tick < 2000 && w.winnerArmyId < 0) w.step();
console.log(
  JSON.stringify(
    w.formations.map((f) => {
      const g = s.groups[f.index],
        v = g.field!;
      return {
        id: f.id,
        role: g.profile.role,
        issued: g.reassignments,
        spent: g.stats.spent,
        guard: g.stats.guarded,
        travel: g.stats.guardTravel,
        blocked: v.stats.deflected,
        harrying: v.stats.harrying,
        charges: v.stats.charges,
        recovered: v.stats.recoveries,
        supported: v.stats.supported,
      };
    }),
  ),
);
