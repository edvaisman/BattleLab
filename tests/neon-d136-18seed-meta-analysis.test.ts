import { describe, expect, it } from 'vitest';
import { contestedRidge } from '../packages/scenario-schema/src/contested.js';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  ASTRA_RESERVED_SEED_RANGE,
  D136_EXPECTED_V3_PARITY_DIGEST,
  D136_SEED_PARTITION,
  exactBinomialPValueTwoSided,
  runD136MetaAnalysis,
} from '../packages/simulation-core/src/v4/d136_18seed_meta_analysis/index.js';

describe('D136 18-Seed Grand Pooled Meta-Analysis & BT-Seat Scorecard', () => {
  it('enforces seed partition isolation and zero violations across D116 + D123 + D130', () => {
    expect(D136_SEED_PARTITION.min).toBe(205_000_000);
    expect(D136_SEED_PARTITION.max).toBe(205_999_999);
    expect(D136_SEED_PARTITION.min).toBeGreaterThan(ASTRA_RESERVED_SEED_RANGE.max);

    const report = runD136MetaAnalysis();
    expect(report.seedDisjointFromAstra).toBe(true);
    expect(report.totalSeeds).toBe(18);
    expect(report.totalMatches).toBe(936);
    expect(report.totalViolations).toEqual({
      conservation: 0,
      trueDead: 0,
      fogLeak: 0,
      nan: 0,
    });
  });

  it('produces deterministic digest, exact match counts, and connected 6-commander + 3-core ladders', () => {
    const r1 = runD136MetaAnalysis();
    const r2 = runD136MetaAnalysis();
    expect(r1.reportDigest).toBe(r2.reportDigest);

    expect(r1.pooled6Ladder).toHaveLength(6);
    const totalAppearances = r1.pooled6Ladder.reduce((s, r) => s + r.matches, 0);
    expect(totalAppearances).toBe(936 * 2);

    const coreTotal = r1.core3Ladder.reduce((s, r) => s + r.matches, 0);
    expect(coreTotal).toBe(324 * 2);
    for (const row of r1.core3Ladder) {
      expect(row.matches).toBe(216);
    }

    // 14 of 15 pairs observed (v1 and router_v2 never met directly)
    expect(r1.h2hMatrix).toHaveLength(14);
  });

  it('recovers exact per-theater seat biases and BT-Seat de-attenuation', () => {
    const report = runD136MetaAnalysis();
    expect(report.perTheaterSeatEffects).toHaveLength(3);

    const ridge = report.perTheaterSeatEffects.find((t) => t.theater === 'v3_contested_ridge')!;
    const crossing = report.perTheaterSeatEffects.find((t) => t.theater === 'v3_mixed_crossing')!;
    const supply = report.perTheaterSeatEffects.find((t) => t.theater === 'v4_supply_lines')!;

    expect(ridge.seat0Wins).toBe(243);
    expect(ridge.seat1Wins).toBe(68);
    expect(ridge.eloEquivalent).toBeGreaterThan(200);

    expect(crossing.seat0Wins).toBe(49);
    expect(crossing.seat1Wins).toBe(263);
    expect(crossing.eloEquivalent).toBeLessThan(-250);

    expect(supply.seat0Wins).toBe(135);
    expect(supply.seat1Wins).toBe(158);
    expect(supply.draws).toBe(19);
    expect(supply.eloEquivalentCi95[0]).toBeLessThan(0);
    expect(supply.eloEquivalentCi95[1]).toBeGreaterThan(0);

    // BT-Seat widens the spread by separating seat bias from commander skill
    expect(report.seatAdjustmentDeattenuation.btSeatSpreadElo).toBeGreaterThan(
      report.seatAdjustmentDeattenuation.pooledSpreadElo,
    );
  });

  it('computes exact binomial p-values, power curve, and Astra promotion-gate verdicts', () => {
    expect(exactBinomialPValueTwoSided(18, 18)).toBe(1);
    const report = runD136MetaAnalysis();

    const p25 = report.powerAnalysis.curve.find((p) => p.effectElo === 25)!;
    const p40 = report.powerAnalysis.curve.find((p) => p.effectElo === 40)!;
    expect(p25.requiredSeedsCore3Mean).toBeGreaterThan(p40.requiredSeedsCore3Mean);

    const v1 = report.promotionGate.find((g) => g.commanderId === 'attention_memory_trained')!;
    expect(v1.verdict).toBe('REJECT');
    const rules = report.promotionGate.find((g) => g.commanderId === 'rules_baseline')!;
    expect(rules.verdict).toBe('HOLD');
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 parity digest', () => {
    const sim = new BattleSimulation(contestedRidge(133000010));
    for (let t = 0; t < 200; t += 1) sim.step();
    expect(sim.getStateDigest()).toBe(D136_EXPECTED_V3_PARITY_DIGEST);
  }, 60_000);
});
