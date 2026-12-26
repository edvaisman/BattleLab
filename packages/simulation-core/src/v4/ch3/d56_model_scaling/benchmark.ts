/**
 * Full Delivery 56 ("Ambitious model scaling") benchmark orchestrator.
 * Strictly deterministic within assigned seed range 124,000,000 – 124,999,999.
 * Zero environment-variable flags. Pure TypeScript, zero external weights bundled.
 */
import { StarGruModel } from './architecture.js';
import { generateTacticalDataset } from './dataset.js';
import { evaluateModel, forwardInfer, softmax } from './forward.js';
import {
  D56_DEV_SEED_MAX,
  D56_DEV_SEED_MIN,
  D56_SEALED_SEED_MAX,
  D56_SEALED_SEED_MIN,
  D56_SEED_MAX,
  D56_SEED_MIN,
} from './seeds.js';
import { trainSupervised, verifyCheckpointRecovery } from './train.js';
import type {
  ActorMetrics,
  D56Results,
  DistillationResult,
  ModelScaleId,
} from './types.js';

export const D56_SCALES: readonly ModelScaleId[] = [
  'baseline-45k',
  'baseline-113k',
  'scale-250k',
  'scale-1m',
  'scale-2m',
] as const;

export const D56_SEEDS = {
  devTrainBase: 124_010_000,
  devEvalBase: 124_200_000,
  sealedEvalBase: 124_860_000,
  init: {
    'baseline-45k': 124_300_001,
    'baseline-113k': 124_300_002,
    'scale-250k': 124_300_003,
    'scale-1m': 124_300_004,
    'scale-2m': 124_300_005,
  } as Record<ModelScaleId, number>,
  trainEqualData: 124_400_001,
  trainEqualTime: 124_500_001,
  teacherTrain: 124_600_001,
  studentScratchTrain: 124_600_002,
  studentDistillTrain: 124_600_003,
  recoveryTrain: 124_700_001,
};

export interface BenchmarkSuiteOptions {
  devTrainCount?: number;
  devEvalCount?: number;
  sealedEvalCount?: number;
  equalDataUpdates?: number;
  equalDataBatchSize?: number;
  equalTimeBudgetMs?: number;
  teacherUpdates?: number;
  studentUpdates?: number;
}

function meanKl(teacherLogits: Float32Array[], studentLogits: Float32Array[]): number {
  let total = 0;
  for (let i = 0; i < teacherLogits.length; i++) {
    const pt = softmax(teacherLogits[i], 1);
    const ps = softmax(studentLogits[i], 1);
    let kl = 0;
    for (let j = 0; j < pt.length; j++) {
      const a = Math.max(pt[j], 1e-12);
      const b = Math.max(ps[j], 1e-12);
      kl += a * Math.log(a / b);
    }
    total += kl;
  }
  return teacherLogits.length ? total / teacherLogits.length : 0;
}

function agreementRate(a: Float32Array[], b: Float32Array[]): number {
  let agree = 0;
  for (let i = 0; i < a.length; i++) {
    let ai = 0;
    let bi = 0;
    for (let j = 1; j < a[i].length; j++) {
      if (a[i][j] > a[i][ai]) ai = j;
      if (b[i][j] > b[i][bi]) bi = j;
    }
    if (ai === bi) agree += 1;
  }
  return a.length ? agree / a.length : 0;
}

export function runD56BenchmarkSuite(opts: BenchmarkSuiteOptions = {}): D56Results {
  const devTrainCount = opts.devTrainCount ?? 320;
  const devEvalCount = opts.devEvalCount ?? 120;
  const sealedEvalCount = opts.sealedEvalCount ?? 160;
  const equalDataUpdates = opts.equalDataUpdates ?? 40;
  const equalDataBatchSize = opts.equalDataBatchSize ?? 8;
  const equalTimeBudgetMs = opts.equalTimeBudgetMs ?? 1500;
  const teacherUpdates = opts.teacherUpdates ?? 50;
  const studentUpdates = opts.studentUpdates ?? 40;

  // Generate strict dev & sealed datasets
  const devTrain = generateTacticalDataset({
    baseSeed: D56_SEEDS.devTrainBase,
    count: devTrainCount,
    partition: 'dev',
  });
  const devEval = generateTacticalDataset({
    baseSeed: D56_SEEDS.devEvalBase,
    count: devEvalCount,
    partition: 'dev',
  });
  const sealedEval = generateTacticalDataset({
    baseSeed: D56_SEEDS.sealedEvalBase,
    count: sealedEvalCount,
    partition: 'sealed',
  });

  // 1. Equal-data comparison across all 5 scales (45K, 113K, ~250K, ~1M, ~2M)
  const equalDataActors: ActorMetrics[] = [];
  for (const scaleId of D56_SCALES) {
    const model = StarGruModel.createInitialized(scaleId, D56_SEEDS.init[scaleId]);
    const lr = scaleId === 'scale-2m' ? 1.5e-3 : scaleId === 'scale-1m' ? 2e-3 : 4e-3;
    const { metrics } = trainSupervised(model, devTrain, devEval, sealedEval, {
      learningRate: lr,
      maxUpdates: equalDataUpdates,
      batchSize: equalDataBatchSize,
      seed: D56_SEEDS.trainEqualData,
    });
    equalDataActors.push(metrics);
  }

  // 2. Equal-time comparison across all 5 scales (same wall-clock budget)
  const equalTimeActors: ActorMetrics[] = [];
  for (const scaleId of D56_SCALES) {
    const model = StarGruModel.createInitialized(scaleId, D56_SEEDS.init[scaleId]);
    const lr = scaleId === 'scale-2m' ? 1.5e-3 : scaleId === 'scale-1m' ? 2e-3 : 4e-3;
    const { metrics } = trainSupervised(model, devTrain, devEval, sealedEval, {
      learningRate: lr,
      wallTimeBudgetMs: equalTimeBudgetMs,
      batchSize: equalDataBatchSize,
      seed: D56_SEEDS.trainEqualTime,
    });
    equalTimeActors.push(metrics);
  }

  // 3. Larger Teacher -> Fast Distilled Student pipeline
  // Teacher: scale-250k (248,761 params) — large capacity with crisp CPU training convergence.
  // Student: baseline-45k (44,595 params) — 5.58x smaller, matches v3 small.json runtime shape.
  const teacherScaleId: ModelScaleId = 'scale-250k';
  const studentScaleId: ModelScaleId = 'baseline-45k';

  const teacherModel = StarGruModel.createInitialized(teacherScaleId, D56_SEEDS.init[teacherScaleId]);
  const { metrics: teacherMetrics } = trainSupervised(teacherModel, devTrain, devEval, sealedEval, {
    learningRate: 4e-3,
    maxUpdates: teacherUpdates,
    batchSize: equalDataBatchSize,
    seed: D56_SEEDS.teacherTrain,
  });

  // Collect teacher logits on devTrain for offline/online knowledge distillation
  const teacherTrainLogits = devTrain.map((s) => forwardInfer(teacherModel, s.obs).logits);
  const teacherDevEval = evaluateModel(teacherModel, devEval);
  const teacherSealedEval = evaluateModel(teacherModel, sealedEval);

  // Student from scratch (hard labels only)
  const studentScratch = StarGruModel.createInitialized(studentScaleId, D56_SEEDS.init[studentScaleId]);
  const { metrics: studentScratchMetrics } = trainSupervised(
    studentScratch,
    devTrain,
    devEval,
    sealedEval,
    {
      learningRate: 4e-3,
      maxUpdates: studentUpdates,
      batchSize: equalDataBatchSize,
      seed: D56_SEEDS.studentScratchTrain,
    },
  );

  // Student distilled from teacher (identical init & training seed for clean ablation)
  const studentDistilled = StarGruModel.createInitialized(studentScaleId, D56_SEEDS.init[studentScaleId]);
  const temperature = 2.5;
  const alphaHard = 0.35;
  const { metrics: studentDistilledMetrics } = trainSupervised(
    studentDistilled,
    devTrain,
    devEval,
    sealedEval,
    {
      learningRate: 4e-3,
      maxUpdates: studentUpdates,
      batchSize: equalDataBatchSize,
      seed: D56_SEEDS.studentDistillTrain,
    },
    teacherTrainLogits,
    { temperature, alphaHard },
  );

  const studentDevEval = evaluateModel(studentDistilled, devEval);
  const studentSealedEval = evaluateModel(studentDistilled, sealedEval);

  const distillation: DistillationResult = {
    teacherScaleId,
    studentScaleId,
    teacherParams: teacherMetrics.paramCount,
    studentParams: studentDistilledMetrics.paramCount,
    compressionRatio: teacherMetrics.paramCount / studentDistilledMetrics.paramCount,
    speedupRatio:
      teacherMetrics.inferenceLatencyMeanMs /
      Math.max(studentDistilledMetrics.inferenceLatencyMeanMs, 1e-6),
    temperature,
    alphaHard,
    teacherMetrics,
    studentScratchMetrics,
    studentDistilledMetrics,
    teacherStudentAgreementDev: agreementRate(teacherDevEval.logitsList, studentDevEval.logitsList),
    teacherStudentAgreementSealed: agreementRate(
      teacherSealedEval.logitsList,
      studentSealedEval.logitsList,
    ),
    accuracyGainOverScratchDev:
      studentDistilledMetrics.devAccuracy - studentScratchMetrics.devAccuracy,
    accuracyGainOverScratchSealed:
      studentDistilledMetrics.sealedAccuracy - studentScratchMetrics.sealedAccuracy,
    ceDeltaOverScratchSealed:
      studentDistilledMetrics.sealedCrossEntropy - studentScratchMetrics.sealedCrossEntropy,
    meanKlTeacherToStudentSealed: meanKl(
      teacherSealedEval.logitsList,
      studentSealedEval.logitsList,
    ),
  };

  // 4. Checkpoint save/restart recovery verification across baseline-45k, scale-250k, scale-1m
  const recoveryScales: ModelScaleId[] = ['baseline-45k', 'scale-250k', 'scale-1m'];
  const checkpointRecovery = recoveryScales.map((scaleId) =>
    verifyCheckpointRecovery(
      scaleId,
      devTrain,
      D56_SEEDS.init[scaleId],
      D56_SEEDS.recoveryTrain,
      4,
      8,
      4,
      3e-3,
    ),
  );

  return {
    delivery: '56-neon-v4-ch3-model-scaling',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRange: {
      min: D56_SEED_MIN,
      max: D56_SEED_MAX,
      devMin: D56_DEV_SEED_MIN,
      devMax: D56_DEV_SEED_MAX,
      sealedMin: D56_SEALED_SEED_MIN,
      sealedMax: D56_SEALED_SEED_MAX,
    },
    seedsUsed: {
      devDatasetSeeds: [
        D56_SEEDS.devTrainBase,
        D56_SEEDS.devTrainBase + devTrainCount - 1,
        D56_SEEDS.devEvalBase,
        D56_SEEDS.devEvalBase + devEvalCount - 1,
      ],
      sealedDatasetSeeds: [
        D56_SEEDS.sealedEvalBase,
        D56_SEEDS.sealedEvalBase + sealedEvalCount - 1,
      ],
      initSeeds: D56_SEEDS.init,
      trainSeeds: {
        equalData: D56_SEEDS.trainEqualData,
        equalTime: D56_SEEDS.trainEqualTime,
        teacher: D56_SEEDS.teacherTrain,
        studentScratch: D56_SEEDS.studentScratchTrain,
        studentDistill: D56_SEEDS.studentDistillTrain,
        recovery: D56_SEEDS.recoveryTrain,
      },
    },
    dataset: {
      devTrainCount,
      devEvalCount,
      sealedEvalCount,
      groupsPerObs: 4,
      plansPerObs: 5,
    },
    scalingBenchmarks: equalDataActors,
    equalDataComparison: {
      mode: 'equal-data',
      budgetValue: equalDataUpdates * equalDataBatchSize,
      budgetUnit: 'examples',
      actors: equalDataActors,
    },
    equalTimeComparison: {
      mode: 'equal-time',
      budgetValue: equalTimeBudgetMs,
      budgetUnit: 'ms',
      actors: equalTimeActors,
    },
    distillation,
    checkpointRecovery,
    runtimeEnv: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      ompNumThreads: '1',
    },
  };
}
