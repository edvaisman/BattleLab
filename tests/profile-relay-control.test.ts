import { describe, expect, it } from 'vitest';
import { RALLY_FIELD, PROFILE_RULES } from '@battlelab/scenario-schema';
import { compareRoles, ListingFailure, transferCases } from '../tools/profiles/field-roles.js';
import { oneChoice } from '../tools/profiles/relay-choice.js';
import { mapChoice } from '../tools/profiles/relay-maps.js';

describe('Equal Relay controls', () => {
  it('preserves the failed legacy row with the two different finish times', () => {
    let failure: unknown;
    try {
      compareRoles('peer', 31000000, 1, 'commanders', undefined, PROFILE_RULES);
    } catch (e) {
      failure = e;
    }
    expect(failure).toBeInstanceOf(ListingFailure);
    const { failed } = (failure as ListingFailure).evidence;
    expect(failed.first.motion.tick).toBe(1225);
    expect(failed.result.map((x) => x.tick)).toEqual([4492, 4795]);
  }, 60000);
  it('removes only the intended reinforcement plans and retains the same first transition', () => {
    const { normal, first, all } = transferCases(32000019, 1, 'rules', RALLY_FIELD);
    expect(normal.base.handoffs).toEqual([2520]);
    expect(first.base.handoffs).toEqual([2620]);
    expect(all.base.handoffs).toEqual([]);
    for (const i of [0, 1]) {
      const pick = normal.proof![i].attempts[0];
      expect(pick).toMatchObject({ tick: 2520, chosen: 'reinforce/0', alternative: 'continue/-1', count: 1 });
      expect(first.proof![i].attempts[0]).toEqual(pick);
      expect(all.proof![i].attempts[0]).toEqual(pick);
      expect(all.proof![i].suppressed).toBeGreaterThan(1);
    }
  }, 60000);
  it.each([
    [31000003, 0, 1, 1647],
    [31000002, 1, 0, 1673],
  ])(
    'preserves both the successful and harmful intervention on %i',
    (seed, w, v, end) => {
      const sample = oneChoice(seed);
      expect(sample.choices[0]).toMatchObject({
        duty: 'press',
        tick: 20,
        slot: 0,
        trained: 'combine',
        alternative: 'drive',
      });
      expect(sample.firstMotion).toBe(45);
      expect(sample.normal.result.map((e) => e.winner)).toEqual([w, w]);
      expect(sample.changed.result.map((e) => e.winner)).toEqual([v, v]);
      const replay = mapChoice(JSON.parse(JSON.stringify(sample)));
      expect(replay.end).toBe(end);
      expect(replay.normal[0]).toEqual(replay.changed[0]);
      expect(replay.normal[0].points).toHaveLength(80);
      expect(replay.normal.at(-1)?.leader).toBe(w);
      expect(replay.changed.at(-1)?.leader).toBe(v);
    },
    90000,
  );
});
