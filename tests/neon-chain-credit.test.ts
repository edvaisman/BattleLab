import { describe, expect, it } from 'vitest';
import {
  reconstructCredit,
  runLiveCreditAudit,
  type CreditTickRecord,
} from '../tools/neon-chain-credit/study.js';

describe('neon-chain-credit temporal credit reconstruction and audit', () => {
  it('catches pre-step potential bleed and verifies sign, off-cycle terminal, and forced-opening boundaries', () => {
    const records: CreditTickRecord[] = [
      // Forced opening at tick 20: no transition pushed yet
      { tick: 20, prePotential: 0, postPotential: 0.05, winner: -1, picks: [], forcedOpeningPicks: 2 },
      { tick: 100, prePotential: 0.1, postPotential: 0.1, winner: -1, picks: [], forcedOpeningPicks: 0 },
      // Potential jumps +0.20 between tick 100 and pre-120 before first sampled action at tick 120
      {
        tick: 120,
        prePotential: 0.3,
        postPotential: 0.32,
        winner: -1,
        picks: [
          { side: 0, slot: -1, duty: 'press', choice: 'drive', optionsCount: 2 },
          { side: 1, slot: -1, duty: 'protect', choice: 'near', optionsCount: 2 },
        ],
        forcedOpeningPicks: 0,
      },
      { tick: 200, prePotential: 0.32, postPotential: 0.32, winner: -1, picks: [], forcedOpeningPicks: 0 },
      // Potential rises +0.18 before tick 220 review
      {
        tick: 220,
        prePotential: 0.5,
        postPotential: 0.5,
        winner: -1,
        picks: [
          { side: 0, slot: -1, duty: 'press', choice: 'drive', optionsCount: 2 },
          { side: 1, slot: -1, duty: 'protect', choice: 'near', optionsCount: 2 },
        ],
        forcedOpeningPicks: 0,
      },
      // Off-cycle end at tick 233 with side 1 winning (-1 prize)
      { tick: 233, prePotential: 0.45, postPotential: 0.45, winner: 1, picks: [], forcedOpeningPicks: 0 },
    ];

    const rec = reconstructCredit(records);
    expect(rec.offCycleEnd).toBe(true);
    expect(rec.forcedOpeningPicks).toBe(2);
    expect(rec.totals.allCurrentSumsValid).toBe(true);
    expect(rec.totals.allClosedSumsValid).toBe(true);
    // Side 0 and Side 1 have exact opposite signs
    const s0 = rec.paths.find((p) => p.side === 0 && p.slot === -1)!;
    const s1 = rec.paths.find((p) => p.side === 1 && p.slot === -1)!;
    expect(s0.preFirstActionBleed).toBeCloseTo(0.2, 6);
    expect(s1.preFirstActionBleed).toBeCloseTo(-0.2, 6);
    expect(s0.currentSum).toBeCloseTo(-s1.currentSum, 6);
    expect(s0.closedSum).toBeCloseTo(-s1.closedSum, 6);
    expect(rec.totals.nonzeroShifts).toBe(4);
  });

  it('produces zero shifts on negative control when potential changes only on review ticks', () => {
    const records: CreditTickRecord[] = [
      {
        tick: 20,
        prePotential: 0,
        postPotential: 0.1,
        winner: -1,
        picks: [{ side: 0, slot: -1, duty: 'deploy', choice: 'deploy', optionsCount: 2 }],
        forcedOpeningPicks: 0,
      },
      { tick: 100, prePotential: 0.1, postPotential: 0.1, winner: -1, picks: [], forcedOpeningPicks: 0 },
      {
        tick: 120,
        prePotential: 0.1,
        postPotential: 0.25,
        winner: 0,
        picks: [{ side: 0, slot: -1, duty: 'press', choice: 'drive', optionsCount: 2 }],
        forcedOpeningPicks: 0,
      },
    ];
    const rec = reconstructCredit(records);
    expect(rec.totals.nonzeroShifts).toBe(0);
    expect(rec.totals.sumAbsShift).toBe(0);
    expect(rec.firstExactDiff).toBeNull();
  });

  it('audits a live Salt Plain command-rules trace with exact path telescoping and nonzero boundary shifts', () => {
    const live = runLiveCreditAudit('neon_salt_plain_standard', 17100000, {
      sameOpening: false,
      maxTicks: 1000,
    });
    expect(live.reconstruction.totals.allCurrentSumsValid).toBe(true);
    expect(live.reconstruction.totals.allClosedSumsValid).toBe(true);
    expect(live.reconstruction.totals.generalPaths).toBe(2);
    expect(live.reconstruction.totals.commanderPaths).toBeGreaterThanOrEqual(2);
    expect(live.reconstruction.totals.nonzeroShifts).toBeGreaterThan(0);
    expect(live.reconstruction.firstExactDiff).not.toBeNull();
  });
});
