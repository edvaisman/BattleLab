import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../packages/simulation-core/src/types.js';
import { contestedRidge } from '@battlelab/scenario-schema';
import {
  D92_NEURAL_OVERHEAD_BUDGET_MS,
  D92_THEATERS,
  assertD92Seed,
  getSharedMlpRefusalGateV4,
  runD92FullStackSoak,
  runD92WorkerParity,
} from '../packages/simulation-core/src/v4/d92_full_stack_10k_soak/index.js';
import {
  D84_ATTENTION_MEMORY_DIGEST,
  D84_ATTENTION_MEMORY_WEIGHTS,
} from '../packages/simulation-core/src/v4/d92_full_stack_10k_soak/vendor/d84/attentionMemoryWeights.js';
import { countWeights, digestWeights } from '../packages/simulation-core/src/v4/d92_full_stack_10k_soak/vendor/d84/models.js';

describe('BattleLab D92 — Full-Stack 10k-Soldier Multi-Theater Soak (Neural Commander + MLP v4 Refusal Gate + Worker Parity)', () => {
  it('enforces D92 seed partition (160M–160.99M) and blocks Astra seeds (67M–69.99M)', () => {
    expect(assertD92Seed(160_000_000)).toBe('dev');
    expect(assertD92Seed(160_849_999)).toBe('dev');
    expect(assertD92Seed(160_850_000)).toBe('sealed');
    expect(assertD92Seed(160_999_999)).toBe('sealed');

    expect(() => assertD92Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD92Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD92Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD92Seed(159_999_999)).toThrow(RangeError);
    expect(() => assertD92Seed(161_000_000)).toThrow(RangeError);
  });

  it('verifies vendored D84 attention_memory_trained and D83 MlpRefusalGateV4 exact checksums', () => {
    expect(digestWeights(D84_ATTENTION_MEMORY_WEIGHTS)).toBe(D84_ATTENTION_MEMORY_DIGEST);
    expect(digestWeights(D84_ATTENTION_MEMORY_WEIGHTS)).toBe('e308baf28fcbdb1f');
    expect(countWeights(D84_ATTENTION_MEMORY_WEIGHTS)).toBe(495);

    const gate = getSharedMlpRefusalGateV4();
    expect(gate.checkpointSha256).toBe(
      '4320e491936d19b1e19f1a4b46b0b0eb4faed7131c2dc298d59e473a565d7cb8',
    );
    expect(gate.refuseThreshold).toBe(0.53);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact parity', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010), false);
    for (let t = 0; t < 200; t++) {
      sim.step(FIXED_DT, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
    expect(sim.getStateHash()).toBe('65104672');
  });

  it('passes 300-soldier full-stack soak across all 3 theaters (dev & sealed) with zero violations and <0.5ms neural overhead', () => {
    const seeds: Record<(typeof D92_THEATERS)[number], [number, number]> = {
      open_plains: [160_001_000, 160_851_000],
      river_crossing: [160_001_100, 160_851_100],
      hilltop_fortress: [160_001_200, 160_851_200],
    };

    for (const theater of D92_THEATERS) {
      for (const seed of seeds[theater]) {
        const res = runD92FullStackSoak({
          theater,
          agents: 300,
          ticks: 160,
          seed,
          decisionIntervalTicks: 20,
        });
        expect(res.conservation.ok).toBe(true);
        expect(res.conservation.totalViolations).toBe(0);
        expect(res.conservation.trueDeadMismatchTicks).toBe(0);
        expect(res.spatial.nonFiniteTotal).toBe(0);
        expect(res.spatial.outOfBoundsTotal).toBe(0);
        expect(res.neural.fogLeakViolationsTotal).toBe(0);
        expect(res.neural.totalDecisions).toBeGreaterThan(0);
        expect(res.neural.decisionOverhead.p50Ms).toBeLessThan(D92_NEURAL_OVERHEAD_BUDGET_MS);
        expect(res.neural.decisionOverhead.p95Ms).toBeLessThan(10.0);
        expect(res.memory.rssPeakBytes).toBeLessThan(1024 * 1024 * 1024);
      }
    }
  });

  it('passes 3,000-soldier and 10,000-soldier full-stack soak with zero violations and bounded overhead', () => {
    const cases = [
      { theater: 'open_plains' as const, agents: 3000, ticks: 100, seed: 160_002_010 },
      { theater: 'river_crossing' as const, agents: 3000, ticks: 100, seed: 160_852_110 },
      { theater: 'hilltop_fortress' as const, agents: 10000, ticks: 60, seed: 160_002_220 },
      { theater: 'river_crossing' as const, agents: 10000, ticks: 60, seed: 160_852_120 },
    ];

    for (const c of cases) {
      const res = runD92FullStackSoak({
        theater: c.theater,
        agents: c.agents,
        ticks: c.ticks,
        seed: c.seed,
        decisionIntervalTicks: 20,
      });
      expect(res.conservation.ok).toBe(true);
      expect(res.conservation.totalViolations).toBe(0);
      expect(res.conservation.trueDeadMismatchTicks).toBe(0);
      expect(res.spatial.nonFiniteTotal).toBe(0);
      expect(res.spatial.outOfBoundsTotal).toBe(0);
      expect(res.neural.fogLeakViolationsTotal).toBe(0);
      expect(res.neural.totalDecisions).toBeGreaterThan(0);
      expect(res.neural.decisionOverhead.p50Ms).toBeLessThan(D92_NEURAL_OVERHEAD_BUDGET_MS);
      expect(res.neural.decisionOverhead.p95Ms).toBeLessThan(10.0);
      expect(res.memory.rssPeakBytes).toBeLessThan(1536 * 1024 * 1024);
    }
  }, 30_000);

  it('achieves bit-exact structuredClone Web Worker protocol parity across all 3 theaters and scales', () => {
    const cases = [
      { theater: 'open_plains' as const, agents: 300, seed: 160_010_000, ticks: 80, cp: 40 },
      { theater: 'river_crossing' as const, agents: 3000, seed: 160_860_101, ticks: 60, cp: 30 },
      { theater: 'hilltop_fortress' as const, agents: 10000, seed: 160_010_202, ticks: 40, cp: 20 },
    ];

    for (const c of cases) {
      const res = runD92WorkerParity({
        theater: c.theater,
        agents: c.agents,
        seed: c.seed,
        ticks: c.ticks,
        checkpointTick: c.cp,
        decisionIntervalTicks: 20,
        maxInFlightFrames: 2,
        digestInterval: 20,
      });
      expect(res.bitExactDigestMatch).toBe(true);
      expect(res.bitExactHashMatch).toBe(true);
      expect(res.checkpointRestoreDigestMatch).toBe(true);
      expect(res.stackDecisionParityMatch).toBe(true);
      expect(res.perIntervalMismatches).toBe(0);
      expect(res.fogLeakViolationsTotal).toBe(0);
      expect(res.transferStats.backpressureBounded).toBe(true);
    }
  }, 30_000);
});
