import type { D79ObjectiveControlPressure, D79ThreatAxis } from './types.js';

export const D79_AXES: readonly D79ThreatAxis[] = ['west', 'center', 'east', 'rear'];

export const D79_FIXED_TAIL_WEIGHTS: Record<1 | 4 | 16, number> = {
  1: 0,
  4: 0.22,
  16: 0.34,
};

/** Exact D64/D72 entropy-gated adaptive tailWeight parameters. */
export const D79_ADAPTIVE_GATE_PARAMS = {
  entropyThreshold: 0.58,
  entropySlope: 9.0,
  stalenessBoost: 2.2,
  maxTailWeightByK: {
    1: 0,
    4: 0.22,
    16: 0.34,
  } as Record<1 | 4 | 16, number>,
};

/**
 * D79 Objective-Aware Foresight gating parameters:
 * suppresses tailWeight and passive `hold`/`return` hedging when losing
 * objective-control ticks or holding a favorable local force ratio, while
 * allowing cautious hedging when ahead on objectives or outnumbered.
 */
export const D79_OBJECTIVE_GATE_PARAMS = {
  controlDeficitThreshold: -2,
  favorableForceRatioThreshold: 1.05,
  unfavorableForceRatioThreshold: 0.9,
  maxSuppression: 0.88,
  passiveHoldPenaltyWhenPressured: 0.28,
  activationThreshold: 0.05,
};

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function sigmoid(x: number): number {
  if (x >= 0) return 1 / (1 + Math.exp(-x));
  const e = Math.exp(x);
  return e / (1 + e);
}

/** Normalized Shannon entropy in [0, 1] over the 4 threat axes. */
export function computeNormalizedEntropy(probs: readonly number[]): number {
  const maxH = Math.log(probs.length || 1);
  if (maxH <= 0) return 0;
  let h = 0;
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i];
    if (p > 1e-12) h -= p * Math.log(p);
  }
  return clamp01(h / maxH);
}

/**
 * Computes objective-control pressure from live control-tick deficit and local
 * force ratio around the contested objective.
 */
export function computeObjectiveControlPressure(
  controlTickDelta: number,
  localForceRatio: number,
): D79ObjectiveControlPressure {
  const losingControl = controlTickDelta <= D79_OBJECTIVE_GATE_PARAMS.controlDeficitThreshold;
  const favorableForceRatio =
    localForceRatio >= D79_OBJECTIVE_GATE_PARAMS.favorableForceRatioThreshold;

  // Deficit pressure rises smoothly from 0 at delta=0 to 1 at delta<=-40
  const deficitComponent = controlTickDelta < 0 ? clamp01(-controlTickDelta / 40) : 0;
  // Force-ratio advantage pressure rises smoothly from 0 at ratio=0.95 to 1 at ratio>=1.35
  const ratioComponent = clamp01((localForceRatio - 0.95) / 0.4);
  const pressureScore = clamp01(Math.max(deficitComponent, ratioComponent * 0.85, losingControl && favorableForceRatio ? 1 : 0));

  return {
    controlTickDelta,
    localForceRatio,
    losingControl,
    favorableForceRatio,
    pressureScore,
  };
}

/**
 * Exact D72 v1 entropy-gated `tailWeight` baseline.
 */
export function computeAdaptiveTailWeightV1(
  mode: 'fixed' | 'adaptive_entropy_gated',
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
): number {
  if (mode === 'fixed') {
    return D79_FIXED_TAIL_WEIGHTS[continuationsK];
  }
  const maxW = D79_ADAPTIVE_GATE_PARAMS.maxTailWeightByK[continuationsK];
  if (maxW <= 0) return 0;
  const hNorm = computeNormalizedEntropy(beliefProbs);
  const z =
    D79_ADAPTIVE_GATE_PARAMS.entropySlope *
      (hNorm - D79_ADAPTIVE_GATE_PARAMS.entropyThreshold) +
    D79_ADAPTIVE_GATE_PARAMS.stalenessBoost * clamp01(stalenessNorm);
  return maxW * sigmoid(z);
}

/**
 * D79 objective-aware `tailWeight`:
 * gates D72's entropy-based tailWeight down when losing objective control
 * ticks or holding a favorable local force ratio so the controller contests
 * objectives instead of over-hedging to `hold`.
 */
export function computeObjectiveAwareTailWeight(
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
  objectivePressure: D79ObjectiveControlPressure,
): { tailWeight: number; baseTailWeight: number; suppressed: boolean } {
  const baseTailWeight = computeAdaptiveTailWeightV1(
    'adaptive_entropy_gated',
    continuationsK,
    beliefProbs,
    stalenessNorm,
  );
  if (baseTailWeight <= 0) {
    return { tailWeight: 0, baseTailWeight: 0, suppressed: false };
  }

  let suppression = D79_OBJECTIVE_GATE_PARAMS.maxSuppression * objectivePressure.pressureScore;
  if (objectivePressure.losingControl && objectivePressure.favorableForceRatio) {
    suppression = Math.max(suppression, D79_OBJECTIVE_GATE_PARAMS.maxSuppression);
  }
  // When outnumbered and NOT losing control significantly, preserve full hedging power
  if (
    objectivePressure.localForceRatio < D79_OBJECTIVE_GATE_PARAMS.unfavorableForceRatioThreshold &&
    !objectivePressure.losingControl
  ) {
    suppression = 0;
  }

  const tailWeight = baseTailWeight * (1 - clamp01(suppression));
  const suppressed = suppression >= 0.25 && baseTailWeight >= D79_OBJECTIVE_GATE_PARAMS.activationThreshold;
  return { tailWeight, baseTailWeight, suppressed };
}

export interface ForesightCandidate {
  directive: string;
  axis: D79ThreatAxis;
  nominalUtility: number;
  downsideRisk: number;
  /** True for passive retreat/hold fallbacks that concede contested objectives. */
  isPassive?: boolean;
}

export interface ForesightDecision {
  chosen: ForesightCandidate;
  tailWeight: number;
  baseTailWeight: number;
  entropy: number;
  activated: boolean;
  suppressed: boolean;
}

/**
 * Exact D72 v1 foresight selector (baseline arm).
 */
export function selectWithAdaptiveForesightV1(
  candidates: readonly ForesightCandidate[],
  beliefProbs: readonly number[],
  stalenessNorm: number,
  continuationsK: 1 | 4 | 16 = 16,
  mode: 'fixed' | 'adaptive_entropy_gated' = 'adaptive_entropy_gated',
): ForesightDecision {
  const entropy = computeNormalizedEntropy(beliefProbs);
  const tailWeight = computeAdaptiveTailWeightV1(mode, continuationsK, beliefProbs, stalenessNorm);
  let best = candidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const axisIdx = D79_AXES.indexOf(c.axis);
    const axisProb = axisIdx >= 0 ? beliefProbs[axisIdx] : 0.25;
    const score = c.nominalUtility - tailWeight * c.downsideRisk * (1 + axisProb);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return {
    chosen: best,
    tailWeight,
    baseTailWeight: tailWeight,
    entropy,
    activated: tailWeight >= D79_OBJECTIVE_GATE_PARAMS.activationThreshold,
    suppressed: false,
  };
}

/**
 * D79 Objective-Aware Foresight selector:
 * 1. Gates `tailWeight` on objective-control pressure (`losingControl` / `favorableForceRatio`).
 * 2. Penalizes passive fallback orders (`hold`, `return`, `supply-south`) when
 *    under objective pressure so contested objectives are not yielded unnecessarily.
 * 3. Still shifts among active contesting maneuvers (e.g. `cross-west`/`cross-east`
 *    instead of frontal `cross-bridge`) when `tailWeight` is active to reduce casualties.
 */
export function selectWithObjectiveAwareForesight(
  candidates: readonly ForesightCandidate[],
  beliefProbs: readonly number[],
  stalenessNorm: number,
  objectivePressure: D79ObjectiveControlPressure,
  continuationsK: 1 | 4 | 16 = 16,
): ForesightDecision {
  const entropy = computeNormalizedEntropy(beliefProbs);
  const { tailWeight, baseTailWeight, suppressed } = computeObjectiveAwareTailWeight(
    continuationsK,
    beliefProbs,
    stalenessNorm,
    objectivePressure,
  );
  const holdPenalty =
    objectivePressure.losingControl || objectivePressure.favorableForceRatio
      ? D79_OBJECTIVE_GATE_PARAMS.passiveHoldPenaltyWhenPressured *
        Math.max(0.5, objectivePressure.pressureScore)
      : 0;

  let best = candidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const axisIdx = D79_AXES.indexOf(c.axis);
    const axisProb = axisIdx >= 0 ? beliefProbs[axisIdx] : 0.25;
    let score = c.nominalUtility - tailWeight * c.downsideRisk * (1 + axisProb);
    if (c.isPassive && holdPenalty > 0) {
      score -= holdPenalty;
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return {
    chosen: best,
    tailWeight,
    baseTailWeight,
    entropy,
    activated: tailWeight >= D79_OBJECTIVE_GATE_PARAMS.activationThreshold,
    suppressed,
  };
}
