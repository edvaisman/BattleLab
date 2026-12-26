export type D169DeliveryId = 'D155' | 'D158' | 'D162' | 'D165' | 'D167' | 'D168';

export type D169CommanderId =
  | 'theater_meta_router_v4'
  | 'theater_meta_router_v4_v3'
  | 'rules_baseline'
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v3_plus';

export interface D169Ci95 {
  lower: number;
  upper: number;
  mean: number;
  std: number;
}

export interface D169Violations {
  conservation: number;
  trueDead: number;
  fogLeak: number;
  nan: number;
}

export interface D169H2HSummary {
  label: string;
  commanderA: string;
  commanderB: string;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  decisiveWinRateA: number;
  wilson95ScoreRateA: [number, number];
  exactBinomialP: number;
  eloDiffAminusB: number;
  eloRulesAnchored: number | null;
}

export interface D169SeedClusterSummary {
  seed: number;
  sourceDelivery: D169DeliveryId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D169ClusterBootstrapResult {
  method: string;
  hybridApproximationUsed: false;
  sourceDeliveries: D169DeliveryId[];
  clusterCount: number;
  totalMatches: number;
  replicates: number;
  rngSeed: number;
  scoreRateACi95: D169Ci95;
  eloDiffAminusBCi95: D169Ci95;
  eloRulesAnchoredCi95: D169Ci95 | null;
  seat0BiasCi95: D169Ci95;
  seedClusters: D169SeedClusterSummary[];
}

export interface D169CrossCheckItem {
  id: string;
  delivery: D169DeliveryId | 'CROSS_DELIVERY';
  description: string;
  expected: string;
  actual: string;
  pass: boolean;
}

export interface D169DeliveryAudit {
  delivery: D169DeliveryId;
  seedCount: number;
  seedMin: number;
  seedMax: number;
  hasMatchLevelArchive: boolean;
  archivedMatchCount: number;
  reportedMatchCount: number;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  violations: D169Violations;
  v3ParityDigest: string;
  v3ParityPass: boolean;
  routerV4Digest: string | null;
  routerV4V3Digest: string | null;
  reportDigest: string;
  h2hSummary: string;
}

export interface D169SeedDisjointnessAudit {
  totalSeedsAcrossAllDeliveries: number;
  uniqueSeedCount: number;
  pairwiseOverlaps: Array<{
    deliveryA: D169DeliveryId;
    deliveryB: D169DeliveryId;
    overlapCount: number;
    overlappingSeeds: number[];
  }>;
  zeroPairwiseOverlaps: boolean;
  astraNamespaceRange: [number, number];
  astraNamespaceTouches: number;
  antigravityNamespaceRange: [number, number];
  antigravityNamespaceTouches: number;
  namespaceClean: boolean;
}

export interface D169Recommendation {
  decision: 'PROMOTE_V4_PRIMARY_V4V3_CHALLENGER';
  primaryChampion: {
    commanderId: 'theater_meta_router_v4';
    digest: string;
    routing: {
      crossing: 'rules_baseline';
      ridge: 'attention_memory_v2';
      supply: 'rules_baseline';
    };
    rationale: string;
  };
  shadowChallenger: {
    commanderId: 'theater_meta_router_v4_v3';
    digest: string;
    routing: {
      crossing: 'rules_baseline';
      ridge: 'attention_memory_v3';
      supply: 'rules_baseline';
    };
    rationale: string;
  };
  promotionGateSummary: string;
}

export interface D169ArchivedInputs {
  d155: D155ReportInput;
  d158: D158ReportInput;
  d162: D162ReportInput;
  d165: D165ReportInput;
  d167: D167ReportInput;
  d168: D168ReportInput;
}

export interface D169HeadToHeadRaw {
  commanderA: string;
  commanderB: string;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D155ReportInput {
  delivery: string;
  routerDigest: string;
  symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
  seeds: number[];
  matchCount: number;
  headToHead: D169HeadToHeadRaw[];
  violations: D169Violations;
  v3Parity: { digest: string; expected: string; pass: boolean };
  reportDigest: string;
}

export interface D158ReportInput {
  delivery: string;
  fresh12Seed: {
    routerV4Digest: string;
    routerV4V3Digest: string;
    symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
    seeds: number[];
    matchCount: number;
    headToHead: D169HeadToHeadRaw[];
    violations: D169Violations;
    v3Parity: { digest: string; expected: string; pass: boolean };
    reportDigest: string;
  };
  reportDigest: string;
}

export interface D162MatchRaw {
  seed: number;
  arena: string;
  seat0: string;
  seat1: string;
  winner: string | null;
  winnerSide: number | null;
  routerV4Seat: number;
  routerV4Outcome: 'win' | 'loss' | 'draw';
  violations: D169Violations;
}

export interface D162ReportInput {
  delivery: string;
  seeds: number[];
  routerV4Digest: string;
  symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
  matchCount: number;
  overall: { games: number; wins: number; draws: number; losses: number };
  violations: D169Violations;
  v3Parity: { digest: string; expected: string; pass: boolean };
  matches: D162MatchRaw[];
  reportDigest: string;
}

export interface D165MatchRaw {
  seed: number;
  arena: string;
  seat0: string;
  seat1: string;
  winnerArmyId: number | null;
  winnerCommander: string | null;
  violations: D169Violations;
}

export interface D165ReportInput {
  delivery: string;
  seeds: number[];
  routerDigests: {
    theater_meta_router_v4: string;
    theater_meta_router_v4_v3: string;
  };
  symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
  matchCount: number;
  headToHead: D169HeadToHeadRaw[];
  violations: D169Violations;
  v3Parity: { digest: string; expected: string; pass: boolean };
  matches: D165MatchRaw[];
  reportDigest: string;
}

export interface D167MatchRaw {
  seed: number;
  arena: string;
  seat0: string;
  seat1: string;
  winner: string | null;
  winnerSide: number | null;
  routerV4V3Seat: number;
  routerV4V3Outcome: 'win' | 'loss' | 'draw';
  violations: D169Violations;
}

export interface D167ReportInput {
  delivery: string;
  seeds: number[];
  routerV4V3Digest: string;
  symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
  matchCount: number;
  overall: { games: number; wins: number; draws: number; losses: number };
  violations: D169Violations;
  v3Parity: { digest: string; expected: string; pass: boolean };
  matches: D167MatchRaw[];
  reportDigest: string;
}

export interface D168MatchRaw {
  seed: number;
  arena: string;
  seat0: string;
  seat1: string;
  winnerArmyId: number | null;
  winnerCommander: string | null;
  violations: D169Violations;
}

export interface D168ReportInput {
  delivery: string;
  seeds: number[];
  routerDigests: {
    theater_meta_router_v4: string;
    theater_meta_router_v4_v3: string;
  };
  symmetryFixesActive: { d143ChainFix: boolean; d149SupplyNeuralFix: boolean };
  matchCount: number;
  primaryResult: {
    v4v3Wins: number;
    draws: number;
    v4Wins: number;
    matches: number;
  };
  violations: D169Violations;
  v3Parity: { digest: string; expected: string; pass: boolean };
  matches: D168MatchRaw[];
  reportDigest: string;
}

export interface D169PromotionDossier {
  delivery: 'D169';
  seedNamespace: '238M';
  title: string;
  sourceDeliveries: D169DeliveryId[];
  routerDigests: {
    theater_meta_router_v4: string;
    theater_meta_router_v4_v3: string;
  };
  v3ParityExpected: string;
  deliveryAudits: D169DeliveryAudit[];
  seedDisjointness: D169SeedDisjointnessAudit;
  comparisons: {
    routerV4VsRules: {
      grandPooled60SeedAggregate: D169H2HSummary;
      pooled48SeedAggregate: D169H2HSummary;
      archivedMatchLevel36Seed: D169H2HSummary;
      archivedMatchLevel36SeedBootstrap: D169ClusterBootstrapResult;
      archiveNote: string;
    };
    routerV4V3VsRules: {
      pooled48SeedAggregate: D169H2HSummary;
      archivedMatchLevel36Seed: D169H2HSummary;
      archivedMatchLevel36SeedBootstrap: D169ClusterBootstrapResult;
      archiveNote: string;
    };
    ridgeDirectV4V3VsV4: {
      pooled60SeedMatchLevel: D169H2HSummary;
      pooled60SeedBootstrap: D169ClusterBootstrapResult;
      d165Component: D169H2HSummary;
      d168Component: D169H2HSummary;
    };
  };
  crossChecks: D169CrossCheckItem[];
  allCrossChecksPassed: boolean;
  totalViolations: D169Violations;
  recommendation: D169Recommendation;
  reportDigest: string;
}
