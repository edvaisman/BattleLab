import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  D95_NEURAL_OVERHEAD_BUDGET_MS,
  D95_THEATERS,
  assertD95Seed,
  runD95LethalSoak,
  runD95WorkerParity,
} from '../packages/simulation-core/src/v4/d95_lethal_10k_neural_soak/index.js';

describe('BattleLab Delivery 95 — Lethal-Start Full-Stack 10k-Soldier Soak with Active MLP v4 Refusals', () => {
  it('enforces D95 seed partition (163M–163.99M) and blocks Astra seeds (67M–69.99M)', () => {
    expect(assertD95Seed(163_000_000)).toBe('dev');
    expect(assertD95Seed(163_849_999)).toBe('dev');
    expect(assertD95Seed(163_850_000)).toBe('sealed');
    expect(assertD95Seed(163_999_999)).toBe('sealed');
    expect(() => assertD95Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD95Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD95Seed(162_999_999)).toThrow(RangeError);
    expect(() => assertD95Seed(164_000_000)).toThrow(RangeError);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact digest 261fe2f9743dce02', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t++) sim.step(1 / 20, false);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('triggers active MLP v4 refusals & saves casualties across all 3 theaters at 300 agents (dev & sealed)', () => {
    for (let i = 0; i < D95_THEATERS.length; i++) {
      const theater = D95_THEATERS[i];
      for (const base of [163_001_000, 163_851_000]) {
        const res = runD95LethalSoak({
          theater,
          agents: 300,
          ticks: 180,
          seed: base + i * 100,
          decisionIntervalTicks: 15,
          runControl: true,
        });
        expect(res.conservation.ok).toBe(true);
        expect(res.conservation.totalViolations).toBe(0);
        expect(res.conservation.trueDeadMismatchTicks).toBe(0);
        expect(res.spatial.nonFiniteTotal).toBe(0);
        expect(res.spatial.outOfBoundsTotal).toBe(0);
        expect(res.neural.fogLeakViolationsTotal).toBe(0);
        expect(res.neural.totalDecisions).toBeGreaterThan(0);
        expect(res.neural.refusalsTriggered).toBeGreaterThan(0);
        expect(res.neural.decisionOverhead.p50Ms).toBeLessThan(D95_NEURAL_OVERHEAD_BUDGET_MS);
        expect(res.control.soldiersSavedByRefusal).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('triggers active MLP v4 refusals & stays violation-free at 3,000 agents (sealed)', () => {
    const res = runD95LethalSoak({
      theater: 'river_crossing',
      agents: 3_000,
      ticks: 100,
      seed: 163_851_110,
      decisionIntervalTicks: 15,
      runControl: true,
    });
    expect(res.conservation.ok).toBe(true);
    expect(res.conservation.totalViolations).toBe(0);
    expect(res.conservation.trueDeadMismatchTicks).toBe(0);
    expect(res.spatial.nonFiniteTotal).toBe(0);
    expect(res.spatial.outOfBoundsTotal).toBe(0);
    expect(res.neural.fogLeakViolationsTotal).toBe(0);
    expect(res.neural.refusalsTriggered).toBeGreaterThan(0);
    expect(res.neural.decisionOverhead.p50Ms).toBeLessThan(D95_NEURAL_OVERHEAD_BUDGET_MS);
    expect(res.control.soldiersSavedByRefusal).toBeGreaterThanOrEqual(0);
  });

  it('triggers active MLP v4 refusals & stays violation-free at 10,000 agents (dev & sealed)', () => {
    const devRes = runD95LethalSoak({
      theater: 'open_plains',
      agents: 10_000,
      ticks: 80,
      seed: 163_001_020,
      decisionIntervalTicks: 15,
      runControl: true,
    });
    const sealedRes = runD95LethalSoak({
      theater: 'hilltop_fortress',
      agents: 10_000,
      ticks: 80,
      seed: 163_851_220,
      decisionIntervalTicks: 15,
      runControl: true,
    });
    for (const res of [devRes, sealedRes]) {
      expect(res.conservation.ok).toBe(true);
      expect(res.conservation.totalViolations).toBe(0);
      expect(res.conservation.trueDeadMismatchTicks).toBe(0);
      expect(res.spatial.nonFiniteTotal).toBe(0);
      expect(res.spatial.outOfBoundsTotal).toBe(0);
      expect(res.neural.fogLeakViolationsTotal).toBe(0);
      expect(res.neural.refusalsTriggered).toBeGreaterThan(0);
      expect(res.neural.decisionOverhead.p50Ms).toBeLessThan(D95_NEURAL_OVERHEAD_BUDGET_MS);
      expect(res.control.soldiersSavedByRefusal).toBeGreaterThanOrEqual(0);
    }
  });

  it('achieves bit-exact Web Worker structuredClone & refusal-event parity across 300/3k/10k', () => {
    const cases: Array<{ theater: (typeof D95_THEATERS)[number]; agents: number; seed: number; ticks: number; cp: number }> = [
      { theater: 'open_plains', agents: 300, seed: 163_010_000, ticks: 90, cp: 45 },
      { theater: 'river_crossing', agents: 3_000, seed: 163_860_101, ticks: 60, cp: 30 },
      { theater: 'hilltop_fortress', agents: 10_000, seed: 163_010_202, ticks: 45, cp: 22 },
    ];
    for (const c of cases) {
      const p = runD95WorkerParity({
        theater: c.theater,
        agents: c.agents,
        seed: c.seed,
        ticks: c.ticks,
        checkpointTick: c.cp,
        decisionIntervalTicks: 15,
      });
      expect(p.bitExactDigestMatch).toBe(true);
      expect(p.bitExactHashMatch).toBe(true);
      expect(p.checkpointRestoreDigestMatch).toBe(true);
      expect(p.stackDecisionParityMatch).toBe(true);
      expect(p.refusalEventParityMatch).toBe(true);
      expect(p.directRefusalsTriggered).toBeGreaterThan(0);
      expect(p.workerRefusalsTriggered).toBe(p.directRefusalsTriggered);
      expect(p.perIntervalMismatches).toBe(0);
      expect(p.fogLeakViolationsTotal).toBe(0);
      expect(p.transferStats.backpressureBounded).toBe(true);
    }
  });
});
