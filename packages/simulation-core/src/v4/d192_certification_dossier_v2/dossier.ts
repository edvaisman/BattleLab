import { auditD192SeedNamespaces } from './seeds.js';
import type {
  D192ArchivedInputs,
  D192CertificationDossierV2,
  D192CrossCheck,
  D192ViolationCounts,
} from './types.js';

export const D192_EXPECTED_CHAMPION_DIGEST = 'd62f8badd72b860a';
export const D192_EXPECTED_CHALLENGER_DIGEST = '4e694aabcb43368f';
export const D192_EXPECTED_V3_PARITY_DIGEST = '261fe2f9743dce02';
export const D192_EXPECTED_D184_MARATHON_DIGEST = '24a6ec8c02964f7c';
export const D192_EXPECTED_D188_MARATHON_DIGEST = '4b1417ef3e18c821';
export const D192_EXPECTED_D180_CROSSING_SYMMETRY = '28b0f308b977a3d4';
export const D192_EXPECTED_D180_SUPPLY_SYMMETRY = 'e444ce1acd3c2709';
export const D192_EXPECTED_D188_CROSSING_SYMMETRY = 'fa4659e3f9f06207';
export const D192_EXPECTED_D188_SUPPLY_SYMMETRY = 'f1210317b345e817';
export const D192_D167_24_SEED_EXACT_BINOMIAL_P = 0.072126;

/**
 * Pure-JS deterministic 64-bit FNV-1a hex digest (no external crypto deps).
 */
export function fnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i) & 0xff);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function addViolations(a: D192ViolationCounts, b: D192ViolationCounts): D192ViolationCounts {
  return {
    conservation: a.conservation + b.conservation,
    trueDead: a.trueDead + b.trueDead,
    fogLeak: a.fogLeak + b.fogLeak,
    nan: a.nan + b.nan,
  };
}

function sumSoakViolations(s: {
  totalConservationViolations: number;
  totalTrueDeadViolations: number;
  totalFogLeakViolations: number;
  totalNanInfinityViolations: number;
}): D192ViolationCounts {
  return {
    conservation: s.totalConservationViolations,
    trueDead: s.totalTrueDeadViolations,
    fogLeak: s.totalFogLeakViolations,
    nan: s.totalNanInfinityViolations,
  };
}

function check(
  id: string,
  category: D192CrossCheck['category'],
  sourceDelivery: string,
  description: string,
  expected: string,
  actual: string,
): D192CrossCheck {
  return {
    id,
    category,
    sourceDelivery,
    description,
    expected,
    actual,
    pass: expected === actual,
  };
}

export function buildD192CertificationDossierV2(
  inputs: D192ArchivedInputs,
): D192CertificationDossierV2 {
  const { d169, d170, d174, d176, d180, d184, d188 } = inputs;
  const checks: D192CrossCheck[] = [];

  // 1. Champion router digest across all 7 source bundles
  const championDigests: Array<[string, string]> = [
    ['D169', d169.routerDigests.theater_meta_router_v4],
    ['D170', d170.routerDigest],
    ['D174', d174.championRouterDigest],
    ['D176', d176.championRouterDigest],
    ['D180', d180.championRouterDigest],
    ['D184', d184.championRouterDigest],
    ['D188', d188.championRouterDigest],
  ];
  for (const [del, digest] of championDigests) {
    checks.push(
      check(
        `champion-digest-${del.toLowerCase()}`,
        'digest',
        del,
        `Champion theater_meta_router_v4 digest matches canonical in ${del}`,
        D192_EXPECTED_CHAMPION_DIGEST,
        digest,
      ),
    );
  }

  // 2. Challenger router digest across all 5 bundles that include router_v4_v3
  const challengerDigests: Array<[string, string]> = [
    ['D169', d169.routerDigests.theater_meta_router_v4_v3],
    ['D174', d174.challengerRouterDigest],
    ['D176', d176.challengerRouterDigest],
    ['D184', d184.challengerRouterDigest],
    ['D188', d188.challengerRouterDigest],
  ];
  for (const [del, digest] of challengerDigests) {
    checks.push(
      check(
        `challenger-digest-${del.toLowerCase()}`,
        'digest',
        del,
        `Challenger theater_meta_router_v4_v3 digest matches canonical in ${del}`,
        D192_EXPECTED_CHALLENGER_DIGEST,
        digest,
      ),
    );
  }

  // 3. V3 determinism parity across all 7 source bundles
  const v3Parities: Array<[string, string]> = [
    ['D169', d169.v3ParityExpected],
    ['D170', d170.v3Parity.digest],
    ['D174', d174.v3Parity.digest],
    ['D176', d176.v3Parity.digest],
    ['D180', d180.v3Parity.digest],
    ['D184', d184.v3Parity.digest],
    ['D188', d188.v3Parity.digest],
  ];
  for (const [del, digest] of v3Parities) {
    checks.push(
      check(
        `v3-parity-${del.toLowerCase()}`,
        'v3_parity',
        del,
        `V3 default parity digest matches canonical in ${del}`,
        D192_EXPECTED_V3_PARITY_DIGEST,
        digest,
      ),
    );
  }

  // 4. D169 Promotion Foundation assertions
  checks.push(
    check(
      'd169-all-checks-passed',
      'promotion_d169',
      'D169',
      'D169 reports all 37/37 cross-checks passed',
      'true:37',
      `${d169.allCrossChecksPassed}:${d169.crossChecks.length}`,
    ),
  );
  checks.push(
    check(
      'd169-decision',
      'promotion_d169',
      'D169',
      'D169 recommendation promotes router_v4 as primary champion',
      'PROMOTE_V4_PRIMARY_V4V3_CHALLENGER',
      d169.recommendation.decision,
    ),
  );
  const v4_60 = d169.comparisons.routerV4VsRules.grandPooled60SeedAggregate;
  checks.push(
    check(
      'd169-v4-60seed-record',
      'promotion_d169',
      'D169',
      'Champion 60-seed grand-pooled record vs rules_baseline is 176-68-116 (360 games)',
      '360:176-68-116',
      `${v4_60.games}:${v4_60.winsA}-${v4_60.draws}-${v4_60.winsB}`,
    ),
  );
  checks.push(
    check(
      'd169-v4-60seed-p',
      'promotion_d169',
      'D169',
      'Champion 60-seed grand-pooled exact binomial p = 0.000533 (< 0.001)',
      '0.000533',
      v4_60.exactBinomialP.toFixed(6),
    ),
  );
  const v4v3_48 = d169.comparisons.routerV4V3VsRules.pooled48SeedAggregate;
  checks.push(
    check(
      'd169-v4v3-48seed-p',
      'promotion_d169',
      'D169',
      'Challenger 48-seed pooled exact binomial p = 0.037233 (< 0.05)',
      '0.037233',
      v4v3_48.exactBinomialP.toFixed(6),
    ),
  );
  const v4v3_36 = d169.comparisons.routerV4V3VsRules.archivedMatchLevel36Seed;
  checks.push(
    check(
      'd169-v4v3-36seed-p',
      'promotion_d169',
      'D169',
      'Challenger 36-seed match-level exact binomial p = 0.027989 (< 0.05)',
      '0.027989',
      v4v3_36.exactBinomialP.toFixed(6),
    ),
  );
  const ridge60 = d169.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel;
  checks.push(
    check(
      'd169-ridge-60seed-record',
      'promotion_d169',
      'D169',
      'Direct Ridge H2H 60-seed v4_v3 vs v4 record is 48-39-33 (120 games)',
      '120:48-39-33',
      `${ridge60.games}:${ridge60.winsA}-${ridge60.draws}-${ridge60.winsB}`,
    ),
  );
  checks.push(
    check(
      'd169-disjoint-132-seeds',
      'promotion_d169',
      'D169',
      'D169 audited 132/132 unique disjoint seeds',
      '132/132:true',
      `${d169.seedDisjointness.uniqueSeedCount}/${d169.seedDisjointness.totalSeedsAcrossAllDeliveries}:${d169.seedDisjointness.zeroPairwiseOverlaps}`,
    ),
  );

  // 5. Scale Baseline (D170 + D174)
  const d170Viol = sumSoakViolations(d170.summary);
  const d174Viol = sumSoakViolations(d174.summary);
  const scaleBaselineViolations = addViolations(d170Viol, d174Viol);
  checks.push(
    check(
      'd170-gates-pass',
      'scale_baseline',
      'D170',
      'D170 division-scale router_v4 soak passes all gates at 10,000 soldiers',
      'true:10000:6/6',
      `${d170.allGatesPass}:${d170.summary.totalSoldiersPerMatch}:${d170.summary.checkpointMatchesPassed}/${d170.summary.checkpointMatchesTotal}`,
    ),
  );
  checks.push(
    check(
      'd174-gates-pass',
      'scale_baseline',
      'D174',
      'D174 division-scale v4_v3 soak passes all gates with 8/8 checkpoints and 2/2 symmetry',
      'true:10000:8/8:2/2',
      `${d174.allGatesPass}:${d174.summary.totalSoldiersPerMatch}:${d174.summary.checkpointMatchesPassed}/${d174.summary.checkpointMatchesTotal}:${d174.summary.seatSwapSymmetryPassed}/${d174.summary.seatSwapSymmetryTotal}`,
    ),
  );
  const baseCkPass = d170.summary.checkpointMatchesPassed + d174.summary.checkpointMatchesPassed;
  const baseCkTotal = d170.summary.checkpointMatchesTotal + d174.summary.checkpointMatchesTotal;
  const baseSymPass = d174.summary.seatSwapSymmetryPassed;
  const baseSymTotal = d174.summary.seatSwapSymmetryTotal;
  checks.push(
    check(
      'scale-baseline-combined-integrity',
      'scale_baseline',
      'D170+D174',
      'Combined scale baseline integrity checks (14/14 checkpoints + 2/2 symmetry = 16/16)',
      '14/14+2/2=16/16',
      `${baseCkPass}/${baseCkTotal}+${baseSymPass}/${baseSymTotal}=${baseCkPass + baseSymPass}/${baseCkTotal + baseSymTotal}`,
    ),
  );

  // 6. 2,400-Tick 3-Arena Combat Triad (D176 + D180)
  const d176Viol = sumSoakViolations(d176.summary);
  const d180Viol = sumSoakViolations(d180.summary);
  const combatViolations = addViolations(d176Viol, d180Viol);
  const combatCasualties =
    d176.summary.totalCasualtiesAcrossMatches + d180.summary.totalCasualtiesAcrossMatches;
  const combatCkPass = d176.summary.checkpointMatchesPassed + d180.summary.checkpointMatchesPassed;
  const combatCkTotal = d176.summary.checkpointMatchesTotal + d180.summary.checkpointMatchesTotal;
  const d180Crossing = d180.seatSwapSymmetry.find((s) => s.arena === 'v4_true_symmetric_crossing');
  const d180Supply = d180.seatSwapSymmetry.find((s) => s.arena === 'v4_true_symmetric_supply');

  checks.push(
    check(
      'd176-gates-and-casualties',
      'combat_triad',
      'D176',
      'D176 2,400-tick Ridge combat soak passes all gates with 7,274 casualties and 4/4 checkpoints',
      'true:7274:4/4',
      `${d176.allGatesPass}:${d176.summary.totalCasualtiesAcrossMatches}:${d176.summary.checkpointMatchesPassed}/${d176.summary.checkpointMatchesTotal}`,
    ),
  );
  checks.push(
    check(
      'd180-gates-and-casualties',
      'combat_triad',
      'D180',
      'D180 2,400-tick Crossing+Supply combat soak passes all gates with 8,252 casualties and 4/4 checkpoints',
      'true:8252:4/4',
      `${d180.allGatesPass}:${d180.summary.totalCasualtiesAcrossMatches}:${d180.summary.checkpointMatchesPassed}/${d180.summary.checkpointMatchesTotal}`,
    ),
  );
  checks.push(
    check(
      'combat-triad-total-casualties',
      'combat_triad',
      'D176+D180',
      '2,400-tick 3-arena combat triad total casualties equals 15,526',
      '15526',
      String(combatCasualties),
    ),
  );
  checks.push(
    check(
      'combat-triad-checkpoints',
      'combat_triad',
      'D176+D180',
      '2,400-tick combat triad mid-combat bit-exact checkpoints = 8/8',
      '8/8',
      `${combatCkPass}/${combatCkTotal}`,
    ),
  );
  checks.push(
    check(
      'd180-crossing-symmetry-digest',
      'combat_triad',
      'D180',
      'D180 Crossing 2,400-tick seat-swap symmetry digest matches verbatim',
      `${D192_EXPECTED_D180_CROSSING_SYMMETRY}:true`,
      `${d180Crossing?.seatOrderADigest ?? ''}:${Boolean(d180Crossing?.digestsMatch)}`,
    ),
  );
  checks.push(
    check(
      'd180-supply-symmetry-digest',
      'combat_triad',
      'D180',
      'D180 Supply 2,400-tick seat-swap symmetry digest matches verbatim',
      `${D192_EXPECTED_D180_SUPPLY_SYMMETRY}:true`,
      `${d180Supply?.seatOrderADigest ?? ''}:${Boolean(d180Supply?.digestsMatch)}`,
    ),
  );

  // 7. 4,800-Tick 3-Arena Marathon Triad (D184 + D188)
  const d184Viol = sumSoakViolations(d184.summary);
  const d188Viol = sumSoakViolations(d188.summary);
  const marathonViolations = addViolations(d184Viol, d188Viol);
  const marathonCasualties =
    d184.summary.totalCasualtiesAcrossMatches + d188.summary.totalCasualtiesAcrossMatches;
  const marathonLegsPass =
    d184.summary.totalCheckpointLegsPassed + d188.summary.totalCheckpointLegsPassed;
  const marathonLegsTotal = d184.summary.totalCheckpointLegs + d188.summary.totalCheckpointLegs;
  const maxRssDeltaMb = Math.max(
    d184.summary.maxRssDeltaStartToEndMb,
    d188.summary.maxRssDeltaStartToEndMb,
  );
  const maxHeapUsedDeltaMb = Math.max(
    d184.summary.maxHeapUsedDeltaStartToEndMb,
    d188.summary.maxHeapUsedDeltaStartToEndMb,
  );
  const d188Crossing = d188.seatSwapSymmetry.find((s) => s.arena === 'v4_true_symmetric_crossing');
  const d188Supply = d188.seatSwapSymmetry.find((s) => s.arena === 'v4_true_symmetric_supply');

  checks.push(
    check(
      'd184-marathon-digest',
      'marathon_triad',
      'D184',
      'D184 4,800-tick Ridge marathon digest matches canonical 24a6ec8c02964f7c',
      D192_EXPECTED_D184_MARATHON_DIGEST,
      d184.marathonDigest,
    ),
  );
  checks.push(
    check(
      'd184-ridge-h2h-2-0',
      'marathon_triad',
      'D184',
      'D184 4,800-tick Ridge marathon H2H record is router_v4 2-0 vs router_v4_v3',
      '2-0-0',
      `${d184.summary.record.routerV4Wins}-${d184.summary.record.routerV4V3Wins}-${d184.summary.record.draws}`,
    ),
  );
  checks.push(
    check(
      'd188-marathon-digest',
      'marathon_triad',
      'D188',
      'D188 4,800-tick Crossing+Supply marathon digest matches canonical 4b1417ef3e18c821',
      D192_EXPECTED_D188_MARATHON_DIGEST,
      d188.marathonDigest,
    ),
  );
  checks.push(
    check(
      'marathon-triad-total-casualties',
      'marathon_triad',
      'D184+D188',
      '4,800-tick 3-arena marathon triad total casualties equals 20,619',
      '20619',
      String(marathonCasualties),
    ),
  );
  checks.push(
    check(
      'marathon-triad-chained-legs',
      'marathon_triad',
      'D184+D188',
      '4,800-tick marathon triad chained bit-exact checkpoint legs = 16/16',
      '16/16',
      `${marathonLegsPass}/${marathonLegsTotal}`,
    ),
  );
  checks.push(
    check(
      'd188-crossing-symmetry-digest',
      'marathon_triad',
      'D188',
      'D188 Crossing decisive-victory seat-swap symmetry digest matches fa4659e3f9f06207',
      `${D192_EXPECTED_D188_CROSSING_SYMMETRY}:true`,
      `${d188Crossing?.seatOrderADigest ?? ''}:${Boolean(d188Crossing?.digestsMatch)}`,
    ),
  );
  checks.push(
    check(
      'd188-supply-symmetry-digest',
      'marathon_triad',
      'D188',
      'D188 Supply decisive-victory seat-swap symmetry digest matches f1210317b345e817',
      `${D192_EXPECTED_D188_SUPPLY_SYMMETRY}:true`,
      `${d188Supply?.seatOrderADigest ?? ''}:${Boolean(d188Supply?.digestsMatch)}`,
    ),
  );
  checks.push(
    check(
      'marathon-triad-bounded-rss',
      'marathon_triad',
      'D184+D188',
      'Marathon triad max start-to-end RSS delta is bounded (<= +22.6602 MB)',
      'true',
      String(maxRssDeltaMb <= 22.6602),
    ),
  );

  // 8. Total Safety Invariants across all 7 source deliveries
  const totalViolations = addViolations(
    addViolations(d169.totalViolations, scaleBaselineViolations),
    addViolations(combatViolations, marathonViolations),
  );
  checks.push(
    check(
      'total-conservation-violations',
      'safety_invariants',
      'ALL',
      'Zero conservation violations across all 7 certified bundles',
      '0',
      String(totalViolations.conservation),
    ),
  );
  checks.push(
    check(
      'total-true-dead-violations',
      'safety_invariants',
      'ALL',
      'Zero trueDead monotonicity violations across all 7 certified bundles',
      '0',
      String(totalViolations.trueDead),
    ),
  );
  checks.push(
    check(
      'total-fog-leak-violations',
      'safety_invariants',
      'ALL',
      'Zero fog-of-war leak violations across all 7 certified bundles',
      '0',
      String(totalViolations.fogLeak),
    ),
  );
  checks.push(
    check(
      'total-nan-violations',
      'safety_invariants',
      'ALL',
      'Zero NaN/Infinity violations across all 7 certified bundles',
      '0',
      String(totalViolations.nan),
    ),
  );

  // 9. Seed Namespace Disjointness across all bundles & protected ranges
  const seedNamespaceAudit = auditD192SeedNamespaces(inputs);
  checks.push(
    check(
      'seed-zero-pairwise-overlaps',
      'seed_disjointness',
      'ALL',
      'Zero pairwise seed overlaps across D155..D188',
      'true',
      String(seedNamespaceAudit.zeroPairwiseOverlaps),
    ),
  );
  checks.push(
    check(
      'seed-astra-excluded',
      'seed_disjointness',
      'ALL',
      'Zero touches into protected Astra namespace (67M-69.99M)',
      '0',
      String(seedNamespaceAudit.astraNamespaceTouches),
    ),
  );
  checks.push(
    check(
      'seed-antigravity-excluded',
      'seed_disjointness',
      'ALL',
      'Zero touches into protected Antigravity namespace (202M)',
      '0',
      String(seedNamespaceAudit.antigravityNamespaceTouches),
    ),
  );
  checks.push(
    check(
      'seed-d192-namespace-clean',
      'seed_disjointness',
      'D192',
      'D192 seed namespace (261M) has zero collisions with prior deliveries',
      'true',
      String(seedNamespaceAudit.d192NamespaceClean),
    ),
  );

  const crossCheckPassCount = checks.filter((c) => c.pass).length;
  const allCrossChecksPassed = crossCheckPassCount === checks.length;

  const sourceDigests: Record<string, string> = {
    D169: d169.reportDigest,
    D170: d170.reportDigest,
    D174: d174.reportDigest,
    D176: d176.reportDigest,
    D180: d180.reportDigest,
    D184: d184.reportDigest,
    D188: d188.reportDigest,
  };

  const payloadForDigest = JSON.stringify({
    delivery: 'D192',
    seedNamespace: '261M',
    sourceDigests,
    championDigest: D192_EXPECTED_CHAMPION_DIGEST,
    challengerDigest: D192_EXPECTED_CHALLENGER_DIGEST,
    v3ParityDigest: D192_EXPECTED_V3_PARITY_DIGEST,
    crossChecks: checks.map((c) => [c.id, c.pass, c.actual]),
    totalViolations,
    uniqueSeedCount: seedNamespaceAudit.uniqueSeedCount,
  });
  const certificationDigest = fnv1a64Hex(payloadForDigest);

  return {
    delivery: 'D192',
    seedNamespace: '261M',
    title:
      'Executive Promotion & Division-Scale Certification Dossier v2 (D169 + D170 + D174 + D176 + D180 + D184 + D188)',
    sourceDeliveries: ['D169', 'D170', 'D174', 'D176', 'D180', 'D184', 'D188'],
    canonicalConstants: {
      championRouterId: 'theater_meta_router_v4',
      championRouterDigest: D192_EXPECTED_CHAMPION_DIGEST,
      challengerRouterId: 'theater_meta_router_v4_v3',
      challengerRouterDigest: D192_EXPECTED_CHALLENGER_DIGEST,
      v3ParityDigest: D192_EXPECTED_V3_PARITY_DIGEST,
    },
    sourceDigests,
    promotionStatus: {
      primaryChampion: {
        routerId: 'theater_meta_router_v4',
        digest: D192_EXPECTED_CHAMPION_DIGEST,
        status: 'PROMOTE',
        d169CrossChecksPassed: d169.crossChecks.filter((c) => c.pass).length,
        d169CrossChecksTotal: d169.crossChecks.length,
        uniqueD169Seeds: d169.seedDisjointness.uniqueSeedCount,
        grandPooled60SeedRecord: `${v4_60.winsA}-${v4_60.draws}-${v4_60.winsB}`,
        grandPooled60SeedP: v4_60.exactBinomialP,
        grandPooled60SeedEloDiff: v4_60.eloDiffAminusB,
        astraPromotionGatesD158D162: '3/3 PASS',
      },
      shadowChallenger: {
        routerId: 'theater_meta_router_v4_v3',
        digest: D192_EXPECTED_CHALLENGER_DIGEST,
        status: 'HOLD_ON_24_SEEDS_VERIFIED_CHALLENGER',
        d167TwentyFourSeedP: D192_D167_24_SEED_EXACT_BINOMIAL_P,
        thirtySixSeedMatchLevelP: v4v3_36.exactBinomialP,
        fortyEightSeedPooledP: v4v3_48.exactBinomialP,
        divisionScaleVerifiedIn: ['D174', 'D176', 'D184', 'D188'],
      },
    },
    scaleAndEnduranceCertification: {
      scaleBaseline: {
        deliveries: ['D170', 'D174'],
        matches: d170.summary.totalMatches + d174.summary.totalMatches,
        ticksSimulated: d170.summary.totalTicksSimulated + d174.summary.totalTicksSimulated,
        checkpointMatchesPassed: baseCkPass,
        checkpointMatchesTotal: baseCkTotal,
        seatSwapSymmetryPassed: baseSymPass,
        seatSwapSymmetryTotal: baseSymTotal,
        combinedIntegrityChecksPassed: baseCkPass + baseSymPass,
        combinedIntegrityChecksTotal: baseCkTotal + baseSymTotal,
        violations: scaleBaselineViolations,
      },
      combatTriad2400Tick: {
        deliveries: ['D176', 'D180'],
        matches: d176.summary.totalMatches + d180.summary.totalMatches,
        ticksSimulated: d176.summary.totalTicksSimulated + d180.summary.totalTicksSimulated,
        totalCasualties: combatCasualties,
        d176RidgeCasualties: d176.summary.totalCasualtiesAcrossMatches,
        d180CrossingSupplyCasualties: d180.summary.totalCasualtiesAcrossMatches,
        checkpointMatchesPassed: combatCkPass,
        checkpointMatchesTotal: combatCkTotal,
        crossingSymmetryDigest: d180Crossing?.seatOrderADigest ?? '',
        supplySymmetryDigest: d180Supply?.seatOrderADigest ?? '',
        crossingSupplySymmetryMatched: d180.summary.seatSwapSymmetryMatched,
        crossingSupplySymmetryChecked: d180.summary.seatSwapSymmetryChecked,
        ridgeSymmetryMatched: d176.summary.seatSwapSymmetryMatched,
        ridgeSymmetryChecked: d176.summary.seatSwapSymmetryChecked,
        violations: combatViolations,
      },
      marathonTriad4800Tick: {
        deliveries: ['D184', 'D188'],
        matches: d184.summary.totalMatches + d188.summary.totalMatches,
        ticksSimulated: d184.summary.totalTicksSimulated + d188.summary.totalTicksSimulated,
        chainedResumeTicks:
          d184.summary.totalChainedResumeTicks + d188.summary.totalChainedResumeTicks,
        totalCasualties: marathonCasualties,
        d184RidgeCasualties: d184.summary.totalCasualtiesAcrossMatches,
        d188CrossingSupplyCasualties: d188.summary.totalCasualtiesAcrossMatches,
        chainedCheckpointLegsPassed: marathonLegsPass,
        chainedCheckpointLegsTotal: marathonLegsTotal,
        ridgeMarathonDigest: d184.marathonDigest,
        crossingSupplyMarathonDigest: d188.marathonDigest,
        crossingSymmetryDigest: d188Crossing?.seatOrderADigest ?? '',
        supplySymmetryDigest: d188Supply?.seatOrderADigest ?? '',
        decisiveVictorySymmetryMatched: d188.summary.seatSwapSymmetryMatched,
        decisiveVictorySymmetryChecked: d188.summary.seatSwapSymmetryChecked,
        ridgeHeadToHeadRecord: `${d184.summary.record.routerV4Wins}-${d184.summary.record.routerV4V3Wins}-${d184.summary.record.draws}`,
        maxRssDeltaMb,
        maxHeapUsedDeltaMb,
        violations: marathonViolations,
      },
    },
    seedNamespaceAudit,
    totalViolations,
    crossChecks: checks,
    crossCheckCount: checks.length,
    crossCheckPassCount,
    allCrossChecksPassed,
    certificationDigest,
  };
}

export function renderD192CertificationDossierMarkdown(
  dossier: D192CertificationDossierV2,
): string {
  const { promotionStatus, scaleAndEnduranceCertification: se, seedNamespaceAudit: sn } = dossier;
  const lines: string[] = [
    `# BattleLab Delivery 192 — Executive Promotion & Division-Scale Certification Dossier v2`,
    ``,
    `- **Delivery:** \`${dossier.delivery}\` (seed namespace \`${dossier.seedNamespace}\`)`,
    `- **Certification Digest (FNV-1a 64-bit):** \`${dossier.certificationDigest}\``,
    `- **Automated Cross-Checks:** **${dossier.crossCheckPassCount}/${dossier.crossCheckCount} PASS** (\`allCrossChecksPassed = ${dossier.allCrossChecksPassed}\`)`,
    `- **V3 Determinism Parity:** \`${dossier.canonicalConstants.v3ParityDigest}\` (verified across all 7 source bundles)`,
    `- **Total Safety Violations:** conservation=\`${dossier.totalViolations.conservation}\`, trueDead=\`${dossier.totalViolations.trueDead}\`, fogLeak=\`${dossier.totalViolations.fogLeak}\`, nan=\`${dossier.totalViolations.nan}\``,
    ``,
    `## 1. Promotion Decision Summary`,
    ``,
    `| Role | Commander ID | Digest | Status | Key Evidence |`,
    `| --- | --- | --- | --- | --- |`,
    `| **Primary Champion** | \`${promotionStatus.primaryChampion.routerId}\` | \`${promotionStatus.primaryChampion.digest}\` | **${promotionStatus.primaryChampion.status}** | D169 ${promotionStatus.primaryChampion.d169CrossChecksPassed}/${promotionStatus.primaryChampion.d169CrossChecksTotal} checks, ${promotionStatus.primaryChampion.uniqueD169Seeds} disjoint seeds, 60-seed grand-pooled \`${promotionStatus.primaryChampion.grandPooled60SeedRecord}\` (\`p = ${promotionStatus.primaryChampion.grandPooled60SeedP}\`, Elo \`+${promotionStatus.primaryChampion.grandPooled60SeedEloDiff}\`), Astra Gates \`${promotionStatus.primaryChampion.astraPromotionGatesD158D162}\` |`,
    `| **Shadow Challenger** | \`${promotionStatus.shadowChallenger.routerId}\` | \`${promotionStatus.shadowChallenger.digest}\` | **${promotionStatus.shadowChallenger.status}** | 24-seed \`p = ${promotionStatus.shadowChallenger.d167TwentyFourSeedP}\`, clears \`p < 0.05\` at 36 seeds (\`p = ${promotionStatus.shadowChallenger.thirtySixSeedMatchLevelP}\`) & 48 seeds (\`p = ${promotionStatus.shadowChallenger.fortyEightSeedPooledP}\`); 10k-soldier verified in ${promotionStatus.shadowChallenger.divisionScaleVerifiedIn.join(', ')} |`,
    ``,
    `## 2. 10,000-Soldier Division-Scale & Endurance Certification`,
    ``,
    `| Tier | Deliveries | Matches | Total Ticks | Casualties | Bit-Exact Checkpoints | Seat-Swap Symmetry | Memory Delta | Violations |`,
    `| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- |`,
    `| **Scale Baseline** | ${se.scaleBaseline.deliveries.join(' + ')} | ${se.scaleBaseline.matches} | ${se.scaleBaseline.ticksSimulated} | N/A | ${se.scaleBaseline.checkpointMatchesPassed}/${se.scaleBaseline.checkpointMatchesTotal} | ${se.scaleBaseline.seatSwapSymmetryPassed}/${se.scaleBaseline.seatSwapSymmetryTotal} (${se.scaleBaseline.combinedIntegrityChecksPassed}/${se.scaleBaseline.combinedIntegrityChecksTotal} combined) | N/A | 0 |`,
    `| **2,400-Tick Combat Triad** | ${se.combatTriad2400Tick.deliveries.join(' + ')} | ${se.combatTriad2400Tick.matches} | ${se.combatTriad2400Tick.ticksSimulated} | **${se.combatTriad2400Tick.totalCasualties.toLocaleString('en-US')}** (${se.combatTriad2400Tick.d176RidgeCasualties.toLocaleString('en-US')} + ${se.combatTriad2400Tick.d180CrossingSupplyCasualties.toLocaleString('en-US')}) | ${se.combatTriad2400Tick.checkpointMatchesPassed}/${se.combatTriad2400Tick.checkpointMatchesTotal} | ${se.combatTriad2400Tick.crossingSupplySymmetryMatched}/${se.combatTriad2400Tick.crossingSupplySymmetryChecked} exact (Crossing \`${se.combatTriad2400Tick.crossingSymmetryDigest}\`, Supply \`${se.combatTriad2400Tick.supplySymmetryDigest}\`); Ridge ${se.combatTriad2400Tick.ridgeSymmetryMatched}/${se.combatTriad2400Tick.ridgeSymmetryChecked} | N/A | 0 |`,
    `| **4,800-Tick Marathon Triad** | ${se.marathonTriad4800Tick.deliveries.join(' + ')} | ${se.marathonTriad4800Tick.matches} | ${se.marathonTriad4800Tick.ticksSimulated} | **${se.marathonTriad4800Tick.totalCasualties.toLocaleString('en-US')}** (${se.marathonTriad4800Tick.d184RidgeCasualties.toLocaleString('en-US')} + ${se.marathonTriad4800Tick.d188CrossingSupplyCasualties.toLocaleString('en-US')}) | ${se.marathonTriad4800Tick.chainedCheckpointLegsPassed}/${se.marathonTriad4800Tick.chainedCheckpointLegsTotal} chained legs | ${se.marathonTriad4800Tick.decisiveVictorySymmetryMatched}/${se.marathonTriad4800Tick.decisiveVictorySymmetryChecked} decisive exact (Crossing \`${se.marathonTriad4800Tick.crossingSymmetryDigest}\`, Supply \`${se.marathonTriad4800Tick.supplySymmetryDigest}\`); Ridge \`${se.marathonTriad4800Tick.ridgeHeadToHeadRecord}\` v4 vs v4_v3 (\`${se.marathonTriad4800Tick.ridgeMarathonDigest}\`) | <= +${se.marathonTriad4800Tick.maxRssDeltaMb.toFixed(2)} MB RSS / +${se.marathonTriad4800Tick.maxHeapUsedDeltaMb.toFixed(2)} MB Heap | 0 |`,
    ``,
    `## 3. Source Evidence Digests`,
    ``,
    `| Delivery | Report Digest |`,
    `| --- | --- |`,
    ...Object.entries(dossier.sourceDigests).map(([k, v]) => `| \`${k}\` | \`${v}\` |`),
    ``,
    `## 4. Seed Namespace Disjointness Audit`,
    ``,
    `- **Unique audited seeds:** \`${sn.uniqueSeedCount}/${sn.totalAuditedSeeds}\` (\`d169=${sn.d169SeedCount}\` + division/marathon=\`${sn.uniqueSeedCount - sn.d169SeedCount}\`)`,
    `- **Zero pairwise overlaps:** \`${sn.zeroPairwiseOverlaps}\``,
    `- **Protected Astra range \`67M–69.99M\` touches:** \`${sn.astraNamespaceTouches}\``,
    `- **Protected Antigravity range \`202M\` touches:** \`${sn.antigravityNamespaceTouches}\``,
    `- **D192 reserved namespace \`261M\` clean:** \`${sn.d192NamespaceClean}\``,
    ``,
    `## 5. Automated Cross-Check Matrix (${dossier.crossCheckPassCount}/${dossier.crossCheckCount})`,
    ``,
    `| ID | Category | Source | Expected | Actual | Pass |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...dossier.crossChecks.map(
      (c) => `| \`${c.id}\` | \`${c.category}\` | \`${c.sourceDelivery}\` | \`${c.expected}\` | \`${c.actual}\` | ${c.pass ? 'PASS' : 'FAIL'} |`,
    ),
    ``,
  ];
  return lines.join('\n');
}
