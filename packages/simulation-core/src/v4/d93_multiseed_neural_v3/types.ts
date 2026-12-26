export type D84TheaterId = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export type D93TheaterId =
  | 'v3_contested_ridge'
  | 'v3_mixed_crossing'
  | 'v4_supply_lines';

export type D93Split = 'dev' | 'sealed';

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

export type D93CommanderId =
  | 'attention_memory_trained'
  | 'teacher_250k_trained'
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

export interface D93CommanderProfile {
  readonly id: D93CommanderId;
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

export interface D93DecisionLatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export interface D93EloConfidenceInterval {
  low: number;
  high: number;
  stdErr: number;
  resamples: number;
  confidenceLevel: number;
}

export interface D93RecordWDL {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export type D93MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D93MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D93Split;
  theater: D93TheaterId;
  seat0: D93CommanderId;
  seat1: D93CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D93MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D93Split;
  theater: D93TheaterId;
  seat0: D93CommanderId;
  seat1: D93CommanderId;
  outcome: D93MatchOutcome;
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
  seat0Latency: D93DecisionLatencyStats;
  seat1Latency: D93DecisionLatencyStats;
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  finalStateDigest: string;
}

export interface D93SideSwapFairnessSummary {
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

export interface D93EloRow {
  rank: number;
  commanderId: D93CommanderId;
  label: string;
  lineage: string;
  paramCount: number;
  isNeuralTrained: boolean;
  eloMle: number;
  eloCi95: D93EloConfidenceInterval;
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
  perTheaterWinRate: Record<D93TheaterId, number>;
  perTheaterWdl: Record<D93TheaterId, { wins: number; draws: number; losses: number }>;
  latency: D93DecisionLatencyStats;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
}

export interface D93TheaterSummary {
  theater: D93TheaterId;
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
  winRates: Record<D93CommanderId, number>;
  wdl: Record<D93CommanderId, { wins: number; draws: number; losses: number }>;
  eloMle: Record<D93CommanderId, number>;
  eloCi95: Record<D93CommanderId, D93EloConfidenceInterval>;
}

export interface D93SeedSummary {
  seed: number;
  matches: number;
  decisiveMatches: number;
  eloMle: Record<D93CommanderId, number>;
  winRates: Record<D93CommanderId, number>;
  seat0Bias: number;
}

export interface D93SplitReport {
  split: D93Split;
  seedStart: number;
  seedEnd: number;
  seedsUsed: number[];
  commanders: D93CommanderId[];
  theaters: D93TheaterId[];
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
  ladder: D93EloRow[];
  wdlMatrix: Record<D93CommanderId, Record<D93CommanderId, D93RecordWDL>>;
  sideSwapFairness: D93SideSwapFairnessSummary;
  perTheater: D93TheaterSummary[];
  perSeed: D93SeedSummary[];
  reportDigest: string;
}
