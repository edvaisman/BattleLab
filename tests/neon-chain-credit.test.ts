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
    expect(rec.boundaries.compared).toBe(4);
    expect(rec.boundaries.finalPrizes).toBe(2);
    expect(rec.boundaries.preFirstChanges).toBe(2);
    expect(rec.boundaries.maxError).toBeLessThan(1e-12);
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
  it('closes sparse and late paths at the next actual decision on that stream', () => {
    const choose = (slot: number) => ({
      side: 1 as const,
      slot,
      duty: 'press',
      choice: 'drive',
      optionsCount: 2,
    });
    const tick = (n: number, p: number, q: number, slots: number[], winner = -1) => ({
      tick: n,
      prePotential: p,
      postPotential: q,
      winner,
      picks: slots.map(choose),
      forcedOpeningPicks: 0,
    });
    const trace = [
      tick(20, 0, 0.1, [-1]),
      tick(120, 0.3, 0.4, [0]),
      tick(220, 0.45, 0.5, [-1]),
      tick(227, 0.5, 0.7, [], 2),
    ];
    const rec = reconstructCredit(trace, (_, slot, __, closed) => {
      if (slot === 0) {
        expect(closed.length).toBe(1);
        expect(closed[0].reward).toBeCloseTo(-0.4, 12);
      } else {
        expect(closed[0].reward).toBeCloseTo(-0.45, 12);
        expect(closed[1].reward).toBeCloseTo(-0.25, 12);
      }
    });
    expect(rec.boundaries.finalPrizes).toBe(0);
    expect(rec.totals.longGapPaths).toBe(1);
    expect(rec.totals.lateStartPaths).toBe(1);
    expect(() => reconstructCredit([tick(20, 0, 0.1, [0, 0])])).toThrow(/Duplicate/);
    expect(() => reconstructCredit([tick(20, 0, Infinity, [0])])).toThrow(/finite/);
    expect(() => reconstructCredit([...trace, tick(240, 0.7, 0.8, [])])).toThrow(/terminal/);
    expect(() => reconstructCredit([trace[1], trace[0]])).toThrow(/increasing/);
  });
});
