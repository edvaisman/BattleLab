import { it, expect } from 'vitest';
import {
  createMission,
  ladderSizes,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { presetOptions, missionLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { fixtures } from '../tools/v3-lab/manifest.js';

it.each(['mounted', 'classical', 'medieval', 'line', 'modern'] as const)(
  'preserves the forty and stretches complete rows for %s',
  async (opponent) => {
    const base = createMission('relay', { opponent: 'peer' });
    const team = base.formations.slice(0, 4);
    const fixed = new BattleSimulation(base, false);
    const initial = fixed.kinematicsA.slice(0, 160);
    const row = createMission('relay', { opponent, opponents: 1000 }).formations;
    for (const n of ladderSizes) {
      const s = createMission('relay', { opponent, opponents: n });
      const guests = s.formations.slice(4);
      const carts = guests.reduce((n, f) => n + (f.platforms ?? 0), 0);
      expect(s.formations.slice(0, 4)).toEqual(team);
      expect(s.terrain).toEqual(base.terrain);
      expect(s.mission).toEqual(base.mission);
      expect(s.mission!.seconds).toBe(1200);
      expect(presetOptions(s)).toEqual({ opponent, opponents: n });
      expect(guests.reduce((total, f) => total + f.count, 0)).toBe(n);
      if (n >= 1000) {
        expect(guests.length).toBe(n / 125);
        expect(s.formations.slice(0, row.length)).toEqual(row);
      }
      expect(guests.some((f) => f.rider === 'warden')).toBe(
        ['mounted', 'line', 'medieval'].includes(opponent),
      );
      expect(guests.some((f) => f.rider === 'outrider')).toBe(opponent === 'mounted');
      expect(carts).toBe(
        opponent === 'modern'
          ? Math.round(n * 0.03)
          : opponent === 'line'
            ? n >= 1000
              ? (3 * n) / 1000
              : Math.max(1, Math.round(n / 400))
            : 0,
      );
      expect(validateScenario(s).errors).toEqual([]);
      expect(parseScenarioJson(serializeScenario(s)).value).toEqual(s);
      const url = new URL(await missionLink('https://example.org/BattleLab/', s));
      expect(url.hash).toBe('');
      expect(await readLaunch(url)).toEqual(s);
      if (n === 100 || n === 8000) {
        const w = new BattleSimulation(s, false);
        expect(w.kinematicsA.slice(0, 160)).toEqual(initial);
        expect(w.mission!.current.groups.flatMap((g) => g.crews).length).toBe(carts);
        expect(w.mission!.current.initial).toEqual([n, 40]);
        const a = w.kinematicsA;
        for (let i = 0; i < w.agentCount; i++) {
          const x = a[4 * i],
            z = a[4 * i + 1];
          w.grid.forEachInRadius(x, z, 0.6, 3, Infinity, (j) => {
            if (j > i && (x - a[j * 4]) ** 2 + (z - a[j * 4 + 1]) ** 2 < 0.36)
              throw Error('Overlapping people ' + i + ' and ' + j);
          });
        }
      }
    }
  },
  30000,
);

it('declares four screening seeds for each ordinary cell, a peer and three separate contexts', () => {
  const cases = fixtures();
  expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  const set = cases.filter((c) => c.series === 'ladder' || c.series === 'screen');
  expect(set.length).toBe(141);
  expect(set.filter((c) => c.id === 'peer')).toHaveLength(1);
  expect(cases.filter((c) => c.series === 'context')).toHaveLength(3);
  for (const f of cases) expect(validateScenario(f.scene).errors, f.id).toEqual([]);
});
