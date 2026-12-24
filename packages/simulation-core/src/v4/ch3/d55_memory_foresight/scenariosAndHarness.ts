/**
 * Neon #164 Delivery 55 — Scenarios, Evaluation Harness & Concrete Demonstrations.
 *
 * Strictly enforces:
 *   - Seed range: 123,000,000..123,999,999
 *     - dev/selection: 123,000,000..123,849,999
 *     - sealed 15%:    123,850,000..123,999,999
 *   - Playable actor receives ONLY `LawfulReviewObservation`.
 *   - Offline ground truth (`OfflineDiagnosticGroundTruth`) is strictly quarantined
 *     inside the post-hoc evaluator.
 */

import { SeededRng } from '../../../rng.js';
import { createMemoryForesightGeneral } from './generalPlanner.js';
import { computeLawfulReportConfidence, DEFAULT_STALE_AGE_TICKS } from './lawfulObserver.js';
import { PLAN_TEMPLATES, PLAN_TEMPLATE_ASSIGNMENTS } from './predictiveSearch.js';
import {
  D55_DEV_SEED_MAX,
  D55_SEALED_SEED_MIN,
  D55_SEED_MAX,
  D55_SEED_MIN,
  DEV_OPPONENT_ARCHETYPES,
  SECTORS,
  UNSEEN_OPPONENT_ARCHETYPES,
  type EpisodeSummary,
  type LawfulReport,
  type LawfulReviewObservation,
  type MemoryModelKind,
  type OfflineDiagnosticGroundTruth,
  type OpponentArchetype,
  type OwnCommanderStatus,
  type PlanTemplateId,
  type SectorId,
  type ThreatHypothesisKind,
} from './types.js';

export const REVIEW_INTERVAL_TICKS = 60;
export const REVIEWS_PER_EPISODE = 10;

export function assertValidD55Seed(seed: number, split: 'dev' | 'sealed'): void {
  if (!Number.isInteger(seed) || seed < D55_SEED_MIN || seed > D55_SEED_MAX) {
    throw new Error(`Seed ${seed} outside D55 range [${D55_SEED_MIN}, ${D55_SEED_MAX}]`);
  }
  if (split === 'dev' && seed > D55_DEV_SEED_MAX) {
    throw new Error(`Dev seed ${seed} violates sealed boundary (<= ${D55_DEV_SEED_MAX})`);
  }
  if (split === 'sealed' && seed < D55_SEALED_SEED_MIN) {
    throw new Error(`Sealed seed ${seed} must be >= ${D55_SEALED_SEED_MIN}`);
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function primarySectorOf(p: Record<SectorId, number>): SectorId {
  let best: SectorId = 'center';
  let maxVal = -1;
  for (const s of SECTORS) {
    if (p[s] > maxVal) {
      maxVal = p[s];
      best = s;
    }
  }
  return best;
}

interface GeneratedReviewPair {
  readonly observation: LawfulReviewObservation;
  readonly offlineTruth: OfflineDiagnosticGroundTruth;
}

/**
 * Generates a developing-threat episode as paired `(observation, offlineTruth)`
 * entries. Callers pass ONLY `observation` to the General and pass `offlineTruth`
 * ONLY to the post-hoc scorer.
 */
export function generateDevelopingThreatEpisode(
  seed: number,
  split: 'dev' | 'sealed',
  archetype: OpponentArchetype,
  reviewsCount: number = REVIEWS_PER_EPISODE,
): GeneratedReviewPair[] {
  assertValidD55Seed(seed, split);
  const rng = new SeededRng(seed);
  const flipLR = rng.next() < 0.5;
  const sideSwap = (s: SectorId): SectorId => {
    if (!flipLR) return s;
    if (s === 'left') return 'right';
    if (s === 'right') return 'left';
    return s;
  };

  const pairs: GeneratedReviewPair[] = [];
  const baseLeft = 0.2 + rng.next() * 0.1;
  const baseRight = 0.2 + rng.next() * 0.1;

  for (let r = 0; r < reviewsCount; r++) {
    const tick = (r + 1) * REVIEW_INTERVAL_TICKS;
    const prog = r / Math.max(1, reviewsCount - 1);

    let pressure: Record<SectorId, number> = {
      left: baseLeft,
      center: 0.3,
      right: baseRight,
      rear: 0.08,
    };
    let hypothesis: ThreatHypothesisKind = 'hold_attrition';
    let isFeintActive = false;

    if (archetype === 'steady_flank_build') {
      const target = sideSwap('right');
      const other = sideSwap('left');
      pressure[target] = clamp01(0.32 + prog * 0.62);
      pressure.center = 0.28 + 0.08 * Math.sin(prog * Math.PI);
      pressure[other] = 0.16;
      pressure.rear = 0.08;
      hypothesis = target === 'right' ? 'main_effort_right' : 'main_effort_left';
    } else if (archetype === 'feint_then_switch') {
      const feintSide = sideSwap('left');
      const pushSide = sideSwap('right');
      if (r < 4) {
        pressure[feintSide] = 0.68;
        pressure[pushSide] = 0.26 + r * 0.08;
        pressure.center = 0.28;
        isFeintActive = true;
      } else {
        pressure[feintSide] = 0.24;
        pressure[pushSide] = clamp01(0.76 + (prog - 0.4) * 0.3);
        pressure.center = 0.3;
      }
      hypothesis =
        feintSide === 'left' ? 'feint_left_push_right' : 'feint_right_push_left';
    } else if (archetype === 'center_pressure') {
      pressure.center = clamp01(0.45 + prog * 0.5);
      pressure.left = 0.25 + 0.15 * Math.sin(r * 1.1);
      pressure.right = 0.25 + 0.15 * Math.cos(r * 1.1);
      pressure.rear = 0.08;
      hypothesis = 'main_effort_center';
    } else if (archetype === 'delayed_probe') {
      if (r < 3) {
        pressure = { left: 0.22, center: 0.34, right: 0.22, rear: 0.1 };
        hypothesis = 'hold_attrition';
      } else {
        const target = sideSwap('left');
        pressure[target] = clamp01(0.62 + (r - 3) * 0.06);
        pressure.center = 0.36;
        pressure.rear = 0.12;
        hypothesis = target === 'left' ? 'main_effort_left' : 'main_effort_right';
      }
    } else if (archetype === 'pincer_stall_rear') {
      // Unseen held-out opponent: stalls center, applies flank decoy, infiltrates rear.
      const decoy = sideSwap('left');
      const pin = sideSwap('right');
      pressure.center = 0.48;
      pressure[decoy] = r < 5 ? 0.52 : 0.28;
      pressure[pin] = r < 5 ? 0.34 : 0.58;
      pressure.rear = r < 3 ? 0.22 : clamp01(0.55 + (r - 3) * 0.065);
      hypothesis = 'rear_infiltration';
      isFeintActive = r < 5;
    }

    // Generate strictly lawful, delayed, noisy reports from the truth state.
    const deliveredReports: LawfulReport[] = [];
    const maxSectors = r % 3 === 0 ? 1 : 2;
    const reportCandidates = [...SECTORS].sort((a, b) => pressure[b] - pressure[a]);

    for (let i = 0; i < maxSectors; i++) {
      // Occasionally drop a fresh report or inject staleness/delay to stress memory.
      const injectStale = (r === 5 && i === 0 && rng.next() < 0.7) || rng.next() < 0.16;
      const delayTicks = injectStale ? rng.int(105, 165) : rng.int(8, 42);
      const observedTick = Math.max(0, tick - delayTicks);
      const ageTicks = tick - observedTick;

      // For a stale report, reflect the *older* sector pressure rather than current truth.
      const reportedSector =
        injectStale && r >= 2 && pairs[r - 2]
          ? pairs[r - 2].offlineTruth.truePrimarySector
          : reportCandidates[i];

      const trueMag = pressure[reportedSector];
      const noisyMag = clamp01(trueMag + (rng.next() - 0.5) * (injectStale ? 0.28 : 0.14));
      const spanEstimate = Math.max(2, Math.round(noisyMag * 20));
      const engaged = noisyMag > 0.58;
      const confidence = computeLawfulReportConfidence(
        ageTicks,
        spanEstimate,
        engaged,
        DEFAULT_STALE_AGE_TICKS,
      );

      // Map sector to public board coordinates.
      const coordX = reportedSector === 'left' ? -60 : reportedSector === 'right' ? 60 : 0;
      const coordZ = reportedSector === 'rear' ? -55 : 25;

      deliveredReports.push({
        reportId: `rep-${seed}-r${r}-s${i}`,
        observerGroupId: `scout-${reportedSector}`,
        observedTick,
        receivedTick: tick - Math.min(5, delayTicks),
        ageTicks,
        sector: reportedSector,
        x: coordX + Number(((rng.next() - 0.5) * 14).toFixed(2)),
        z: coordZ + Number(((rng.next() - 0.5) * 12).toFixed(2)),
        spanEstimate,
        engaged,
        confidence,
        stale: ageTicks >= DEFAULT_STALE_AGE_TICKS,
      });
    }

    const ownCommanders: OwnCommanderStatus[] = [
      {
        commanderId: 'cmd-0-vanguard',
        role: 'vanguard',
        sector: 'center',
        strengthRatio: clamp01(0.95 - prog * 0.15),
        cohesion: clamp01(0.92 - prog * 0.12),
        posture: 'screen',
        engaged: pressure.center > 0.5,
        ticksSinceOrder: REVIEW_INTERVAL_TICKS,
      },
      {
        commanderId: 'cmd-0-left_flank',
        role: 'left_flank',
        sector: 'left',
        strengthRatio: clamp01(0.93 - prog * 0.14),
        cohesion: clamp01(0.9 - prog * 0.1),
        posture: 'screen',
        engaged: pressure.left > 0.55,
        ticksSinceOrder: REVIEW_INTERVAL_TICKS,
      },
      {
        commanderId: 'cmd-0-right_flank',
        role: 'right_flank',
        sector: 'right',
        strengthRatio: clamp01(0.93 - prog * 0.14),
        cohesion: clamp01(0.9 - prog * 0.1),
        posture: 'screen',
        engaged: pressure.right > 0.55,
        ticksSinceOrder: REVIEW_INTERVAL_TICKS,
      },
      {
        commanderId: 'cmd-0-reserve',
        role: 'reserve',
        sector: 'rear',
        strengthRatio: clamp01(0.97 - prog * 0.08),
        cohesion: 0.94,
        posture: 'reserve',
        engaged: pressure.rear > 0.55,
        ticksSinceOrder: REVIEW_INTERVAL_TICKS,
      },
    ];

    pairs.push({
      observation: {
        tick,
        reviewIndex: r,
        side: 0,
        boardWidth: 200,
        boardDepth: 180,
        ownScoreProgress: Number((prog * 0.85).toFixed(4)),
        ownCommanders,
        deliveredReports,
        objectiveSector: 'center',
      },
      offlineTruth: {
        tick,
        trueSectorPressure: {
          left: Number(pressure.left.toFixed(4)),
          center: Number(pressure.center.toFixed(4)),
          right: Number(pressure.right.toFixed(4)),
          rear: Number(pressure.rear.toFixed(4)),
        },
        truePrimarySector: primarySectorOf(pressure),
        trueHypothesis: hypothesis,
        isFeintActive,
        isUnseenOpponent: archetype === 'pincer_stall_rear',
      },
    });
  }

  return pairs;
}

/**
 * STRICTLY OFFLINE scoring function — never called by any playable actor.
 */
export function scoreTemplateOffline(
  templateId: PlanTemplateId,
  truth: OfflineDiagnosticGroundTruth,
): number {
  const assignments = PLAN_TEMPLATE_ASSIGNMENTS[templateId];
  const coverage: Record<SectorId, number> = { left: 0, center: 0, right: 0, rear: 0 };
  let commitCount = 0;

  for (const a of assignments) {
    const mult =
      a.posture === 'commit'
        ? 1.05
        : a.posture === 'reinforce'
          ? 0.88
          : a.posture === 'hold'
            ? 0.76
            : a.posture === 'screen'
              ? 0.72
              : a.posture === 'reserve'
                ? 0.62
                : 0.55;
    coverage[a.targetSector] += mult * (0.65 + 0.35 * a.priority);
    if (a.posture === 'commit') commitCount++;
  }

  let score = 0;
  for (const s of SECTORS) {
    const p = truth.trueSectorPressure[s];
    const cov = coverage[s];
    const deficit = Math.max(0, p - cov * 0.68);
    const surplus = Math.max(0, cov * 0.68 - p);
    score += Math.min(p, cov * 0.78) * 1.45 - deficit * 1.8 - surplus * 0.2;
  }

  if (truth.isFeintActive && commitCount >= 2) {
    score -= 0.35 * (commitCount - 1);
  }
  return Number(score.toFixed(4));
}

function oracleBestOffline(truth: OfflineDiagnosticGroundTruth): {
  templateId: PlanTemplateId;
  score: number;
} {
  let bestT: PlanTemplateId = 'balanced_screen';
  let bestS = -Infinity;
  for (const t of PLAN_TEMPLATES) {
    const s = scoreTemplateOffline(t, truth);
    if (s > bestS) {
      bestS = s;
      bestT = t;
    }
  }
  return { templateId: bestT, score: bestS };
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Number(sorted[idx].toFixed(4));
}

export function runEpisodeEvaluation(params: {
  seed: number;
  split: 'dev' | 'sealed';
  archetype: OpponentArchetype;
  modelKind: MemoryModelKind;
  continuations: 1 | 4 | 16;
  timeLimitMs?: number;
  horizonReviews?: number;
}): EpisodeSummary {
  const { seed, split, archetype, modelKind, continuations } = params;
  const pairs = generateDevelopingThreatEpisode(seed, split, archetype);
  const general = createMemoryForesightGeneral({
    seed,
    memory: { kind: modelKind },
    searchBudget: {
      maxContinuations: continuations,
      timeLimitMs: params.timeLimitMs ?? 12,
      horizonReviews: params.horizonReviews ?? 3,
    },
  });

  let totalScore = 0;
  let intercepts = 0;
  let controlHits = 0;
  let mistakes = 0;
  let churnSwitches = 0;
  let staleOvercommits = 0;
  let timeoutCount = 0;
  let prevTemplate: PlanTemplateId | null = null;
  const latencies: number[] = [];
  const trace: EpisodeSummary['trace'][number][] = [];

  for (const pair of pairs) {
    // STRICT BOUNDARY: pass ONLY pair.observation into the General.
    const rec = general.review(pair.observation);
    const { plan } = rec;
    latencies.push(plan.searchElapsedMs);
    if (plan.timedOut) timeoutCount++;

    // Post-hoc offline evaluation uses pair.offlineTruth.
    const stepScore = scoreTemplateOffline(plan.templateId, pair.offlineTruth);
    const oracle = oracleBestOffline(pair.offlineTruth);
    const regret = Number(Math.max(0, oracle.score - stepScore).toFixed(4));
    totalScore += stepScore;

    if (plan.belief.activeThreatSector === pair.offlineTruth.truePrimarySector) {
      intercepts++;
    }
    if (regret <= 0.35) {
      controlHits++;
    }
    if (regret > 0.75) {
      mistakes++;
    }
    if (prevTemplate && prevTemplate !== plan.templateId) {
      churnSwitches++;
    }
    const isHardCommit =
      plan.templateId === 'shift_left_commit' ||
      plan.templateId === 'shift_center_commit' ||
      plan.templateId === 'shift_right_commit';
    if (plan.belief.stalenessWarning && isHardCommit) {
      staleOvercommits++;
    }
    prevTemplate = plan.templateId;

    trace.push({
      tick: plan.tick,
      reviewIndex: plan.reviewIndex,
      templateId: plan.templateId,
      activeThreatBelief: plan.belief.activeThreatSector,
      truePrimarySector: pair.offlineTruth.truePrimarySector,
      stepScore,
      oracleScore: oracle.score,
      regret,
      staleReports: rec.staleReports,
      freshReports: rec.freshReports,
      searchElapsedMs: plan.searchElapsedMs,
    });
  }

  const n = pairs.length;
  const meanSearchMs = Number(
    (latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length)).toFixed(4),
  );

  return {
    seed,
    split,
    archetype,
    modelKind,
    continuations,
    totalScore: Number(totalScore.toFixed(4)),
    objectiveControlRate: Number((controlHits / Math.max(1, n)).toFixed(4)),
    threatInterceptRate: Number((intercepts / Math.max(1, n)).toFixed(4)),
    mistakeCount: mistakes,
    coordinationChurnRate: Number((churnSwitches / Math.max(1, Math.max(1, n - 1))).toFixed(4)),
    staleOvercommitCount: staleOvercommits,
    meanSearchMs,
    p95SearchMs: percentile(latencies, 0.95),
    maxSearchMs: percentile(latencies, 1.0),
    timeoutCount,
    reviewsCount: n,
    trace,
  };
}

export interface StaleReportDemoResult {
  readonly staleReportAgeTicks: number;
  readonly staleAwareTemplate: PlanTemplateId;
  readonly staleAwareConfidence: number;
  readonly staleAwareWarning: boolean;
  readonly naiveIgnoreStalenessTemplate: PlanTemplateId;
  readonly staleAwareScore: number;
  readonly naiveScore: number;
  readonly avoidedOvercommit: boolean;
}

/**
 * Concrete stale-report demonstration:
 * An aged (150-tick) report points to `left`, while current reality has shifted to `right`.
 * Stale-aware planner flags staleness and hedges/scouts instead of hard-committing.
 */
export function runStaleReportDemo(seed: number = 123_040_001): StaleReportDemoResult {
  assertValidD55Seed(seed, 'dev');
  const staleAge = 150;
  const tick = 360;
  const baseCommanders: OwnCommanderStatus[] = [
    { commanderId: 'cmd-0-vanguard', role: 'vanguard', sector: 'center', strengthRatio: 0.9, cohesion: 0.9, posture: 'screen', engaged: false, ticksSinceOrder: 60 },
    { commanderId: 'cmd-0-left_flank', role: 'left_flank', sector: 'left', strengthRatio: 0.9, cohesion: 0.9, posture: 'screen', engaged: false, ticksSinceOrder: 60 },
    { commanderId: 'cmd-0-right_flank', role: 'right_flank', sector: 'right', strengthRatio: 0.9, cohesion: 0.9, posture: 'screen', engaged: false, ticksSinceOrder: 60 },
    { commanderId: 'cmd-0-reserve', role: 'reserve', sector: 'rear', strengthRatio: 0.95, cohesion: 0.95, posture: 'reserve', engaged: false, ticksSinceOrder: 60 },
  ];

  const staleObs: LawfulReviewObservation = {
    tick,
    reviewIndex: 4,
    side: 0,
    boardWidth: 200,
    boardDepth: 180,
    ownScoreProgress: 0.4,
    ownCommanders: baseCommanders,
    deliveredReports: [
      {
        reportId: `stale-rep-${seed}`,
        observerGroupId: 'scout-left',
        observedTick: tick - staleAge,
        receivedTick: tick - 10,
        ageTicks: staleAge,
        sector: 'left',
        x: -60,
        z: 25,
        spanEstimate: 18,
        engaged: true,
        confidence: computeLawfulReportConfidence(staleAge, 18, true, DEFAULT_STALE_AGE_TICKS),
        stale: true,
      },
    ],
    objectiveSector: 'center',
  };

  // Naive baseline strips staleness flag and treats old report as fresh/high-confidence.
  const naiveObs: LawfulReviewObservation = {
    ...staleObs,
    deliveredReports: staleObs.deliveredReports.map((r) => ({
      ...r,
      ageTicks: 5,
      confidence: 0.92,
      stale: false,
    })),
  };

  const truth: OfflineDiagnosticGroundTruth = {
    tick,
    trueSectorPressure: { left: 0.15, center: 0.35, right: 0.85, rear: 0.12 },
    truePrimarySector: 'right',
    trueHypothesis: 'feint_left_push_right',
    isFeintActive: true,
    isUnseenOpponent: false,
  };

  const staleAwareGen = createMemoryForesightGeneral({
    seed,
    memory: { kind: 'attention_window' },
    searchBudget: { maxContinuations: 16, timeLimitMs: 12, horizonReviews: 3 },
  });
  const naiveGen = createMemoryForesightGeneral({
    seed,
    memory: { kind: 'recurrent_gru_lite' },
    searchBudget: { maxContinuations: 1, timeLimitMs: 12, horizonReviews: 2 },
  });

  const awareRec = staleAwareGen.review(staleObs);
  const naiveRec = naiveGen.review(naiveObs);

  const staleAwareScore = scoreTemplateOffline(awareRec.plan.templateId, truth);
  const naiveScore = scoreTemplateOffline(naiveRec.plan.templateId, truth);

  return {
    staleReportAgeTicks: staleAge,
    staleAwareTemplate: awareRec.plan.templateId,
    staleAwareConfidence: staleObs.deliveredReports[0].confidence,
    staleAwareWarning: awareRec.plan.belief.stalenessWarning,
    naiveIgnoreStalenessTemplate: naiveRec.plan.templateId,
    staleAwareScore,
    naiveScore,
    avoidedOvercommit:
      awareRec.plan.templateId !== 'shift_left_commit' &&
      staleAwareScore >= naiveScore,
  };
}

export interface BenchmarkMatrix {
  readonly devSeeds: readonly number[];
  readonly sealedSeeds: readonly number[];
  readonly summaries: readonly EpisodeSummary[];
}

export function runFullBenchmarkMatrix(): BenchmarkMatrix {
  const devSeeds: number[] = [
    123_010_001, 123_010_002, 123_010_003, 123_010_004,
    123_020_001, 123_020_002, 123_020_003, 123_020_004,
    123_030_001, 123_030_002, 123_030_003, 123_030_004,
  ];
  const sealedSeeds: number[] = [
    123_860_001, 123_860_002, 123_860_003, 123_860_004,
    123_910_001, 123_910_002, 123_910_003, 123_910_004,
  ];

  const summaries: EpisodeSummary[] = [];
  const models: readonly MemoryModelKind[] = ['recurrent_gru_lite', 'attention_window'];
  const ks: readonly (1 | 4 | 16)[] = [1, 4, 16];

  // Dev split across all 4 dev archetypes.
  for (let i = 0; i < devSeeds.length; i++) {
    const seed = devSeeds[i];
    const archetype = DEV_OPPONENT_ARCHETYPES[i % DEV_OPPONENT_ARCHETYPES.length];
    for (const modelKind of models) {
      for (const continuations of ks) {
        summaries.push(
          runEpisodeEvaluation({
            seed,
            split: 'dev',
            archetype,
            modelKind,
            continuations,
          }),
        );
      }
    }
  }

  // Sealed 15% split: includes dev archetypes + unseen held-out opponent (`pincer_stall_rear`).
  const sealedPool: readonly OpponentArchetype[] = [
    ...UNSEEN_OPPONENT_ARCHETYPES,
    'feint_then_switch',
  ];
  for (let i = 0; i < sealedSeeds.length; i++) {
    const seed = sealedSeeds[i];
    const archetype = sealedPool[i % sealedPool.length];
    for (const modelKind of models) {
      for (const continuations of ks) {
        summaries.push(
          runEpisodeEvaluation({
            seed,
            split: 'sealed',
            archetype,
            modelKind,
            continuations,
          }),
        );
      }
    }
  }

  return { devSeeds, sealedSeeds, summaries };
}
