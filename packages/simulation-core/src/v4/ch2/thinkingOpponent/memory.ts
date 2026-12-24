import { sanitizeLegalObservations } from './observation.js';
import {
  SECTORS,
  type ObservableMatchSummary,
  type OpponentMemory,
  type SectorId,
  type SourceReliability,
} from './types.js';

function round6(v: number): number {
  return Number(v.toFixed(6));
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const DEFAULT_PRIOR_PSEUDO = 1.5;
const DEFAULT_FORGETTING = 0.88;
const MAX_SEQUENCE_ENTRIES = 64;

function normalizeCountsToBeliefs(counts: Record<SectorId, number>): Record<SectorId, number> {
  const safe: Record<SectorId, number> = {
    left: Math.max(0.25, counts.left),
    center: Math.max(0.25, counts.center),
    right: Math.max(0.25, counts.right),
    rear: Math.max(0.25, counts.rear),
  };
  const sum = safe.left + safe.center + safe.right + safe.rear;
  return {
    left: round6(safe.left / sum),
    center: round6(safe.center / sum),
    right: round6(safe.right / sum),
    rear: round6(safe.rear / sum),
  };
}

/**
 * Normalized Shannon entropy of sector beliefs in [0, 1].
 * 1.0 = completely uniform (maximum uncertainty), 0.0 = concentrated certainty.
 */
export function computeBeliefEntropy(beliefs: Record<SectorId, number>): number {
  let h = 0;
  for (const s of SECTORS) {
    const p = Math.max(1e-9, Math.min(1, beliefs[s]));
    h -= p * Math.log(p);
  }
  const maxH = Math.log(SECTORS.length);
  return round6(clamp01(h / maxH));
}

export function createInitialMemory(forgettingFactor = DEFAULT_FORGETTING): OpponentMemory {
  const f = Math.max(0.5, Math.min(1.0, forgettingFactor));
  const counts: Record<SectorId, number> = {
    left: DEFAULT_PRIOR_PSEUDO,
    center: DEFAULT_PRIOR_PSEUDO,
    right: DEFAULT_PRIOR_PSEUDO,
    rear: DEFAULT_PRIOR_PSEUDO,
  };
  const beliefs = normalizeCountsToBeliefs(counts);
  const feintAlpha = 1.2;
  const feintBeta = 4.8;
  const baitAlpha = 1.2;
  const baitBeta = 4.8;

  return {
    version: 1,
    gamesPlayed: 0,
    sectorPseudoCounts: counts,
    sectorBeliefs: beliefs,
    beliefEntropy: computeBeliefEntropy(beliefs),
    feintAlpha,
    feintBeta,
    feintSuspicion: round6(feintAlpha / (feintAlpha + feintBeta)),
    baitAlpha,
    baitBeta,
    baitSuspicion: round6(baitAlpha / (baitAlpha + baitBeta)),
    sequenceCounts: {},
    sourceReliability: {},
    forgettingFactor: round6(f),
  };
}

export function cloneMemory(memory: OpponentMemory): OpponentMemory {
  const seq: Record<string, number> = {};
  for (const k of Object.keys(memory.sequenceCounts)) {
    seq[k] = memory.sequenceCounts[k];
  }
  const srcRel: Record<string, SourceReliability> = {};
  for (const k of Object.keys(memory.sourceReliability)) {
    srcRel[k] = {
      confirmations: memory.sourceReliability[k].confirmations,
      contradictions: memory.sourceReliability[k].contradictions,
    };
  }
  return {
    version: 1,
    gamesPlayed: memory.gamesPlayed,
    sectorPseudoCounts: { ...memory.sectorPseudoCounts },
    sectorBeliefs: { ...memory.sectorBeliefs },
    beliefEntropy: memory.beliefEntropy,
    feintAlpha: memory.feintAlpha,
    feintBeta: memory.feintBeta,
    feintSuspicion: memory.feintSuspicion,
    baitAlpha: memory.baitAlpha,
    baitBeta: memory.baitBeta,
    baitSuspicion: memory.baitSuspicion,
    sequenceCounts: seq,
    sourceReliability: srcRel,
    forgettingFactor: memory.forgettingFactor,
  };
}

/**
 * Updates uncertain repeated-play memory strictly from an opponent's OWN
 * legally delivered observations and observable outcomes from a completed game.
 * Applies exponential forgetting so memory stays uncertain and adapts to habit shifts.
 */
export function updateMemoryFromMatch(
  memory: OpponentMemory,
  summary: ObservableMatchSummary,
  endTick: number,
): OpponentMemory {
  const next = cloneMemory(memory);
  const f = next.forgettingFactor;

  // Decay pseudo-counts toward uniform prior (keeps beliefs uncertain, prevents lock-in).
  const decayedCounts: Record<SectorId, number> = {
    left: DEFAULT_PRIOR_PSEUDO + (next.sectorPseudoCounts.left - DEFAULT_PRIOR_PSEUDO) * f,
    center: DEFAULT_PRIOR_PSEUDO + (next.sectorPseudoCounts.center - DEFAULT_PRIOR_PSEUDO) * f,
    right: DEFAULT_PRIOR_PSEUDO + (next.sectorPseudoCounts.right - DEFAULT_PRIOR_PSEUDO) * f,
    rear: DEFAULT_PRIOR_PSEUDO + (next.sectorPseudoCounts.rear - DEFAULT_PRIOR_PSEUDO) * f,
  };

  // Sanitize all observations inside the summary before touching counts.
  const { accepted } = sanitizeLegalObservations(summary.deliveredObservations, endTick);

  for (const obs of accepted) {
    const w = (obs.engaged ? 1.4 : 0.45) * (0.4 + 0.6 * obs.confidence);
    decayedCounts[obs.sector] = round6(decayedCounts[obs.sector] + w);
  }

  // Extra habit reinforcement only for a legally observed primary sector.
  if (summary.primaryObservedSector && accepted.length > 0) {
    decayedCounts[summary.primaryObservedSector] = round6(
      decayedCounts[summary.primaryObservedSector] + 1.15,
    );
  }

  const nextBeliefs = normalizeCountsToBeliefs(decayedCounts);

  // Decay Beta parameters gently and apply observable feint / bait evidence.
  let feintAlpha = 1.0 + (next.feintAlpha - 1.0) * f;
  let feintBeta = 2.0 + (next.feintBeta - 2.0) * f;
  if (summary.observedAxisSwitch) {
    feintAlpha += 2.2;
  } else if (accepted.some((o) => o.engaged)) {
    feintBeta += 0.9;
  }

  let baitAlpha = 1.0 + (next.baitAlpha - 1.0) * f;
  let baitBeta = 2.0 + (next.baitBeta - 2.0) * f;
  if (summary.observedUnconfirmedBait) {
    baitAlpha += 2.4;
  } else if (accepted.some((o) => o.engaged && o.confidence >= 0.6)) {
    baitBeta += 0.8;
  }

  const seqCounts = { ...next.sequenceCounts };
  if (summary.sequenceSignature && summary.sequenceSignature.length > 0) {
    seqCounts[summary.sequenceSignature] = (seqCounts[summary.sequenceSignature] ?? 0) + 1;
    const keys = Object.keys(seqCounts);
    if (keys.length > MAX_SEQUENCE_ENTRIES) {
      keys.sort((a, b) => seqCounts[a] - seqCounts[b] || a.localeCompare(b));
      delete seqCounts[keys[0]];
    }
  }

  const srcRel = { ...next.sourceReliability };
  for (const s of summary.confirmedSources) {
    const prev = srcRel[s] ?? { confirmations: 0, contradictions: 0 };
    srcRel[s] = { confirmations: prev.confirmations + 1, contradictions: prev.contradictions };
  }
  for (const s of summary.contradictedSources) {
    const prev = srcRel[s] ?? { confirmations: 0, contradictions: 0 };
    srcRel[s] = { confirmations: prev.confirmations, contradictions: prev.contradictions + 1 };
  }

  return {
    version: 1,
    gamesPlayed: next.gamesPlayed + 1,
    sectorPseudoCounts: {
      left: round6(decayedCounts.left),
      center: round6(decayedCounts.center),
      right: round6(decayedCounts.right),
      rear: round6(decayedCounts.rear),
    },
    sectorBeliefs: nextBeliefs,
    beliefEntropy: computeBeliefEntropy(nextBeliefs),
    feintAlpha: round6(feintAlpha),
    feintBeta: round6(feintBeta),
    feintSuspicion: round6(clamp01(feintAlpha / (feintAlpha + feintBeta))),
    baitAlpha: round6(baitAlpha),
    baitBeta: round6(baitBeta),
    baitSuspicion: round6(clamp01(baitAlpha / (baitAlpha + baitBeta))),
    sequenceCounts: seqCounts,
    sourceReliability: srcRel,
    forgettingFactor: next.forgettingFactor,
  };
}

export function serializeMemory(memory: OpponentMemory): string {
  return JSON.stringify(cloneMemory(memory));
}

export function restoreMemory(json: string): OpponentMemory {
  const parsed = JSON.parse(json) as OpponentMemory;
  if (!parsed || parsed.version !== 1) {
    throw new Error(`Invalid OpponentMemory snapshot version: ${String(parsed?.version)}`);
  }
  const beliefs = normalizeCountsToBeliefs(parsed.sectorPseudoCounts);
  return cloneMemory({
    ...parsed,
    sectorBeliefs: beliefs,
    beliefEntropy: computeBeliefEntropy(beliefs),
    feintSuspicion: round6(clamp01(parsed.feintAlpha / (parsed.feintAlpha + parsed.feintBeta))),
    baitSuspicion: round6(clamp01(parsed.baitAlpha / (parsed.baitAlpha + parsed.baitBeta))),
  });
}
