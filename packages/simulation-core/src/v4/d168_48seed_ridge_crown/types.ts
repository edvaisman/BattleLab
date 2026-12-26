import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D158RoutedDoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';

export type D168CommanderId = 'theater_meta_router_v4_v3' | 'theater_meta_router_v4';
export type D168Winner = D168CommanderId | 'draw';

export interface D168ConfidenceInterval {
  readonly lower: number;
  readonly upper: number;
}

export interface D168ViolationCounts {
  readonly conservation: number;
  readonly trueDead: number;
  readonly fogLeak: number;
  readonly nan: number;
}

export interface D168MatchRequest {
  readonly arena: D142TrueSymmetricArenaId;
  readonly seed: number;
  readonly seat0: D168CommanderId;
  readonly seat1: D168CommanderId;
  readonly maxTicks?: number;
  readonly decisionIntervalTicks?: number;
}

export interface D168MatchResult {
  readonly matchIndex: number;
  readonly seed: number;
  readonly arena: D142TrueSymmetricArenaId;
  readonly logicalTheater: string;
  readonly seat0: D168CommanderId;
  readonly seat1: D168CommanderId;
  readonly symmetricExecution: true;
  readonly ticks: number;
  readonly maxTicks: number;
  readonly decisionIntervalTicks: number;
  readonly winnerArmyId: -1 | 0 | 1;
  readonly winnerCommander: D168Winner;
  readonly controlTicks: readonly [number, number];
  readonly casualties: readonly [number, number];
  readonly scoreMarginSeat0MinusSeat1: number;
  readonly seat0LatencyMeanMs: number;
  readonly seat1LatencyMeanMs: number;
  readonly seat0LatencyP95Ms: number;
  readonly seat1LatencyP95Ms: number;
  readonly seat0RoutedCounts: Readonly<Partial<Record<D158RoutedDoctrineId, number>>>;
  readonly seat1RoutedCounts: Readonly<Partial<Record<D158RoutedDoctrineId, number>>>;
  readonly violations: D168ViolationCounts;
}

export interface D168SeedClusterRecord {
  readonly seed: number;
  readonly seat0Commander: D168CommanderId;
  readonly seat1Commander: D168CommanderId;
  readonly v4v3Wins: number;
  readonly draws: number;
  readonly v4Wins: number;
  readonly scoreRateV4V3: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly seat0Bias: number;
  readonly meanScoreMarginV4V3MinusV4: number;
  readonly matchIndices: readonly [number, number];
}

export interface D168ClusterBootstrapSummary {
  readonly method: 'pure_48_seed_cluster_bootstrap';
  readonly replicates: number;
  readonly rngSeed: number;
  readonly clusterCount: number;
  readonly matchesPerCluster: number;
  readonly hybridApproximationUsed: false;
  readonly v4v3ScoreRateMean: number;
  readonly v4v3ScoreRateCi95: D168ConfidenceInterval;
  readonly eloDiffV4V3MinusV4Mean: number;
  readonly eloDiffV4V3MinusV4Ci95: D168ConfidenceInterval;
  readonly seat0BiasMean: number;
  readonly seat0BiasCi95: D168ConfidenceInterval;
}

export interface D168HeadToHeadStats {
  readonly label: string;
  readonly seedsCount: number;
  readonly matches: number;
  readonly v4v3Wins: number;
  readonly draws: number;
  readonly v4Wins: number;
  readonly v4v3ScoreRate: number;
  readonly wilson95: D168ConfidenceInterval;
  readonly eloDiffV4V3MinusV4: number;
  readonly exactBinomialP: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly seat0Bias: number;
  readonly seat0BiasCi95?: D168ConfidenceInterval;
}

export interface D168SecondaryPooled60SeedSummary {
  readonly note: string;
  readonly d165Component: {
    readonly seedsCount: number;
    readonly matches: number;
    readonly v4v3Wins: number;
    readonly draws: number;
    readonly v4Wins: number;
    readonly v4v3ScoreRate: number;
    readonly exactBinomialP: number;
    readonly seat0Wins: number;
    readonly seat1Wins: number;
    readonly seat0Bias: number;
  };
  readonly d168Component: {
    readonly seedsCount: number;
    readonly matches: number;
    readonly v4v3Wins: number;
    readonly draws: number;
    readonly v4Wins: number;
    readonly v4v3ScoreRate: number;
    readonly exactBinomialP: number;
    readonly seat0Wins: number;
    readonly seat1Wins: number;
    readonly seat0Bias: number;
  };
  readonly combined: D168HeadToHeadStats;
}

export interface D168V3ParityCheck {
  readonly scenario: 'contestedRidge';
  readonly seed: number;
  readonly tick: number;
  readonly digest: string;
  readonly expected: string;
  readonly pass: boolean;
}

export interface D168RidgeCrownReport {
  readonly delivery: 'D168';
  readonly title: string;
  readonly seedNamespace: string;
  readonly seeds: readonly number[];
  readonly arena: D142TrueSymmetricArenaId;
  readonly logicalTheater: string;
  readonly commanders: readonly D168CommanderId[];
  readonly routerDigests: Readonly<Record<D168CommanderId, string>>;
  readonly ridgeSpecialistRouting: Readonly<Record<D168CommanderId, D158RoutedDoctrineId>>;
  readonly symmetricExecution: true;
  readonly symmetryFixesActive: {
    readonly d143ChainFix: true;
    readonly d149SupplyNeuralFix: true;
  };
  readonly maxTicks: number;
  readonly decisionIntervalTicks: number;
  readonly matchCount: number;
  readonly primaryResult: D168HeadToHeadStats;
  readonly seatBreakdown: {
    readonly v4v3AsSeat0: { readonly wins: number; readonly draws: number; readonly losses: number; readonly scoreRate: number };
    readonly v4v3AsSeat1: { readonly wins: number; readonly draws: number; readonly losses: number; readonly scoreRate: number };
  };
  readonly latencySummaryMs: Readonly<
    Record<D168CommanderId, { readonly mean: number; readonly p95Max: number }>
  >;
  readonly clusterBootstrap: D168ClusterBootstrapSummary;
  readonly seedClusters: readonly D168SeedClusterRecord[];
  readonly secondaryPooled60Seed: D168SecondaryPooled60SeedSummary;
  readonly crownVerdict: {
    readonly leader: D168CommanderId | 'tie';
    readonly leaderSpecialist: D158RoutedDoctrineId | 'tie';
    readonly significantAt05: boolean;
    readonly summary: string;
  };
  readonly violations: D168ViolationCounts;
  readonly v3Parity: D168V3ParityCheck;
  readonly matches: readonly D168MatchResult[];
  readonly reportDigest: string;
}
