export type SharedCommanderId =
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'attention_memory_trained'
  | 'rules_baseline';

export type CommanderId = SharedCommanderId | 'theater_meta_router_v1';

export type TheaterId =
  | 'v3_contested_ridge'
  | 'v3_mixed_crossing'
  | 'v4_supply_lines';

export interface WdlRecord {
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface EloCi95 {
  low: number;
  high: number;
  stdErr: number;
  resamples: number;
  confidenceLevel: number;
}

export interface LatencySummary {
  count: number;
  totalMs: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  budgetExceeded: number;
}

export interface ScoreDeltaCi95 {
  low: number;
  high: number;
  mean: number;
}

export interface MatchOutcome {
  a: CommanderId;
  b: CommanderId;
  /** 1.0 = a wins, 0.5 = draw, 0.0 = b wins */
  scoreA: number;
  drop: 'd116' | 'd123';
}

export interface SealedLadderEntry {
  commanderId: CommanderId;
  label: string;
  paramCount: number;
  eloMle: number;
  eloCi95: EloCi95;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScore: number;
  meanScoreDelta: number;
  seedsWon: number;
  seedsTop2: number;
  latency: LatencySummary;
}

export interface SealedH2HEntry {
  challenger: CommanderId;
  baseline: CommanderId;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  scoreDeltaCi95?: ScoreDeltaCi95;
}

export interface SealedPerSeedRanking {
  commanderId: CommanderId;
  rank: number;
  eloMle: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface SealedPerSeedEntry {
  seed: number;
  drop: 'd116' | 'd123';
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  winner: CommanderId;
  top2: CommanderId[];
  rankings: SealedPerSeedRanking[];
}

export interface SealedPerTheaterEntry {
  theater: TheaterId;
  routedDoctrine?: CommanderId;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  eloMle: Partial<Record<CommanderId, number>>;
  winRates: Partial<Record<CommanderId, number>>;
  wdl: Partial<Record<CommanderId, WdlRecord>>;
}

export interface SealedDropSummary {
  delivery: 116 | 123;
  name: string;
  seedRange: { min: number; max: number };
  seedsUsed: number[];
  commanders: CommanderId[];
  theaters: TheaterId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  drawMatches: number;
  decisiveRate: number;
  totalDecisions: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  seat0Bias: number;
  v3ParityDigest: string;
  replayParityDigest: string;
  reportDigest: string;
  frozenWeights: {
    v3Digest: string;
    v2Digest: string;
    v3ParamCount: number;
    v2ParamCount: number;
  };
  ladder: SealedLadderEntry[];
  wdlMatrix: Partial<Record<CommanderId, Partial<Record<CommanderId, WdlRecord>>>>;
  h2hMatrix: SealedH2HEntry[];
  perSeed: SealedPerSeedEntry[];
  perTheater: SealedPerTheaterEntry[];
}

export interface PooledLadderRow {
  rank: number;
  commanderId: CommanderId;
  label: string;
  paramCount: number;
  eloMle: number;
  eloCi95: EloCi95;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  seedsWon: number;
  seedsTop2: number;
  totalSeeds: number;
  latencyMedianMs: number;
  latencyP95Ms: number;
  latencyMeanMs: number;
  budgetExceededRate: number;
}

export interface PooledH2HRow {
  challenger: CommanderId;
  baseline: CommanderId;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  binomialPValueTwoSided: number;
  significantAt05: boolean;
  pooledMeanScoreDelta: number | null;
  d116MeanScoreDelta: number | null;
  d123MeanScoreDelta: number | null;
  d123ScoreDeltaCi95: ScoreDeltaCi95 | null;
  overallEloDiff: number;
  overallCiSeparated: boolean;
  sources: Array<'d116' | 'd123'>;
}

export interface PooledTheaterCommanderRow {
  commanderId: CommanderId;
  eloMle: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  d116WinRate: number | null;
  d123WinRate: number | null;
  replicationDeltaWr: number | null;
}

export interface PooledTheaterSummary {
  theater: TheaterId;
  totalMatches: number;
  d116Matches: number;
  d123Matches: number;
  decisiveMatches: number;
  decisiveRate: number;
  weightedSeat0Bias: number;
  d116Seat0Bias: number;
  d123Seat0Bias: number;
  weightedAvgTotalDeaths: number;
  commanders: PooledTheaterCommanderRow[];
}

export interface VarianceDecomposition {
  metric: 'winRate';
  scope: 'shared_4_commanders_across_12_seeds_and_3_theaters';
  commanderCount: number;
  seedCount: number;
  theaterCount: number;
  dropCount: number;
  totalSeedCellVariance: number;
  commanderBetweenSeedVariance: number;
  withinCommanderSeedNoiseVariance: number;
  commanderBetweenSeedShare: number;
  seedNoiseShare: number;
  theaterDropCellTotalVariance: number;
  betweenCommanderVariance: number;
  betweenTheaterVariance: number;
  betweenDropVariance: number;
  commanderByTheaterVariance: number;
  commanderByDropVariance: number;
  residualInteractionVariance: number;
  seat0BiasAcrossTheaters: {
    meanAbsBias: number;
    maxAbsBias: number;
    varianceAcrossTheaters: number;
    byTheater: Record<TheaterId, number>;
  };
  interpretation: string;
}

export type PromotionVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface GateCriterionResult {
  criterion: string;
  threshold: string;
  measured: string;
  passed: boolean;
}

export interface AstraPromotionGateRow {
  commanderId: CommanderId;
  verdict: PromotionVerdict;
  evaluationScope: '12-seed_shared_4_commander_432_matches' | '6-seed_d123_5_commander_360_matches';
  eloMle: number;
  eloCi95: EloCi95;
  rulesEloCi95: EloCi95;
  winRate: number;
  seedsWon: number;
  seedsTop2: number;
  totalSeeds: number;
  medianLatencyMs: number;
  p95LatencyMs: number;
  violationsTotal: number;
  criteria: GateCriterionResult[];
  rationale: string;
}

export interface D127MetaAnalysisReport {
  delivery: 127;
  name: string;
  seedPartition: { min: number; max: number };
  bootstrapSeed: number;
  bootstrapResamples: number;
  baseCommit: string;
  sourceDrops: {
    d116: {
      seedRange: { min: number; max: number };
      seedsUsed: number[];
      matches: number;
      reportDigest: string;
      v3ParityDigest: string;
    };
    d123: {
      seedRange: { min: number; max: number };
      seedsUsed: number[];
      matches: number;
      reportDigest: string;
      v3ParityDigest: string;
    };
  };
  seedDisjointFromAstra: boolean;
  totalViolations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  pooled4Commander: {
    totalMatches: number;
    decisiveMatches: number;
    drawMatches: number;
    totalSeeds: number;
    ladder: PooledLadderRow[];
    h2hMatrix: PooledH2HRow[];
  };
  pooled5Commander: {
    totalMatches: number;
    sharedMatches: number;
    routerOnlyMatches: number;
    ladder: PooledLadderRow[];
    h2hMatrix: PooledH2HRow[];
  };
  perTheater: PooledTheaterSummary[];
  varianceDecomposition: VarianceDecomposition;
  promotionGate: AstraPromotionGateRow[];
  v3ParityDigest: string;
  reportDigest: string;
}
