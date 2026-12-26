import { describe, expect, it } from 'vitest';
import { contestedRidge } from '../packages/scenario-schema/src/contested.js';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  ASTRA_RESERVED_SEED_RANGE,
  D127_SEED_PARTITION,
  exactBinomialPValueTwoSided,
  runD127MetaAnalysis,
} from '../packages/simulation-core/src/v4/d127_pooled_meta_analysis/index.js';

describe('D127 12-Seed Pooled Meta-Analysis & Astra Promotion Gate', () => {
  it('verifies seed partition isolation and zero violations across D116 + D123', () => {
    expect(D127_SEED_PARTITION.min).toBe(195_000_000);
    expect(D127_SEED_PARTITION.max).toBe(195_999_999);
    expect(D127_SEED_PARTITION.min).toBeGreaterThan(ASTRA_RESERVED_SEED_RANGE.max);

    const report = runD127MetaAnalysis();
    expect(report.seedDisjointFromAstra).toBe(true);
    expect(report.totalViolations).toEqual({
      conservation: 0,
      trueDead: 0,
      fogLeak: 0,
      nan: 0,
    });
  });

  it('pools exact 432 shared 4-commander matches and 576 total 5-commander matches deterministically', () => {
    const r1 = runD127MetaAnalysis();
    const r2 = runD127MetaAnalysis();

    expect(r1.reportDigest).toBe(r2.reportDigest);
    expect(r1.pooled4Commander.totalMatches).toBe(432);
    expect(r1.pooled4Commander.totalSeeds).toBe(12);
    expect(r1.pooled4Commander.ladder).toHaveLength(4);
    expect(r1.pooled4Commander.h2hMatrix).toHaveLength(6);

    expect(r1.pooled5Commander.totalMatches).toBe(576);
    expect(r1.pooled5Commander.sharedMatches).toBe(432);
    expect(r1.pooled5Commander.routerOnlyMatches).toBe(144);
    expect(r1.pooled5Commander.ladder).toHaveLength(5);
    expect(r1.pooled5Commander.h2hMatrix).toHaveLength(10);

    // Every shared commander played exactly 216 games in 4-commander pool
    for (const row of r1.pooled4Commander.ladder) {
      expect(row.wins + row.draws + row.losses).toBe(216);
      expect(row.matches).toBe(216);
    }
    // Router played exactly 144 games (D123 only)
    const router = r1.pooled5Commander.ladder.find((x) => x.commanderId === 'theater_meta_router_v1')!;
    expect(router.matches).toBe(144);
  });

  it('computes exact two-sided binomial p-values and per-theater 12-seed totals', () => {
    expect(exactBinomialPValueTwoSided(18, 18)).toBe(1);
    expect(exactBinomialPValueTwoSided(44, 28)).toBeCloseTo(0.076369, 5);

    const report = runD127MetaAnalysis();
    expect(report.perTheater).toHaveLength(3);
    for (const t of report.perTheater) {
      expect(t.d116Matches).toBe(72);
      expect(t.d123Matches).toBe(120);
      expect(t.totalMatches).toBe(192);
    }
    // Contested ridge has positive seat-0 bias; mixed crossing has negative seat-0 bias
    const ridge = report.perTheater.find((t) => t.theater === 'v3_contested_ridge')!;
    const crossing = report.perTheater.find((t) => t.theater === 'v3_mixed_crossing')!;
    expect(ridge.weightedSeat0Bias).toBeGreaterThan(0.5);
    expect(crossing.weightedSeat0Bias).toBeLessThan(-0.4);
  });

  it('produces consistent variance decomposition and Astra promotion-gate verdicts', () => {
    const report = runD127MetaAnalysis();
    const vd = report.varianceDecomposition;
    expect(vd.commanderBetweenSeedShare + vd.seedNoiseShare).toBeCloseTo(1.0, 3);
    expect(vd.seedNoiseShare).toBeGreaterThan(0.7);

    expect(report.promotionGate).toHaveLength(5);
    for (const g of report.promotionGate) {
      expect(['PROMOTE', 'HOLD', 'REJECT']).toContain(g.verdict);
      expect(g.criteria).toHaveLength(5);
      expect(g.violationsTotal).toBe(0);
    }
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 parity digest', () => {
    const sim = new BattleSimulation(contestedRidge(133000010));
    for (let i = 0; i < 200; i++) sim.step();
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  }, 60000);
});
