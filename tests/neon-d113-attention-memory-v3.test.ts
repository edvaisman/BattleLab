import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  assertD113EsSeed,
  assertD113SeedInSplit,
  countWeights,
  D113_ATTENTION_V3_BUNDLE,
  D113_COMMANDERS,
  D113_DEFAULT_DEV_ES_SEEDS,
  D113_DEFAULT_DEV_EVAL_SEEDS,
  D113_DEFAULT_DEV_VAL_SEEDS,
  D113_DEFAULT_SEALED_EVAL_SEEDS,
  D113_DEV_ES_SEED_MAX,
  D113_DEV_ES_SEED_MIN,
  D113_DEV_SEED_MAX,
  D113_DEV_SEED_MIN,
  D113_SEALED_SEED_MAX,
  D113_SEALED_SEED_MIN,
  D97_ATTENTION_V2_BUNDLE,
  digestWeights,
  runLiveMatch,
  runLiveSplitTournament,
} from '../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';

describe('Delivery 113: Self-Play Live-Refined attention_memory_v3', () => {
  it('enforces strict D113 seed partition (181M-181.99M), dev-only ES range, and rejects Astra seeds', () => {
    for (const s of [...D113_DEFAULT_DEV_ES_SEEDS, ...D113_DEFAULT_DEV_VAL_SEEDS]) {
      expect(s).toBeGreaterThanOrEqual(D113_DEV_ES_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D113_DEV_ES_SEED_MAX);
      expect(() => assertD113EsSeed(s)).not.toThrow();
    }
    for (const s of D113_DEFAULT_DEV_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D113_DEV_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D113_DEV_SEED_MAX);
      expect(() => assertD113SeedInSplit(s, 'dev')).not.toThrow();
      expect(() => assertD113SeedInSplit(s, 'sealed')).toThrow();
    }
    for (const s of D113_DEFAULT_SEALED_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D113_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D113_SEALED_SEED_MAX);
      expect(() => assertD113SeedInSplit(s, 'sealed')).not.toThrow();
      expect(() => assertD113SeedInSplit(s, 'dev')).toThrow();
      expect(() => assertD113EsSeed(s)).toThrow();
    }
    // Astra reserved range 67M-69.99M
    expect(() => assertD113SeedInSplit(67_500_000, 'dev')).toThrow();
    expect(() => assertD113SeedInSplit(69_999_999, 'sealed')).toThrow();
    expect(() => assertD113EsSeed(68_000_000)).toThrow();
  });

  it('has zero environment-flag reads across D113 source and tools', () => {
    const dirs = [
      resolve('packages/simulation-core/src/v4/d113_attention_memory_v3'),
      resolve('tools/v4-d113'),
    ];
    const forbidden = ['process', 'env'].join('.');
    for (const dir of dirs) {
      const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
      for (const f of files) {
        const text = readFileSync(join(dir, f), 'utf8');
        expect(text, `forbidden flag read found in ${dir}/${f}`).not.toContain(forbidden);
      }
    }
  });

  it('preserves 495-param budget, dev-only ES provenance, and distinct refined v3 digest', () => {
    const v3Count = countWeights(D113_ATTENTION_V3_BUNDLE.weights);
    const v2Count = countWeights(D97_ATTENTION_V2_BUNDLE.weights);
    expect(v3Count).toBe(495);
    expect(v2Count).toBe(495);
    expect(D113_ATTENTION_V3_BUNDLE.paramCount).toBe(495);
    expect(D113_ATTENTION_V3_BUNDLE.sealedSeedsAccessed).toBe(false);
    expect(D113_ATTENTION_V3_BUNDLE.weightDigest).toBe(digestWeights(D113_ATTENTION_V3_BUNDLE.weights));
    expect(D113_ATTENTION_V3_BUNDLE.warmStartDigest).toBe(D97_ATTENTION_V2_BUNDLE.weightDigest);
    expect(D113_ATTENTION_V3_BUNDLE.selectedValidationFitness).toBeGreaterThanOrEqual(
      D113_ATTENTION_V3_BUNDLE.baselineValidationFitness,
    );
    for (const s of [
      ...D113_ATTENTION_V3_BUNDLE.devEsSeeds,
      ...D113_ATTENTION_V3_BUNDLE.devValidationSeeds,
    ]) {
      expect(() => assertD113EsSeed(s)).not.toThrow();
    }
    expect(D113_COMMANDERS.attention_memory_v3.paramCount).toBe(495);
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
      pairId: 'd113-smoke',
      isSwapped: false,
      seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v3',
      seat1: 'attention_memory_v2',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    const m2 = runLiveMatch({
      pairId: 'd113-smoke',
      isSwapped: false,
      seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_v3',
      seat1: 'attention_memory_v2',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    expect(m1.finalStateDigest).toBe(m2.finalStateDigest);
    expect(m1.conservationViolations).toBe(0);
    expect(m1.trueDeadViolations).toBe(0);
    expect(m1.fogLeakViolations).toBe(0);
    expect(m1.nanViolations).toBe(0);
    expect(m1.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(m1.seat1Latency.medianMs).toBeLessThan(0.5);

    const sealedSmoke = runLiveSplitTournament({
      split: 'sealed',
      seeds: [D113_DEFAULT_SEALED_EVAL_SEEDS[0]],
      commanders: [
        'attention_memory_v3',
        'attention_memory_v2',
        'attention_memory_trained',
        'distilled_45k_v3',
        'rules_baseline',
      ],
      theaters: ['v3_contested_ridge'],
      maxTicks: 300,
      decisionIntervalTicks: 100,
      bootstrapResamples: 200,
    });
    expect(sealedSmoke.report.totalMatches).toBe(20);
    expect(sealedSmoke.report.conservationViolations).toBe(0);
    expect(sealedSmoke.report.trueDeadViolations).toBe(0);
    expect(sealedSmoke.report.fogLeakViolations).toBe(0);
    expect(sealedSmoke.report.nanViolations).toBe(0);
    for (const row of sealedSmoke.report.ladder) {
      expect(row.eloCi95.low).toBeLessThanOrEqual(row.eloMle);
      expect(row.eloCi95.high).toBeGreaterThanOrEqual(row.eloMle);
      expect(row.latency.medianMs).toBeLessThan(0.5);
      expect(row.latency.p95Ms).toBeLessThan(0.5);
    }
  }, 60_000);
});
