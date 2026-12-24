import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  D56_DEV_SEED_MAX,
  D56_SEALED_SEED_MIN,
  D56_SEED_MAX,
  D56_SEED_MIN,
  SCALE_SPECS,
  StarGruModel,
  accumulateBackward,
  assertSeedInRange,
  computeStarParamCount,
  forwardInfer,
  generateTacticalDataset,
  packInt8Checkpoint,
  softmax,
  trainSupervised,
  unpackInt8Checkpoint,
  verifyCheckpointRecovery,
} from '../packages/simulation-core/src/v4/ch3/d56_model_scaling/index.js';

describe('Neon #164 Delivery 56 — Ambitious model scaling', () => {
  it('enforces assigned seed range 124M-124.99M and dev/sealed split', () => {
    expect(() => assertSeedInRange(D56_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertSeedInRange(D56_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertSeedInRange(D56_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertSeedInRange(D56_SEED_MAX, 'sealed')).not.toThrow();

    // Cross-partition violations
    expect(() => assertSeedInRange(D56_SEALED_SEED_MIN, 'dev')).toThrow(RangeError);
    expect(() => assertSeedInRange(D56_DEV_SEED_MAX, 'sealed')).toThrow(RangeError);

    // Astra seed range MUST be rejected
    expect(() => assertSeedInRange(67_000_000)).toThrow(RangeError);
    expect(() => assertSeedInRange(69_999_999)).toThrow(RangeError);
    expect(() => assertSeedInRange(125_000_000)).toThrow(RangeError);
  });

  it('preserves exact baseline param counts and defines ~250K, ~1M, ~2M scales', () => {
    expect(SCALE_SPECS['baseline-45k'].expectedParams).toBe(44_595);
    expect(SCALE_SPECS['baseline-113k'].expectedParams).toBe(112_723);
    expect(SCALE_SPECS['scale-250k'].expectedParams).toBe(248_761);
    expect(SCALE_SPECS['scale-1m'].expectedParams).toBe(1_005_231);
    expect(SCALE_SPECS['scale-2m'].expectedParams).toBe(1_997_285);

    for (const spec of Object.values(SCALE_SPECS)) {
      expect(computeStarParamCount(spec.hiddenSize)).toBe(spec.expectedParams);
      const model = new StarGruModel(spec.id);
      expect(model.layout.totalParams).toBe(spec.expectedParams);
      expect(model.params.length).toBe(spec.expectedParams);
    }
  });

  it('matches analytical backpropagation against finite differences', () => {
    const model = StarGruModel.createInitialized('baseline-45k', 124_001_001);
    const [sample] = generateTacticalDataset({
      baseSeed: 124_001_100,
      count: 1,
      partition: 'dev',
      groupsPerObs: 3,
      plansPerObs: 4,
    });

    const lossFn = (): number => {
      const { logits } = forwardInfer(model, sample.obs);
      const probs = softmax(logits, 1);
      return -Math.log(Math.max(probs[sample.targetIndex], 1e-12));
    };

    const { logits } = forwardInfer(model, sample.obs);
    const probs = softmax(logits, 1);
    const dLogits = new Float32Array(logits.length);
    for (let p = 0; p < logits.length; p++) {
      dLogits[p] = probs[p] - (p === sample.targetIndex ? 1 : 0);
    }
    const grads = new Float32Array(model.layout.totalParams);
    accumulateBackward(model, sample.obs, dLogits, grads);

    // Sample indices across every active tensor group (including biases and gates)
    const eps = 1e-3;
    const d = model.layout.descriptors;
    const checkIndices = [
      d.W_g.offset + 5,
      d.b_g.offset + 2,
      d.W_gg.offset + 3,
      d.b_gg.offset,
      d.W_p.offset + 11,
      d.b_p.offset + 4,
      d.W_pg.offset + 1,
      d.b_pg.offset,
      d.W_ih.offset + 7,
      d.b_ih.offset + 5,
      d.b_hh.offset + 2,
      d.W_a1.offset + 13,
      d.b_a1.offset + 6,
      d.W_a2.offset + 4,
      d.b_a2.offset,
    ];

    for (const idx of checkIndices) {
      const orig = model.params[idx];
      model.params[idx] = orig + eps;
      const lp = lossFn();
      model.params[idx] = orig - eps;
      const lm = lossFn();
      model.params[idx] = orig;
      const numGrad = (lp - lm) / (2 * eps);
      const anaGrad = grads[idx];
      const absErr = Math.abs(numGrad - anaGrad);
      const relErr = absErr / Math.max(1e-4, Math.abs(numGrad), Math.abs(anaGrad));
      expect(absErr < 2e-2 || relErr < 5e-2).toBe(true);
    }
  });

  it('validates int8 packing roundtrip and tamper rejection', () => {
    const model = StarGruModel.createInitialized('baseline-45k', 124_002_001);
    const ckpt = packInt8Checkpoint(model);
    const restored = unpackInt8Checkpoint(ckpt);

    const [sample] = generateTacticalDataset({
      baseSeed: 124_852_100,
      count: 1,
      partition: 'sealed',
    });
    const a = forwardInfer(model, sample.obs).logits;
    const b = forwardInfer(restored, sample.obs).logits;
    let maxDiff = 0;
    for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
    expect(maxDiff).toBeLessThan(0.15);

    // Tamper check
    const tampered = structuredClone(ckpt);
    tampered.meta.H += 1;
    expect(() => unpackInt8Checkpoint(tampered)).toThrow(/integrity check failed/i);
  });

  it('verifies bit-exact FP32 save/restart recovery for training', () => {
    const samples = generateTacticalDataset({
      baseSeed: 124_003_000,
      count: 24,
      partition: 'dev',
    });
    const res = verifyCheckpointRecovery(
      'baseline-45k',
      samples,
      124_003_100,
      124_003_200,
      3,
      6,
      4,
      3e-3,
    );
    expect(res.bitExactAtRestore).toBe(true);
    expect(res.bitExactAfterResume).toBe(true);
    expect(res.maxWeightDiffAtRestore).toBe(0);
    expect(res.maxOptimizerDiffAtRestore).toBe(0);
    expect(res.maxWeightDiffAfterResume).toBe(0);
    expect(res.maxLogitDiffAfterResume).toBe(0);
    expect(res.int8IntegrityRejectedCorrupt).toBe(true);
  });

  it('runs supervised training, equal-time stopping, and teacher->student distillation', () => {
    const trainSet = generateTacticalDataset({ baseSeed: 124_004_000, count: 48, partition: 'dev' });
    const devEval = generateTacticalDataset({ baseSeed: 124_004_200, count: 24, partition: 'dev' });
    const sealedEval = generateTacticalDataset({ baseSeed: 124_855_000, count: 24, partition: 'sealed' });

    const teacher = StarGruModel.createInitialized('baseline-113k', 124_004_500);
    const { metrics: tMetrics } = trainSupervised(teacher, trainSet, devEval, sealedEval, {
      learningRate: 4e-3,
      maxUpdates: 8,
      batchSize: 4,
      seed: 124_004_600,
    });
    expect(tMetrics.actualUpdates).toBe(8);
    expect(tMetrics.examplesSeen).toBe(32);
    expect(tMetrics.checkpointInt8Bytes).toBeLessThan(tMetrics.checkpointFp32Bytes);

    const teacherLogits = trainSet.map((s) => forwardInfer(teacher, s.obs).logits);
    const student = StarGruModel.createInitialized('baseline-45k', 124_004_501);
    const { metrics: sMetrics } = trainSupervised(
      student,
      trainSet,
      devEval,
      sealedEval,
      {
        learningRate: 4e-3,
        maxUpdates: 8,
        batchSize: 4,
        seed: 124_004_601,
      },
      teacherLogits,
      { temperature: 2.5, alphaHard: 0.35 },
    );
    expect(sMetrics.actualUpdates).toBe(8);
    expect(sMetrics.inferenceLatencyMeanMs).toBeGreaterThan(0);
    expect(Number.isFinite(sMetrics.sealedCrossEntropy)).toBe(true);
  });

  it('contains zero process.env flags in d56_model_scaling source', () => {
    const dir = join(
      process.cwd(),
      'packages/simulation-core/src/v4/ch3/d56_model_scaling',
    );
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src).not.toMatch(/process\.env/);
    }
  });
});
