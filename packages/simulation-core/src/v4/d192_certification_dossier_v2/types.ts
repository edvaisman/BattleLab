export interface D192ViolationCounts {
  conservation: number;
  trueDead: number;
  fogLeak: number;
  nan: number;
}

export interface D192CrossCheck {
  id: string;
  category:
    | 'digest'
    | 'v3_parity'
    | 'promotion_d169'
    | 'scale_baseline'
    | 'combat_triad'
    | 'marathon_triad'
    | 'safety_invariants'
    | 'seed_disjointness';
  sourceDelivery: string;
  description: string;
  expected: string;
  actual: string;
  pass: boolean;
}

export interface D192PairwiseOverlap {
  deliveryA: string;
  deliveryB: string;
  overlapCount: number;
  overlappingSeeds: number[];
}

export interface D192SeedNamespaceAudit {
  d169SeedCount: number;
  divisionAndMarathonSeeds: Record<string, number[]>;
  totalAuditedSeeds: number;
  uniqueSeedCount: number;
  pairwiseOverlaps: D192PairwiseOverlap[];
  zeroPairwiseOverlaps: boolean;
  astraNamespaceRange: [number, number];
  astraNamespaceTouches: number;
  antigravityNamespaceRange: [number, number];
  antigravityNamespaceTouches: number;
  d192NamespaceRange: [number, number];
  d192NamespaceClean: boolean;
  namespaceClean: boolean;
}

export interface D192ArchivedD169 {
  delivery: string;
  seedNamespace: string;
  title: string;
  sourceDeliveries: string[];
  routerDigests: {
    theater_meta_router_v4: string;
    theater_meta_router_v4_v3: string;
  };
  v3ParityExpected: string;
  deliveryAudits: Array<{
    delivery: string;
    seedCount: number;
    seedMin: number;
    seedMax: number;
    v3ParityDigest: string;
    v3ParityPass: boolean;
    routerV4Digest: string | null;
    routerV4V3Digest: string | null;
    violations: D192ViolationCounts;
    reportDigest: string;
  }>;
  seedDisjointness: {
    totalSeedsAcrossAllDeliveries: number;
    uniqueSeedCount: number;
    zeroPairwiseOverlaps: boolean;
    astraNamespaceTouches: number;
    antigravityNamespaceTouches: number;
    namespaceClean: boolean;
  };
  comparisons: {
    routerV4VsRules: {
      grandPooled60SeedAggregate: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
      pooled48SeedAggregate: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
      archivedMatchLevel36Seed: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
    };
    routerV4V3VsRules: {
      pooled48SeedAggregate: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
      archivedMatchLevel36Seed: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
    };
    ridgeDirectV4V3VsV4: {
      pooled60SeedMatchLevel: {
        games: number;
        winsA: number;
        draws: number;
        winsB: number;
        scoreRateA: number;
        exactBinomialP: number;
        eloDiffAminusB: number;
      };
    };
  };
  crossChecks: Array<{ id: string; pass: boolean }>;
  allCrossChecksPassed: boolean;
  totalViolations: D192ViolationCounts;
  recommendation: {
    decision: string;
    primaryChampion: { commanderId: string; digest: string };
    shadowChallenger: { commanderId: string; digest: string };
  };
  reportDigest: string;
}

export interface D192ArchivedSoakV3Parity {
  seed: number;
  tick: number;
  digest: string;
  expected: string;
  pass: boolean;
}

export interface D192ArchivedD170 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  routerId: string;
  routerDigest: string;
  expectedRouterDigest: string;
  routerDigestMatch: boolean;
  v3Parity: D192ArchivedSoakV3Parity;
  matches: Array<{ seed: number }>;
  summary: {
    totalMatches: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  reportDigest: string;
}

export interface D192ArchivedD174 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  challengerRouterDigest: string;
  championRouterDigest: string;
  v3Parity: D192ArchivedSoakV3Parity;
  seatSwapSymmetry: Array<{
    arena: string;
    seed: number;
    seatOrderADigest: string;
    seatOrderBDigest: string;
    identicalDigests: boolean;
  }>;
  matches: Array<{ seed: number }>;
  summary: {
    totalMatches: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    seatSwapSymmetryPassed: number;
    seatSwapSymmetryTotal: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  reportDigest: string;
}

export interface D192ArchivedD176 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arena: string;
  championRouterDigest: string;
  challengerRouterDigest: string;
  v3Parity: D192ArchivedSoakV3Parity;
  matches: Array<{ seed: number }>;
  seatSwapSymmetry: Array<{
    category: string;
    arena: string;
    seed: number;
    seatOrderADigest: string;
    seatOrderBDigest: string;
    digestsMatch: boolean;
  }>;
  summary: {
    totalMatches: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    matchesWithCasualties: number;
    totalCasualtiesAcrossMatches: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    seatSwapSymmetryChecked: number;
    seatSwapSymmetryMatched: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    v4VsBaselineRecord: { routerV4Wins: number; rulesBaselineWins: number; draws: number };
    v4v3VsV4Record: { routerV4V3Wins: number; routerV4Wins: number; draws: number };
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  reportDigest: string;
}

export interface D192ArchivedD180 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arenas: string[];
  championRouterDigest: string;
  v3Parity: D192ArchivedSoakV3Parity;
  matches: Array<{ seed: number }>;
  seatSwapSymmetry: Array<{
    category: string;
    arena: string;
    seed: number;
    seatOrderADigest: string;
    seatOrderBDigest: string;
    digestsMatch: boolean;
  }>;
  summary: {
    totalMatches: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    matchesWithCasualties: number;
    totalCasualtiesAcrossMatches: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    seatSwapSymmetryChecked: number;
    seatSwapSymmetryMatched: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    crossingRecord: { routerV4Wins: number; rulesBaselineWins: number; draws: number };
    supplyRecord: { routerV4Wins: number; rulesBaselineWins: number; draws: number };
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  reportDigest: string;
}

export interface D192ArchivedD184 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arena: string;
  championRouterDigest: string;
  challengerRouterDigest: string;
  v3Parity: D192ArchivedSoakV3Parity;
  matches: Array<{ seed: number }>;
  seatSwapSymmetry: Array<{
    arena: string;
    seed: number;
    seatOrderADigest: string;
    seatOrderBDigest: string;
    digestsMatch: boolean;
  }>;
  summary: {
    totalMatches: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    totalChainedResumeTicks: number;
    matchesWithCasualties: number;
    totalCasualtiesAcrossMatches: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    totalCheckpointLegsPassed: number;
    totalCheckpointLegs: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    record: { routerV4Wins: number; routerV4V3Wins: number; draws: number };
    maxRssDeltaStartToEndMb: number;
    maxHeapUsedDeltaStartToEndMb: number;
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  marathonDigest: string;
  reportDigest: string;
}

export interface D192ArchivedD188 {
  delivery: number;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arenas: string[];
  championRouterDigest: string;
  challengerRouterDigest: string;
  v3Parity: D192ArchivedSoakV3Parity;
  matches: Array<{ seed: number }>;
  seatSwapSymmetry: Array<{
    arena: string;
    seed: number;
    seatOrderADigest: string;
    seatOrderBDigest: string;
    digestsMatch: boolean;
  }>;
  summary: {
    totalMatches: number;
    totalArenas: number;
    totalSoldiersPerMatch: number;
    totalTicksSimulated: number;
    totalChainedResumeTicks: number;
    matchesWithCasualties: number;
    totalCasualtiesAcrossMatches: number;
    checkpointMatchesPassed: number;
    checkpointMatchesTotal: number;
    totalCheckpointLegsPassed: number;
    totalCheckpointLegs: number;
    seatSwapSymmetryChecked: number;
    seatSwapSymmetryMatched: number;
    totalConservationViolations: number;
    totalTrueDeadViolations: number;
    totalFogLeakViolations: number;
    totalNanInfinityViolations: number;
    record: { routerV4Wins: number; routerV4V3Wins: number; draws: number };
    maxRssDeltaStartToEndMb: number;
    maxHeapUsedDeltaStartToEndMb: number;
    tickTimeMs: { meanMs: number; p95Ms: number; maxMs: number };
  };
  allGatesPass: boolean;
  marathonDigest: string;
  reportDigest: string;
}

export interface D192ArchivedInputs {
  d169: D192ArchivedD169;
  d170: D192ArchivedD170;
  d174: D192ArchivedD174;
  d176: D192ArchivedD176;
  d180: D192ArchivedD180;
  d184: D192ArchivedD184;
  d188: D192ArchivedD188;
}

export interface D192CertificationDossierV2 {
  delivery: 'D192';
  seedNamespace: '261M';
  title: string;
  sourceDeliveries: ['D169', 'D170', 'D174', 'D176', 'D180', 'D184', 'D188'];
  canonicalConstants: {
    championRouterId: 'theater_meta_router_v4';
    championRouterDigest: string;
    challengerRouterId: 'theater_meta_router_v4_v3';
    challengerRouterDigest: string;
    v3ParityDigest: string;
  };
  sourceDigests: Record<string, string>;
  promotionStatus: {
    primaryChampion: {
      routerId: 'theater_meta_router_v4';
      digest: string;
      status: 'PROMOTE';
      d169CrossChecksPassed: number;
      d169CrossChecksTotal: number;
      uniqueD169Seeds: number;
      grandPooled60SeedRecord: string;
      grandPooled60SeedP: number;
      grandPooled60SeedEloDiff: number;
      astraPromotionGatesD158D162: '3/3 PASS';
    };
    shadowChallenger: {
      routerId: 'theater_meta_router_v4_v3';
      digest: string;
      status: 'HOLD_ON_24_SEEDS_VERIFIED_CHALLENGER';
      d167TwentyFourSeedP: number;
      thirtySixSeedMatchLevelP: number;
      fortyEightSeedPooledP: number;
      divisionScaleVerifiedIn: ['D174', 'D176', 'D184', 'D188'];
    };
  };
  scaleAndEnduranceCertification: {
    scaleBaseline: {
      deliveries: ['D170', 'D174'];
      matches: number;
      ticksSimulated: number;
      checkpointMatchesPassed: number;
      checkpointMatchesTotal: number;
      seatSwapSymmetryPassed: number;
      seatSwapSymmetryTotal: number;
      combinedIntegrityChecksPassed: number;
      combinedIntegrityChecksTotal: number;
      violations: D192ViolationCounts;
    };
    combatTriad2400Tick: {
      deliveries: ['D176', 'D180'];
      matches: number;
      ticksSimulated: number;
      totalCasualties: number;
      d176RidgeCasualties: number;
      d180CrossingSupplyCasualties: number;
      checkpointMatchesPassed: number;
      checkpointMatchesTotal: number;
      crossingSymmetryDigest: string;
      supplySymmetryDigest: string;
      crossingSupplySymmetryMatched: number;
      crossingSupplySymmetryChecked: number;
      ridgeSymmetryMatched: number;
      ridgeSymmetryChecked: number;
      violations: D192ViolationCounts;
    };
    marathonTriad4800Tick: {
      deliveries: ['D184', 'D188'];
      matches: number;
      ticksSimulated: number;
      chainedResumeTicks: number;
      totalCasualties: number;
      d184RidgeCasualties: number;
      d188CrossingSupplyCasualties: number;
      chainedCheckpointLegsPassed: number;
      chainedCheckpointLegsTotal: number;
      ridgeMarathonDigest: string;
      crossingSupplyMarathonDigest: string;
      crossingSymmetryDigest: string;
      supplySymmetryDigest: string;
      decisiveVictorySymmetryMatched: number;
      decisiveVictorySymmetryChecked: number;
      ridgeHeadToHeadRecord: string;
      maxRssDeltaMb: number;
      maxHeapUsedDeltaMb: number;
      violations: D192ViolationCounts;
    };
  };
  seedNamespaceAudit: D192SeedNamespaceAudit;
  totalViolations: D192ViolationCounts;
  crossChecks: D192CrossCheck[];
  crossCheckCount: number;
  crossCheckPassCount: number;
  allCrossChecksPassed: boolean;
  certificationDigest: string;
}
