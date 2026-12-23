import { it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { supplyLines } from '@battlelab/scenario-schema';
import { settleSupply } from '../packages/simulation-core/src/v3/supply.js';
import { price } from '../tools/neon/objective-control.js';

it('values all 32 ownership patterns at either side of each change in rates and on both sides', () => {
  const w = new BattleSimulation(supplyLines(67110017), false);
  const score = w.mission!.current.score;
  for (const tick of [1, 1199, 1200, 2399, 2400, 3600]) {
    for (let mask = 0; mask < 32; mask++) {
      const owned = score.zones.map((zone, i) => {
        const owner = (mask >> i) & 1 ? 0 : 1;
        zone.leader = owner;
        return Number(owner === 0);
      });
      settleSupply(score, tick);
      expect(price(tick, 0, owned, 'both') * 2).toBe(score.supply!.rate[0]);
      expect(
        price(
          tick,
          1,
          owned.map((n) => 1 - n),
          'both',
        ) * 2,
      ).toBe(score.supply!.rate[1]);
    }
  }
});

it('never counts a link twice and prices a distant depot only once when there is no front', () => {
  const mask = [0.5, 0.2, 0.3, 0.9, 0.25];
  for (const side of [0, 1] as const) {
    for (const mode of ['both', 'link', 'uniform', 'clock'] as const) {
      let independent = 0;
      for (let bits = 0; bits < 32; bits++) {
        const owns = mask.map((_, i) => (bits >> i) & 1);
        const chance = owns.reduce((p, x, i) => p * (x ? mask[i] : 1 - mask[i]), 1);
        independent += chance * price(1310, side, owns, mode);
      }
      expect(price(1310, side, mask, mode)).toBeCloseTo(independent, 10);
    }
  }
  expect(price(1310, 0, [0, 0, 0, 1, 1], 'both')).toBe(12);
  expect(price(1310, 0, [1, 1, 1, 1, 0], 'link')).toBe(60);
  expect(price(1310, 1, [1, 1, 1, 1, 0], 'link')).toBe(40);
});
