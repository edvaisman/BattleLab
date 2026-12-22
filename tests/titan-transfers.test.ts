import { it, expect } from 'vitest';
import type { DirectivePlan } from '../packages/simulation-core/src/v3/chain/types.js';
import { alternative } from '../tools/titan-trial/transfers.js';

const plans: DirectivePlan[] = [
  { id: 'continue', focus: -1, transfers: [], goal: 'keep', score: 2 },
  { id: 'reinforce', focus: 2, transfers: [{ unit: 5, from: -1, to: 2 }], goal: 'reserve', score: 0 },
  { id: 'reinforce', focus: 2, transfers: [{ unit: 4, from: 1, to: 2 }], goal: 'transfer', score: 0 },
  {
    id: 'regroup',
    focus: 2,
    transfers: [
      { unit: 4, from: 1, to: 2 },
      { unit: 5, from: -1, to: 2 },
    ],
    goal: 'mixed',
    score: 0,
  },
  { id: 'reinforce', focus: 2, transfers: [{ unit: 5, from: -2, to: 2 }], goal: 'return', score: 0 },
];
it('replaces an active transfer plan with the highest-ranked eligible option, keeping reserve and returning choices', () => {
  expect(alternative(plans, [1, 2, 4, 5, 0], 3)).toBe(1);
  expect(alternative(plans, [1, 1, 4, 3, 2], 2)).toBe(4);
  expect(alternative(plans, [2, 2, 4, 3, 0], 2)).toBe(0);
  expect(alternative(plans, [1, 2, 4, 5, 0], 1)).toBe(1);
  expect(() => alternative(plans.slice(2, 4), [1, 2], 1)).toThrow();
});
