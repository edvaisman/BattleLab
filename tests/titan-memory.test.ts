import { expect, it } from 'vitest';
import { level, type Treatment } from '../tools/titan-trial/scale/memory.js';
const levels = (arm: Treatment) => [-1, 0, 1, 2].map((slot) => level(arm, slot));
it('clears only the chosen authority and crosses weights at the command boundary', () => {
  const kept = { mode: 'large', reset: false },
    zero = { mode: 'large', reset: true };
  const small = { mode: 'small', reset: false };
  expect(levels('armyEmpty')).toEqual([zero, kept, kept, kept]);
  expect(levels('fieldEmpty')).toEqual([kept, zero, zero, zero]);
  expect(levels('empty')).toEqual([zero, zero, zero, zero]);
  expect(levels('twin')).toEqual(levels('large'));
  expect(levels('noSmall')).toEqual(Array(4).fill({ ...small, reset: true }));
  expect(levels('largeArmy')).toEqual([kept, small, small, small]);
  expect(levels('largeField')).toEqual([small, kept, kept, kept]);
  expect(() => level('large', 3)).toThrow();
  expect(() => level('large', -2)).toThrow();
});
