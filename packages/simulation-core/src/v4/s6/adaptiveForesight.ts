import type { D72ThreatAxis } from './types.js';

export const D72_AXES: readonly D72ThreatAxis[] = ['west', 'center', 'east', 'rear'];

export const D72_FIXED_TAIL_WEIGHTS: Record<1 | 4 | 16, number> = {
  1: 0,
  4: 0.22,
  16: 0.34,
};

/** Exact D64 entropy-gated adaptive tailWeight parameters. */
export const D72_ADAPTIVE_GATE_PARAMS = {
  entropyThreshold: 0.58,
  entropySlope: 9.0,
  stalenessBoost: 2.2,
  maxTailWeightByK: {
    1: 0,
    4: 0.22,
    16: 0.34,
  } as Record<1 | 4 | 16, number>,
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
 * Exact D64 entropy-gated `tailWeight`:
 * smoothly gates tail-risk aversion down near 0 when threats are concentrated
 * and fresh, and up toward `maxTailWeightByK[k]` when belief entropy is high
 * or reports are stale.
 */
export function computeAdaptiveTailWeight(
  mode: 'fixed' | 'adaptive_entropy_gated',
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
): number {
  if (mode === 'fixed') {
    return D72_FIXED_TAIL_WEIGHTS[continuationsK];
  }
  const maxW = D72_ADAPTIVE_GATE_PARAMS.maxTailWeightByK[continuationsK];
  if (maxW <= 0) return 0;
  const hNorm = computeNormalizedEntropy(beliefProbs);
  const z =
    D72_ADAPTIVE_GATE_PARAMS.entropySlope *
      (hNorm - D72_ADAPTIVE_GATE_PARAMS.entropyThreshold) +
    D72_ADAPTIVE_GATE_PARAMS.stalenessBoost * clamp01(stalenessNorm);
  return maxW * sigmoid(z);
}

export interface ForesightCandidate {
  directive: string;
  axis: D72ThreatAxis;
  nominalUtility: number;
  downsideRisk: number;
}

export interface ForesightDecision {
  chosen: ForesightCandidate;
  tailWeight: number;
  entropy: number;
  activated: boolean;
}

/**
 * Scores candidate live directives using risk-adjusted utility:
 *   score(c) = nominalUtility - tailWeight * (downsideRisk * (1 + belief[axis]))
 * When `tailWeight` is gated up (high entropy / stale reports), the controller
 * shifts away from brittle single-axis pushes toward hedged / high-robustness options.
 */
export function selectWithAdaptiveForesight(
  candidates: readonly ForesightCandidate[],
  beliefProbs: readonly number[],
  stalenessNorm: number,
  continuationsK: 1 | 4 | 16 = 16,
  mode: 'fixed' | 'adaptive_entropy_gated' = 'adaptive_entropy_gated',
): ForesightDecision {
  const entropy = computeNormalizedEntropy(beliefProbs);
  const tailWeight = computeAdaptiveTailWeight(mode, continuationsK, beliefProbs, stalenessNorm);
  let best = candidates[0];
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const axisIdx = D72_AXES.indexOf(c.axis);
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
    entropy,
    activated: tailWeight >= 0.05,
  };
}
