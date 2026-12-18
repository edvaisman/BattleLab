import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  generalLabels,
  PROFILE_MODES,
  profileBoards,
  profileGame,
  validateScenario,
  serializeScenario,
  equipment,
  profile,
} from '@battlelab/scenario-schema';
import { boards, loadGame, newGame } from '../apps/web/src/battleSetup.js';
import { setGenerals } from '../apps/web/src/profileSetup.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';
import { play } from '../tools/profiles/trace.js';

describe('Profile setups', () => {
  it('recovers all six authored games through launcher, preset link and headless runner', async () => {
    for (const { id } of profileBoards) {
      const authored = profileGame(id)!;
      const setup = newGame(boards.find((a) => a.id === id)!, ['default', 'default'], 'authored');
      const expected = validateScenario(authored).value;
      expect(setup).toEqual(expected);
      expect(validateScenario(loadGame(id)).value).toEqual(expected);
      setup.seed++;
      const forces = structuredClone(setup.formations);
      for (const [n, a] of PROFILE_MODES.entries()) {
        const b = PROFILE_MODES[(n + 1) % PROFILE_MODES.length];
        setGenerals(setup.mission!, a, b);
        expect(setup.formations).toEqual(forces);
        const link = presetLink('https://example.org/', setup)!;
        expect(link).toBeTruthy();
        expect(serializeScenario((await readLaunch(new URL(link)))!)).toEqual(serializeScenario(setup));
      }
      setup.formations[0].x += 3;
      expect(presetLink('https://example.org/', setup)).toBeNull();
    }
  });
  it('keeps the same kit and real reserves on all mixed boards, and exactly the same forty on both ladders', () => {
    const [a, b, c, d, e, f] = profileBoards.map((board) => profileGame(board.id)!);
    const basis = (f: (typeof a.formations)[number]) => [
      f.count,
      f.duty,
      profile(f),
      equipment(f),
      f.x,
      Math.abs(f.z),
    ];
    for (const s of [a, b, e, f]) {
      const sides = [0, 1].map((i) => s.formations.filter((f) => f.armyId === i));
      expect(sides[0].map(basis)).toEqual(sides[1].map(basis));
      for (const units of sides) {
        expect(units.length).toBe(10);
        expect(units.reduce((n, f) => n + f.count, 0)).toBe(1500);
        expect(units.filter((f) => equipment(f).panel && f.count === 200)).toHaveLength(4);
        expect(units.filter((f) => equipment(f).volley === 'bow' && f.count === 150)).toHaveLength(2);
        expect(units.filter((f) => equipment(f).volley === 'mounted' && f.count === 100)).toHaveLength(2);
        expect(units.filter((f) => profile(f).role === 'warden' && f.count === 100)).toHaveLength(2);
        expect(
          units
            .filter((f) => f.duty === 'reserve')
            .map((f) => f.count)
            .sort(),
        ).toEqual([100, 200]);
      }
    }
    const modern = (s: typeof c) => s.formations.filter((f) => f.armyId === 1);
    expect(modern(c)).toEqual(modern(d));
    expect(modern(c).reduce((n, f) => n + f.count, 0)).toBe(40);
    expect(modern(d).reduce((n, f) => n + f.count * equipment(f).stock, 0)).toBe(960);
    expect([c, d].map((s) => s.formations.filter((f) => !f.armyId).reduce((n, f) => n + f.count, 0))).toEqual(
      [250, 1000],
    );
  });
  it('changes accepted opening orders on the same roster and keeps aliases out of decisions', () => {
    const a = profileGame('v3_contested_ridge')!,
      b = structuredClone(a);
    b.mission!.generals![0] = 'balanced-v1';
    const baseline = play(a, { limit: 25 }),
      other = play(b, { limit: 25 });
    expect(baseline.reviews[0].input?.input).toEqual(other.reviews[0].input?.input);
    expect(baseline.reviews[0].orders).not.toEqual(other.reviews[0].orders);
    expect(baseline.reviews[1]).toEqual(other.reviews[1]);
    const label = generalLabels['daring-v1'],
      prior = label.alias;
    try {
      label.alias = 'New nickname';
      const w = new BattleSimulation(a, false);
      while (w.tick < 25) w.step();
      expect(w.getStateDigest()).toEqual(baseline.summary.digest);
    } finally {
      label.alias = prior;
    }
  }, 60000);
});
