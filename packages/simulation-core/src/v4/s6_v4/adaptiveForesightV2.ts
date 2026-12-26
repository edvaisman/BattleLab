import type { D83ObjectiveControlPressure, D83ThreatAxis } from './types.js';

export const D83_AXES: readonly D83ThreatAxis[] = ['west', 'center', 'east', 'rear'];

export const D83_FIXED_TAIL_WEIGHTS: Record<1 | 4 | 16, number> = {
  1: 0,
  4: 0.22,
  16: 0.34,
};

/** Exact D64/D72/D79/D81 entropy-gated adaptive tailWeight parameters. */
export const D83_ADAPTIVE_GATE_PARAMS = {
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
 * D79/D81/D83 Objective-Aware Foresight gating parameters.
 */
export const D83_OBJECTIVE_GATE_PARAMS = {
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

export function computeObjectiveControlPressure(
  controlTickDelta: number,
  localForceRatio: number,
): D83ObjectiveControlPressure {
  const losingControl = controlTickDelta <= D83_OBJECTIVE_GATE_PARAMS.controlDeficitThreshold;
  const favorableForceRatio =
    localForceRatio >= D83_OBJECTIVE_GATE_PARAMS.favorableForceRatioThreshold;

  const deficitComponent = controlTickDelta < 0 ? clamp01(-controlTickDelta / 40) : 0;
  const ratioComponent = clamp01((localForceRatio - 0.95) / 0.4);
  const pressureScore = clamp01(
    Math.max(deficitComponent, ratioComponent * 0.85, losingControl && favorableForceRatio ? 1 : 0),
  );

  return {
    controlTickDelta,
    localForceRatio,
    losingControl,
    favorableForceRatio,
    pressureScore,
  };
}

export function computeAdaptiveTailWeightV1(
  mode: 'fixed' | 'adaptive_entropy_gated',
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
): number {
  if (mode === 'fixed') {
    return D83_FIXED_TAIL_WEIGHTS[continuationsK];
  }
  const maxW = D83_ADAPTIVE_GATE_PARAMS.maxTailWeightByK[continuationsK];
  if (maxW <= 0) return 0;
  const hNorm = computeNormalizedEntropy(beliefProbs);
  const z =
    D83_ADAPTIVE_GATE_PARAMS.entropySlope *
      (hNorm - D83_ADAPTIVE_GATE_PARAMS.entropyThreshold) +
    D83_ADAPTIVE_GATE_PARAMS.stalenessBoost * clamp01(stalenessNorm);
  return maxW * sigmoid(z);
}

export function computeObjectiveAwareTailWeight(
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
  objectivePressure: D83ObjectiveControlPressure,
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

  let suppression = D83_OBJECTIVE_GATE_PARAMS.maxSuppression * objectivePressure.pressureScore;
  if (objectivePressure.losingControl && objectivePressure.favorableForceRatio) {
    suppression = Math.max(suppression, D83_OBJECTIVE_GATE_PARAMS.maxSuppression);
  }
  if (
    objectivePressure.localForceRatio < D83_OBJECTIVE_GATE_PARAMS.unfavorableForceRatioThreshold &&
    !objectivePressure.losingControl
  ) {
    suppression = 0;
  }

  const tailWeight = baseTailWeight * (1 - clamp01(suppression));
  const suppressed =
    suppression >= 0.25 && baseTailWeight >= D83_OBJECTIVE_GATE_PARAMS.activationThreshold;
  return { tailWeight, baseTailWeight, suppressed };
}

export interface ForesightCandidate {
  directive: string;
  axis: D83ThreatAxis;
  nominalUtility: number;
  downsideRisk: number;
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

export function selectWithObjectiveAwareForesight(
  candidates: readonly ForesightCandidate[],
  beliefProbs: readonly number[],
  stalenessNorm: number,
  objectivePressure: D83ObjectiveControlPressure,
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
      ? D83_OBJECTIVE_GATE_PARAMS.passiveHoldPenaltyWhenPressured *
        Math.max(0.5, objectivePressure.pressureScore)
      : 0;

  let best = candidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const axisIdx = D83_AXES.indexOf(c.axis);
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
    activated: tailWeight >= D83_OBJECTIVE_GATE_PARAMS.activationThreshold,
    suppressed,
  };
}
