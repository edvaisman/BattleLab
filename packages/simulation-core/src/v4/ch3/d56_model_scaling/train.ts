/**
 * Analytical backpropagation, Adam optimizer, equal-data / equal-time trainer,
 * and teacher-to-student knowledge distillation for Delivery 56.
 */
import { CONTEXT_OBS_DIM, StarGruModel } from './architecture.js';
import {
  benchmarkInferenceLatency,
  evaluateModel,
  forwardInfer,
  forwardWithCache,
  softmax,
} from './forward.js';
import {
  packFp32TrainingCheckpoint,
  packInt8Checkpoint,
  serializedByteLength,
  unpackFp32TrainingCheckpoint,
  unpackInt8Checkpoint,
} from './checkpoint.js';
import { SeededRng } from './seeds.js';
import type {
  ActorMetrics,
  CheckpointRecoveryResult,
  DistillationConfig,
  ModelScaleId,
  TacticalObservation,
  TacticalSample,
  TrainingConfig,
} from './types.js';

export class AdamOptimizer {
  public readonly m: Float32Array;
  public readonly v: Float32Array;
  public stepCount: number;

  constructor(paramCount: number, m?: Float32Array, v?: Float32Array, stepCount = 0) {
    this.m = m ?? new Float32Array(paramCount);
    this.v = v ?? new Float32Array(paramCount);
    this.stepCount = stepCount;
  }

  public step(
    params: Float32Array,
    grads: Float32Array,
    lr: number,
    beta1 = 0.9,
    beta2 = 0.999,
    eps = 1e-8,
    weightDecay = 0,
    gradClipNorm = 5.0,
  ): void {
    // Global L2 gradient clipping
    let sqNorm = 0;
    for (let i = 0; i < grads.length; i++) {
      const g = grads[i];
      sqNorm += g * g;
    }
    const norm = Math.sqrt(sqNorm);
    const clipScale = gradClipNorm > 0 && norm > gradClipNorm ? gradClipNorm / norm : 1;

    this.stepCount += 1;
    const b1c = 1 - Math.pow(beta1, this.stepCount);
    const b2c = 1 - Math.pow(beta2, this.stepCount);
    const oneMinusB1 = 1 - beta1;
    const oneMinusB2 = 1 - beta2;

    for (let i = 0; i < params.length; i++) {
      const g = grads[i] * clipScale;
      const mi = beta1 * this.m[i] + oneMinusB1 * g;
      const vi = beta2 * this.v[i] + oneMinusB2 * g * g;
      this.m[i] = mi;
      this.v[i] = vi;
      const mHat = mi / b1c;
      const vHat = vi / b2c;
      const decay = weightDecay > 0 ? weightDecay * params[i] : 0;
      params[i] -= lr * (mHat / (Math.sqrt(vHat) + eps) + decay);
    }
  }
}

/** Exact analytical gradient accumulation for one sample given dLoss/dLogits. */
export function accumulateBackward(
  model: StarGruModel,
  obs: TacticalObservation,
  dLogits: Float32Array,
  grads: Float32Array,
): void {
  const cache = forwardWithCache(model, obs);
  const H = model.layout.hiddenSize;
  const A = model.layout.actorHiddenSize;
  const w = model.views;
  const d = model.layout.descriptors;

  const gWg = grads.subarray(d.W_g.offset, d.W_g.offset + d.W_g.length);
  const gbg = grads.subarray(d.b_g.offset, d.b_g.offset + d.b_g.length);
  const gWgg = grads.subarray(d.W_gg.offset, d.W_gg.offset + d.W_gg.length);
  const gbgg = grads.subarray(d.b_gg.offset, d.b_gg.offset + d.b_gg.length);

  const gWp = grads.subarray(d.W_p.offset, d.W_p.offset + d.W_p.length);
  const gbp = grads.subarray(d.b_p.offset, d.b_p.offset + d.b_p.length);
  const gWpg = grads.subarray(d.W_pg.offset, d.W_pg.offset + d.W_pg.length);
  const gbpg = grads.subarray(d.b_pg.offset, d.b_pg.offset + d.b_pg.length);

  const gWih = grads.subarray(d.W_ih.offset, d.W_ih.offset + d.W_ih.length);
  const gbih = grads.subarray(d.b_ih.offset, d.b_ih.offset + d.b_ih.length);
  const gbhh = grads.subarray(d.b_hh.offset, d.b_hh.offset + d.b_hh.length);

  const gWa1 = grads.subarray(d.W_a1.offset, d.W_a1.offset + d.W_a1.length);
  const gba1 = grads.subarray(d.b_a1.offset, d.b_a1.offset + d.b_a1.length);
  const gWa2 = grads.subarray(d.W_a2.offset, d.W_a2.offset + d.W_a2.length);
  const gba2 = grads.subarray(d.b_a2.offset, d.b_a2.offset + d.b_a2.length);

  const numPlans = obs.plans.length;
  const numGroups = obs.groups.length;
  const dPlanEmb: Float32Array[] = Array.from({ length: numPlans }, () => new Float32Array(H));
  const dMemory = new Float32Array(H);
  const dActorPre = new Float32Array(A);
  const dActorIn = new Float32Array(3 * H);

  // 1. Actor readout backward
  for (let p = 0; p < numPlans; p++) {
    const dl = dLogits[p];
    if (dl === 0) continue;
    gba2[0] += dl;
    const act = cache.actorAct[p];
    for (let a = 0; a < A; a++) {
      gWa2[a] += dl * act[a];
      dActorPre[a] = dl * w.W_a2[a] * (1 - act[a] * act[a]);
      gba1[a] += dActorPre[a];
    }
    const inp = cache.actorIn[p];
    dActorIn.fill(0);
    for (let i = 0; i < 3 * H; i++) {
      const xi = inp[i];
      const rowOff = i * A;
      let acc = 0;
      for (let a = 0; a < A; a++) {
        const dp = dActorPre[a];
        gWa1[rowOff + a] += xi * dp;
        acc += w.W_a1[rowOff + a] * dp;
      }
      dActorIn[i] = acc;
    }
    const pe = cache.planEmb[p];
    const dpe = dPlanEmb[p];
    for (let j = 0; j < H; j++) {
      const inter = dActorIn[2 * H + j];
      dpe[j] += dActorIn[j] + inter * cache.memory[j];
      dMemory[j] += dActorIn[H + j] + inter * pe[j];
    }
  }

  // 2. GRU backward (single-step h0 = 0)
  const dIh = new Float32Array(3 * H);
  for (let i = 0; i < H; i++) {
    const dm = dMemory[i];
    const ri = cache.r[i];
    const zi = cache.z[i];
    const ni = cache.n[i];
    const dN = dm * (1 - zi);
    const dZ = dm * -ni;
    const dNpre = dN * (1 - ni * ni);
    const dR = dNpre * cache.hh[2 * H + i];
    const dRpre = dR * ri * (1 - ri);
    const dZpre = dZ * zi * (1 - zi);

    dIh[i] = dRpre;
    dIh[H + i] = dZpre;
    dIh[2 * H + i] = dNpre;

    gbih[i] += dRpre;
    gbih[H + i] += dZpre;
    gbih[2 * H + i] += dNpre;

    gbhh[i] += dRpre;
    gbhh[H + i] += dZpre;
    gbhh[2 * H + i] += dNpre * ri;
  }

  // 3. Linear ih backward -> dX
  const xLen = cache.x.length;
  const outDim = 3 * H;
  const dX = new Float32Array(xLen);
  for (let i = 0; i < xLen; i++) {
    const xi = cache.x[i];
    const rowOff = i * outDim;
    let acc = 0;
    for (let j = 0; j < outDim; j++) {
      const dj = dIh[j];
      gWih[rowOff + j] += xi * dj;
      acc += w.W_ih[rowOff + j] * dj;
    }
    dX[i] = acc;
  }

  // 4. Plan attention pool backward
  const dPlanSum = dX.subarray(CONTEXT_OBS_DIM + 1 + H, CONTEXT_OBS_DIM + 1 + 2 * H);
  const dPlanA = new Float32Array(numPlans);
  let dotP = 0;
  for (let p = 0; p < numPlans; p++) {
    const pe = cache.planEmb[p];
    const a = cache.planAttn[p];
    let s = 0;
    for (let j = 0; j < H; j++) {
      s += dPlanSum[j] * pe[j];
      dPlanEmb[p][j] += a * dPlanSum[j];
    }
    dPlanA[p] = s;
    dotP += a * s;
  }
  const pDim = obs.plans[0].length;
  for (let p = 0; p < numPlans; p++) {
    const dScore = cache.planAttn[p] * (dPlanA[p] - dotP);
    gbpg[0] += dScore;
    const pe = cache.planEmb[p];
    const dpe = dPlanEmb[p];
    const dRaw = new Float32Array(H);
    for (let j = 0; j < H; j++) {
      gWpg[j] += dScore * pe[j];
      const de = dpe[j] + dScore * w.W_pg[j];
      const dr = de * (1 - pe[j] * pe[j]);
      dRaw[j] = dr;
      gbp[j] += dr;
    }
    const inp = obs.plans[p];
    for (let k = 0; k < pDim; k++) {
      const xk = inp[k];
      if (xk === 0) continue;
      const rowOff = k * H;
      for (let j = 0; j < H; j++) gWp[rowOff + j] += xk * dRaw[j];
    }
  }

  // 5. Group attention pool backward
  const dGroupSum = dX.subarray(CONTEXT_OBS_DIM + 1, CONTEXT_OBS_DIM + 1 + H);
  const dGroupEmb: Float32Array[] = Array.from({ length: numGroups }, () => new Float32Array(H));
  const dGroupA = new Float32Array(numGroups);
  let dotG = 0;
  for (let g = 0; g < numGroups; g++) {
    const ge = cache.groupEmb[g];
    const a = cache.groupAttn[g];
    let s = 0;
    for (let j = 0; j < H; j++) {
      s += dGroupSum[j] * ge[j];
      dGroupEmb[g][j] += a * dGroupSum[j];
    }
    dGroupA[g] = s;
    dotG += a * s;
  }
  const gDim = obs.groups[0].length;
  for (let g = 0; g < numGroups; g++) {
    const dScore = cache.groupAttn[g] * (dGroupA[g] - dotG);
    gbgg[0] += dScore;
    const ge = cache.groupEmb[g];
    const dge = dGroupEmb[g];
    const dRaw = new Float32Array(H);
    for (let j = 0; j < H; j++) {
      gWgg[j] += dScore * ge[j];
      const de = dge[j] + dScore * w.W_gg[j];
      const dr = de * (1 - ge[j] * ge[j]);
      dRaw[j] = dr;
      gbg[j] += dr;
    }
    const inp = obs.groups[g];
    for (let k = 0; k < gDim; k++) {
      const xk = inp[k];
      if (xk === 0) continue;
      const rowOff = k * H;
      for (let j = 0; j < H; j++) gWg[rowOff + j] += xk * dRaw[j];
    }
  }
}

export function trainSupervised(
  model: StarGruModel,
  trainSamples: TacticalSample[],
  devEvalSamples: TacticalSample[],
  sealedEvalSamples: TacticalSample[],
  config: TrainingConfig,
  teacherLogits?: Float32Array[],
  distill?: Pick<DistillationConfig, 'temperature' | 'alphaHard'>,
): { metrics: ActorMetrics; trainLossHistory: number[] } {
  const batchSize = config.batchSize ?? 8;
  const maxUpdates = config.maxUpdates ?? Number.MAX_SAFE_INTEGER;
  const wallBudgetMs = config.wallTimeBudgetMs ?? Number.MAX_SAFE_INTEGER;
  const rng = new SeededRng(config.seed);
  const opt = new AdamOptimizer(model.layout.totalParams);
  const grads = new Float32Array(model.layout.totalParams);
  const trainLossHistory: number[] = [];

  const memStart = process.memoryUsage();
  let peakHeap = memStart.heapUsed;

  const tStart = performance.now();
  let updates = 0;
  let examplesSeen = 0;

  while (updates < maxUpdates && performance.now() - tStart < wallBudgetMs) {
    grads.fill(0);
    let batchLoss = 0;
    const invBatch = 1 / batchSize;

    for (let b = 0; b < batchSize; b++) {
      const idx = rng.int(0, trainSamples.length);
      const sample = trainSamples[idx];
      const { logits } = forwardInfer(model, sample.obs);
      const probs = softmax(logits, 1);
      const ceLoss = -Math.log(Math.max(probs[sample.targetIndex], 1e-12));

      const dLogits = new Float32Array(logits.length);
      if (teacherLogits && distill) {
        const T = distill.temperature;
        const alpha = distill.alphaHard;
        const softT = softmax(teacherLogits[idx], T);
        const softS = softmax(logits, T);
        let kl = 0;
        for (let p = 0; p < logits.length; p++) {
          const pt = Math.max(softT[p], 1e-12);
          const ps = Math.max(softS[p], 1e-12);
          kl += pt * Math.log(pt / ps);
          const dHard = probs[p] - (p === sample.targetIndex ? 1 : 0);
          const dSoft = (softS[p] - softT[p]) * T; // T^2 * (1/T) = T
          dLogits[p] = (alpha * dHard + (1 - alpha) * dSoft) * invBatch;
        }
        batchLoss += (alpha * ceLoss + (1 - alpha) * T * T * kl) * invBatch;
      } else {
        for (let p = 0; p < logits.length; p++) {
          dLogits[p] = (probs[p] - (p === sample.targetIndex ? 1 : 0)) * invBatch;
        }
        batchLoss += ceLoss * invBatch;
      }

      accumulateBackward(model, sample.obs, dLogits, grads);
      examplesSeen += 1;
    }

    opt.step(
      model.params,
      grads,
      config.learningRate,
      config.beta1 ?? 0.9,
      config.beta2 ?? 0.999,
      config.eps ?? 1e-8,
      config.weightDecay ?? 0,
      config.gradClipNorm ?? 5.0,
    );
    updates += 1;
    trainLossHistory.push(batchLoss);

    if (updates % 8 === 0) {
      const h = process.memoryUsage().heapUsed;
      if (h > peakHeap) peakHeap = h;
    }
  }

  const trainWallMs = Math.max(0.01, performance.now() - tStart);
  const memEnd = process.memoryUsage();
  if (memEnd.heapUsed > peakHeap) peakHeap = memEnd.heapUsed;

  // Evaluate dev & sealed
  const devEval = evaluateModel(model, devEvalSamples);
  const sealedEval = evaluateModel(model, sealedEvalSamples);

  // Measure inference latency on devEvalSamples
  const lat = benchmarkInferenceLatency(model, devEvalSamples, 4, Math.min(40, devEvalSamples.length));

  // Measure checkpoint sizes & int8 quantization parity
  const fp32Ckpt = packFp32TrainingCheckpoint(
    model,
    opt.m,
    opt.v,
    opt.stepCount,
    rng.state,
    config.learningRate,
  );
  const int8Ckpt = packInt8Checkpoint(model);
  const qModel = unpackInt8Checkpoint(int8Ckpt);
  const qSealed = evaluateModel(qModel, sealedEvalSamples);
  let maxLogitDiff = 0;
  for (let i = 0; i < sealedEval.logitsList.length; i++) {
    const a = sealedEval.logitsList[i];
    const b = qSealed.logitsList[i];
    for (let j = 0; j < a.length; j++) {
      const diff = Math.abs(a[j] - b[j]);
      if (diff > maxLogitDiff) maxLogitDiff = diff;
    }
  }

  const metrics: ActorMetrics = {
    scaleId: model.spec.id,
    hiddenSize: model.layout.hiddenSize,
    actorHiddenSize: model.layout.actorHiddenSize,
    paramCount: model.layout.totalParams,
    isBaseline: model.spec.isBaseline,
    actualUpdates: updates,
    examplesSeen,
    trainWallMs,
    throughputExamplesPerSec: examplesSeen / (trainWallMs / 1000),
    throughputUpdatesPerSec: updates / (trainWallMs / 1000),
    heapUsedBytes: memEnd.heapUsed,
    peakHeapDeltaBytes: Math.max(0, peakHeap - memStart.heapUsed),
    rssBytes: memEnd.rss,
    weightBufferBytes: model.params.byteLength,
    checkpointFp32Bytes: serializedByteLength(fp32Ckpt),
    checkpointInt8Bytes: serializedByteLength(int8Ckpt),
    inferenceLatencyMeanMs: lat.meanMs,
    inferenceLatencyP50Ms: lat.p50Ms,
    inferenceLatencyP95Ms: lat.p95Ms,
    inferenceLatencyP99Ms: lat.p99Ms,
    inferenceSamplesPerSec: lat.samplesPerSec,
    initialLoss: trainLossHistory[0] ?? 0,
    finalLoss: trainLossHistory[trainLossHistory.length - 1] ?? 0,
    devAccuracy: devEval.accuracy,
    sealedAccuracy: sealedEval.accuracy,
    devCrossEntropy: devEval.crossEntropy,
    sealedCrossEntropy: sealedEval.crossEntropy,
    int8QuantMaxLogitDiff: maxLogitDiff,
    int8SealedAccuracy: qSealed.accuracy,
  };

  return { metrics, trainLossHistory };
}

/**
 * Validates bit-exact FP32 save/restart recovery + int8 roundtrip & corruption rejection.
 */
export function verifyCheckpointRecovery(
  scaleId: ModelScaleId,
  samples: TacticalSample[],
  initSeed: number,
  trainSeed: number,
  splitStep = 6,
  totalSteps = 12,
  batchSize = 4,
  learningRate = 3e-3,
): CheckpointRecoveryResult {
  const refModel = StarGruModel.createInitialized(scaleId, initSeed);
  const refOpt = new AdamOptimizer(refModel.layout.totalParams);
  const refRng = new SeededRng(trainSeed);
  const grads = new Float32Array(refModel.layout.totalParams);

  const runOneStep = (model: StarGruModel, opt: AdamOptimizer, rng: SeededRng) => {
    grads.fill(0);
    const invB = 1 / batchSize;
    for (let b = 0; b < batchSize; b++) {
      const s = samples[rng.int(0, samples.length)];
      const { logits } = forwardInfer(model, s.obs);
      const probs = softmax(logits, 1);
      const dLogits = new Float32Array(logits.length);
      for (let p = 0; p < logits.length; p++) {
        dLogits[p] = (probs[p] - (p === s.targetIndex ? 1 : 0)) * invB;
      }
      accumulateBackward(model, s.obs, dLogits, grads);
    }
    opt.step(model.params, grads, learningRate);
  };

  // Train reference up to splitStep
  for (let s = 0; s < splitStep; s++) runOneStep(refModel, refOpt, refRng);

  // Save FP32 checkpoint at splitStep
  const tSave0 = performance.now();
  const fp32Ckpt = packFp32TrainingCheckpoint(
    refModel,
    refOpt.m,
    refOpt.v,
    refOpt.stepCount,
    refRng.state,
    learningRate,
  );
  const fp32Json = JSON.stringify(fp32Ckpt);
  const saveMs = performance.now() - tSave0;

  // Restore into a completely fresh model + optimizer + PRNG
  const tRestore0 = performance.now();
  const parsed = JSON.parse(fp32Json);
  const restored = unpackFp32TrainingCheckpoint(parsed);
  const resOpt = new AdamOptimizer(
    restored.model.layout.totalParams,
    restored.adamM,
    restored.adamV,
    restored.step,
  );
  const resRng = SeededRng.fromRawState(restored.rngState);
  const restoreMs = performance.now() - tRestore0;

  let maxWeightDiffAtRestore = 0;
  let maxOptimizerDiffAtRestore = 0;
  for (let i = 0; i < refModel.params.length; i++) {
    maxWeightDiffAtRestore = Math.max(
      maxWeightDiffAtRestore,
      Math.abs(refModel.params[i] - restored.model.params[i]),
    );
    maxOptimizerDiffAtRestore = Math.max(
      maxOptimizerDiffAtRestore,
      Math.abs(refOpt.m[i] - resOpt.m[i]),
      Math.abs(refOpt.v[i] - resOpt.v[i]),
    );
  }

  // Continue BOTH reference and restored runs identically
  for (let s = splitStep; s < totalSteps; s++) {
    runOneStep(refModel, refOpt, refRng);
    runOneStep(restored.model, resOpt, resRng);
  }

  let maxWeightDiffAfterResume = 0;
  for (let i = 0; i < refModel.params.length; i++) {
    maxWeightDiffAfterResume = Math.max(
      maxWeightDiffAfterResume,
      Math.abs(refModel.params[i] - restored.model.params[i]),
    );
  }

  let maxLogitDiffAfterResume = 0;
  for (let i = 0; i < Math.min(8, samples.length); i++) {
    const a = forwardInfer(refModel, samples[i].obs).logits;
    const b = forwardInfer(restored.model, samples[i].obs).logits;
    for (let j = 0; j < a.length; j++) {
      maxLogitDiffAfterResume = Math.max(maxLogitDiffAfterResume, Math.abs(a[j] - b[j]));
    }
  }

  // Also test int8 checkpoint roundtrip and corruption rejection
  const int8Ckpt = packInt8Checkpoint(refModel);
  const int8Json = JSON.stringify(int8Ckpt);
  const qModel = unpackInt8Checkpoint(JSON.parse(int8Json));
  let int8RoundTripMaxLogitDiff = 0;
  for (let i = 0; i < Math.min(8, samples.length); i++) {
    const a = forwardInfer(refModel, samples[i].obs).logits;
    const b = forwardInfer(qModel, samples[i].obs).logits;
    for (let j = 0; j < a.length; j++) {
      int8RoundTripMaxLogitDiff = Math.max(int8RoundTripMaxLogitDiff, Math.abs(a[j] - b[j]));
    }
  }

  let int8IntegrityRejectedCorrupt = false;
  try {
    const tampered = JSON.parse(int8Json);
    tampered.meta.num_params += 1;
    unpackInt8Checkpoint(tampered);
  } catch {
    int8IntegrityRejectedCorrupt = true;
  }

  return {
    scaleId,
    paramCount: refModel.layout.totalParams,
    splitStep,
    totalSteps,
    fp32CheckpointBytes: Buffer.byteLength(fp32Json, 'utf8'),
    int8CheckpointBytes: Buffer.byteLength(int8Json, 'utf8'),
    fp32Checksum: fp32Ckpt.sha256,
    int8Checksum: int8Ckpt.sha256,
    saveMs,
    restoreMs,
    maxWeightDiffAtRestore,
    maxOptimizerDiffAtRestore,
    maxWeightDiffAfterResume,
    maxLogitDiffAfterResume,
    bitExactAtRestore: maxWeightDiffAtRestore === 0 && maxOptimizerDiffAtRestore === 0,
    bitExactAfterResume: maxWeightDiffAfterResume === 0 && maxLogitDiffAfterResume === 0,
    int8RoundTripMaxLogitDiff,
    int8IntegrityRejectedCorrupt,
  };
}
