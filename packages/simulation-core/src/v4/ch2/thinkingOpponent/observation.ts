import {
  SECTORS,
  type LegalObservation,
  type MovementTrend,
  type ObservationSummary,
  type OpponentMemory,
  type OpponentProfileConfig,
  type SectorAssessment,
  type SectorId,
} from './types.js';

const VALID_SECTORS = new Set<string>(SECTORS);
const VALID_TRENDS = new Set<string>(['advancing', 'holding', 'retreating', 'lateral', 'unknown']);

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round6(v: number): number {
  return Number(v.toFixed(6));
}

export interface SanitizeResult {
  readonly accepted: LegalObservation[];
  readonly droppedFutureCount: number;
  readonly droppedInvalidCount: number;
}

/**
 * Strict allow-list sanitizer for delivered observations.
 * - Drops any extra/hidden properties (e.g. hiddenEnemy, isFeint, isBait, privatePlans).
 * - Rejects reports not yet received (`receivedTick > currentTick`) or from the future
 *   (`observedTick > currentTick` or `observedTick > receivedTick`).
 * - Deduplicates by `reportId`.
 */
export function sanitizeLegalObservations(
  raw: readonly unknown[],
  currentTick: number,
): SanitizeResult {
  const seenIds = new Set<string>();
  const accepted: LegalObservation[] = [];
  let droppedFutureCount = 0;
  let droppedInvalidCount = 0;

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      droppedInvalidCount++;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const reportId = typeof rec.reportId === 'string' && rec.reportId.length > 0 ? rec.reportId : null;
    const sourceId = typeof rec.sourceId === 'string' && rec.sourceId.length > 0 ? rec.sourceId : null;
    const observedTick = typeof rec.observedTick === 'number' && Number.isFinite(rec.observedTick) ? rec.observedTick : NaN;
    const receivedTick = typeof rec.receivedTick === 'number' && Number.isFinite(rec.receivedTick) ? rec.receivedTick : NaN;
    const sector = typeof rec.sector === 'string' && VALID_SECTORS.has(rec.sector) ? (rec.sector as SectorId) : null;
    const estimatedStrength =
      typeof rec.estimatedStrength === 'number' && Number.isFinite(rec.estimatedStrength)
        ? Math.max(0, rec.estimatedStrength)
        : NaN;
    const estimatedSpan =
      typeof rec.estimatedSpan === 'number' && Number.isFinite(rec.estimatedSpan)
        ? Math.max(0, rec.estimatedSpan)
        : NaN;
    const engaged = typeof rec.engaged === 'boolean' ? rec.engaged : null;
    const confidence =
      typeof rec.confidence === 'number' && Number.isFinite(rec.confidence) ? clamp01(rec.confidence) : NaN;
    const movementTrend: MovementTrend =
      typeof rec.movementTrend === 'string' && VALID_TRENDS.has(rec.movementTrend)
        ? (rec.movementTrend as MovementTrend)
        : 'unknown';

    if (
      !reportId ||
      !sourceId ||
      !sector ||
      engaged === null ||
      Number.isNaN(observedTick) ||
      Number.isNaN(receivedTick) ||
      Number.isNaN(estimatedStrength) ||
      Number.isNaN(estimatedSpan) ||
      Number.isNaN(confidence)
    ) {
      droppedInvalidCount++;
      continue;
    }

    if (receivedTick > currentTick || observedTick > currentTick || observedTick > receivedTick) {
      droppedFutureCount++;
      continue;
    }

    if (seenIds.has(reportId)) {
      continue;
    }
    seenIds.add(reportId);

    // Explicit allow-list reconstruction guarantees zero hidden-field leakage.
    accepted.push({
      reportId,
      sourceId,
      observedTick,
      receivedTick,
      sector,
      estimatedStrength: round6(estimatedStrength),
      estimatedSpan: round6(estimatedSpan),
      engaged,
      confidence: round6(confidence),
      movementTrend,
    });
  }

  // Deterministic ordering by observedTick, then reportId.
  accepted.sort((a, b) => a.observedTick - b.observedTick || a.reportId.localeCompare(b.reportId));

  return { accepted, droppedFutureCount, droppedInvalidCount };
}

export function getSourceReliabilityWeight(memory: OpponentMemory, sourceId: string): number {
  const rel = memory.sourceReliability[sourceId];
  if (!rel) return 0.85; // neutral-optimistic Beta prior
  return clamp01((rel.confirmations + 2) / (rel.confirmations + rel.contradictions + 2.4));
}

/**
 * Aggregates ONLY legally accepted observations and their observed ages into
 * per-sector assessments, including contradiction detection.
 */
export function summarizeObservations(
  rawObservations: readonly unknown[],
  currentTick: number,
  memory: OpponentMemory,
  profile: OpponentProfileConfig,
): ObservationSummary {
  const { accepted, droppedFutureCount, droppedInvalidCount } = sanitizeLegalObservations(
    rawObservations,
    currentTick,
  );

  const halfLife = Math.max(1, profile.observationHalfLifeTicks);
  const bySector: Record<SectorId, LegalObservation[]> = {
    left: [],
    center: [],
    right: [],
    rear: [],
  };

  let minAgeTicks: number | null = null;
  let maxAgeTicks: number | null = null;
  let confSum = 0;

  for (const obs of accepted) {
    bySector[obs.sector].push(obs);
    const age = Math.max(0, currentTick - obs.observedTick);
    if (minAgeTicks === null || age < minAgeTicks) minAgeTicks = age;
    if (maxAgeTicks === null || age > maxAgeTicks) maxAgeTicks = age;
    confSum += obs.confidence;
  }

  // Detect intra-sector contradiction (close-in-time reports disagree sharply on strength or engagement)
  // AND inter-sector conflict (simultaneous high-confidence claims on two different sectors).
  const contradictedSet = new Set<SectorId>();
  const highConfSectors: SectorId[] = [];

  for (const sector of SECTORS) {
    const list = bySector[sector];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (Math.abs(a.observedTick - b.observedTick) <= 15) {
          const strengthDiff = Math.abs(a.estimatedStrength - b.estimatedStrength);
          const maxStr = Math.max(1, a.estimatedStrength, b.estimatedStrength);
          if (a.engaged !== b.engaged || strengthDiff / maxStr >= 0.55) {
            contradictedSet.add(sector);
          }
        }
      }
    }
    if (list.some((o) => o.confidence >= 0.55 && currentTick - o.observedTick <= profile.maxFreshAgeTicks + 15)) {
      highConfSectors.push(sector);
    }
  }

  // Simultaneous conflicting high-confidence sightings across opposite flanks / multiple sectors
  if (highConfSectors.length >= 2) {
    const hasLeft = highConfSectors.includes('left');
    const hasRight = highConfSectors.includes('right');
    if (hasLeft && hasRight) {
      const leftStrong = bySector.left.some((o) => o.estimatedStrength >= 30);
      const rightStrong = bySector.right.some((o) => o.estimatedStrength >= 30);
      if (leftStrong && rightStrong) {
        contradictedSet.add('left');
        contradictedSet.add('right');
      }
    }
  }

  const sectors = {} as Record<SectorId, SectorAssessment>;

  for (const sector of SECTORS) {
    const list = bySector[sector];
    let decayedThreat = 0;
    let effectiveConfidence = 0;
    let latestObservedTick: number | null = null;
    let sectorMinAge: number | null = null;
    let sectorMaxLatency: number | null = null;
    let hasEngagedContact = false;
    let smallUnengagedCount = 0;

    for (const obs of list) {
      const age = Math.max(0, currentTick - obs.observedTick);
      const latency = Math.max(0, obs.receivedTick - obs.observedTick);
      const decay = Math.pow(0.5, age / halfLife);
      const srcWeight = getSourceReliabilityWeight(memory, obs.sourceId);
      const effConf = obs.confidence * decay * srcWeight;
      const trendMult =
        obs.movementTrend === 'advancing'
          ? 1.2
          : obs.movementTrend === 'retreating'
            ? 0.65
            : obs.movementTrend === 'lateral'
              ? 0.85
              : 1.0;

      decayedThreat += obs.estimatedStrength * effConf * trendMult * (obs.engaged ? 1.25 : 0.9);
      if (effConf > effectiveConfidence) effectiveConfidence = effConf;
      if (latestObservedTick === null || obs.observedTick > latestObservedTick) {
        latestObservedTick = obs.observedTick;
      }
      if (sectorMinAge === null || age < sectorMinAge) sectorMinAge = age;
      if (sectorMaxLatency === null || latency > sectorMaxLatency) sectorMaxLatency = latency;
      if (obs.engaged) hasEngagedContact = true;
      if (!obs.engaged && obs.estimatedSpan <= 14 && obs.estimatedStrength <= 32) {
        smallUnengagedCount++;
      }
    }

    const hasContradiction = contradictedSet.has(sector);
    if (hasContradiction) {
      effectiveConfidence *= 0.55;
    }

    const isSmallUnengagedFlank =
      (sector === 'left' || sector === 'right') &&
      list.length > 0 &&
      !hasEngagedContact &&
      smallUnengagedCount === list.length;

    sectors[sector] = {
      sector,
      obsCount: list.length,
      decayedThreat: round6(decayedThreat),
      effectiveConfidence: round6(clamp01(effectiveConfidence)),
      latestObservedTick,
      minAgeTicks: sectorMinAge,
      maxLatencyTicks: sectorMaxLatency,
      hasEngagedContact,
      hasContradiction,
      isSmallUnengagedFlank,
      posteriorBelief: round6(memory.sectorBeliefs[sector]),
    };
  }

  return {
    acceptedCount: accepted.length,
    droppedFutureCount,
    droppedInvalidCount,
    hasContradiction: contradictedSet.size > 0,
    contradictedSectors: Array.from(contradictedSet).sort(),
    maxAgeTicks,
    minAgeTicks,
    meanConfidence: accepted.length > 0 ? round6(confSum / accepted.length) : 0,
    sectors,
  };
}
