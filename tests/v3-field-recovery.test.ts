import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { validateScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';

// These two all-mounted fixtures used to get an entirely valid draw after
// spending most of the game marching toward opposite edges. A test of the
// winner alone would also pass if one team simply never arrived.
it.each(['neon_b2_sahel_caravan', 'neon_late_roman_couriers_junction'])(
  '%s can rest and resume play without both sides abandoning the objective',
  (id) => {
    const setup = validateScenario(loadGame(id)).value!;
    const w = new BattleSimulation(setup, false);
    const s = w.mission!.current;
    const activity = s.groups.map(() => ({ tired: false, regained: false, returned: false, inside: 0 }));
    const deadline = setup.mission!.seconds * 20;
    let lastInside = -1,
      longestEmpty = 0;
    while (w.tick < deadline && w.winnerArmyId === -1) {
      w.step();
      if (s.score.inside[0] + s.score.inside[1]) lastInside = w.tick;
      else if (lastInside >= 0) longestEmpty = Math.max(longestEmpty, w.tick - lastInside);
      for (const [i, g] of s.groups.entries()) {
        const f = w.formations[i],
          a = activity[i];
        if (!f.aliveCount) continue;
        if (g.field!.inside) a.inside++;
        if (g.intent === 'recover' && f.avgStamina < 0.17) a.tired = true;
        if (a.tired && f.avgStamina > 0.22) a.regained = true;
        if (a.regained && g.field!.inside && g.intent !== 'recover') a.returned = true;
      }
    }
    expect(activity.some((a) => a.tired)).toBe(true);
    expect(activity.filter((a) => a.tired).every((a) => a.returned)).toBe(true);
    expect(activity.every((a) => a.inside >= 100)).toBe(true);
    expect(lastInside).toBeGreaterThan(0);
    expect(longestEmpty).toBeLessThan(20 * 10);
    expect(s.score.reason).toBe('capture');
    expect(w.tick).toBeLessThan(deadline);
  },
);
