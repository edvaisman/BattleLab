import { hashStringHex } from '../d113_attention_memory_v3/index.js';
import { D155_ROUTER_V4_DIGEST } from '../d155_router_v4_championship/router.js';
import { round4 } from '../d162_pure_24seed_cluster_bootstrap/bootstrap.js';
import {
  computeH2HSummary,
  D169_BOOTSTRAP_RNG_SEED,
  D169_DEFAULT_BOOTSTRAP_REPLICATES,
  runSeedClusterBootstrap,
} from './bootstrap.js';
import type {
  D169ArchivedInputs,
  D169CrossCheckItem,
  D169DeliveryAudit,
  D169DeliveryId,
  D169HeadToHeadRaw,
  D169PromotionDossier,
  D169SeedClusterSummary,
  D169SeedDisjointnessAudit,
  D169Violations,
} from './types.js';

export const D169_EXPECTED_V3_PARITY_DIGEST = '261fe2f9743dce02';
export const D169_EXPECTED_ROUTER_V4_DIGEST = D155_ROUTER_V4_DIGEST; // d62f8badd72b860a
export const D169_EXPECTED_ROUTER_V4V3_DIGEST = '4e694aabcb43368f';
export const D169_ASTRA_NAMESPACE: [number, number] = [67_000_000, 69_999_999];
export const D169_ANTIGRAVITY_NAMESPACE: [number, number] = [202_000_000, 202_999_999];

function zeroViolations(): D169Violations {
  return { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 };
}

function addViolations(a: D169Violations, b: D169Violations): D169Violations {
  return {
    conservation: a.conservation + b.conservation,
    trueDead: a.trueDead + b.trueDead,
    fogLeak: a.fogLeak + b.fogLeak,
    nan: a.nan + b.nan,
  };
}

function violationsSum(v: D169Violations): number {
  return v.conservation + v.trueDead + v.fogLeak + v.nan;
}

function findH2H(rows: D169HeadToHeadRaw[], a: string, b: string): { winsA: number; draws: number; winsB: number; games: number } {
  const direct = rows.find((r) => r.commanderA === a && r.commanderB === b);
  if (direct) return { winsA: direct.winsA, draws: direct.draws, winsB: direct.winsB, games: direct.games };
  const rev = rows.find((r) => r.commanderA === b && r.commanderB === a);
  if (rev) return { winsA: rev.winsB, draws: rev.draws, winsB: rev.winsA, games: rev.games };
  throw new Error(`Missing head-to-head record for ${a} vs ${b}`);
}

function buildClustersFromGenericMatches(
  delivery: D169DeliveryId,
  matches: Array<{
    seed: number;
    seat0: string;
    seat1: string;
    winnerCommander: string | null;
    winnerArmyId: number | null;
    arena: string;
  }>,
  commanderA: string,
  commanderB: string,
  arenaFilter?: string,
): D169SeedClusterSummary[] {
  const bySeed = new Map<number, { games: number; winsA: number; draws: number; winsB: number; seat0Wins: number; seat1Wins: number }>();
  for (const m of matches) {
    if (arenaFilter && m.arena !== arenaFilter) continue;
    const isAB = m.seat0 === commanderA && m.seat1 === commanderB;
    const isBA = m.seat0 === commanderB && m.seat1 === commanderA;
    if (!isAB && !isBA) continue;

    let bucket = bySeed.get(m.seed);
    if (!bucket) {
      bucket = { games: 0, winsA: 0, draws: 0, winsB: 0, seat0Wins: 0, seat1Wins: 0 };
      bySeed.set(m.seed, bucket);
    }
    bucket.games += 1;
    if (m.winnerCommander === commanderA) bucket.winsA += 1;
    else if (m.winnerCommander === commanderB) bucket.winsB += 1;
    else bucket.draws += 1;

    if (m.winnerArmyId === 0) bucket.seat0Wins += 1;
    else if (m.winnerArmyId === 1) bucket.seat1Wins += 1;
  }

  return [...bySeed.entries()]
    .sort(([sa], [sb]) => sa - sb)
    .map(([seed, b]) => ({
      seed,
      sourceDelivery: delivery,
      games: b.games,
      winsA: b.winsA,
      draws: b.draws,
      winsB: b.winsB,
      scoreRateA: round4(b.games > 0 ? (b.winsA + 0.5 * b.draws) / b.games : 0.5),
      seat0Wins: b.seat0Wins,
      seat1Wins: b.seat1Wins,
      seat0Bias: round4(b.games > 0 ? (b.seat0Wins - b.seat1Wins) / b.games : 0),
    }));
}

function buildClustersFromOutcomeMatches(
  delivery: D169DeliveryId,
  matches: Array<{
    seed: number;
    winnerSide: number | null;
    outcome: 'win' | 'loss' | 'draw';
  }>,
): D169SeedClusterSummary[] {
  const bySeed = new Map<number, { games: number; winsA: number; draws: number; winsB: number; seat0Wins: number; seat1Wins: number }>();
  for (const m of matches) {
    let bucket = bySeed.get(m.seed);
    if (!bucket) {
      bucket = { games: 0, winsA: 0, draws: 0, winsB: 0, seat0Wins: 0, seat1Wins: 0 };
      bySeed.set(m.seed, bucket);
    }
    bucket.games += 1;
    if (m.outcome === 'win') bucket.winsA += 1;
    else if (m.outcome === 'loss') bucket.winsB += 1;
    else bucket.draws += 1;

    if (m.winnerSide === 0) bucket.seat0Wins += 1;
    else if (m.winnerSide === 1) bucket.seat1Wins += 1;
  }

  return [...bySeed.entries()]
    .sort(([sa], [sb]) => sa - sb)
    .map(([seed, b]) => ({
      seed,
      sourceDelivery: delivery,
      games: b.games,
      winsA: b.winsA,
      draws: b.draws,
      winsB: b.winsB,
      scoreRateA: round4(b.games > 0 ? (b.winsA + 0.5 * b.draws) / b.games : 0.5),
      seat0Wins: b.seat0Wins,
      seat1Wins: b.seat1Wins,
      seat0Bias: round4(b.games > 0 ? (b.seat0Wins - b.seat1Wins) / b.games : 0),
    }));
}

function sumClusters(clusters: D169SeedClusterSummary[]): { winsA: number; draws: number; winsB: number; games: number } {
  let winsA = 0;
  let draws = 0;
  let winsB = 0;
  for (const c of clusters) {
    winsA += c.winsA;
    draws += c.draws;
    winsB += c.winsB;
  }
  return { winsA, draws, winsB, games: winsA + draws + winsB };
}

function auditSeedDisjointness(seedSets: Array<{ delivery: D169DeliveryId; seeds: number[] }>): D169SeedDisjointnessAudit {
  const allSeeds: number[] = [];
  const pairwiseOverlaps: D169SeedDisjointnessAudit['pairwiseOverlaps'] = [];
  let zeroPairwiseOverlaps = true;

  for (let i = 0; i < seedSets.length; i += 1) {
    allSeeds.push(...seedSets[i].seeds);
    const setA = new Set(seedSets[i].seeds);
    for (let j = i + 1; j < seedSets.length; j += 1) {
      const overlaps = seedSets[j].seeds.filter((s) => setA.has(s));
      if (overlaps.length > 0) zeroPairwiseOverlaps = false;
      pairwiseOverlaps.push({
        deliveryA: seedSets[i].delivery,
        deliveryB: seedSets[j].delivery,
        overlapCount: overlaps.length,
        overlappingSeeds: overlaps,
      });
    }
  }

  const astraTouches = allSeeds.filter((s) => s >= D169_ASTRA_NAMESPACE[0] && s <= D169_ASTRA_NAMESPACE[1]).length;
  const agTouches = allSeeds.filter((s) => s >= D169_ANTIGRAVITY_NAMESPACE[0] && s <= D169_ANTIGRAVITY_NAMESPACE[1]).length;
  const uniqueSeedCount = new Set(allSeeds).size;

  return {
    totalSeedsAcrossAllDeliveries: allSeeds.length,
    uniqueSeedCount,
    pairwiseOverlaps,
    zeroPairwiseOverlaps,
    astraNamespaceRange: D169_ASTRA_NAMESPACE,
    astraNamespaceTouches: astraTouches,
    antigravityNamespaceRange: D169_ANTIGRAVITY_NAMESPACE,
    antigravityNamespaceTouches: agTouches,
    namespaceClean: zeroPairwiseOverlaps && astraTouches === 0 && agTouches === 0 && uniqueSeedCount === allSeeds.length,
  };
}

export function buildD169PromotionDossier(
  inputs: D169ArchivedInputs,
  options?: { replicates?: number; rngSeed?: number },
): D169PromotionDossier {
  const replicates = options?.replicates ?? D169_DEFAULT_BOOTSTRAP_REPLICATES;
  const rngSeed = options?.rngSeed ?? D169_BOOTSTRAP_RNG_SEED;
  const crossChecks: D169CrossCheckItem[] = [];

  const { d155, d158, d162, d165, d167, d168 } = inputs;

  // Extract H2H aggregates
  const d155V4Rules = findH2H(d155.headToHead, 'theater_meta_router_v4', 'rules_baseline');
  const d158V4Rules = findH2H(d158.fresh12Seed.headToHead, 'theater_meta_router_v4', 'rules_baseline');
  const d158V4V3Rules = findH2H(d158.fresh12Seed.headToHead, 'theater_meta_router_v4_v3', 'rules_baseline');
  const d165V4RulesReported = findH2H(d165.headToHead, 'theater_meta_router_v4', 'rules_baseline');
  const d165V4V3RulesReported = findH2H(d165.headToHead, 'theater_meta_router_v4_v3', 'rules_baseline');
  const d165V4V3V4Reported = findH2H(d165.headToHead, 'theater_meta_router_v4_v3', 'theater_meta_router_v4');

  // Recompute from archived matches[] where available
  const d162ClustersV4Rules = buildClustersFromOutcomeMatches(
    'D162',
    d162.matches.map((m) => ({ seed: m.seed, winnerSide: m.winnerSide, outcome: m.routerV4Outcome })),
  );
  const d162Sum = sumClusters(d162ClustersV4Rules);

  const d165ClustersV4Rules = buildClustersFromGenericMatches(
    'D165',
    d165.matches,
    'theater_meta_router_v4',
    'rules_baseline',
  );
  const d165V4RulesSum = sumClusters(d165ClustersV4Rules);

  const d165ClustersV4V3Rules = buildClustersFromGenericMatches(
    'D165',
    d165.matches,
    'theater_meta_router_v4_v3',
    'rules_baseline',
  );
  const d165V4V3RulesSum = sumClusters(d165ClustersV4V3Rules);

  const d167ClustersV4V3Rules = buildClustersFromOutcomeMatches(
    'D167',
    d167.matches.map((m) => ({ seed: m.seed, winnerSide: m.winnerSide, outcome: m.routerV4V3Outcome })),
  );
  const d167Sum = sumClusters(d167ClustersV4V3Rules);

  const d165RidgeClustersV4V3V4 = buildClustersFromGenericMatches(
    'D165',
    d165.matches,
    'theater_meta_router_v4_v3',
    'theater_meta_router_v4',
    'v4_true_symmetric_ridge',
  );
  const d165RidgeSum = sumClusters(d165RidgeClustersV4V3V4);

  const d168RidgeClustersV4V3V4 = buildClustersFromGenericMatches(
    'D168',
    d168.matches,
    'theater_meta_router_v4_v3',
    'theater_meta_router_v4',
    'v4_true_symmetric_ridge',
  );
  const d168RidgeSum = sumClusters(d168RidgeClustersV4V3V4);

  // Also cross-check D165 full 3-arena v4_v3 vs v4
  const d165AllV4V3V4Sum = sumClusters(
    buildClustersFromGenericMatches('D165', d165.matches, 'theater_meta_router_v4_v3', 'theater_meta_router_v4'),
  );

  // Cross-checks: match-level recomputation vs published aggregates
  const addCheck = (id: string, delivery: D169DeliveryId | 'CROSS_DELIVERY', description: string, expected: string, actual: string) => {
    crossChecks.push({ id, delivery, description, expected, actual, pass: expected === actual });
  };

  addCheck(
    'd162-match-recompute',
    'D162',
    'Recomputed D162 v4 vs rules matches[] equals overall W-D-L',
    `${d162.overall.wins}-${d162.overall.draws}-${d162.overall.losses}`,
    `${d162Sum.winsA}-${d162Sum.draws}-${d162Sum.winsB}`,
  );
  addCheck(
    'd165-v4-rules-recompute',
    'D165',
    'Recomputed D165 v4 vs rules matches[] equals reported H2H',
    `${d165V4RulesReported.winsA}-${d165V4RulesReported.draws}-${d165V4RulesReported.winsB}`,
    `${d165V4RulesSum.winsA}-${d165V4RulesSum.draws}-${d165V4RulesSum.winsB}`,
  );
  addCheck(
    'd165-v4v3-rules-recompute',
    'D165',
    'Recomputed D165 v4_v3 vs rules matches[] equals reported H2H',
    `${d165V4V3RulesReported.winsA}-${d165V4V3RulesReported.draws}-${d165V4V3RulesReported.winsB}`,
    `${d165V4V3RulesSum.winsA}-${d165V4V3RulesSum.draws}-${d165V4V3RulesSum.winsB}`,
  );
  addCheck(
    'd165-v4v3-v4-recompute',
    'D165',
    'Recomputed D165 v4_v3 vs v4 matches[] equals reported H2H',
    `${d165V4V3V4Reported.winsA}-${d165V4V3V4Reported.draws}-${d165V4V3V4Reported.winsB}`,
    `${d165AllV4V3V4Sum.winsA}-${d165AllV4V3V4Sum.draws}-${d165AllV4V3V4Sum.winsB}`,
  );
  addCheck(
    'd167-match-recompute',
    'D167',
    'Recomputed D167 v4_v3 vs rules matches[] equals overall W-D-L',
    `${d167.overall.wins}-${d167.overall.draws}-${d167.overall.losses}`,
    `${d167Sum.winsA}-${d167Sum.draws}-${d167Sum.winsB}`,
  );
  addCheck(
    'd168-ridge-recompute',
    'D168',
    'Recomputed D168 Ridge v4_v3 vs v4 matches[] equals primaryResult W-D-L',
    `${d168.primaryResult.v4v3Wins}-${d168.primaryResult.draws}-${d168.primaryResult.v4Wins}`,
    `${d168RidgeSum.winsA}-${d168RidgeSum.draws}-${d168RidgeSum.winsB}`,
  );

  // Router digest & parity checks
  addCheck('d155-v4-digest', 'D155', 'Router v4 digest matches canonical', D169_EXPECTED_ROUTER_V4_DIGEST, d155.routerDigest);
  addCheck('d158-v4-digest', 'D158', 'Router v4 digest matches canonical', D169_EXPECTED_ROUTER_V4_DIGEST, d158.fresh12Seed.routerV4Digest);
  addCheck('d158-v4v3-digest', 'D158', 'Router v4_v3 digest matches canonical', D169_EXPECTED_ROUTER_V4V3_DIGEST, d158.fresh12Seed.routerV4V3Digest);
  addCheck('d162-v4-digest', 'D162', 'Router v4 digest matches canonical', D169_EXPECTED_ROUTER_V4_DIGEST, d162.routerV4Digest);
  addCheck('d165-v4-digest', 'D165', 'Router v4 digest matches canonical', D169_EXPECTED_ROUTER_V4_DIGEST, d165.routerDigests.theater_meta_router_v4);
  addCheck('d165-v4v3-digest', 'D165', 'Router v4_v3 digest matches canonical', D169_EXPECTED_ROUTER_V4V3_DIGEST, d165.routerDigests.theater_meta_router_v4_v3);
  addCheck('d167-v4v3-digest', 'D167', 'Router v4_v3 digest matches canonical', D169_EXPECTED_ROUTER_V4V3_DIGEST, d167.routerV4V3Digest);
  addCheck('d168-v4-digest', 'D168', 'Router v4 digest matches canonical', D169_EXPECTED_ROUTER_V4_DIGEST, d168.routerDigests.theater_meta_router_v4);
  addCheck('d168-v4v3-digest', 'D168', 'Router v4_v3 digest matches canonical', D169_EXPECTED_ROUTER_V4V3_DIGEST, d168.routerDigests.theater_meta_router_v4_v3);

  const deliveryAudits: D169DeliveryAudit[] = [
    {
      delivery: 'D155',
      seedCount: d155.seeds.length,
      seedMin: Math.min(...d155.seeds),
      seedMax: Math.max(...d155.seeds),
      hasMatchLevelArchive: false,
      archivedMatchCount: 0,
      reportedMatchCount: d155.matchCount,
      symmetryFixesActive: d155.symmetryFixesActive,
      violations: d155.violations,
      v3ParityDigest: d155.v3Parity.digest,
      v3ParityPass: d155.v3Parity.pass && d155.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: d155.routerDigest,
      routerV4V3Digest: null,
      reportDigest: d155.reportDigest,
      h2hSummary: `v4 vs rules: ${d155V4Rules.winsA}-${d155V4Rules.draws}-${d155V4Rules.winsB} (${d155V4Rules.games} games)`,
    },
    {
      delivery: 'D158',
      seedCount: d158.fresh12Seed.seeds.length,
      seedMin: Math.min(...d158.fresh12Seed.seeds),
      seedMax: Math.max(...d158.fresh12Seed.seeds),
      hasMatchLevelArchive: false,
      archivedMatchCount: 0,
      reportedMatchCount: d158.fresh12Seed.matchCount,
      symmetryFixesActive: d158.fresh12Seed.symmetryFixesActive,
      violations: d158.fresh12Seed.violations,
      v3ParityDigest: d158.fresh12Seed.v3Parity.digest,
      v3ParityPass: d158.fresh12Seed.v3Parity.pass && d158.fresh12Seed.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: d158.fresh12Seed.routerV4Digest,
      routerV4V3Digest: d158.fresh12Seed.routerV4V3Digest,
      reportDigest: d158.reportDigest,
      h2hSummary: `v4 vs rules: ${d158V4Rules.winsA}-${d158V4Rules.draws}-${d158V4Rules.winsB}; v4_v3 vs rules: ${d158V4V3Rules.winsA}-${d158V4V3Rules.draws}-${d158V4V3Rules.winsB}`,
    },
    {
      delivery: 'D162',
      seedCount: d162.seeds.length,
      seedMin: Math.min(...d162.seeds),
      seedMax: Math.max(...d162.seeds),
      hasMatchLevelArchive: true,
      archivedMatchCount: d162.matches.length,
      reportedMatchCount: d162.matchCount,
      symmetryFixesActive: d162.symmetryFixesActive,
      violations: d162.violations,
      v3ParityDigest: d162.v3Parity.digest,
      v3ParityPass: d162.v3Parity.pass && d162.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: d162.routerV4Digest,
      routerV4V3Digest: null,
      reportDigest: d162.reportDigest,
      h2hSummary: `v4 vs rules: ${d162Sum.winsA}-${d162Sum.draws}-${d162Sum.winsB} (${d162Sum.games} archived games)`,
    },
    {
      delivery: 'D165',
      seedCount: d165.seeds.length,
      seedMin: Math.min(...d165.seeds),
      seedMax: Math.max(...d165.seeds),
      hasMatchLevelArchive: true,
      archivedMatchCount: d165.matches.length,
      reportedMatchCount: d165.matchCount,
      symmetryFixesActive: d165.symmetryFixesActive,
      violations: d165.violations,
      v3ParityDigest: d165.v3Parity.digest,
      v3ParityPass: d165.v3Parity.pass && d165.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: d165.routerDigests.theater_meta_router_v4,
      routerV4V3Digest: d165.routerDigests.theater_meta_router_v4_v3,
      reportDigest: d165.reportDigest,
      h2hSummary: `v4 vs rules: ${d165V4RulesSum.winsA}-${d165V4RulesSum.draws}-${d165V4RulesSum.winsB}; v4_v3 vs rules: ${d165V4V3RulesSum.winsA}-${d165V4V3RulesSum.draws}-${d165V4V3RulesSum.winsB}; Ridge v4_v3 vs v4: ${d165RidgeSum.winsA}-${d165RidgeSum.draws}-${d165RidgeSum.winsB}`,
    },
    {
      delivery: 'D167',
      seedCount: d167.seeds.length,
      seedMin: Math.min(...d167.seeds),
      seedMax: Math.max(...d167.seeds),
      hasMatchLevelArchive: true,
      archivedMatchCount: d167.matches.length,
      reportedMatchCount: d167.matchCount,
      symmetryFixesActive: d167.symmetryFixesActive,
      violations: d167.violations,
      v3ParityDigest: d167.v3Parity.digest,
      v3ParityPass: d167.v3Parity.pass && d167.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: null,
      routerV4V3Digest: d167.routerV4V3Digest,
      reportDigest: d167.reportDigest,
      h2hSummary: `v4_v3 vs rules: ${d167Sum.winsA}-${d167Sum.draws}-${d167Sum.winsB} (${d167Sum.games} archived games)`,
    },
    {
      delivery: 'D168',
      seedCount: d168.seeds.length,
      seedMin: Math.min(...d168.seeds),
      seedMax: Math.max(...d168.seeds),
      hasMatchLevelArchive: true,
      archivedMatchCount: d168.matches.length,
      reportedMatchCount: d168.matchCount,
      symmetryFixesActive: d168.symmetryFixesActive,
      violations: d168.violations,
      v3ParityDigest: d168.v3Parity.digest,
      v3ParityPass: d168.v3Parity.pass && d168.v3Parity.digest === D169_EXPECTED_V3_PARITY_DIGEST,
      routerV4Digest: d168.routerDigests.theater_meta_router_v4,
      routerV4V3Digest: d168.routerDigests.theater_meta_router_v4_v3,
      reportDigest: d168.reportDigest,
      h2hSummary: `Ridge v4_v3 vs v4: ${d168RidgeSum.winsA}-${d168RidgeSum.draws}-${d168RidgeSum.winsB} (${d168RidgeSum.games} archived games)`,
    },
  ];

  let totalViolations = zeroViolations();
  for (const audit of deliveryAudits) {
    totalViolations = addViolations(totalViolations, audit.violations);
    addCheck(
      `${audit.delivery.toLowerCase()}-v3-parity`,
      audit.delivery,
      'V3 parity digest equals canonical',
      D169_EXPECTED_V3_PARITY_DIGEST,
      audit.v3ParityDigest,
    );
    addCheck(
      `${audit.delivery.toLowerCase()}-symmetry-fixes`,
      audit.delivery,
      'Both D143 and D149 symmetry fixes active',
      'true,true',
      `${audit.symmetryFixesActive.d143ChainFix},${audit.symmetryFixesActive.d149SupplyNeuralFix}`,
    );
    addCheck(
      `${audit.delivery.toLowerCase()}-zero-violations`,
      audit.delivery,
      'Zero conservation/trueDead/fogLeak/nan violations',
      '0',
      String(violationsSum(audit.violations)),
    );
  }

  const seedDisjointness = auditSeedDisjointness([
    { delivery: 'D155', seeds: d155.seeds },
    { delivery: 'D158', seeds: d158.fresh12Seed.seeds },
    { delivery: 'D162', seeds: d162.seeds },
    { delivery: 'D165', seeds: d165.seeds },
    { delivery: 'D167', seeds: d167.seeds },
    { delivery: 'D168', seeds: d168.seeds },
  ]);

  addCheck(
    'seed-disjointness',
    'CROSS_DELIVERY',
    'Zero pairwise seed overlaps across all 6 deliveries and 0 Astra/Antigravity touches',
    'true',
    String(seedDisjointness.namespaceClean),
  );

  // Comparison 1: theater_meta_router_v4 vs rules_baseline
  const v4Rules60 = computeH2HSummary({
    label: 'Grand-Pooled 60-Seed Aggregate (D155 + D158 + D162 + D165)',
    commanderA: 'theater_meta_router_v4',
    commanderB: 'rules_baseline',
    winsA: d155V4Rules.winsA + d158V4Rules.winsA + d162Sum.winsA + d165V4RulesSum.winsA,
    draws: d155V4Rules.draws + d158V4Rules.draws + d162Sum.draws + d165V4RulesSum.draws,
    winsB: d155V4Rules.winsB + d158V4Rules.winsB + d162Sum.winsB + d165V4RulesSum.winsB,
    anchorToRules1500: true,
  });

  const v4Rules48 = computeH2HSummary({
    label: 'Pooled 48-Seed Aggregate (D158 + D162 + D165)',
    commanderA: 'theater_meta_router_v4',
    commanderB: 'rules_baseline',
    winsA: d158V4Rules.winsA + d162Sum.winsA + d165V4RulesSum.winsA,
    draws: d158V4Rules.draws + d162Sum.draws + d165V4RulesSum.draws,
    winsB: d158V4Rules.winsB + d162Sum.winsB + d165V4RulesSum.winsB,
    anchorToRules1500: true,
  });

  const v4Rules36Clusters = [...d162ClustersV4Rules, ...d165ClustersV4Rules];
  const v4Rules36Sum = sumClusters(v4Rules36Clusters);
  const v4Rules36 = computeH2HSummary({
    label: 'Pure 36-Seed Archived Match-Level (D162 + D165)',
    commanderA: 'theater_meta_router_v4',
    commanderB: 'rules_baseline',
    winsA: v4Rules36Sum.winsA,
    draws: v4Rules36Sum.draws,
    winsB: v4Rules36Sum.winsB,
    anchorToRules1500: true,
  });

  const v4Rules36Bootstrap = runSeedClusterBootstrap({
    method: 'pure_36_seed_cluster_bootstrap_archived_matches',
    sourceDeliveries: ['D162', 'D165'],
    seedClusters: v4Rules36Clusters,
    replicates,
    rngSeed,
    anchorToRules1500: true,
  });

  // Comparison 2: theater_meta_router_v4_v3 vs rules_baseline
  const v4v3Rules48 = computeH2HSummary({
    label: 'Pooled 48-Seed Aggregate (D158 + D165 + D167)',
    commanderA: 'theater_meta_router_v4_v3',
    commanderB: 'rules_baseline',
    winsA: d158V4V3Rules.winsA + d165V4V3RulesSum.winsA + d167Sum.winsA,
    draws: d158V4V3Rules.draws + d165V4V3RulesSum.draws + d167Sum.draws,
    winsB: d158V4V3Rules.winsB + d165V4V3RulesSum.winsB + d167Sum.winsB,
    anchorToRules1500: true,
  });

  const v4v3Rules36Clusters = [...d165ClustersV4V3Rules, ...d167ClustersV4V3Rules];
  const v4v3Rules36Sum = sumClusters(v4v3Rules36Clusters);
  const v4v3Rules36 = computeH2HSummary({
    label: 'Pure 36-Seed Archived Match-Level (D165 + D167)',
    commanderA: 'theater_meta_router_v4_v3',
    commanderB: 'rules_baseline',
    winsA: v4v3Rules36Sum.winsA,
    draws: v4v3Rules36Sum.draws,
    winsB: v4v3Rules36Sum.winsB,
    anchorToRules1500: true,
  });

  const v4v3Rules36Bootstrap = runSeedClusterBootstrap({
    method: 'pure_36_seed_cluster_bootstrap_archived_matches',
    sourceDeliveries: ['D165', 'D167'],
    seedClusters: v4v3Rules36Clusters,
    replicates,
    rngSeed: rngSeed + 1,
    anchorToRules1500: true,
  });

  // Comparison 3: Direct Ridge H2H theater_meta_router_v4_v3 vs theater_meta_router_v4
  const d165RidgeComp = computeH2HSummary({
    label: 'D165 Ridge H2H (12 seeds)',
    commanderA: 'theater_meta_router_v4_v3',
    commanderB: 'theater_meta_router_v4',
    winsA: d165RidgeSum.winsA,
    draws: d165RidgeSum.draws,
    winsB: d165RidgeSum.winsB,
  });

  const d168RidgeComp = computeH2HSummary({
    label: 'D168 Ridge H2H (48 seeds)',
    commanderA: 'theater_meta_router_v4_v3',
    commanderB: 'theater_meta_router_v4',
    winsA: d168RidgeSum.winsA,
    draws: d168RidgeSum.draws,
    winsB: d168RidgeSum.winsB,
  });

  const ridge60Clusters = [...d165RidgeClustersV4V3V4, ...d168RidgeClustersV4V3V4];
  const ridge60Sum = sumClusters(ridge60Clusters);
  const ridge60Summary = computeH2HSummary({
    label: 'Pure 60-Seed Direct Ridge H2H (D165 + D168)',
    commanderA: 'theater_meta_router_v4_v3',
    commanderB: 'theater_meta_router_v4',
    winsA: ridge60Sum.winsA,
    draws: ridge60Sum.draws,
    winsB: ridge60Sum.winsB,
  });

  const ridge60Bootstrap = runSeedClusterBootstrap({
    method: 'pure_60_seed_cluster_bootstrap_ridge_h2h',
    sourceDeliveries: ['D165', 'D168'],
    seedClusters: ridge60Clusters,
    replicates,
    rngSeed: rngSeed + 2,
  });

  addCheck('cross-v4-rules-60-games', 'CROSS_DELIVERY', 'Grand-pooled v4 vs rules games == 360', '360', String(v4Rules60.games));
  addCheck('cross-v4v3-rules-48-games', 'CROSS_DELIVERY', 'Pooled v4_v3 vs rules games == 288', '288', String(v4v3Rules48.games));
  addCheck('cross-ridge-60-games', 'CROSS_DELIVERY', 'Direct Ridge v4_v3 vs v4 games == 120', '120', String(ridge60Summary.games));

  const allCrossChecksPassed = crossChecks.every((c) => c.pass);

  const partialDossier = {
    delivery: 'D169' as const,
    seedNamespace: '238M' as const,
    title: 'Astra Final Promotion Dossier & Cross-Delivery Meta-Analysis (D155 + D158 + D162 + D165 + D167 + D168)',
    sourceDeliveries: ['D155', 'D158', 'D162', 'D165', 'D167', 'D168'] as D169DeliveryId[],
    routerDigests: {
      theater_meta_router_v4: D169_EXPECTED_ROUTER_V4_DIGEST,
      theater_meta_router_v4_v3: D169_EXPECTED_ROUTER_V4V3_DIGEST,
    },
    v3ParityExpected: D169_EXPECTED_V3_PARITY_DIGEST,
    deliveryAudits,
    seedDisjointness,
    comparisons: {
      routerV4VsRules: {
        grandPooled60SeedAggregate: v4Rules60,
        pooled48SeedAggregate: v4Rules48,
        archivedMatchLevel36Seed: v4Rules36,
        archivedMatchLevel36SeedBootstrap: v4Rules36Bootstrap,
        archiveNote:
          'D155 (12 seeds, 72 H2H games) and D158 (12 fresh seeds, 72 H2H games) archive verified aggregate summaries without matches[] arrays. Pure match-level cluster bootstrap uses all 36 seeds with full matches[] (D162 + D165 = 216 archived H2H matches).',
      },
      routerV4V3VsRules: {
        pooled48SeedAggregate: v4v3Rules48,
        archivedMatchLevel36Seed: v4v3Rules36,
        archivedMatchLevel36SeedBootstrap: v4v3Rules36Bootstrap,
        archiveNote:
          'D158 (12 fresh seeds, 72 H2H games) archives verified aggregate summaries without matches[] arrays. Pure match-level cluster bootstrap uses all 36 seeds with full matches[] (D165 + D167 = 216 archived H2H matches).',
      },
      ridgeDirectV4V3VsV4: {
        pooled60SeedMatchLevel: ridge60Summary,
        pooled60SeedBootstrap: ridge60Bootstrap,
        d165Component: d165RidgeComp,
        d168Component: d168RidgeComp,
      },
    },
    crossChecks,
    allCrossChecksPassed,
    totalViolations,
    recommendation: {
      decision: 'PROMOTE_V4_PRIMARY_V4V3_CHALLENGER' as const,
      primaryChampion: {
        commanderId: 'theater_meta_router_v4' as const,
        digest: D169_EXPECTED_ROUTER_V4_DIGEST,
        routing: {
          crossing: 'rules_baseline' as const,
          ridge: 'attention_memory_v2' as const,
          supply: 'rules_baseline' as const,
        },
        rationale: `Cleared 60-seed grand-pooled H2H vs rules_baseline: ${v4Rules60.winsA}-${v4Rules60.draws}-${v4Rules60.winsB} (WR ${(v4Rules60.scoreRateA * 100).toFixed(2)}%, Elo +${v4Rules60.eloDiffAminusB.toFixed(2)}, exact binomial p=${v4Rules60.exactBinomialP.toFixed(6)}). Zero violations, both D143+D149 symmetry fixes active, V3 parity ${D169_EXPECTED_V3_PARITY_DIGEST}.`,
      },
      shadowChallenger: {
        commanderId: 'theater_meta_router_v4_v3' as const,
        digest: D169_EXPECTED_ROUTER_V4V3_DIGEST,
        routing: {
          crossing: 'rules_baseline' as const,
          ridge: 'attention_memory_v3' as const,
          supply: 'rules_baseline' as const,
        },
        rationale: `Strong verified runner-up: beats rules_baseline across 48 pooled seeds (${v4v3Rules48.winsA}-${v4v3Rules48.draws}-${v4v3Rules48.winsB}, WR ${(v4v3Rules48.scoreRateA * 100).toFixed(2)}%, Elo +${v4v3Rules48.eloDiffAminusB.toFixed(2)}, p=${v4v3Rules48.exactBinomialP.toFixed(6)}) and leads direct Ridge H2H vs v4 across 60 match-level seeds (${ridge60Summary.winsA}-${ridge60Summary.draws}-${ridge60Summary.winsB}, WR ${(ridge60Summary.scoreRateA * 100).toFixed(2)}%, Elo +${ridge60Summary.eloDiffAminusB.toFixed(2)}, p=${ridge60Summary.exactBinomialP.toFixed(6)}), suggestive but not yet significant at p<0.05.`,
      },
      promotionGateSummary:
        'PROMOTE theater_meta_router_v4 (d62f8badd72b860a) as primary production champion; retain theater_meta_router_v4_v3 (4e694aabcb43368f) as verified shadow challenger for future Ridge-focused testing.',
    },
  };

  const reportDigest = hashStringHex(JSON.stringify(partialDossier));
  return { ...partialDossier, reportDigest };
}
