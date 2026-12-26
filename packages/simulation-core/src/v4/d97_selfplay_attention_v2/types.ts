export type D84TheaterId = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export type D97TheaterId =
  | 'v3_contested_ridge'
  | 'v3_mixed_crossing'
  | 'v4_supply_lines';

export type D97Split = 'dev' | 'sealed';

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

export type D97CommanderId =
  | 'attention_memory_v2'
  | 'attention_memory_trained'
  | 'distilled_45k_v3'
  | 'rules_baseline';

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

export interface D93DistilledV3Bundle {
  readonly version: string;
  readonly calibrationMethod: string;
  readonly devCalibrationSeeds: readonly number[];
  readonly sealedSeedsAccessed: false;
  readonly ridgeSampleWeight: number;
  readonly samplesCollected: number;
  readonly ridgeSamplesCollected: number;
  readonly weightedSampleTotal: number;
  readonly epochs: number;
  readonly paramCount: number;
  readonly preCalibrationAgreement: number;
  readonly postCalibrationAgreement: number;
  readonly preRidgeAgreement: number;
  readonly postRidgeAgreement: number;
  readonly weightDigest: string;
  readonly weights: D84NeuralMlpWeights;
}

export interface D97AttentionV2Bundle {
  readonly version: string;
  readonly optimizationMethod: string;
  readonly warmStartSource: string;
  readonly warmStartDigest: string;
  readonly trainerSeed: number;
  readonly devEsSeeds: readonly number[];
  readonly devValidationSeeds: readonly number[];
  readonly sealedSeedsAccessed: false;
  readonly generations: number;
  readonly antitheticPairsPerGen: number;
  readonly sigma: number;
  readonly learningRate: number;
  readonly weightDecay: number;
  readonly opponents: readonly string[];
  readonly theaters: readonly D97TheaterId[];
  readonly selectedGeneration: number;
  readonly paramCount: number;
  readonly baselineValidationFitness: number;
  readonly selectedValidationFitness: number;
  readonly baselineValidationScoreRateVsTrained: number;
  readonly selectedValidationScoreRateVsTrained: number;
  readonly baselineValidationScoreRateVsRules: number;
  readonly selectedValidationScoreRateVsRules: number;
  readonly totalEsMatchesRun: number;
  readonly weightDigest: string;
  readonly weights: D84NeuralMlpWeights;
}

export interface D97CommanderProfile {
  readonly id: D97CommanderId;
  readonly label: string;
  readonly lineage: string;
  readonly paramCount: number;
  readonly budgetMsPerDecision: number;
  readonly isNeuralTrained: boolean;
  decide(
    obs: D84LawfulObservation,
    memory: D84CommanderMemory,
    rng: () => number,
  ): D84CommanderDecision;
}

export interface D97DecisionLatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export interface D97EloConfidenceInterval {
  low: number;
  high: number;
  stdErr: number;
  resamples: number;
  confidenceLevel: number;
}

export interface D97RecordWDL {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export type D97MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D97MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D97Split;
  theater: D97TheaterId;
  seat0: D97CommanderId;
  seat1: D97CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D97MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D97Split;
  theater: D97TheaterId;
  seat0: D97CommanderId;
  seat1: D97CommanderId;
  outcome: D97MatchOutcome;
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
  seat0Latency: D97DecisionLatencyStats;
  seat1Latency: D97DecisionLatencyStats;
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  finalStateDigest: string;
}

export interface D97SideSwapFairnessSummary {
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

export interface D97EloRow {
  rank: number;
  commanderId: D97CommanderId;
  label: string;
  lineage: string;
  paramCount: number;
  isNeuralTrained: boolean;
  eloMle: number;
  eloCi95: D97EloConfidenceInterval;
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
  perTheaterWinRate: Record<D97TheaterId, number>;
  perTheaterWdl: Record<D97TheaterId, { wins: number; draws: number; losses: number }>;
  latency: D97DecisionLatencyStats;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
}

export interface D97TheaterSummary {
  theater: D97TheaterId;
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
  winRates: Record<D97CommanderId, number>;
  wdl: Record<D97CommanderId, { wins: number; draws: number; losses: number }>;
  eloMle: Record<D97CommanderId, number>;
  eloCi95: Record<D97CommanderId, D97EloConfidenceInterval>;
}

export interface D97SeedSummary {
  seed: number;
  matches: number;
  decisiveMatches: number;
  eloMle: Record<D97CommanderId, number>;
  winRates: Record<D97CommanderId, number>;
  seat0Bias: number;
}

export interface D97DirectH2HSummary {
  challenger: D97CommanderId;
  baseline: D97CommanderId;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  eloDiffFromOverall: number;
  perTheater: Record<
    D97TheaterId,
    { wins: number; draws: number; losses: number; winRate: number; meanScoreDelta: number }
  >;
}

export interface D97SplitReport {
  split: D97Split;
  seedStart: number;
  seedEnd: number;
  seedsUsed: number[];
  commanders: D97CommanderId[];
  theaters: D97TheaterId[];
  maxTicksPerMatch: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  decisiveRate: number;
  totalDecisions: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  ladder: D97EloRow[];
  wdlMatrix: Record<D97CommanderId, Record<D97CommanderId, D97RecordWDL>>;
  directH2H: D97DirectH2HSummary;
  sideSwapFairness: D97SideSwapFairnessSummary;
  perTheater: D97TheaterSummary[];
  perSeed: D97SeedSummary[];
  reportDigest: string;
}
