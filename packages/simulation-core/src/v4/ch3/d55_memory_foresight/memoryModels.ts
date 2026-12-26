/**
 * Neon #164 Delivery 55 — Recurrence vs History/Attention Window Memory Models.
 *
 * Both models consume strictly `LawfulReviewObservation` and output the exact
 * same `BeliefDistribution` structure so the General planner and bounded
 * predictive search can compare them apples-to-apples on identical seeds.
 */

import {
  SECTORS,
  THREAT_HYPOTHESES,
  type AttentionMemoryState,
  type AttentionReportToken,
  type BeliefDistribution,
  type LawfulReport,
  type LawfulReviewObservation,
  type MemoryConfig,
  type MemoryState,
  type RecurrentMemoryState,
  type SectorId,
  type ThreatHypothesisKind,
} from './types.js';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampSigned(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-12, Math.min(12, x))));
}

function zeroSectorMap(fill: number): Record<SectorId, number> {
  return { left: fill, center: fill, right: fill, rear: fill };
}

function stalenessDecay(ageTicks: number, halfLifeTicks: number): number {
  const safeHalfLife = Math.max(1, halfLifeTicks);
  return Math.pow(0.5, Math.max(0, ageTicks) / safeHalfLife);
}

/**
 * Infers structured threat hypothesis weights strictly from sector threat &
 * momentum beliefs. Never inspects ground truth.
 */
export function inferHypothesisWeights(
  threat: Record<SectorId, number>,
  momentum: Record<SectorId, number>,
  uncertainty: Record<SectorId, number>,
): Record<ThreatHypothesisKind, number> {
  const leftShift = Math.max(0, momentum.right) - Math.min(0, momentum.left);
  const rightShift = Math.max(0, momentum.left) - Math.min(0, momentum.right);

  const raw: Record<ThreatHypothesisKind, number> = {
    main_effort_left: Math.max(0.05, threat.left * (1.1 + 0.4 * Math.max(0, momentum.left))),
    main_effort_center: Math.max(0.05, threat.center * (1.05 + 0.35 * Math.max(0, momentum.center))),
    main_effort_right: Math.max(0.05, threat.right * (1.1 + 0.4 * Math.max(0, momentum.right))),
    feint_left_push_right: Math.max(
      0.03,
      (threat.left * 0.55 + threat.right * 0.45) * (0.45 + Math.max(0, leftShift) * 1.15),
    ),
    feint_right_push_left: Math.max(
      0.03,
      (threat.right * 0.55 + threat.left * 0.45) * (0.45 + Math.max(0, rightShift) * 1.15),
    ),
    rear_infiltration: Math.max(0.04, threat.rear * (1.25 + 0.5 * Math.max(0, momentum.rear))),
    hold_attrition: Math.max(
      0.05,
      (1 - Math.max(threat.left, threat.center, threat.right, threat.rear)) * 0.8 +
        ((uncertainty.left + uncertainty.center + uncertainty.right + uncertainty.rear) / 4) * 0.4,
    ),
  };

  let sum = 0;
  for (const h of THREAT_HYPOTHESES) sum += raw[h];
  const inv = sum > 0 ? 1 / sum : 1 / THREAT_HYPOTHESES.length;

  const weights = {} as Record<ThreatHypothesisKind, number>;
  for (const h of THREAT_HYPOTHESES) {
    weights[h] = Number((raw[h] * inv).toFixed(6));
  }
  return weights;
}

function summarizeReportStats(
  reports: readonly LawfulReport[],
  staleThresholdTicks: number,
): {
  freshReportCount: number;
  staleReportCount: number;
  stalenessWarning: boolean;
  latestReportTick: number | null;
  maxReportAgeTicks: number | null;
} {
  let freshReportCount = 0;
  let staleReportCount = 0;
  let latestReportTick: number | null = null;
  let maxReportAgeTicks: number | null = null;

  for (const r of reports) {
    const isStale = r.stale || r.ageTicks >= staleThresholdTicks;
    if (isStale) staleReportCount++;
    else freshReportCount++;
    if (latestReportTick === null || r.observedTick > latestReportTick) {
      latestReportTick = r.observedTick;
    }
    if (maxReportAgeTicks === null || r.ageTicks > maxReportAgeTicks) {
      maxReportAgeTicks = r.ageTicks;
    }
  }

  return {
    freshReportCount,
    staleReportCount,
    stalenessWarning: staleReportCount > 0 && freshReportCount <= staleReportCount,
    latestReportTick,
    maxReportAgeTicks,
  };
}

function pickActiveThreatSector(threat: Record<SectorId, number>): SectorId {
  let best: SectorId = 'center';
  let bestVal = -1;
  for (const s of SECTORS) {
    if (threat[s] > bestVal) {
      bestVal = threat[s];
      best = s;
    }
  }
  return best;
}

function computeDevelopingThreatScore(
  threat: Record<SectorId, number>,
  momentum: Record<SectorId, number>,
): number {
  let maxScore = 0;
  for (const s of SECTORS) {
    const score = clamp01(threat[s] * 0.72 + Math.max(0, momentum[s]) * 0.42);
    if (score > maxScore) maxScore = score;
  }
  return Number(maxScore.toFixed(6));
}

// =============================================================================
// 1. Recurrent Memory (GRU-lite gated hidden state, O(1) memory footprint)
// =============================================================================

export function createRecurrentMemoryState(): RecurrentMemoryState {
  return {
    kind: 'recurrent_gru_lite',
    hiddenThreat: { left: 0.25, center: 0.3, right: 0.25, rear: 0.1 },
    hiddenMomentum: zeroSectorMap(0),
    uncertainty: zeroSectorMap(0.65),
    lastSeenTick: zeroSectorMap(-1),
    totalUpdates: 0,
    lastReviewTick: 0,
  };
}

export function updateRecurrentMemory(
  prev: RecurrentMemoryState,
  obs: LawfulReviewObservation,
  config: MemoryConfig,
): { state: RecurrentMemoryState; belief: BeliefDistribution } {
  const dt = Math.max(1, obs.tick - prev.lastReviewTick);
  const dtDecay = prev.totalUpdates === 0 ? 1 : stalenessDecay(dt, config.decayHalfLifeTicks * 1.45);

  const sectorObsSignal = zeroSectorMap(0);
  const sectorObsWeight = zeroSectorMap(0);
  const sectorObsTick = { ...prev.lastSeenTick };

  for (const r of obs.deliveredReports) {
    const decay = stalenessDecay(r.ageTicks, config.decayHalfLifeTicks);
    const staleFactor = r.stale || r.ageTicks >= config.staleAgeThresholdTicks ? 0.35 : 1.0;
    const w = clamp01(r.confidence * decay * staleFactor);
    const spanScore = clamp01(r.spanEstimate / 18);
    const engBoost = r.engaged ? 0.28 : 0.0;
    const rawIntensity = clamp01(0.28 + spanScore * 0.55 + engBoost);

    sectorObsSignal[r.sector] += rawIntensity * w;
    sectorObsWeight[r.sector] += w;
    if (r.observedTick > sectorObsTick[r.sector]) {
      sectorObsTick[r.sector] = r.observedTick;
    }
  }

  const nextThreat = zeroSectorMap(0);
  const nextMomentum = zeroSectorMap(0);
  const nextUncertainty = zeroSectorMap(0);

  for (const s of SECTORS) {
    const decayedH = prev.hiddenThreat[s] * dtDecay + (1 - dtDecay) * (s === 'rear' ? 0.1 : 0.2);
    const w = sectorObsWeight[s];

    if (w > 0.001) {
      const obsMean = clamp01(sectorObsSignal[s] / w);
      // GRU-lite update gate (z) and reset gate (r) driven by report confidence & disagreement.
      const innovation = obsMean - decayedH;
      const zGate = sigmoid(config.recurrentUpdateRate * 3.1 * w - 0.55);
      const rGate = sigmoid(1.8 * w + 0.8 * Math.abs(innovation));
      const candidate = clamp01(rGate * decayedH + (1 - rGate * 0.5) * obsMean);
      const hNew = clamp01((1 - zGate) * decayedH + zGate * candidate);

      // Momentum tracks gated velocity of developing threats across reviews.
      const momNew = clampSigned(prev.hiddenMomentum[s] * 0.62 + (hNew - prev.hiddenThreat[s]) * 1.85);
      const uncNew = clamp01(prev.uncertainty[s] * (1 - 0.55 * clamp01(w)) + 0.08 * Math.abs(innovation));

      nextThreat[s] = Number(hNew.toFixed(6));
      nextMomentum[s] = Number(momNew.toFixed(6));
      nextUncertainty[s] = Number(uncNew.toFixed(6));
    } else {
      // No report on this sector: decay momentum smoothly and grow uncertainty.
      nextThreat[s] = Number(clamp01(decayedH).toFixed(6));
      nextMomentum[s] = Number(clampSigned(prev.hiddenMomentum[s] * 0.72).toFixed(6));
      nextUncertainty[s] = Number(clamp01(prev.uncertainty[s] + 0.06).toFixed(6));
    }
  }

  const nextState: RecurrentMemoryState = {
    kind: 'recurrent_gru_lite',
    hiddenThreat: nextThreat,
    hiddenMomentum: nextMomentum,
    uncertainty: nextUncertainty,
    lastSeenTick: sectorObsTick,
    totalUpdates: prev.totalUpdates + 1,
    lastReviewTick: obs.tick,
  };

  const stats = summarizeReportStats(obs.deliveredReports, config.staleAgeThresholdTicks);
  const hypothesisWeights = inferHypothesisWeights(nextThreat, nextMomentum, nextUncertainty);

  return {
    state: nextState,
    belief: {
      sectorThreat: nextThreat,
      sectorMomentum: nextMomentum,
      sectorUncertainty: nextUncertainty,
      hypothesisWeights,
      activeThreatSector: pickActiveThreatSector(nextThreat),
      developingThreatScore: computeDevelopingThreatScore(nextThreat, nextMomentum),
      ...stats,
    },
  };
}

// =============================================================================
// 2. History / Attention Window Memory (bounded FIFO buffer of W report tokens)
// =============================================================================

export function createAttentionMemoryState(windowSize: number = 12): AttentionMemoryState {
  return {
    kind: 'attention_window',
    windowSize: Math.max(1, Math.floor(windowSize)),
    tokens: [],
    lastAttentionWeights: [],
    totalUpdates: 0,
    lastReviewTick: 0,
  };
}

function tokenFromReport(r: LawfulReport, reviewIndex: number): AttentionReportToken {
  return {
    tokenId: `${r.reportId}@r${reviewIndex}`,
    reviewIndex,
    observedTick: r.observedTick,
    receivedTick: r.receivedTick,
    sector: r.sector,
    spanNorm: clamp01(r.spanEstimate / 18),
    engaged: r.engaged ? 1 : 0,
    confidence: clamp01(r.confidence),
    stale: r.stale,
  };
}

export function updateAttentionMemory(
  prev: AttentionMemoryState,
  obs: LawfulReviewObservation,
  config: MemoryConfig,
): { state: AttentionMemoryState; belief: BeliefDistribution } {
  const newTokens = obs.deliveredReports.map((r) => tokenFromReport(r, obs.reviewIndex));
  const combined = [...prev.tokens, ...newTokens];
  const wSize = Math.max(1, config.attentionWindowSize);
  const tokens = combined.length > wSize ? combined.slice(combined.length - wSize) : combined;

  const sectorThreat = zeroSectorMap(0.18);
  const sectorMomentum = zeroSectorMap(0);
  const sectorUncertainty = zeroSectorMap(0.65);
  sectorThreat.rear = 0.08;

  const attentionWeights: { tokenId: string; weight: number }[] = [];

  if (tokens.length > 0) {
    const temp = Math.max(0.1, config.attentionTemperature);
    // Compute scaled dot-product attention logits between current review query
    // (prefers fresh, high-confidence, engaged, recent-tick tokens) and each token key.
    const logits = tokens.map((tok) => {
      const age = Math.max(0, obs.tick - tok.observedTick);
      const freshness = stalenessDecay(age, config.decayHalfLifeTicks);
      const stalePenalty = tok.stale || age >= config.staleAgeThresholdTicks ? -0.95 : 0;
      const recencyBonus = 0.65 * freshness;
      const confBonus = 1.15 * tok.confidence;
      const engBonus = 0.7 * tok.engaged;
      const spanBonus = 0.45 * tok.spanNorm;
      const score = (recencyBonus + confBonus + engBonus + spanBonus + stalePenalty) / temp;
      return score;
    });

    const maxLogit = Math.max(...logits);
    const exps = logits.map((l) => Math.exp(l - maxLogit));
    const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
    const weights = exps.map((e) => e / sumExp);

    const earlyThreat = zeroSectorMap(0);
    const earlyWeight = zeroSectorMap(0);
    const lateThreat = zeroSectorMap(0);
    const lateWeight = zeroSectorMap(0);
    const sectorMass = zeroSectorMap(0);

    const midTick =
      tokens.reduce((acc, t) => acc + t.observedTick, 0) / Math.max(1, tokens.length);

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const w = weights[i];
      attentionWeights.push({ tokenId: tok.tokenId, weight: Number(w.toFixed(6)) });

      const age = Math.max(0, obs.tick - tok.observedTick);
      const freshness = stalenessDecay(age, config.decayHalfLifeTicks);
      const intensity = clamp01(0.28 + tok.spanNorm * 0.55 + tok.engaged * 0.28);

      // Attention-weighted value aggregation into sector threat belief.
      sectorThreat[tok.sector] += w * intensity * (0.4 + 0.6 * freshness) * 1.45;
      sectorMass[tok.sector] += w;

      if (tok.observedTick >= midTick) {
        lateThreat[tok.sector] += intensity * (0.5 + w);
        lateWeight[tok.sector] += 0.5 + w;
      } else {
        earlyThreat[tok.sector] += intensity * (0.5 + w);
        earlyWeight[tok.sector] += 0.5 + w;
      }
    }

    for (const s of SECTORS) {
      sectorThreat[s] = Number(clamp01(sectorThreat[s]).toFixed(6));
      const earlyMean = earlyWeight[s] > 0 ? earlyThreat[s] / earlyWeight[s] : sectorThreat[s] * 0.7;
      const lateMean = lateWeight[s] > 0 ? lateThreat[s] / lateWeight[s] : sectorThreat[s];
      sectorMomentum[s] = Number(clampSigned((lateMean - earlyMean) * 1.6).toFixed(6));
      sectorUncertainty[s] = Number(clamp01(0.75 - sectorMass[s] * 0.95).toFixed(6));
    }
  }

  const nextState: AttentionMemoryState = {
    kind: 'attention_window',
    windowSize: wSize,
    tokens,
    lastAttentionWeights: attentionWeights,
    totalUpdates: prev.totalUpdates + 1,
    lastReviewTick: obs.tick,
  };

  const stats = summarizeReportStats(obs.deliveredReports, config.staleAgeThresholdTicks);
  const hypothesisWeights = inferHypothesisWeights(sectorThreat, sectorMomentum, sectorUncertainty);

  return {
    state: nextState,
    belief: {
      sectorThreat,
      sectorMomentum,
      sectorUncertainty,
      hypothesisWeights,
      activeThreatSector: pickActiveThreatSector(sectorThreat),
      developingThreatScore: computeDevelopingThreatScore(sectorThreat, sectorMomentum),
      ...stats,
    },
  };
}

export function createMemoryState(config: MemoryConfig): MemoryState {
  return config.kind === 'recurrent_gru_lite'
    ? createRecurrentMemoryState()
    : createAttentionMemoryState(config.attentionWindowSize);
}

export function updateMemory(
  state: MemoryState,
  obs: LawfulReviewObservation,
  config: MemoryConfig,
): { state: MemoryState; belief: BeliefDistribution } {
  if (state.kind === 'recurrent_gru_lite') {
    return updateRecurrentMemory(state, obs, config);
  }
  return updateAttentionMemory(state, obs, config);
}
