export type D75TheaterId = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export type D75CommanderId =
  | 'rules_baseline'
  | 'distilled_45k_student'
  | 'teacher_250k'
  | 'attention_memory'
  | 'lawful_flanker'
  | 'lawful_cautious';

export type D75Split = 'dev' | 'sealed';

export type D75Sector = 'left' | 'center' | 'right';

export type D75Action =
  | 'hold_center'
  | 'push_center'
  | 'flank_left'
  | 'flank_right'
  | 'feint_and_probe'
  | 'screen_and_reserve'
  | 'interdict_supply'
  | 'coordinated_push';

export interface D75SectorForceState {
  left: number;
  center: number;
  right: number;
}

export interface D75SideState {
  initialForce: number;
  alive: D75SectorForceState;
  deaths: number;
  routing: number;
  supply: number;
  morale: number;
  objectiveControl: number;
  reserveReady: number;
}

export interface D75RawObservation {
  tick: number;
  maxTicks: number;
  theater: D75TheaterId;
  seat: 0 | 1;
  own: {
    alive: D75SectorForceState;
    totalAlive: number;
    deaths: number;
    routing: number;
    supply: number;
    morale: number;
    objectiveControl: number;
    reserveReady: number;
  };
  reports: Array<{
    sector: D75Sector;
    observedTick: number;
    estimatedStrength: number;
    confidence: number;
    stalenessTicks: number;
    pressureSignal: number;
  }>;
  objectiveDelta: number;
  theaterPhase: 'opening' | 'mid' | 'endgame';
  // Untrusted/hidden fields that MUST be stripped by lawfulObserver:
  hiddenEnemyIntent?: D75Action;
  trueEnemyStrength?: D75SectorForceState;
  enemySupplySecret?: number;
  enemyQueuedAction?: D75Action;
  futureTickReport?: {
    observedTick: number;
    sector: D75Sector;
    estimatedStrength: number;
  };
}

export interface D75LawfulReport {
  readonly sector: D75Sector;
  readonly observedTick: number;
  readonly ageTicks: number;
  readonly estimatedStrength: number;
  readonly rawConfidence: number;
  readonly decayedConfidence: number;
  readonly pressureSignal: number;
}

export interface D75LawfulObservation {
  readonly tick: number;
  readonly maxTicks: number;
  readonly theater: D75TheaterId;
  readonly seat: 0 | 1;
  readonly own: {
    readonly alive: Readonly<D75SectorForceState>;
    readonly totalAlive: number;
    readonly deaths: number;
    readonly routing: number;
    readonly supply: number;
    readonly morale: number;
    readonly objectiveControl: number;
    readonly reserveReady: number;
  };
  readonly reports: ReadonlyArray<D75LawfulReport>;
  readonly objectiveDelta: number;
  readonly theaterPhase: 'opening' | 'mid' | 'endgame';
}

export interface D75CommanderMemory {
  lastAction: D75Action | null;
  recentThreatBySector: D75SectorForceState;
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

export interface D75CommanderDecision {
  action: D75Action;
  targetSector: D75Sector;
  commitment: number; // 0..1
  rationaleTag: string;
}

export interface D75CommanderProfile {
  readonly id: D75CommanderId;
  readonly label: string;
  readonly lineage: string;
  readonly paramCount: number;
  readonly budgetMsPerDecision: number;
  readonly decide: (
    obs: D75LawfulObservation,
    memory: D75CommanderMemory,
    rng: () => number,
  ) => D75CommanderDecision;
}

export interface D75TheaterConfig {
  readonly id: D75TheaterId;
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

export interface D75MatchRequest {
  seed: number;
  split: D75Split;
  theater: D75TheaterId;
  seat0: D75CommanderId;
  seat1: D75CommanderId;
  pairId: string;
  isSwapped: boolean;
  decisionBudgetMs?: number;
}

export type D75MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D75DecisionLatencyStats {
  count: number;
  totalMs: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export interface D75MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: D75Split;
  theater: D75TheaterId;
  seat0: D75CommanderId;
  seat1: D75CommanderId;
  outcome: D75MatchOutcome;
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
  seat0Latency: D75DecisionLatencyStats;
  seat1Latency: D75DecisionLatencyStats;
  digest: string;
}

export interface D75RecordWDL {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D75EloRow {
  rank: number;
  commanderId: D75CommanderId;
  label: string;
  lineage: string;
  paramCount: number;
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
  perTheaterWinRate: Record<D75TheaterId, number>;
  latency: D75DecisionLatencyStats;
  conservationViolations: number;
  fogLeakViolations: number;
}

export interface D75SideSwapFairnessSummary {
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

export interface D75TheaterSummary {
  theater: D75TheaterId;
  label: string;
  matches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  conservationViolations: number;
  fogLeakViolations: number;
  winRates: Record<D75CommanderId, number>;
  eloMle: Record<D75CommanderId, number>;
}

export interface D75SplitReport {
  split: D75Split;
  seedStart: number;
  seedEnd: number;
  seedsUsed: number[];
  commanders: D75CommanderId[];
  theaters: D75TheaterId[];
  totalMatches: number;
  totalDecisions: number;
  conservationViolations: number;
  fogLeakViolations: number;
  ladder: D75EloRow[];
  wdlMatrix: Record<D75CommanderId, Record<D75CommanderId, D75RecordWDL>>;
  sideSwapFairness: D75SideSwapFairnessSummary;
  perTheater: D75TheaterSummary[];
  reportDigest: string;
}

export interface D75TournamentConfig {
  devSeeds: number[];
  sealedSeeds: number[];
  commanders?: D75CommanderId[];
  theaters?: D75TheaterId[];
  decisionBudgetMs?: number;
  includeSelfPlayCheck?: boolean;
}

export interface D75BenchmarkReport {
  delivery: '75-multi-theater-elo-ladder';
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
  dev: D75SplitReport;
  sealed: D75SplitReport;
  mirrorSelfPlayCheck: Array<{
    commander: D75CommanderId;
    theater: D75TheaterId;
    seat0Score: number;
    seat1Score: number;
    scoreDelta: number;
    outcome: D75MatchOutcome;
    conservationViolations: number;
    fogLeakViolations: number;
  }>;
  overallConservationViolations: number;
  overallFogLeakViolations: number;
}
