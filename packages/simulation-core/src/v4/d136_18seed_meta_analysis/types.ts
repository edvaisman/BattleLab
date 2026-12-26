export type CommanderId =
  | 'rules_baseline'
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'attention_memory_trained'
  | 'theater_meta_router_v1'
  | 'theater_meta_router_v2';

export type TheaterId =
  | 'v3_contested_ridge'
  | 'v3_mixed_crossing'
  | 'v4_supply_lines';

export type DropId = 'D116' | 'D123' | 'D130';

export type PromotionVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface WdlRecord {
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
}

export interface ViolationCounts {
  readonly conservation: number;
  readonly trueDead: number;
  readonly fogLeak: number;
  readonly nan: number;
}

export interface LatencyStats {
  readonly medianMs: number;
  readonly p95Ms: number;
}

export interface SideSwapSummary {
  readonly pairedMatches: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly draws: number;
  readonly seat0Bias: number;
  readonly consistentPairFlipRate: number;
}

export interface TheaterDropRecord {
  readonly theater: TheaterId | string;
  readonly matches: number;
  readonly decisiveMatches: number;
  readonly draws: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly seat0Bias: number;
  readonly avgTotalDeaths: number;
  readonly wdl: Record<string, WdlRecord>;
}

export interface SeedRankingRecord {
  readonly commanderId: CommanderId | string;
  readonly rank: number;
  readonly eloMle: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly matches: number;
}

export interface SeedDropRecord {
  readonly seed: number;
  readonly matches: number;
  readonly decisiveMatches: number;
  readonly seat0Bias: number;
  readonly avgTotalDeaths: number;
  readonly winner: string;
  readonly top2: readonly string[];
  readonly rankings: readonly SeedRankingRecord[];
}

export interface SealedDropRecord {
  readonly dropId: DropId;
  readonly delivery: number;
  readonly seedsUsed: readonly number[];
  readonly commanders: readonly string[];
  readonly theaters: readonly string[];
  readonly totalMatches: number;
  readonly decisiveMatches: number;
  readonly drawMatches: number;
  readonly totalDecisions: number;
  readonly violations: ViolationCounts;
  readonly sideSwapFairness: SideSwapSummary;
  readonly reportDigest: string;
  readonly v3ParityDigest: string;
  readonly paramCounts: Record<string, number>;
  readonly latency: Record<string, LatencyStats>;
  readonly h2h: Record<string, Record<string, WdlRecord>>;
  readonly perTheater: readonly TheaterDropRecord[];
  readonly perSeed: readonly SeedDropRecord[];
}

export interface PooledLadderRow {
  readonly rank: number;
  readonly commanderId: CommanderId;
  readonly alias: string | null;
  readonly paramCount: number;
  readonly dropsPresent: readonly DropId[];
  readonly seedsPresent: number;
  readonly matches: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly winRate: number;
  readonly scoreRate: number;
  readonly eloMle: number;
  readonly eloCi95: readonly [number, number];
  readonly btSeatElo: number;
  readonly btSeatCi95: readonly [number, number];
  readonly btSeatRank: number;
  readonly btSeatShift: number;
  readonly seedsWon: number;
  readonly seedsTop2: number;
  readonly medianDecisionMs: number;
  readonly p95DecisionMs: number;
}

export interface Core3LadderRow {
  readonly rank: number;
  readonly commanderId: CommanderId;
  readonly matches: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly winRate: number;
  readonly scoreRate: number;
  readonly eloMle: number;
  readonly eloCi95: readonly [number, number];
}

export interface H2HRow {
  readonly a: CommanderId;
  readonly b: CommanderId;
  readonly winsA: number;
  readonly draws: number;
  readonly winsB: number;
  readonly matches: number;
  readonly winRateA: number;
  readonly scoreRateA: number;
  readonly binomialPValue: number;
  readonly significantP05: boolean;
  readonly pooledEloDiff: number;
  readonly btSeatEloDiff: number;
}

export interface TheaterSeatEffect {
  readonly theater: TheaterId;
  readonly totalMatches: number;
  readonly decisiveMatches: number;
  readonly draws: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly seat0ScoreRate: number;
  readonly weightedSeat0Bias: number;
  readonly gammaLogOdds: number;
  readonly gammaSe: number;
  readonly eloEquivalent: number;
  readonly eloEquivalentCi95: readonly [number, number];
  readonly byWaveBias: Record<DropId, number>;
  readonly avgTotalDeaths: number;
  readonly perCommanderWinRate: Record<string, number>;
  readonly leaderCommanderId: string;
  readonly leaderWinRate: number;
}

export interface WaveStabilityEntry {
  readonly commanderId: CommanderId;
  readonly byWaveWinRate: Partial<Record<DropId, number>>;
  readonly byWaveSeedMeanElo: Partial<Record<DropId, number>>;
  readonly maxWaveWinRateDrift: number;
  readonly seedCount: number;
  readonly seedMeanElo: number;
  readonly seedEloSd: number;
}

export interface PowerCurvePoint {
  readonly effectElo: number;
  readonly requiredSeedsCore3Mean: number;
  readonly requiredSeedsVsRules: number;
  readonly requiredSeedsV2VsV3: number;
  readonly powerAt18SeedsVsRules: number;
  readonly powerAt18SeedsCore3Mean: number;
}

export interface PowerAnalysisReport {
  readonly alphaTwoSided: number;
  readonly targetPower: number;
  readonly meanPairedEloDiffSdCore3: number;
  readonly meanPairedEloDiffSdVsRules: number;
  readonly pairedEloDiffSdV2VsV3: number;
  readonly curve: readonly PowerCurvePoint[];
}

export interface PromotionGateEntry {
  readonly commanderId: CommanderId;
  readonly alias: string | null;
  readonly verdict: PromotionVerdict;
  readonly scope: string;
  readonly btSeatElo: number;
  readonly btSeatCi95: readonly [number, number];
  readonly pooledElo: number;
  readonly pooledCi95: readonly [number, number];
  readonly winRate: number;
  readonly seedsWon: number;
  readonly seedsTop2: number;
  readonly seedsPresent: number;
  readonly medianDecisionMs: number;
  readonly ciClearsRulesBaseline: boolean;
  readonly clearsWinRate55: boolean;
  readonly rationale: string;
}

export interface D136MetaAnalysisReport {
  readonly delivery: 136;
  readonly name: string;
  readonly seedPartition: { readonly min: number; readonly max: number };
  readonly astraReservedRange: { readonly min: number; readonly max: number };
  readonly seedDisjointFromAstra: boolean;
  readonly baseCommit: string;
  readonly bootstrapSeed: number;
  readonly bootstrapResamples: number;
  readonly sourceDrops: readonly {
    readonly dropId: DropId;
    readonly delivery: number;
    readonly seedMin: number;
    readonly seedMax: number;
    readonly seedCount: number;
    readonly totalMatches: number;
    readonly decisiveMatches: number;
    readonly drawMatches: number;
    readonly reportDigest: string;
    readonly v3ParityDigest: string;
    readonly seat0Bias: number;
    readonly consistentPairFlipRate: number;
  }[];
  readonly totalSeeds: number;
  readonly totalMatches: number;
  readonly totalDecisiveMatches: number;
  readonly totalDrawMatches: number;
  readonly totalDecisions: number;
  readonly totalViolations: ViolationCounts;
  readonly commanderAliases: Record<string, string>;
  readonly methodologicalNote: string;
  readonly seatAdjustmentDeattenuation: {
    readonly pooledSpreadElo: number;
    readonly btSeatSpreadElo: number;
    readonly spreadRatio: number;
    readonly spreadChangePct: number;
  };
  readonly pooled6Ladder: readonly PooledLadderRow[];
  readonly core3Ladder: readonly Core3LadderRow[];
  readonly h2hMatrix: readonly H2HRow[];
  readonly perTheaterSeatEffects: readonly TheaterSeatEffect[];
  readonly waveStability: readonly WaveStabilityEntry[];
  readonly powerAnalysis: PowerAnalysisReport;
  readonly promotionGate: readonly PromotionGateEntry[];
  readonly v3ParityDigest: string;
  readonly reportDigest: string;
}
