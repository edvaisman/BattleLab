import { describe, it, expect } from 'vitest';
import {
  createMission,
  missionCards,
  missionVariant,
  getPresetById,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  ladderSizes,
} from '@battlelab/scenario-schema';
import { newScore, scoreTick } from '../packages/simulation-core/src/v3/objective.js';

describe('opt-in versioned battle rules', () => {
  it('leaves the original and the Grand Siege rosters unchanged', () => {
    const s = getPresetById('siege_10k')!;
    expect(s.mission).toBeUndefined();
    const variant = missionVariant(s);
    expect(variant.formations).toEqual(s.formations);
    expect(variant.mission?.kind).toBe('hold');
    expect(s.mission).toBeUndefined();
    expect(createMission('grand').formations).toEqual(s.formations);
  });
  it('round trips the six families, small extract and larger variants with real headcounts', () => {
    const sizes = [
      [48, 48],
      [10000, 10000],
      [5000, 10000],
      [4000, 8000],
      [8000, 8000],
      [4500, 9000],
      [2000, 4000],
      [290, 8040],
      [1040, 1040],
    ];
    for (const [index, { id }] of missionCards.entries())
      for (const large of [false, true]) {
        const s = createMission(id, { large, opponents: large ? 8000 : 250 });
        const exported = serializeScenario(s);
        expect(parseScenarioJson(exported).value).toEqual(s);
        expect(s.formations.reduce((n, f) => n + f.count, 0)).toBe(sizes[index][+large]);
        if (id === 'district')
          expect(s.formations.reduce((n, f) => n + f.platforms!, 0)).toBe(large ? 120 : 60);
      }
  });
  it('does not change the fixed side when adding groups', () => {
    const fixed = createMission('relay').formations.filter((f) => f.armyId === 1);
    for (const opponents of ladderSizes) {
      const s = createMission('relay', { opponents });
      expect(s.formations.filter((f) => f.armyId === 1)).toEqual(fixed);
      expect(s.formations.filter((f) => !f.armyId).reduce((n, f) => n + f.count, 0)).toBe(opponents);
    }
  });
  it('changes independent workload and usable street area separately, counting every station inside the roster', () => {
    for (const [opt, people, cars, groups] of [
      [{ district: 'village' }, [48, 64], [1, 2], 7],
      [{}, [1200, 800], [36, 24], 40],
      [{ large: true }, [2400, 1600], [72, 48], 80],
      [{ district: 'expanded' }, [2400, 1600], [72, 48], 80],
    ] as const) {
      const s = createMission('district', opt);
      expect(validateScenario(s).value).toEqual(s);
      expect(s.formations.length).toBe(groups);
      for (const a of [0, 1] as const) {
        const roster = s.formations.filter((f) => f.armyId === a);
        expect(roster.reduce((n, f) => n + f.count, 0)).toBe(people[a]);
        expect(roster.reduce((n, f) => n + (f.platforms ?? 0), 0)).toBe(cars[a]);
        expect(roster.some((f) => f.duty === 'reserve')).toBe(true);
      }
    }
  });
  it('rejects bad policies, mislabeled capabilities and illegal command tapes', () => {
    const s = createMission('court');
    for (const delta of [
      { version: 4 },
      { policy: 2 },
      { x: 400 },
      { sustain: 0 },
      { stock: -1 },
      { stock: Infinity },
      { stock: [] },
      { kind: 'survivors' },
      { district: true },
      { orders: [{ tick: 10, group: 'missing', order: 'join' }] },
      {
        orders: [
          { tick: 20, group: 'side0_1', order: 'leave' },
          { tick: 2, group: 'side0_1', order: 'hold' },
        ],
      },
      { orders: [{ tick: 10, group: 'side0_1', order: 'refill' }] },
      { extra: 'script' },
    ]) {
      expect(validateScenario({ ...s, mission: { ...s.mission, ...delta } }).ok).toBe(false);
    }
    expect(validateScenario({ ...s, mission: undefined }).ok).toBe(false);
    s.formations[0].rider = 'warden';
    expect(validateScenario(s).ok).toBe(false);
  });
});

describe('the objective is independent of the controller', () => {
  const mission = { ...createMission('court').mission!, sustain: 1, seconds: 10 };
  it('requires a real footprint for a timed lead on both sides and drops the clock below the threshold', () => {
    for (const side of [0, 1]) {
      const m = { ...mission, kind: 'control' as const },
        s = newScore(m);
      s.present = [2000, 2500];
      s.inside[side] = 399;
      s.zones[0].inside = s.inside;
      for (let tick = 1; tick <= 25; tick++) scoreTick(s, m, s.present, tick);
      expect([s.held, s.leader, s.zones[0].leader, s.winner]).toEqual([0, -1, -1, -1]);
      s.inside[side]++;
      scoreTick(s, m, s.present, 26);
      expect(s.held).toBe(1);
      s.inside[side]--;
      scoreTick(s, m, s.present, 27);
      expect(s.held).toBe(0);
      s.present[0] = 1995;
      for (let tick = 28; tick < 48; tick++) scoreTick(s, m, [2000, 2500], tick);
      expect(s.winner).toBe(side);
    }
  });
  it('does not award the ridge for starting on the crest', () => {
    const ridge = createMission('ridge').mission!;
    const s = newScore();
    s.present = [3000, 2000];
    s.inside = [450, 800];
    for (let tick = 1; tick <= ridge.sustain * 20 + 1; tick++) scoreTick(s, ridge, s.present, tick);
    expect(s.winner).toBe(-1);
    scoreTick(s, ridge, s.present, ridge.seconds * 20);
    expect(s.reason).toBe('denied');
  });
  it('resets capture on contest, then accepts a capture exactly at the deadline', () => {
    const s = newScore();
    s.present = [40, 200];
    for (let i = 1; i <= 200; i++) {
      s.inside = i < 162 ? [0, 100] : i === 180 ? [11, 10] : [12, 10];
      scoreTick(s, mission, [40, 200], i);
      if (i === 180) expect(s.held).toBe(0);
      if (i < 200) expect(s.winner).toBe(-1);
    }
    expect(s).toMatchObject({ winner: 0, held: 20, reason: 'capture' });
  });
  it('separates defender presence, contest, abandonment and a short lead from an early victory', () => {
    for (const [a, b, reason, winner] of [
      [0, 8, 'denied', 1],
      [5, 5, 'contested', 2],
      [0, 0, 'empty', 2],
      [8, 0, 'expired', 2],
    ] as const) {
      const s = newScore();
      s.present = [30, 80];
      s.inside = [a, b];
      scoreTick(s, mission, [30, 80], 200);
      expect(s).toMatchObject({ reason, winner });
    }
  });
  it('control can be won by either side, passage uses distinct arrivals', () => {
    const s = newScore();
    s.inside = [0, 6];
    s.present = [12, 12];
    for (let i = 1; i <= 20; i++) scoreTick(s, { ...mission, kind: 'control' }, [12, 12], i);
    expect(s.winner).toBe(1);
    const p = newScore();
    p.arrived = [6, 0];
    p.present = [6, 12];
    scoreTick(p, { ...mission, kind: 'passage' }, [12, 12], 10);
    expect(p).toMatchObject({ winner: 0, reason: 'passage' });
  });
});
