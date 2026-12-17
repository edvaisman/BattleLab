import { it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { contestedRidge, mixedCrossing } from '../packages/scenario-schema/src/contested.js';

it('keeps every deployed body clear of other people and deep water on the declared mixed seeds', () => {
  for (const n of [0, 1, 2, 3]) {
    for (const game of [contestedRidge(18100000 + n), ...(n < 2 ? [mixedCrossing(18110000 + n)] : [])]) {
      const w = new BattleSimulation(game, false);
      const a = w.kinematicsA,
        b = w.kinematicsB;
      let overlap = 0,
        wet = 0;
      for (let i = 0; i < w.agentCount; i++) {
        const k = 4 * i;
        if (w.terrain.getSurfaceAt(a[k], a[k + 1]) === SurfaceType.DEEP_WATER) wet++;
        w.grid.forEachInRadius(a[k], a[k + 1], 3, 3, w.agentCount, (j) => {
          if (j > i && Math.hypot(a[k] - a[4 * j], a[k + 1] - a[4 * j + 1]) < b[k + 2] + b[4 * j + 2])
            overlap++;
        });
      }
      expect({ wet, overlap }).toEqual({ wet: 0, overlap: 0 });
      expect(game.mission?.generals).toEqual(['daring-v1', 'disciplined-v1']);
      expect(game.mission?.commandRules).toBe('profiles-v3');
      for (const side of [0, 1]) {
        const held = w.formations.filter(
          (f) => f.armyId === side && !w.mission!.current.groups[f.index].released,
        );
        expect(held.map((f) => f.initialCount).sort()).toEqual([100, 200]);
      }
    }
  }
}, 90000);
