import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D113_ATTENTION_V3_BUNDLE,
  D97_ATTENTION_V2_BUNDLE,
} from '../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';
import {
  aggregateD116Tournament,
  assertD116SealedSeed,
  D116_COMMANDERS,
  D116_SEALED_EVAL_SEEDS,
  D116_THEATERS,
  runD116LiveMatch,
} from '../packages/simulation-core/src/v4/d116_high_power_tournament/index.js';

describe('Delivery 116 — High-Power 6-Seed Sealed Live Tournament', () => {
  it('enforces D116 sealed seed range and rejects Astra reserved seeds', () => {
    expect(D116_SEALED_EVAL_SEEDS).toEqual([
      184_500_001,
      184_500_002,
      184_500_003,
      184_500_004,
      184_500_005,
      184_500_006,
    ]);
    for (const seed of D116_SEALED_EVAL_SEEDS) {
      expect(() => assertD116SealedSeed(seed)).not.toThrow();
    }
    expect(() => assertD116SealedSeed(67_500_000)).toThrow(/Astra/);
    expect(() => assertD116SealedSeed(181_551_029)).toThrow(/outside/);
    expect(() => assertD116SealedSeed(184_100_000)).toThrow(/outside/);
    expect(() => assertD116SealedSeed(185_000_000)).toThrow(/outside/);
  });

  it('uses exact frozen D113 v3 and D97 v2 weight digests with zero retraining', () => {
    expect(D113_ATTENTION_V3_BUNDLE.weightDigest).toBe('92ebc3f5edb62f6b');
    expect(D97_ATTENTION_V2_BUNDLE.weightDigest).toBe('03471acd56ab9389');
    expect(D113_ATTENTION_V3_BUNDLE.paramCount).toBe(495);
    expect(D97_ATTENTION_V2_BUNDLE.paramCount).toBe(495);
  });

  it('contains zero runtime environment variable flags across D116 module and CLI tools', () => {
    const dirs = [
      resolve('packages/simulation-core/src/v4/d116_high_power_tournament'),
      resolve('tools/v4-d116'),
    ];
    for (const dir of dirs) {
      for (const file of readdirSync(dir)) {
        const content = readFileSync(resolve(dir, file), 'utf8');
        expect(content.includes('process.' + 'env')).toBe(false);
      }
    }
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 digest parity', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) {
      sim.step(undefined, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('runs deterministic side-swapped live match with zero violations and aggregates BT Elo + CIs + H2H', () => {
    const seed = D116_SEALED_EVAL_SEEDS[0];
    const m1 = runD116LiveMatch({
      pairId: `test-${seed}-v3-vs-v2`,
      isSwapped: false,
      seed,
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v3',
      seat1: 'attention_memory_v2',
      maxTicks: 200,
      decisionIntervalTicks: 100,
    });
    const m1Replay = runD116LiveMatch({
      pairId: `test-${seed}-v3-vs-v2`,
      isSwapped: false,
      seed,
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v3',
      seat1: 'attention_memory_v2',
      maxTicks: 200,
      decisionIntervalTicks: 100,
    });
    expect(m1.finalStateDigest).toBe(m1Replay.finalStateDigest);
    expect(m1.conservationViolations).toBe(0);
    expect(m1.trueDeadViolations).toBe(0);
    expect(m1.fogLeakViolations).toBe(0);
    expect(m1.nanViolations).toBe(0);

    const m2 = runD116LiveMatch({
      pairId: `test-${seed}-v3-vs-v2`,
      isSwapped: true,
      seed,
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v2',
      seat1: 'attention_memory_v3',
      maxTicks: 200,
      decisionIntervalTicks: 100,
    });
    const report = aggregateD116Tournament({
      matches: [m1, m2],
      seeds: [seed],
      commanders: D116_COMMANDERS,
      theaters: D116_THEATERS,
      maxTicks: 200,
      decisionIntervalTicks: 100,
      bootstrapResamples: 100,
      v3ParityDigest: '261fe2f9743dce02',
      replayParityDigest: m1.finalStateDigest,
    });

    expect(report.totalMatches).toBe(2);
    expect(report.ladder.length).toBe(4);
    expect(report.h2hMatrix.length).toBe(6);
    expect(report.perSeed.length).toBe(1);
    expect(report.perTheater.length).toBe(3);
    expect(report.conservationViolations).toBe(0);
    expect(report.trueDeadViolations).toBe(0);
    expect(report.fogLeakViolations).toBe(0);
    expect(report.nanViolations).toBe(0);
  });
});
