import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { contestedRidge } from '../packages/scenario-schema/src/contested.js';
import { mockObservation } from './profile-observation.js';
import {
  buildLegalMask,
  extractUnitObs,
  formationChoice,
  formationScores,
  parseFormation,
  UNIT_ACTIONS,
  type UnitObsInput,
} from '../tools/titan-trial/formation.js';

const m = parseFormation();
function input(): UnitObsInput {
  const sim = new BattleSimulation(contestedRidge(19000000));
  const i = sim.mission!.current.groups.findIndex((g) => g.profile.role === 'outrider');
  expect(i).toBeGreaterThanOrEqual(0);
  const o = mockObservation(sim, i, { reserve: false, hasTokens: true, canRide: true });
  return {
    o,
    stress: 0.1,
    contributing: false,
    travel: 60,
    front: null,
    active: o.people,
    outside: true,
    warned: false,
    mounted: false,
    recentlyCovered: false,
    panel: false,
    urgent: false,
    linked: false,
    distToPartner: 0,
    task: 'wing',
    method: 'screen',
    current: o.current,
    melee: false,
    riding: true,
    readyAt: o.readyAt,
    tick: o.tick,
    since: o.since,
  };
}
describe('Neon W3 formation scorer', () => {
  it('reproduces an independent row-major Python calculation and rejects bad shapes and nonfinite weights', () => {
    // x[j] = ((j % 7) - 3)/4, math.tanh on each hidden layer, no output activation.
    const expected = [
      0.8658936675, -1.1540798304, -7.023352119, 1.0153993417, 1.6253510462, 6.3468284749, 3.4155904777,
      0.3539079147, 0.2190668044, 0.33969689,
    ];
    const scores = formationScores(
      m,
      Array.from({ length: 36 }, (_, i) => ((i % 7) - 3) / 4),
    );
    expect(scores).toHaveLength(10);
    expected.forEach((x, i) => expect(scores[i]).toBeCloseTo(x, 8));
    for (const key of ['w1', 'b1', 'w2', 'b2', 'w3', 'b3'] as const) {
      expect(() => parseFormation({ ...m, [key]: m[key].slice(1) })).toThrow(key);
      expect(() => parseFormation({ ...m, [key]: m[key].map((x, i) => (i ? x : Infinity)) })).toThrow(key);
    }
    expect(() => formationScores(m, [1])).toThrow();
  });
  it('cannot invent a command for an unavailable formation', () => {
    const a = input();
    expect(extractUnitObs(a)).toHaveLength(36);
    expect(formationChoice(m, a, true)).toBeNull();
    a.o.reserve = true;
    expect(formationChoice(m, a, false)).toBeNull();
    a.o.reserve = false;
    a.o.people = 0;
    expect(buildLegalMask(a.o).some(Boolean)).toBe(false);
    expect(formationChoice(m, a, false)).toBeNull();
  });
  it('selects the best legal action even when the raw preference is impossible', () => {
    const a = input();
    const forced = {
      ...m,
      w3: m.w3.map(() => 0),
      b3: UNIT_ACTIONS.map((x) => (x === 'circle' ? 2 : x === 'hold' ? 1 : 0)),
    };
    expect(formationChoice(forced, a, false)?.action).toBe('circle');
    a.o.hasTokens = false;
    expect(formationChoice(forced, a, false)).toMatchObject({ raw: 'circle', action: 'hold' });
    const choice = formationChoice(m, a, false)!;
    expect(formationChoice(m, a, false)).toEqual(choice);
    expect(choice.scores[UNIT_ACTIONS.indexOf(choice.action)]).toEqual(
      Math.max(...choice.scores.filter((_, i) => buildLegalMask(a.o)[i])),
    );
  });
});
