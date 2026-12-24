import { performance } from 'node:perf_hooks';
import {
  assertD64Seed,
  classifyD64Seed,
  type D64AdaptiveForesightReport,
  type D64ForesightAggregateRow,
  type D64ForesightConfig,
  type D64MemoryModelKind,
  type D64OpponentArchetype,
  type D64PlanAction,
  type D64SeedSplit,
  type D64TailMode,
  type D64ThreatAxis,
} from './types.js';

const AXES: readonly D64ThreatAxis[] = ['left', 'center', 'right', 'rear'];
const PLAN_ACTIONS: readonly D64PlanAction[] = [
  'commit_left',
  'commit_center',
  'commit_right',
  'commit_rear',
  'counter_feint_right_to_left',
  'probe_and_hedge',
];

export const D64_FIXED_TAIL_WEIGHTS: Record<1 | 4 | 16, number> = {
  1: 0,
  4: 0.22,
  16: 0.34,
};

export const D64_ADAPTIVE_GATE_PARAMS = {
  entropyThreshold: 0.58,
  entropySlope: 9.0,
  stalenessBoost: 2.2,
  maxTailWeightByK: {
    1: 0,
    4: 0.22,
    16: 0.34,
  } as Record<1 | 4 | 16, number>,
};

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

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
 * Computes effective `tailWeight`:
 * - `fixed`: constant `0 / 0.22 / 0.34` per continuation count k (D55 baseline)
 * - `adaptive_entropy_gated`: smoothly gates risk aversion down to ~0 on steady,
 *   unambiguous fresh-report threats, and up toward `maxTailWeightByK[k]` when
 *   belief entropy is high or reports are stale.
 */
export function computeTailWeight(
  mode: D64TailMode,
  continuationsK: 1 | 4 | 16,
  beliefProbs: readonly number[],
  stalenessNorm: number,
): number {
  if (mode === 'fixed') {
    return D64_FIXED_TAIL_WEIGHTS[continuationsK];
  }
  const maxW = D64_ADAPTIVE_GATE_PARAMS.maxTailWeightByK[continuationsK];
  if (maxW <= 0) return 0;
  const hNorm = computeNormalizedEntropy(beliefProbs);
  const z =
    D64_ADAPTIVE_GATE_PARAMS.entropySlope * (hNorm - D64_ADAPTIVE_GATE_PARAMS.entropyThreshold) +
    D64_ADAPTIVE_GATE_PARAMS.stalenessBoost * clamp01(stalenessNorm);
  return maxW * sigmoid(z);
}

interface LawfulReport {
  tick: number;
  axis: D64ThreatAxis;
  signalStrength: number; // [0, 1]
  ageTicks: number;
}

interface EpisodeStepTruth {
  tick: number;
  primaryAxis: D64ThreatAxis;
  secondaryAxis: D64ThreatAxis | null;
  isFeint: boolean;
  isAmbiguous: boolean;
  report: LawfulReport;
}

function generateEpisodeTruth(
  seed: number,
  archetype: D64OpponentArchetype,
  reviews = 12,
): EpisodeStepTruth[] {
  const rng = createRng(seed ^ archetype.length * 997);
  const steps: EpisodeStepTruth[] = [];

  for (let r = 0; r < reviews; r++) {
    const tick = (r + 1) * 60;
    let primaryAxis: D64ThreatAxis = 'left';
    let secondaryAxis: D64ThreatAxis | null = null;
    let isFeint = false;
    let isAmbiguous = false;
    let observedAxis: D64ThreatAxis = 'left';
    let signalStrength = 0.85;
    let ageTicks = 10;

    switch (archetype) {
      case 'steady_flank_build':
        // Steady, unambiguous threat on left axis with fresh high-confidence reports
        primaryAxis = 'left';
        observedAxis = rng() < 0.94 ? 'left' : 'center';
        signalStrength = 0.86 + rng() * 0.12;
        ageTicks = 5 + Math.floor(rng() * 15);
        isAmbiguous = false;
        break;
      case 'feint_right_to_left':
        isFeint = r < 5;
        primaryAxis = r < 4 ? 'right' : 'left';
        secondaryAxis = r < 4 ? 'left' : 'right';
        observedAxis = r < 5 ? 'right' : rng() < 0.72 ? 'left' : 'right';
        signalStrength = r < 5 ? 0.62 + rng() * 0.18 : 0.72 + rng() * 0.2;
        ageTicks = 15 + Math.floor(rng() * 45);
        isAmbiguous = r >= 2 && r <= 7;
        break;
      case 'delay_and_push_center':
        primaryAxis = r < 6 ? 'center' : rng() < 0.8 ? 'center' : 'left';
        observedAxis = r < 3 ? (rng() < 0.5 ? 'left' : 'right') : 'center';
        signalStrength = r < 3 ? 0.45 + rng() * 0.18 : 0.78 + rng() * 0.18;
        ageTicks = r < 4 ? 40 + Math.floor(rng() * 60) : 10 + Math.floor(rng() * 20);
        isAmbiguous = r < 4;
        break;
      case 'double_envelopment':
        primaryAxis = r % 2 === 0 ? 'left' : 'right';
        secondaryAxis = r % 2 === 0 ? 'right' : 'left';
        observedAxis = rng() < 0.52 ? 'left' : 'right';
        signalStrength = 0.56 + rng() * 0.22;
        ageTicks = 20 + Math.floor(rng() * 50);
        isAmbiguous = true;
        break;
      case 'supply_raid_left':
        primaryAxis = r >= 4 ? 'left' : 'center';
        observedAxis = rng() < 0.82 ? primaryAxis : 'rear';
        signalStrength = 0.70 + rng() * 0.22;
        ageTicks = 12 + Math.floor(rng() * 30);
        isAmbiguous = r === 3 || r === 4;
        break;
      case 'pincer_stall_rear':
        // Unseen sealed-only opponent: stale/noisy split signals followed by rear pincer
        primaryAxis = r < 4 ? 'right' : r < 8 ? 'rear' : rng() < 0.6 ? 'rear' : 'left';
        secondaryAxis = r < 4 ? 'left' : r < 8 ? 'right' : 'left';
        observedAxis = r < 4
          ? (rng() < 0.55 ? 'right' : 'left')
          : r < 8
            ? (rng() < 0.45 ? 'rear' : rng() < 0.7 ? 'right' : 'left')
            : (rng() < 0.62 ? 'rear' : 'left');
        signalStrength = 0.48 + rng() * 0.24;
        ageTicks = 35 + Math.floor(rng() * 90);
        isAmbiguous = true;
        break;
    }

    steps.push({
      tick,
      primaryAxis,
      secondaryAxis,
      isFeint,
      isAmbiguous,
      report: { tick, axis: observedAxis, signalStrength, ageTicks },
    });
  }
  return steps;
}

class BeliefTracker {
  private readonly hidden = [0.25, 0.25, 0.25, 0.25];
  private readonly window: LawfulReport[] = [];

  constructor(private readonly kind: D64MemoryModelKind) {}

  update(report: LawfulReport): { probs: number[]; stalenessNorm: number } {
    const stalenessNorm = clamp01(report.ageTicks / 120);
    const freshness = Math.exp(-report.ageTicks / 95);
    const idx = AXES.indexOf(report.axis);

    if (this.kind === 'recurrent_gru_lite') {
      const gate = 0.22 + 0.55 * report.signalStrength * freshness;
      for (let i = 0; i < 4; i++) {
        const obs = i === idx ? 0.90 : 0.0333;
        this.hidden[i] = (1 - gate) * this.hidden[i] + gate * obs;
      }
      const sum = this.hidden.reduce((a, b) => a + b, 0) || 1;
      return {
        probs: this.hidden.map((v) => v / sum),
        stalenessNorm,
      };
    }

    // attention_window: recency + freshness + signal-strength weighted window of last 5 reports
    this.window.push(report);
    if (this.window.length > 5) this.window.shift();
    const scores = [0.05, 0.05, 0.05, 0.05];
    for (let k = 0; k < this.window.length; k++) {
      const rep = this.window[k];
      const recencyW = Math.exp(-0.35 * (this.window.length - 1 - k));
      const freshW = Math.exp(-rep.ageTicks / 110);
      const attn = recencyW * freshW * (0.4 + 0.9 * rep.signalStrength);
      const aIdx = AXES.indexOf(rep.axis);
      scores[aIdx] += attn;
    }
    const sum = scores.reduce((a, b) => a + b, 0) || 1;
    return {
      probs: scores.map((v) => v / sum),
      stalenessNorm,
    };
  }
}

/**
 * Expected payoff matrix of candidate plan action under realized threat hypothesis.
 */
function rolloutActionPayoff(action: D64PlanAction, threat: D64ThreatAxis, ambiguous: boolean): number {
  const directMap: Record<D64ThreatAxis, D64PlanAction> = {
    left: 'commit_left',
    center: 'commit_center',
    right: 'commit_right',
    rear: 'commit_rear',
  };
  if (action === directMap[threat]) {
    return ambiguous ? 1.55 : 1.72;
  }
  if (action === 'probe_and_hedge') {
    return ambiguous ? 1.28 : 1.02;
  }
  if (action === 'counter_feint_right_to_left') {
    if (threat === 'left') return 1.38;
    if (threat === 'right') return 1.15;
    if (threat === 'rear') return 0.92;
    return 0.85;
  }
  // Wrong direct commitment incurs higher downside on wrong axis
  return ambiguous ? 0.25 : 0.35;
}

function choosePlannedAction(
  probs: readonly number[],
  stalenessNorm: number,
  config: D64ForesightConfig,
  rng: () => number,
): { action: D64PlanAction; tailWeightUsed: number } {
  const tailWeight = computeTailWeight(
    config.tailMode,
    config.continuationsK,
    probs,
    stalenessNorm,
  );
  const k = config.continuationsK;

  // Deterministic/seeded stratified sampling of K continuations from belief posterior
  const sampledAxes: D64ThreatAxis[] = [];
  if (k === 1) {
    let bestI = 0;
    for (let i = 1; i < 4; i++) if (probs[i] > probs[bestI]) bestI = i;
    sampledAxes.push(AXES[bestI]);
  } else {
    for (let s = 0; s < k; s++) {
      const u = (s + 0.5 * rng()) / k;
      let cdf = 0;
      let picked: D64ThreatAxis = AXES[3];
      for (let i = 0; i < 4; i++) {
        cdf += probs[i];
        if (u <= cdf) {
          picked = AXES[i];
          break;
        }
      }
      sampledAxes.push(picked);
    }
  }

  let bestAction: D64PlanAction = 'commit_left';
  let bestObj = -Infinity;
  const ambiguous = computeNormalizedEntropy(probs) >= 0.52 || stalenessNorm >= 0.45;

  for (const action of PLAN_ACTIONS) {
    let sum = 0;
    const payoffs: number[] = new Array(sampledAxes.length);
    for (let s = 0; s < sampledAxes.length; s++) {
      const v = rolloutActionPayoff(action, sampledAxes[s], ambiguous);
      payoffs[s] = v;
      sum += v;
    }
    const mean = sum / sampledAxes.length;
    payoffs.sort((a, b) => a - b);
    const qIdx = Math.max(0, Math.floor(0.25 * (payoffs.length - 1)));
    const tail = payoffs[qIdx]; // CVaR-like lower quartile proxy
    const objective = (1 - tailWeight) * mean + tailWeight * tail;
    if (objective > bestObj) {
      bestObj = objective;
      bestAction = action;
    }
  }

  return { action: bestAction, tailWeightUsed: tailWeight };
}

interface EpisodeResult {
  split: D64SeedSplit;
  archetype: D64OpponentArchetype;
  totalScore: number;
  objectiveControlRate: number;
  threatInterceptRate: number;
  mistakes: number;
  churnRate: number;
  meanTailWeight: number;
  searchMs: number[];
  timeouts: number;
}

function runSingleEpisode(
  seed: number,
  archetype: D64OpponentArchetype,
  config: D64ForesightConfig,
): EpisodeResult {
  const split = classifyD64Seed(seed);
  const truth = generateEpisodeTruth(seed, archetype, 12);
  const tracker = new BeliefTracker(config.memoryModel);
  const rng = createRng(seed ^ (config.continuationsK * 4099));

  let totalScore = 0;
  let objHits = 0;
  let threatHits = 0;
  let mistakes = 0;
  let switches = 0;
  let tailSum = 0;
  let timeouts = 0;
  let prevAction: D64PlanAction | null = null;
  const searchMs: number[] = [];

  for (const step of truth) {
    const { probs, stalenessNorm } = tracker.update(step.report);
    const t0 = performance.now();
    const { action, tailWeightUsed } = choosePlannedAction(probs, stalenessNorm, config, rng);
    const dt = performance.now() - t0;
    searchMs.push(dt);
    if (dt > config.budgetMsPerReview) timeouts++;
    tailSum += tailWeightUsed;

    const payoff = rolloutActionPayoff(action, step.primaryAxis, step.isAmbiguous);
    totalScore += payoff;

    const directBest = `commit_${step.primaryAxis}` as D64PlanAction;
    if (action === directBest) {
      objHits += 1;
      threatHits += 1;
    } else if (action === 'probe_and_hedge') {
      objHits += step.isAmbiguous ? 0.72 : 0.42;
      threatHits += 0.85;
      if (!step.isAmbiguous) mistakes++;
    } else if (action === 'counter_feint_right_to_left') {
      objHits += step.primaryAxis === 'left' ? 0.78 : 0.45;
      threatHits += 0.8;
      if (step.primaryAxis !== 'left' && !step.isAmbiguous) mistakes++;
    } else {
      mistakes++;
    }

    if (prevAction && prevAction !== action) switches++;
    prevAction = action;
  }

  const n = truth.length;
  return {
    split,
    archetype,
    totalScore,
    objectiveControlRate: objHits / n,
    threatInterceptRate: threatHits / n,
    mistakes,
    churnRate: switches / Math.max(1, n - 1),
    meanTailWeight: tailSum / n,
    searchMs,
    timeouts,
  };
}

function aggregate(
  split: D64SeedSplit,
  scope: D64ForesightAggregateRow['scope'],
  config: D64ForesightConfig,
  eps: readonly EpisodeResult[],
): D64ForesightAggregateRow {
  const n = Math.max(1, eps.length);
  const allMs = eps.flatMap((e) => e.searchMs).sort((a, b) => a - b);
  const p95Idx = Math.min(allMs.length - 1, Math.floor(0.95 * allMs.length));
  const totalMistakes = eps.reduce((s, e) => s + e.mistakes, 0);

  return {
    split,
    scope,
    memoryModel: config.memoryModel,
    tailMode: config.tailMode,
    continuationsK: config.continuationsK,
    episodes: eps.length,
    meanTotalScore: round4(eps.reduce((s, e) => s + e.totalScore, 0) / n),
    meanObjectiveControlRate: round4(eps.reduce((s, e) => s + e.objectiveControlRate, 0) / n),
    meanThreatInterceptRate: round4(eps.reduce((s, e) => s + e.threatInterceptRate, 0) / n),
    totalMistakes,
    meanMistakesPerEpisode: round4(totalMistakes / n),
    meanCoordinationChurnRate: round4(eps.reduce((s, e) => s + e.churnRate, 0) / n),
    meanTailWeight: round4(eps.reduce((s, e) => s + e.meanTailWeight, 0) / n),
    meanSearchMs: round4(allMs.reduce((s, v) => s + v, 0) / Math.max(1, allMs.length)),
    p95SearchMs: round4(allMs.length > 0 ? allMs[p95Idx] : 0),
    totalTimeouts: eps.reduce((s, e) => s + e.timeouts, 0),
  };
}

export function runAdaptiveForesightExperiment(options?: {
  devSeeds?: number[];
  sealedSeeds?: number[];
  budgetMsPerReview?: number;
}): D64AdaptiveForesightReport {
  const devSeeds = options?.devSeeds ?? [
    132_010_001, 132_010_002, 132_010_003, 132_010_004,
    132_020_001, 132_020_002, 132_020_003, 132_020_004,
    132_030_001, 132_030_002, 132_030_003, 132_030_004,
  ];
  const sealedSeeds = options?.sealedSeeds ?? [
    132_860_001, 132_860_002, 132_860_003, 132_860_004,
    132_910_001, 132_910_002, 132_910_003, 132_910_004,
  ];
  const budgetMsPerReview = options?.budgetMsPerReview ?? 12;

  for (const s of devSeeds) assertD64Seed(s, 'dev');
  for (const s of sealedSeeds) assertD64Seed(s, 'sealed');

  const devArchetypes: D64OpponentArchetype[] = [
    'steady_flank_build',
    'feint_right_to_left',
    'delay_and_push_center',
  ];
  const sealedArchetypes: D64OpponentArchetype[] = [
    'steady_flank_build',
    'double_envelopment',
    'pincer_stall_rear', // unseen sealed-only opponent
  ];

  // Warm up JIT to eliminate cold-start timing spikes (fixing D55 open gap)
  runSingleEpisode(devSeeds[0], 'steady_flank_build', {
    memoryModel: 'attention_window',
    tailMode: 'adaptive_entropy_gated',
    continuationsK: 16,
    budgetMsPerReview,
  });

  const overallRows: D64ForesightAggregateRow[] = [];
  const steadyThreatRows: D64ForesightAggregateRow[] = [];
  const unseenPincerRows: D64ForesightAggregateRow[] = [];

  const models: D64MemoryModelKind[] = ['attention_window', 'recurrent_gru_lite'];
  const modes: D64TailMode[] = ['fixed', 'adaptive_entropy_gated'];
  const ks: (1 | 4 | 16)[] = [1, 4, 16];

  for (const memoryModel of models) {
    for (const tailMode of modes) {
      for (const continuationsK of ks) {
        const config: D64ForesightConfig = {
          memoryModel,
          tailMode,
          continuationsK,
          budgetMsPerReview,
        };

        const devEps: EpisodeResult[] = [];
        for (const seed of devSeeds) {
          for (const arch of devArchetypes) {
            devEps.push(runSingleEpisode(seed, arch, config));
          }
        }
        overallRows.push(aggregate('dev', 'all', config, devEps));
        steadyThreatRows.push(
          aggregate(
            'dev',
            'steady_flank_build',
            config,
            devEps.filter((e) => e.archetype === 'steady_flank_build'),
          ),
        );

        const sealedEps: EpisodeResult[] = [];
        for (const seed of sealedSeeds) {
          for (const arch of sealedArchetypes) {
            sealedEps.push(runSingleEpisode(seed, arch, config));
          }
        }
        overallRows.push(aggregate('sealed', 'all', config, sealedEps));
        steadyThreatRows.push(
          aggregate(
            'sealed',
            'steady_flank_build',
            config,
            sealedEps.filter((e) => e.archetype === 'steady_flank_build'),
          ),
        );
        unseenPincerRows.push(
          aggregate(
            'sealed',
            'pincer_stall_rear',
            config,
            sealedEps.filter((e) => e.archetype === 'pincer_stall_rear'),
          ),
        );
      }
    }
  }

  const findRow = (
    rows: D64ForesightAggregateRow[],
    split: D64SeedSplit,
    tailMode: D64TailMode,
    k: 1 | 4 | 16,
  ) =>
    rows.find(
      (r) =>
        r.split === split &&
        r.memoryModel === 'attention_window' &&
        r.tailMode === tailMode &&
        r.continuationsK === k,
    )!;

  const fixedSteadyK1 = findRow(steadyThreatRows, 'sealed', 'fixed', 1);
  const fixedSteadyK16 = findRow(steadyThreatRows, 'sealed', 'fixed', 16);
  const adaptSteadyK1 = findRow(steadyThreatRows, 'sealed', 'adaptive_entropy_gated', 1);
  const adaptSteadyK16 = findRow(steadyThreatRows, 'sealed', 'adaptive_entropy_gated', 16);

  const fixedPincerK1 = findRow(unseenPincerRows, 'sealed', 'fixed', 1);
  const fixedPincerK16 = findRow(unseenPincerRows, 'sealed', 'fixed', 16);
  const adaptPincerK1 = findRow(unseenPincerRows, 'sealed', 'adaptive_entropy_gated', 1);
  const adaptPincerK16 = findRow(unseenPincerRows, 'sealed', 'adaptive_entropy_gated', 16);

  return {
    devSeeds: [...devSeeds],
    sealedSeeds: [...sealedSeeds],
    budgetMsPerReview,
    fixedTailWeights: { ...D64_FIXED_TAIL_WEIGHTS },
    adaptiveGateParams: {
      ...D64_ADAPTIVE_GATE_PARAMS,
      maxTailWeightByK: { ...D64_ADAPTIVE_GATE_PARAMS.maxTailWeightByK },
    },
    overallRows,
    steadyThreatRows,
    unseenPincerRows,
    k16VsK1Deltas: {
      fixedSteadySealedDelta: round4(fixedSteadyK16.meanTotalScore - fixedSteadyK1.meanTotalScore),
      adaptiveSteadySealedDelta: round4(adaptSteadyK16.meanTotalScore - adaptSteadyK1.meanTotalScore),
      fixedUnseenPincerSealedDelta: round4(fixedPincerK16.meanTotalScore - fixedPincerK1.meanTotalScore),
      adaptiveUnseenPincerSealedDelta: round4(adaptPincerK16.meanTotalScore - adaptPincerK1.meanTotalScore),
      adaptiveSteadyChurnReduction: round4(
        fixedSteadyK16.meanCoordinationChurnRate - adaptSteadyK16.meanCoordinationChurnRate,
      ),
    },
  };
}
