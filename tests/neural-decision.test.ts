import { describe, expect, it } from 'vitest';
import { inspectReview } from '../tools/neural/decision.js';
describe('Neural review inspector', () => {
  it('keeps repeated response IDs distinct and checks the order that each option would issue', () => {
    const row = inspectReview('neon_salt_plain_standard', 15_200_030, 0, 1220);
    if (row.kind !== 'choice') throw new Error('Expected a real decision');
    const chosen = row.options[row.preferred],
      reset = row.options[row.withZeroMemory];
    expect(chosen.plan).toBe('respond');
    expect(reset.plan).toBe(chosen.plan);
    expect(chosen.score - reset.score).toBeCloseTo(0.002849, 6);
    expect(chosen.recipients.filter((r) => r.accepted).map((r) => r.group)).toEqual(['sp_a4']);
    expect(reset.recipients.filter((r) => r.accepted).map((r) => r.group)).toEqual(['sp_a1']);
    expect(row.options[row.untrainedFromZero].plan).toBe('keep');
    expect(row.obs.plans.length).toBe(row.options.length);
  });
  it('reports a no-choice review without making a synthetic ranking', () => {
    const r = inspectReview('v3_district', 15_000_000, 1, 120);
    expect(r).toMatchObject({ kind: 'keep-only', applied: 'keep', tick: 120, side: 1 });
    expect(r).not.toHaveProperty('options');
    expect(() => inspectReview('v3_district', 15_000_000, 1, 121)).toThrow(/scheduled/);
  });
});
