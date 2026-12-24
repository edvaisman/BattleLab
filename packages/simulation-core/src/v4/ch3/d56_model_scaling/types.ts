/**
 * Neon #164 Delivery 56 — Ambitious Model Scaling
 * Strictly additive types under v4/ch3/d56_model_scaling/.
 * Zero environment-variable flags. Compatible with BattleLab star-graph chain schema
 * (C = 33, G = 40, P = 56, A = 2 * H).
 */

export type SeedPartition = 'dev' | 'sealed';

export type ModelScaleId =
  | 'baseline-45k'
  | 'baseline-113k'
  | 'scale-250k'
  | 'scale-1m'
  | 'scale-2m';

export interface ScaleSpec {
  id: ModelScaleId;
  label: string;
  hiddenSize: number;
  actorHiddenSize: number;
  contextDim: number; // C_obs = 32 (+1 role bit -> C = 33)
  groupDim: number;   // G = 40
  planDim: number;    // P = 56
  expectedParams: number;
  isBaseline: boolean;
}

export interface TensorDescriptor {
  shape: readonly number[];
  offset: number;
  length: number;
}

export type StarTensorName =
  | 'W_g'
  | 'b_g'
  | 'W_gg'
  | 'b_gg'
  | 'W_p'
  | 'b_p'
  | 'W_pg'
  | 'b_pg'
  | 'W_ih'
  | 'b_ih'
  | 'W_hh'
  | 'b_hh'
  | 'W_a1'
  | 'b_a1'
  | 'W_a2'
  | 'b_a2';

export interface TacticalObservation {
  context: Float32Array;   // length 32
  roleBit: number;         // 0 (commander) or 1 (general)
  groups: Float32Array[];  // each length 40
  plans: Float32Array[];   // each length 56
}

export interface TacticalSample {
  obs: TacticalObservation;
  targetIndex: number;
  seed: number;
  partition: SeedPartition;
}

export interface ForwardCache {
  x: Float32Array;              // C + 2H
  groupRaw: Float32Array[];     // pre-tanh H
  groupEmb: Float32Array[];     // tanh H
  groupAttn: Float32Array;    // softmax weights
  groupSum: Float32Array;     // pooled H
  planRaw: Float32Array[];      // pre-tanh H
  planEmb: Float32Array[];      // tanh H
  planAttn: Float32Array;     // softmax weights
  planSum: Float32Array;      // pooled H
  ih: Float32Array;           // 3H
  hh: Float32Array;           // 3H
  r: Float32Array;            // H
  z: Float32Array;            // H
  n: Float32Array;            // H
  memory: Float32Array;       // H
  actorIn: Float32Array[];    // each 3H
  actorPre: Float32Array[];   // each A
  actorAct: Float32Array[];   // each A
  logits: Float32Array;       // numPlans
}

export interface TrainingConfig {
  learningRate: number;
  beta1?: number;
  beta2?: number;
  eps?: number;
  weightDecay?: number;
  gradClipNorm?: number;
  maxUpdates?: number;
  wallTimeBudgetMs?: number;
  batchSize?: number;
  seed: number;
}

export interface DistillationConfig extends TrainingConfig {
  temperature: number;
  alphaHard: number; // weight on hard CE loss; (1 - alphaHard) on KL soft loss
}

export interface ActorMetrics {
  scaleId: ModelScaleId;
  hiddenSize: number;
  actorHiddenSize: number;
  paramCount: number;
  isBaseline: boolean;
  actualUpdates: number;
  examplesSeen: number;
  trainWallMs: number;
  throughputExamplesPerSec: number;
  throughputUpdatesPerSec: number;
  heapUsedBytes: number;
  peakHeapDeltaBytes: number;
  rssBytes: number;
  weightBufferBytes: number;
  checkpointFp32Bytes: number;
  checkpointInt8Bytes: number;
  inferenceLatencyMeanMs: number;
  inferenceLatencyP50Ms: number;
  inferenceLatencyP95Ms: number;
  inferenceLatencyP99Ms: number;
  inferenceSamplesPerSec: number;
  initialLoss: number;
  finalLoss: number;
  devAccuracy: number;
  sealedAccuracy: number;
  devCrossEntropy: number;
  sealedCrossEntropy: number;
  int8QuantMaxLogitDiff: number;
  int8SealedAccuracy: number;
}

export interface DistillationResult {
  teacherScaleId: ModelScaleId;
  studentScaleId: ModelScaleId;
  teacherParams: number;
  studentParams: number;
  compressionRatio: number;
  speedupRatio: number;
  temperature: number;
  alphaHard: number;
  teacherMetrics: ActorMetrics;
  studentScratchMetrics: ActorMetrics;
  studentDistilledMetrics: ActorMetrics;
  teacherStudentAgreementDev: number;
  teacherStudentAgreementSealed: number;
  accuracyGainOverScratchDev: number;
  accuracyGainOverScratchSealed: number;
  ceDeltaOverScratchSealed: number;
  meanKlTeacherToStudentSealed: number;
}

export interface ComparisonEntry {
  mode: 'equal-data' | 'equal-time';
  budgetValue: number;
  budgetUnit: 'examples' | 'ms';
  actors: ActorMetrics[];
}

export interface CheckpointRecoveryResult {
  scaleId: ModelScaleId;
  paramCount: number;
  splitStep: number;
  totalSteps: number;
  fp32CheckpointBytes: number;
  int8CheckpointBytes: number;
  fp32Checksum: string;
  int8Checksum: string;
  saveMs: number;
  restoreMs: number;
  maxWeightDiffAtRestore: number;
  maxOptimizerDiffAtRestore: number;
  maxWeightDiffAfterResume: number;
  maxLogitDiffAfterResume: number;
  bitExactAtRestore: boolean;
  bitExactAfterResume: boolean;
  int8RoundTripMaxLogitDiff: number;
  int8IntegrityRejectedCorrupt: boolean;
}

export interface Int8PackedCheckpoint {
  format: 'battlelab-star-gru-int8-b64-v1';
  meta: {
    H: number;
    A: number;
    C: number;
    G: number;
    P: number;
    num_params: number;
    quant: 'per_tensor_sym_int8';
    scaleId: ModelScaleId;
  };
  tensors: Record<StarTensorName, { shape: number[]; offset: number; length: number; scale: number }>;
  tensorOrder: StarTensorName[];
  totalBytes: number;
  weightsB64: string;
  sha256: string;
}

export interface Fp32TrainingCheckpoint {
  format: 'battlelab-d56-fp32-train-v1';
  scaleId: ModelScaleId;
  hiddenSize: number;
  paramCount: number;
  step: number;
  rngState: number;
  learningRate: number;
  weightsB64: string;
  adamMB64: string;
  adamVB64: string;
  sha256: string;
}

export interface D56Results {
  delivery: '56-neon-v4-ch3-model-scaling';
  baseCommit: string;
  seedRange: {
    min: number;
    max: number;
    devMin: number;
    devMax: number;
    sealedMin: number;
    sealedMax: number;
  };
  seedsUsed: {
    devDatasetSeeds: number[];
    sealedDatasetSeeds: number[];
    initSeeds: Record<string, number>;
    trainSeeds: Record<string, number>;
  };
  dataset: {
    devTrainCount: number;
    devEvalCount: number;
    sealedEvalCount: number;
    groupsPerObs: number;
    plansPerObs: number;
  };
  scalingBenchmarks: ActorMetrics[];
  equalDataComparison: ComparisonEntry;
  equalTimeComparison: ComparisonEntry;
  distillation: DistillationResult;
  checkpointRecovery: CheckpointRecoveryResult[];
  runtimeEnv: {
    nodeVersion: string;
    platform: string;
    arch: string;
    ompNumThreads: string;
  };
}
