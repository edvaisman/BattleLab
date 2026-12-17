import { describe, expect, it } from 'vitest';
import { runSpacingPair, summarizeByBoard, summarizeByRole } from '../tools/neon-chain-spacing/study.js';

describe('neon-chain-spacing matched-pair diagnostic', () => {
  it('enforces pre-intervention invariance and decomposes width vs task/method/partner changes', () => {
    const district = runSpacingPair('v3_district', 16800000, 0, {
      mode: 'matched',
      maxTicks: 420,
    });
    expect(district.eligible).toBe(true);
    expect(district.interventionTick).toBe(20);
    expect(district.invariance).toEqual({
      preStateIdentical: true,
      generalFocusIdentical: true,
      rostersIdentical: true,
      transfersIdentical: true,
      otherCommandersIdentical: true,
      chosenTacticsVerified: true,
    });
    // District slot 0 has 5 team units: spread vs combine changes width, depth, task, method, AND partners
    expect(district.frontage?.anyWidthChanged).toBe(true);
    expect(district.frontage?.anyDepthChanged).toBe(true);
    expect(district.frontage?.anyTaskChanged).toBe(true);
    expect(district.frontage?.anyMethodChanged).toBe(true);
    expect(district.frontage?.anyPartnerChanged).toBe(true);
    expect((district.frontage?.spreadSpanX ?? 0) > (district.frontage?.combineSpanX ?? 0)).toBe(true);
    expect(district.earliestDivergence).not.toBeNull();
    expect(district.events?.leg).not.toBeNull();
    expect(district.events?.motion).not.toBeNull();

    // Salt Plain slot 0 has 2 team units: width, depth, task, and method change, while partners stay identical
    const salt = runSpacingPair('neon_salt_plain_standard', 16800000, 0, {
      mode: 'matched',
      maxTicks: 420,
    });
    expect(salt.eligible).toBe(true);
    expect(salt.interventionTick).toBe(20);
    expect(salt.invariance?.otherCommandersIdentical).toBe(true);
    expect(salt.frontage?.anyWidthChanged).toBe(true);
    expect(salt.frontage?.anyTaskChanged).toBe(true);
    expect(salt.frontage?.anyMethodChanged).toBe(true);
    expect(salt.frontage?.anyPartnerChanged).toBe(false);
    expect(salt.earliestDivergence).not.toBeNull();

    const byBoard = summarizeByBoard([district, salt]);
    expect(byBoard).toHaveLength(2);
    const draw = structuredClone(salt);
    draw.spread.winner = 2;
    draw.combine.winner = 1;
    draw.spread.won = draw.combine.won = false;
    expect(summarizeByBoard([draw])[0]).toMatchObject({ sameWinner: 0, spreadDraws: 1, combineDraws: 0 });
    const firstMove = district.events?.motion;
    expect(firstMove?.spread).not.toEqual(firstMove?.combine);
    const byRole = summarizeByRole([district, salt]);
    expect(byRole.length).toBeGreaterThanOrEqual(1);
  });

  it('passes duplicate determinism and null-control zero-diff checks', () => {
    const first = runSpacingPair('neon_long_orchard_clearing', 16800000, 0, {
      mode: 'matched',
      maxTicks: 320,
    });
    const duplicate = runSpacingPair('neon_long_orchard_clearing', 16800000, 0, {
      mode: 'matched',
      maxTicks: 320,
    });
    expect(first.eligible).toBe(true);
    expect(duplicate.interventionTick).toBe(first.interventionTick);
    expect(duplicate.spread.digest).toBe(first.spread.digest);
    expect(duplicate.combine.digest).toBe(first.combine.digest);
    expect(duplicate.earliestDivergence).toEqual(first.earliestDivergence);

    const nullSpread = runSpacingPair('v3_district', 16800000, 0, {
      mode: 'null-spread',
      maxTicks: 320,
    });
    expect(nullSpread.eligible).toBe(true);
    expect(nullSpread.frontage?.changedDimensions).toEqual([]);
    expect(nullSpread.earliestDivergence).toBeNull();
    expect(nullSpread.deltas?.digestsIdentical).toBe(true);

    const nullCombine = runSpacingPair('neon_salt_plain_standard', 16800000, 0, {
      mode: 'null-combine',
      maxTicks: 320,
    });
    expect(nullCombine.eligible).toBe(true);
    expect(nullCombine.frontage?.changedDimensions).toEqual([]);
    expect(nullCombine.earliestDivergence).toBeNull();
    expect(nullCombine.deltas?.digestsIdentical).toBe(true);
  });

  it('reports ineligible cases cleanly without manufacturing an intervention', () => {
    // Within 120 ticks on Salt Plain, command-rules does not naturally choose spread or combine.
    const ineligible = runSpacingPair('neon_salt_plain_standard', 16800000, 0, {
      mode: 'natural-flip',
      maxTicks: 120,
    });
    expect(ineligible.eligible).toBe(false);
    expect(ineligible.ineligibleReason).toBe('no-natural-spread-or-combine-pick');
    expect(ineligible.spread.digest).toBe(ineligible.combine.digest);
  });
});
