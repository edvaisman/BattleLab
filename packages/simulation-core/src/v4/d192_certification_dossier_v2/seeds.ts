import type {
  D192ArchivedInputs,
  D192PairwiseOverlap,
  D192SeedNamespaceAudit,
} from './types.js';

export const D192_SEED_NAMESPACE_START = 261_000_000;
export const D192_SEED_NAMESPACE_END = 261_999_999;

export const D192_ASTRA_PROTECTED_RANGE: [number, number] = [67_000_000, 69_999_999];
export const D192_ANTIGRAVITY_PROTECTED_RANGE: [number, number] = [202_000_000, 202_999_999];

function inRange(seed: number, [lo, hi]: [number, number]): boolean {
  return seed >= lo && seed <= hi;
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

/**
 * Audit seed namespace disjointness across D169's 132 promotion seeds,
 * all division-scale & marathon soak match seeds (D170, D174, D176, D180, D184, D188),
 * and the reserved D192 (261M), Astra (67M-69.99M), and Antigravity (202M) ranges.
 */
export function auditD192SeedNamespaces(inputs: D192ArchivedInputs): D192SeedNamespaceAudit {
  const deliveryRanges: Array<{ id: string; min: number; max: number }> = [
    ...inputs.d169.deliveryAudits.map((a) => ({ id: a.delivery, min: a.seedMin, max: a.seedMax })),
    { id: 'D170', min: inputs.d170.seedMin, max: inputs.d170.seedMax },
    { id: 'D174', min: inputs.d174.seedMin, max: inputs.d174.seedMax },
    { id: 'D176', min: inputs.d176.seedMin, max: inputs.d176.seedMax },
    { id: 'D180', min: inputs.d180.seedMin, max: inputs.d180.seedMax },
    { id: 'D184', min: inputs.d184.seedMin, max: inputs.d184.seedMax },
    { id: 'D188', min: inputs.d188.seedMin, max: inputs.d188.seedMax },
  ];

  const divisionAndMarathonSeeds: Record<string, number[]> = {
    D170: uniqueSorted(inputs.d170.matches.map((m) => m.seed)),
    D174: uniqueSorted(inputs.d174.matches.map((m) => m.seed)),
    D176: uniqueSorted(inputs.d176.matches.map((m) => m.seed)),
    D180: uniqueSorted(inputs.d180.matches.map((m) => m.seed)),
    D184: uniqueSorted(inputs.d184.matches.map((m) => m.seed)),
    D188: uniqueSorted(inputs.d188.matches.map((m) => m.seed)),
  };

  const d169SeedCount = inputs.d169.seedDisjointness.uniqueSeedCount;
  const allSoakSeeds = Object.values(divisionAndMarathonSeeds).flat();
  const uniqueSoakSeeds = new Set(allSoakSeeds);

  const pairwiseOverlaps: D192PairwiseOverlap[] = [];
  for (let i = 0; i < deliveryRanges.length; i += 1) {
    for (let j = i + 1; j < deliveryRanges.length; j += 1) {
      const a = deliveryRanges[i]!;
      const b = deliveryRanges[j]!;
      const overlapsRange = a.min <= b.max && b.min <= a.max;
      const overlappingSeeds: number[] = [];
      if (overlapsRange) {
        const start = Math.max(a.min, b.min);
        const end = Math.min(a.max, b.max);
        overlappingSeeds.push(start, end);
      }
      pairwiseOverlaps.push({
        deliveryA: a.id,
        deliveryB: b.id,
        overlapCount: overlapsRange ? Math.max(1, overlappingSeeds.length) : 0,
        overlappingSeeds,
      });
    }
  }

  let astraTouches = inputs.d169.seedDisjointness.astraNamespaceTouches;
  let antigravityTouches = inputs.d169.seedDisjointness.antigravityNamespaceTouches;
  let d192Touches = 0;

  for (const r of deliveryRanges) {
    if (r.min <= D192_ASTRA_PROTECTED_RANGE[1] && D192_ASTRA_PROTECTED_RANGE[0] <= r.max) {
      astraTouches += 1;
    }
    if (
      r.min <= D192_ANTIGRAVITY_PROTECTED_RANGE[1] &&
      D192_ANTIGRAVITY_PROTECTED_RANGE[0] <= r.max
    ) {
      antigravityTouches += 1;
    }
    if (r.min <= D192_SEED_NAMESPACE_END && D192_SEED_NAMESPACE_START <= r.max) {
      d192Touches += 1;
    }
  }

  for (const seed of allSoakSeeds) {
    if (inRange(seed, D192_ASTRA_PROTECTED_RANGE)) astraTouches += 1;
    if (inRange(seed, D192_ANTIGRAVITY_PROTECTED_RANGE)) antigravityTouches += 1;
    if (inRange(seed, [D192_SEED_NAMESPACE_START, D192_SEED_NAMESPACE_END])) d192Touches += 1;
  }

  const zeroPairwiseOverlaps =
    inputs.d169.seedDisjointness.zeroPairwiseOverlaps &&
    pairwiseOverlaps.every((p) => p.overlapCount === 0) &&
    uniqueSoakSeeds.size === allSoakSeeds.length;

  const totalAuditedSeeds = d169SeedCount + allSoakSeeds.length;
  const uniqueSeedCount = d169SeedCount + uniqueSoakSeeds.size;
  const d192NamespaceClean = d192Touches === 0;

  return {
    d169SeedCount,
    divisionAndMarathonSeeds,
    totalAuditedSeeds,
    uniqueSeedCount,
    pairwiseOverlaps,
    zeroPairwiseOverlaps,
    astraNamespaceRange: D192_ASTRA_PROTECTED_RANGE,
    astraNamespaceTouches: astraTouches,
    antigravityNamespaceRange: D192_ANTIGRAVITY_PROTECTED_RANGE,
    antigravityNamespaceTouches: antigravityTouches,
    d192NamespaceRange: [D192_SEED_NAMESPACE_START, D192_SEED_NAMESPACE_END],
    d192NamespaceClean,
    namespaceClean:
      inputs.d169.seedDisjointness.namespaceClean &&
      zeroPairwiseOverlaps &&
      astraTouches === 0 &&
      antigravityTouches === 0 &&
      d192NamespaceClean,
  };
}
