import { expect, it } from 'vitest';
import { checkContinuation } from '../tools/neon-neural-continuity/check.js';

it('checks the next GRU update and detects an omitted hidden state', () => {
  const run = checkContinuation('neon_salt_plain_standard', 15_000_000);
  expect(run.live.tick).toBeGreaterThan(run.cut);
  expect(run.restored).toEqual(run.live);
  expect(run.erased.memory).not.toBe(run.live.memory);
});
