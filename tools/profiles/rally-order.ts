/** Reproduce the recovery race without changing a decision or touching a unit.
 * A scripted General and trained commanders are an offline combination.
 * Both versions run the same unmodified Relay seed against Fair. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { PROFILE_RULES, RALLY_FIELD } from '@battlelab/scenario-schema';
import { control } from '../command-chain/duel.js';
import { fieldSetup } from '../command-chain/field.js';
import { listing } from './listing.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';

export function replayRally(field: typeof PROFILE_RULES | typeof RALLY_FIELD) {
  const game = fieldSetup('peer', 31000000, 'command-rules');
  game.mission!.generals = ['fair', 'balanced-v1'];
  game.mission!.commandRules = field;
  const team = () => control(['fair', 'commanders'], policyFor('neural-v2'))!;
  const check = listing(game, undefined, undefined, [{ policy: team() }, { policy: team() }]);
  const steps = [0, 1].map((first) => {
    const s = structuredClone(game);
    s.formations.sort((a, b) => (a.armyId - b.armyId) * (first === 0 ? 1 : -1));
    const w = new BattleSimulation(s, false, undefined, undefined, team());
    const get = (id: string) => w.formations.find((f) => f.id === id)!;
    const sender = get('side1_3'),
      responder = get('side0_4');
    const report = (f: typeof sender) => {
      const g = w.mission!.current.groups[f.index],
        r = g.rally!;
      return {
        id: f.id,
        people: f.aliveCount,
        routing: f.isRouting,
        phase: r.phase,
        calm: r.calmTicks,
        interrupts: r.interrupts,
        pressureUntil: g.pressureUntil,
        x: f.centroidX,
        z: f.centroidZ,
        target: [r.targetX, r.targetZ],
      };
    };
    const frames = [];
    while (w.tick < 1226) {
      w.step();
      if (w.tick >= 1223)
        frames.push({
          tick: w.tick,
          distance: Math.hypot(
            sender.centroidX - responder.centroidX,
            sender.centroidZ - responder.centroidZ,
          ),
          side0: report(responder),
          side1: report(sender),
        });
    }
    assert.equal(s.formations[0].armyId, first);
    return { first, frames };
  });
  return { check, steps };
}
if (process.argv.includes('--recovery-race'))
  console.log(JSON.stringify(([PROFILE_RULES, RALLY_FIELD] as const).map(replayRally)));
