export type D90TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export type D84TheaterId = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export type D84Sector = 'left' | 'center' | 'right';

export type D84Action =
  | 'hold_center'
  | 'push_center'
  | 'flank_left'
  | 'flank_right'
  | 'feint_and_probe'
  | 'screen_and_reserve'
  | 'interdict_supply'
  | 'coordinated_push';

export type D90CommanderId =
  | 'attention_memory_trained'
  | 'teacher_250k_trained'
  | 'distilled_45k_v2'
  | 'rules_baseline';

export type D90Split = 'dev' | 'sealed';

export interface D84SectorForceState {
  left: number;
  center: number;
  right: number;
}

export interface D84LawfulReport {
  readonly sector: D84Sector;
  readonly observedTick: number;
  readonly ageTicks: number;
  readonly estimatedStrength: number;
  readonly rawConfidence: number;
  readonly decayedConfidence: number;
  readonly pressureSignal: number;
}

export interface D84LawfulObservation {
  readonly tick: number;
  readonly maxTicks: number;
  readonly theater: D84TheaterId;
  readonly seat: 0 | 1;
  readonly own: {
    readonly alive: Readonly<D84SectorForceState>;
    readonly totalAlive: number;
    readonly deaths: number;
    readonly routing: number;
    readonly supply: number;
    readonly morale: number;
    readonly objectiveControl: number;
    readonly reserveReady: number;
  };
  readonly reports: ReadonlyArray<D84LawfulReport>;
  readonly objectiveDelta: number;
  readonly theaterPhase: 'opening' | 'mid' | 'endgame';
}

export interface D84CommanderMemory {
  lastAction: D84Action | null;
  recentThreatBySector: D84SectorForceState;
  reportHistory: Array<{
    tick: number;
    left: number;
    center: number;
    right: number;
    objectiveDelta: number;
  }>;
  gruHidden: number[];
  feintStreak: number;
  turnsSeen: number;
}

export interface D84CommanderDecision {
  action: D84Action;
  targetSector: D84Sector;
  commitment: number; // 0..1
  rationaleTag: string;
}

export interface D84NeuralMlpWeights {
  readonly inputDim: number;
  readonly hiddenDim: number;
  readonly outputDim: number;
  readonly w1: number[];
  readonly b1: number[];
  readonly w2: number[];
  readonly b2: number[];
  readonly wc: number[];
  readonly bc: number;
  readonly temperature: number;
}

export interface D84TrainedWeightsBundle {
  readonly version: 'd84-v1';
  readonly trainerSeed: number;
  readonly devTrainingSeeds: readonly number[];
  readonly weightDigest: string;
  readonly teacher_250k_trained: D84NeuralMlpWeights;
  readonly distilled_45k_trained: D84NeuralMlpWeights;
  readonly attention_memory_trained: D84NeuralMlpWeights;
}

export interface D90DistilledV2Bundle {
  readonly version: 'd90-distilled-v2';
  readonly calibrationMethod: string;
  readonly devCalibrationSeeds: readonly number[];
  readonly sealedSeedsAccessed: false;
  readonly samplesCollected: number;
  readonly epochs: number;
  readonly paramCount: number;
  readonly preCalibrationAgreementWithAttention: number;
  readonly postCalibrationAgreementWithAttention: number;
  readonly weightDigest: string;
  readonly weights: D84NeuralMlpWeights;
}

export interface D90CommanderProfile {
  readonly id: D90CommanderId;
  readonly label: string;
  readonly lineage: string;
  readonly paramCount: number;
  readonly budgetMsPerDecision: number;
  readonly isNeuralTrained: boolean;
  readonly decide: (
    obs: D84LawfulObservation,
    memory: D84CommanderMemory,
    rng: () => number,
  ) => D84CommanderDecision;
}

export interface D90DecisionLatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export type D90MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D90MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D90Split;
  theater: D90TheaterId;
  seat0: D90CommanderId;
  seat1: D90CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D90MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D90Split;
  theater: D90TheaterId;
  seat0: D90CommanderId;
  seat1: D90CommanderId;
  outcome: D90MatchOutcome;
  endedByWinnerArmyId: boolean;
  seat0Score: number;
  seat1Score: number;
  scoreMargin: number;
  ticksPlayed: number;
  totalDeaths: number;
  seat0Initial: number;
  seat1Initial: number;
  seat0Alive: number;
  seat1Alive: number;
  seat0Deaths: number;
  seat1Deaths: number;
  seat0Routing: number;
  seat1Routing: number;
  seat0ControlTicks: number;
  seat1ControlTicks: number;
  seat0OrdersIssued: number;
  seat1OrdersIssued: number;
  seat0Decisions: number;
  seat1Decisions: number;
  seat0ActionCounts: Partial<Record<D84Action, number>>;
  seat1ActionCounts: Partial<Record<D84Action, number>>;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  seat0Latency: D90DecisionLatencyStats;
  seat1Latency: D90DecisionLatencyStats;
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  finalStateDigest: string;
}

export interface D90RecordWDL {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D90EloRow {
  rank: number;
  commanderId: D90CommanderId;
  label: string;
  lineage: string;
  paramCount: number;
  isNeuralTrained: boolean;
  eloMle: number;
  eloSequential: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  drawRate: number;
  lossRate: number;
  scoreRate: number;
  meanScore: number;
  winRateAsSeat0: number;
  winRateAsSeat1: number;
  seatBiasAbs: number;
  perTheaterWinRate: Record<D90TheaterId, number>;
  latency: D90DecisionLatencyStats;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
}

export interface D90SideSwapFairnessSummary {
  totalMatches: number;
  pairedMatches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0WinRate: number;
  seat1WinRate: number;
  drawRate: number;
  seat0Bias: number;
  meanPairedScoreDelta: number;
  maxCommanderSeatBiasAbs: number;
  meanCommanderSeatBiasAbs: number;
  consistentPairFlipRate: number;
}

export interface D90TheaterSummary {
  theater: D90TheaterId;
  matches: number;
  decisiveMatches: number;
  decisiveRate: number;
  avgTicksPlayed: number;
  avgTotalDeaths: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  winRates: Record<D90CommanderId, number>;
  eloMle: Record<D90CommanderId, number>;
}

export interface D90SplitReport {
  split: D90Split;
  seedStart: number;
  seedEnd: number;
  seedsUsed: number[];
  commanders: D90CommanderId[];
  theaters: D90TheaterId[];
  maxTicksPerMatch: number;
  decisionIntervalTicks: number;
  totalMatches: number;
  decisiveMatches: number;
  decisiveRate: number;
  totalDecisions: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  ladder: D90EloRow[];
  wdlMatrix: Record<D90CommanderId, Record<D90CommanderId, D90RecordWDL>>;
  sideSwapFairness: D90SideSwapFairnessSummary;
  perTheater: D90TheaterSummary[];
  reportDigest: string;
}

export interface D90BenchmarkReport {
  delivery: '90-long-horizon-neural-sim';
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740';
  weightsBundleVersion: 'd84-v1';
  weightsDigest: string;
  distilledV2Version: 'd90-distilled-v2';
  distilledV2Digest: string;
  distilledV2Calibration: {
    devCalibrationSeeds: readonly number[];
    sealedSeedsAccessed: false;
    samplesCollected: number;
    epochs: number;
    paramCount: number;
    preCalibrationAgreementWithAttention: number;
    postCalibrationAgreementWithAttention: number;
  };
  seedRange: {
    min: number;
    max: number;
    devMin: number;
    devMax: number;
    sealedMin: number;
    sealedMax: number;
  };
  horizonTicks: number;
  decisionIntervalTicks: number;
  envFlagsUsed: 0;
  dev: D90SplitReport;
  sealed: D90SplitReport;
  overallConservationViolations: number;
  overallTrueDeadViolations: number;
  overallFogLeakViolations: number;
  v3ParityCheck: {
    scenario: 'v3_contested_ridge';
    seed: number;
    tick: number;
    expectedDigest: string;
    actualDigest: string;
    exactMatch: boolean;
  };
  replayDeterminismCheck: {
    scenario: D90TheaterId;
    seed: number;
    seat0: D90CommanderId;
    seat1: D90CommanderId;
    digestRunA: string;
    digestRunB: string;
    exactMatch: boolean;
  };
}
