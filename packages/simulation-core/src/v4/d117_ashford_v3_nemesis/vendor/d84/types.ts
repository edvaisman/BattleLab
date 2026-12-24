export type D84TheaterId = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export type D84CommanderId =
  | 'rules_baseline'
  | 'lawful_flanker'
  | 'lawful_cautious'
  | 'teacher_250k_trained'
  | 'distilled_45k_trained'
  | 'attention_memory_trained';

export type D84TrainedCommanderId =
  | 'teacher_250k_trained'
  | 'distilled_45k_trained'
  | 'attention_memory_trained';

export type D84Split = 'dev' | 'sealed';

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

export interface D84SectorForceState {
  left: number;
  center: number;
  right: number;
}

export interface D84SideState {
  initialForce: number;
  alive: D84SectorForceState;
  deaths: number;
  routing: number;
  supply: number;
  morale: number;
  objectiveControl: number;
  reserveReady: number;
}

export interface D84RawObservation {
  tick: number;
  maxTicks: number;
  theater: D84TheaterId;
  seat: 0 | 1;
  own: {
    alive: D84SectorForceState;
    totalAlive: number;
    deaths: number;
    routing: number;
    supply: number;
    morale: number;
    objectiveControl: number;
    reserveReady: number;
  };
  reports: Array<{
    sector: D84Sector;
    observedTick: number;
    estimatedStrength: number;
    confidence: number;
    stalenessTicks: number;
    pressureSignal: number;
  }>;
  objectiveDelta: number;
  theaterPhase: 'opening' | 'mid' | 'endgame';
  // Untrusted/hidden fields that MUST be stripped by lawfulObserver:
  hiddenEnemyIntent?: D84Action;
  trueEnemyStrength?: D84SectorForceState;
  enemySupplySecret?: number;
  enemyQueuedAction?: D84Action;
  futureTickReport?: {
    observedTick: number;
    sector: D84Sector;
    estimatedStrength: number;
  };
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

export interface D84CommanderProfile {
  readonly id: D84CommanderId;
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

export interface D84TheaterConfig {
  readonly id: D84TheaterId;
  readonly label: string;
  readonly maxTicks: number;
  readonly tickStep: number;
  readonly initialForcePerSide: number;
  readonly centerDefenseBonus: number;
  readonly flankMultiplier: number;
  readonly crossingPenalty: number;
  readonly supplyDrainPerTick: number;
  readonly interdictSupplyPenalty: number;
  readonly reportStalenessMax: number;
  readonly reportNoiseScale: number;
  readonly objectiveWeightForce: number;
  readonly objectiveWeightControl: number;
  readonly objectiveWeightSupply: number;
}

export interface D84MatchRequest {
  seed: number;
  split: D84Split;
  theater: D84TheaterId;
  seat0: D84CommanderId;
  seat1: D84CommanderId;
  pairId: string;
  isSwapped: boolean;
  decisionBudgetMs?: number;
}

export type D84MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D84DecisionLatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export interface D84MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D84Split;
  theater: D84TheaterId;
  seat0: D84CommanderId;
  seat1: D84CommanderId;
  outcome: D84MatchOutcome;
  seat0Score: number;
  seat1Score: number;
  scoreMargin: number;
  ticksPlayed: number;
  seat0Remaining: number;
  seat1Remaining: number;
  seat0Deaths: number;
  seat1Deaths: number;
  seat0Objective: number;
  seat1Objective: number;
  conservationViolations: number;
  fogLeakViolations: number;
  seat0Latency: D84DecisionLatencyStats;
  seat1Latency: D84DecisionLatencyStats;
  digest: string;
}

export interface D84RecordWDL {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D84EloRow {
  rank: number;
  commanderId: D84CommanderId;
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
  scoreRate: number;
  meanScore: number;
  winRateAsSeat0: number;
  winRateAsSeat1: number;
  seatBiasAbs: number;
  perTheaterWinRate: Record<D84TheaterId, number>;
  latency: D84DecisionLatencyStats;
  conservationViolations: number;
  fogLeakViolations: number;
}

export interface D84SideSwapFairnessSummary {
  totalMatches: number;
  pairedMatches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0WinRate: number;
  seat1WinRate: number;
  drawRate: number;
  seat0Bias: number; // seat0WinRate - seat1WinRate
  meanPairedScoreDelta: number; // mean(seat0Score - seat1Score)
  maxCommanderSeatBiasAbs: number;
  meanCommanderSeatBiasAbs: number;
  consistentPairFlipRate: number;
}

export interface D84TheaterSummary {
  theater: D84TheaterId;
  label: string;
  matches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  conservationViolations: number;
  fogLeakViolations: number;
  winRates: Record<D84CommanderId, number>;
  eloMle: Record<D84CommanderId, number>;
}

export interface D84SplitReport {
  split: D84Split;
  seedStart: number;
  seedEnd: number;
  seedsUsed: number[];
  commanders: D84CommanderId[];
  theaters: D84TheaterId[];
  totalMatches: number;
  totalDecisions: number;
  conservationViolations: number;
  fogLeakViolations: number;
  ladder: D84EloRow[];
  wdlMatrix: Record<D84CommanderId, Record<D84CommanderId, D84RecordWDL>>;
  sideSwapFairness: D84SideSwapFairnessSummary;
  perTheater: D84TheaterSummary[];
  reportDigest: string;
}

export interface D84TournamentConfig {
  devSeeds: number[];
  sealedSeeds: number[];
  commanders?: D84CommanderId[];
  theaters?: D84TheaterId[];
  decisionBudgetMs?: number;
  includeSelfPlayCheck?: boolean;
}

export interface D84NeuralMlpWeights {
  readonly inputDim: number;
  readonly hiddenDim: number;
  readonly outputDim: number;
  readonly w1: number[]; // hiddenDim * inputDim
  readonly b1: number[]; // hiddenDim
  readonly w2: number[]; // outputDim * hiddenDim
  readonly b2: number[]; // outputDim
  readonly wc: number[]; // commitment head: inputDim
  readonly bc: number; // commitment bias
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

export interface D84TrainingMetrics {
  readonly commanderId: D84TrainedCommanderId;
  readonly generations: number;
  readonly initialFitness: number;
  readonly finalFitness: number;
  readonly bestGeneration: number;
  readonly trainMatchesEvaluated: number;
  readonly distillationAccuracy?: number;
  readonly activeWeightCount: number;
  readonly weightDigest: string;
}

export interface D84TrainingReport {
  readonly delivery: '84-trained-neural-elo-dethrone';
  readonly trainerSeed: number;
  readonly devTrainingSeeds: number[];
  readonly sealedSeedsTouched: 0;
  readonly envFlagsUsed: 0;
  readonly conservationViolationsDuringTraining: number;
  readonly fogLeakViolationsDuringTraining: number;
  readonly metrics: D84TrainingMetrics[];
  readonly weightDigest: string;
}

export interface D84BenchmarkReport {
  delivery: '84-trained-neural-elo-dethrone';
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740';
  seedRange: {
    min: number;
    max: number;
    devMin: number;
    devMax: number;
    sealedMin: number;
    sealedMax: number;
  };
  envFlagsUsed: number;
  weightDigest: string;
  sealedSeedsTouchedDuringTraining: 0;
  dethronementSummary: {
    sealedRulesBaselineElo: number;
    sealedBestTrainedCommander: D84TrainedCommanderId;
    sealedBestTrainedElo: number;
    sealedBestTrainedEloDelta: number;
    sealedBestTrainedH2hWinRate: number;
    sealedDistilledElo: number;
    sealedDistilledEloDelta: number;
    sealedDistilledH2hWinRate: number;
    sealedAllTrainedBeatsRules: boolean;
  };
  dev: D84SplitReport;
  sealed: D84SplitReport;
  mirrorSelfPlayCheck: Array<{
    commander: D84CommanderId;
    theater: D84TheaterId;
    seat0Score: number;
    seat1Score: number;
    scoreDelta: number;
    outcome: D84MatchOutcome;
    conservationViolations: number;
    fogLeakViolations: number;
  }>;
  overallConservationViolations: number;
  overallFogLeakViolations: number;
}
