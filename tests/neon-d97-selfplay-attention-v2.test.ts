import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  assertD97EsSeed,
  assertD97SeedInSplit,
  countWeights,
  D84_TRAINED_WEIGHTS,
  D97_ATTENTION_V2_BUNDLE,
  D97_COMMANDERS,
  D97_DEFAULT_DEV_ES_SEEDS,
  D97_DEFAULT_DEV_EVAL_SEEDS,
  D97_DEFAULT_DEV_VAL_SEEDS,
  D97_DEFAULT_SEALED_EVAL_SEEDS,
  D97_DEV_ES_SEED_MAX,
  D97_DEV_ES_SEED_MIN,
  D97_DEV_SEED_MAX,
  D97_DEV_SEED_MIN,
  D97_SEALED_SEED_MAX,
  D97_SEALED_SEED_MIN,
  digestWeights,
  runLiveMatch,
  runLiveSplitTournament,
} from '../packages/simulation-core/src/v4/d97_selfplay_attention_v2/index.js';

describe('Delivery 97: Self-Play Live-Refined attention_memory_v2', () => {
  it('enforces strict D97 seed partition, ES dev-only range, and rejects Astra seeds', () => {
    for (const s of [...D97_DEFAULT_DEV_ES_SEEDS, ...D97_DEFAULT_DEV_VAL_SEEDS]) {
      expect(s).toBeGreaterThanOrEqual(D97_DEV_ES_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D97_DEV_ES_SEED_MAX);
      expect(() => assertD97EsSeed(s)).not.toThrow();
    }
    for (const s of D97_DEFAULT_DEV_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D97_DEV_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D97_DEV_SEED_MAX);
      expect(() => assertD97SeedInSplit(s, 'dev')).not.toThrow();
      expect(() => assertD97SeedInSplit(s, 'sealed')).toThrow();
    }
    for (const s of D97_DEFAULT_SEALED_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D97_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D97_SEALED_SEED_MAX);
      expect(() => assertD97SeedInSplit(s, 'sealed')).not.toThrow();
      expect(() => assertD97SeedInSplit(s, 'dev')).toThrow();
      expect(() => assertD97EsSeed(s)).toThrow();
    }
    // Astra reserved range 67M-69.99M
    expect(() => assertD97SeedInSplit(67_500_000, 'dev')).toThrow();
    expect(() => assertD97SeedInSplit(69_999_999, 'sealed')).toThrow();
    expect(() => assertD97EsSeed(68_000_000)).toThrow();
  });

  it('has zero process.env reads across D97 source and tools', () => {
    const dirs = [
      resolve('packages/simulation-core/src/v4/d97_selfplay_attention_v2'),
      resolve('tools/v4-d97'),
    ];
    for (const dir of dirs) {
      const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
      for (const f of files) {
        const text = readFileSync(join(dir, f), 'utf8');
        expect(text, `process.env found in ${dir}/${f}`).not.toContain('process.env');
      }
    }
  });

  it('preserves 495-param budget, dev-only ES provenance, and distinct refined digest', () => {
    const v2Count = countWeights(D97_ATTENTION_V2_BUNDLE.weights);
    const d84Count = countWeights(D84_TRAINED_WEIGHTS.attention_memory_trained);
    expect(v2Count).toBe(495);
    expect(d84Count).toBe(495);
    expect(D97_ATTENTION_V2_BUNDLE.paramCount).toBe(495);
    expect(D97_ATTENTION_V2_BUNDLE.sealedSeedsAccessed).toBe(false);
    expect(D97_ATTENTION_V2_BUNDLE.weightDigest).toBe(digestWeights(D97_ATTENTION_V2_BUNDLE.weights));
    expect(D97_ATTENTION_V2_BUNDLE.weightDigest).not.toBe(
      digestWeights(D84_TRAINED_WEIGHTS.attention_memory_trained),
    );
    expect(D97_ATTENTION_V2_BUNDLE.selectedValidationFitness).toBeGreaterThan(
      D97_ATTENTION_V2_BUNDLE.baselineValidationFitness,
    );
    for (const s of [
      ...D97_ATTENTION_V2_BUNDLE.devEsSeeds,
      ...D97_ATTENTION_V2_BUNDLE.devValidationSeeds,
    ]) {
      expect(() => assertD97EsSeed(s)).not.toThrow();
    }
    expect(D97_COMMANDERS.attention_memory_v2.paramCount).toBe(495);
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 parity digest', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) {
      sim.step(undefined, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('runs deterministic side-swapped live smoke tournament with 0 violations and < 0.5 ms latency', () => {
    const m1 = runLiveMatch({
      pairId: 'd97-smoke',
      isSwapped: false,
      seed: D97_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v2',
      seat1: 'attention_memory_trained',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    const m2 = runLiveMatch({
      pairId: 'd97-smoke',
      isSwapped: false,
      seed: D97_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v2',
      seat1: 'attention_memory_trained',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    expect(m1.finalStateDigest).toBe(m2.finalStateDigest);
    expect(m1.conservationViolations).toBe(0);
    expect(m1.trueDeadViolations).toBe(0);
    expect(m1.fogLeakViolations).toBe(0);
    expect(m1.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(m1.seat1Latency.medianMs).toBeLessThan(0.5);

    const sealedSmoke = runLiveSplitTournament({
      split: 'sealed',
      seeds: [D97_DEFAULT_SEALED_EVAL_SEEDS[0]],
      commanders: ['attention_memory_v2', 'attention_memory_trained', 'distilled_45k_v3', 'rules_baseline'],
      theaters: ['v3_contested_ridge'],
      maxTicks: 300,
      decisionIntervalTicks: 100,
      bootstrapResamples: 200,
    });
    expect(sealedSmoke.report.totalMatches).toBe(12);
    expect(sealedSmoke.report.conservationViolations).toBe(0);
    expect(sealedSmoke.report.trueDeadViolations).toBe(0);
    expect(sealedSmoke.report.fogLeakViolations).toBe(0);
    for (const row of sealedSmoke.report.ladder) {
      expect(row.eloCi95.low).toBeLessThanOrEqual(row.eloMle);
      expect(row.eloCi95.high).toBeGreaterThanOrEqual(row.eloMle);
      expect(row.latency.medianMs).toBeLessThan(0.5);
      expect(row.latency.p95Ms).toBeLessThan(0.5);
    }
  }, 60_000);
});
