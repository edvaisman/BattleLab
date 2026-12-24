/**
 * Neon #164 Delivery 57 — Dev calibration & sealed comparison benchmark.
 * Seed range: 125,000,000 - 125,999,999 ONLY.
 *   Dev/selection:   125,000,000 - 125,849,999
 *   Sealed final 15%: 125,850,000 - 125,999,999
 */

import { runEncounter } from './encounter.js';
import type {
  EncounterResult,
  FormationWeights,
  ModeAggregate,
  PolicyMode,
} from './types.js';

export const DEV_SEED_BASE = 125_000_000;
export const DEV_SEED_END = 125_849_999;
export const SEALED_SEED_BASE = 125_850_000;
export const SEALED_SEED_END = 125_999_999;

export const ALL_MODES: readonly PolicyMode[] = [
  'control_noop',
  'rules',
  'learned_formation',
  'soldier_initiative',
];

export function assertDevSeed(seed: number): void {
  if (seed < DEV_SEED_BASE || seed > DEV_SEED_END) {
    throw new Error(`Dev seed ${seed} outside allowed range [${DEV_SEED_BASE}, ${DEV_SEED_END}]`);
  }
}

export function assertSealedSeed(seed: number): void {
  if (seed < SEALED_SEED_BASE || seed > SEALED_SEED_END) {
    throw new Error(`Sealed seed ${seed} outside allowed range [${SEALED_SEED_BASE}, ${SEALED_SEED_END}]`);
  }
}

/**
 * Deterministic grid search strictly over dev seeds to calibrate learned_formation weights.
 */
export function fitLearnedFormationWeights(devSeeds: readonly number[]): {
  bestWeights: FormationWeights;
  bestMeanScore: number;
  candidatesEvaluated: number;
} {
  for (const s of devSeeds) assertDevSeed(s);

  const spacingGains = [1.05, 1.25, 1.45];
  const coverWeights = [0.65, 1.0, 1.3];
  const rotateThresholds = [0.35, 0.5];
  const withdrawThresholds = [0.58, 0.72];

  let bestWeights: FormationWeights = {
    spacingGain: 1.25,
    coverWeight: 1.0,
    rotateStaminaThreshold: 0.42,
    withdrawSuppressionThreshold: 0.68,
    assistRadiusM: 6.5,
  };
  let bestMeanScore = -Infinity;
  let candidatesEvaluated = 0;

  for (const spacingGain of spacingGains) {
    for (const coverWeight of coverWeights) {
      for (const rotateStaminaThreshold of rotateThresholds) {
        for (const withdrawSuppressionThreshold of withdrawThresholds) {
          const candidate: FormationWeights = {
            spacingGain,
            coverWeight,
            rotateStaminaThreshold,
            withdrawSuppressionThreshold,
            assistRadiusM: 6.5,
          };
          let sum = 0;
          for (const seed of devSeeds) {
            sum += runEncounter(seed, 'learned_formation', { weights: candidate }).metrics.finalScore;
          }
          const mean = sum / devSeeds.length;
          candidatesEvaluated++;
          if (mean > bestMeanScore) {
            bestMeanScore = mean;
            bestWeights = candidate;
          }
        }
      }
    }
  }

  return {
    bestWeights,
    bestMeanScore: Number(bestMeanScore.toFixed(4)),
    candidatesEvaluated,
  };
}

export function aggregateResults(mode: PolicyMode, results: readonly EncounterResult[]): ModeAggregate {
  const n = results.length || 1;
  const mean = (fn: (r: EncounterResult) => number): number =>
    Number((results.reduce((acc, r) => acc + fn(r), 0) / n).toFixed(4));
  const sum = (fn: (r: EncounterResult) => number): number =>
    results.reduce((acc, r) => acc + fn(r), 0);

  return {
    mode,
    runs: results.length,
    meanObjectiveHoldRate: mean((r) => r.metrics.objectiveHoldRate),
    meanSurvivalRate: mean((r) => r.metrics.survivalRate),
    meanRescues: mean((r) => r.metrics.rescuesCompleted),
    meanNeighborAssists: mean((r) => r.metrics.neighborAssistsCompleted),
    meanResupplies: mean((r) => r.metrics.resuppliesCompleted),
    meanRotations: mean((r) => r.metrics.rotationsCompleted),
    meanLocalWithdrawals: mean((r) => r.metrics.localWithdrawalsCompleted),
    meanCoverUtilization: mean((r) => r.metrics.coverUtilizationRate),
    meanSpacingErrorM: mean((r) => r.metrics.meanSpacingErrorM),
    totalCollisionViolations: sum((r) => r.metrics.collisionViolations),
    totalSightViolations: sum((r) => r.metrics.sightViolations),
    totalAuthorityViolations: sum((r) => r.metrics.authorityViolations),
    meanAvgStamina: mean((r) => r.metrics.avgStaminaRemaining),
    meanCommMessages: mean((r) => r.metrics.commMessagesSent),
    meanEnemyCasualties: mean((r) => r.metrics.enemyCasualties),
    meanFinalScore: mean((r) => r.metrics.finalScore),
  };
}

export function runComparisonSuite(
  seeds: readonly number[],
  learnedWeights: FormationWeights,
): {
  byMode: Record<PolicyMode, EncounterResult[]>;
  aggregates: Record<PolicyMode, ModeAggregate>;
} {
  const byMode: Record<PolicyMode, EncounterResult[]> = {
    control_noop: [],
    rules: [],
    learned_formation: [],
    soldier_initiative: [],
  };
  for (const mode of ALL_MODES) {
    for (const seed of seeds) {
      byMode[mode].push(runEncounter(seed, mode, { weights: learnedWeights }));
    }
  }
  const aggregates: Record<PolicyMode, ModeAggregate> = {
    control_noop: aggregateResults('control_noop', byMode.control_noop),
    rules: aggregateResults('rules', byMode.rules),
    learned_formation: aggregateResults('learned_formation', byMode.learned_formation),
    soldier_initiative: aggregateResults('soldier_initiative', byMode.soldier_initiative),
  };
  return { byMode, aggregates };
}
