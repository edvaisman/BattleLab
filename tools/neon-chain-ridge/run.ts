/** Measure approach and command latency on the running field without tuning
 * the authored clock to final outcomes. Run on the integrated revision. */
import assert from 'node:assert/strict';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { contestedRidge, mixedCrossing } from '../../packages/scenario-schema/src/contested.js';

for (const make of [contestedRidge, mixedCrossing]) {
  for (let seed = 18000000; seed < 18000003; seed++) {
    const portable = parseScenarioJson(serializeScenario(make(seed)));
    assert(portable.value, portable.errors.join(', '));
    const w = new BattleSimulation(portable.value, false);
    const s = w.mission!.current;
    const rows = w.formations.map((f) => ({
      i: f.index,
      side: f.armyId,
      role: s.groups[f.index].profile.role,
      people: f.initialCount,
      held: !s.groups[f.index].released,
      issued: null as number | null,
      entry: null as number | null,
      sighting: null as number | null,
      action: null as number | null,
    }));
    const feedback: Array<unknown> = [];
    while (w.tick < 1800 && w.winnerArmyId < 0) {
      w.step();
      if (w.tick % 100 === 20)
        for (const side of [0, 1] as const) {
          const r = s.generalDecision!.sides[side],
            report = s.reports[side];
          assert(r.recipients.every((u) => u.accepted));
          if (report && r.recipients.length)
            feedback.push([
              side,
              report.tick,
              report.received,
              w.tick,
              r.recipients.map((u) => u.groupIndex),
            ]);
        }
      for (const f of w.formations) {
        const g = s.groups[f.index],
          row = rows[f.index];
        if (g.field!.order.issuer) row.issued ??= w.tick;
        if (g.contact?.seen) row.sighting ??= w.tick;
        if (g.field!.inside) row.entry ??= w.tick;
        if (g.stats.spent || g.field!.stats.contacts) row.action ??= w.tick;
      }
    }
    console.log(
      JSON.stringify({ seed, id: w.scenario.id, seconds: w.mission!.spec.seconds, rows, feedback }),
    );
  }
}
