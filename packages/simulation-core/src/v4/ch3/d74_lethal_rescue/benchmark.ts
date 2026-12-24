/**
 * BattleLab Delivery 74 — Dev calibration & sealed multi-theater benchmark suite.
 * Seed partition: 142,000,000 - 142,999,999 ONLY.
 *   Dev/selection:    142,000,000 - 142,849,999
 *   Sealed final 15%: 142,850,000 - 142,999,999
 */

import { runTheaterEncounter } from './encounter.js';
import { ALL_THEATERS } from './theaters.js';
import type {
  EncounterResult,
  FormationWeights,
  ModeAggregate,
  PolicyMode,
  TheaterId,
} from './types.js';

export const DEV_SEED_BASE = 142_000_000;
export const DEV_SEED_END = 142_849_999;
export const SEALED_SEED_BASE = 142_850_000;
export const SEALED_SEED_END = 142_999_999;

export const ALL_MODES: readonly PolicyMode[] = [
  'rules',
  'learned_formation',
  'soldier_initiative',
];

export const DEFAULT_DEV_SEEDS: readonly number[] = [
  142_000_101,
  142_000_202,
  142_000_303,
  142_000_404,
  142_000_505,
  142_000_606,
  142_000_707,
  142_000_808,
];

export const DEFAULT_SEALED_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 142_850_011 + i * 17,
);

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
 * Deterministic grid search strictly over dev seeds across all 3 theaters
 * to calibrate `learned_formation` weights.
 */
export function fitLearnedFormationWeights(devSeeds: readonly number[] = DEFAULT_DEV_SEEDS): {
  bestWeights: FormationWeights;
  bestMeanScore: number;
  candidatesEvaluated: number;
} {
  for (const s of devSeeds) assertDevSeed(s);

  const spacingGains = [1.05, 1.25];
  const coverWeights = [0.7, 1.1];
  const rotateThresholds = [0.35, 0.5];
  const withdrawThresholds = [0.58, 0.72];

  let bestWeights: FormationWeights = {
    spacingGain: 1.05,
    coverWeight: 1.1,
    rotateStaminaThreshold: 0.35,
    withdrawSuppressionThreshold: 0.72,
    assistRadiusM: 7.0,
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
            assistRadiusM: 7.0,
          };
          let sum = 0;
          let count = 0;
          for (const theater of ALL_THEATERS) {
            for (const seed of devSeeds) {
              sum += runTheaterEncounter(seed, theater, 'learned_formation', {
                weights: candidate,
              }).metrics.compositeInitiativeScore;
              count++;
            }
          }
          const mean = sum / (count || 1);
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

export function aggregateResults(
  mode: PolicyMode,
  theater: TheaterId | 'all_theaters',
  results: readonly EncounterResult[],
): ModeAggregate {
  const n = results.length || 1;
  const mean = (fn: (r: EncounterResult) => number): number =>
    Number((results.reduce((acc, r) => acc + fn(r), 0) / n).toFixed(4));
  const sum = (fn: (r: EncounterResult) => number): number =>
    results.reduce((acc, r) => acc + fn(r), 0);

  return {
    mode,
    theater,
    runs: results.length,
    meanObjectiveHoldRate: mean((r) => r.metrics.objectiveHoldRate),
    meanSurvivalRate: mean((r) => r.metrics.survivalRate),
    totalDownEvents: sum((r) => r.metrics.totalDownEvents),
    totalRescuesCompleted: sum((r) => r.metrics.rescuesCompleted),
    totalKia: sum((r) => r.metrics.kiaCount),
    meanRescueCompletionRate: mean((r) => r.metrics.rescueCompletionRate),
    meanNeighborAssists: mean((r) => r.metrics.neighborAssistsCompleted),
    meanResupplies: mean((r) => r.metrics.resuppliesCompleted),
    meanRotations: mean((r) => r.metrics.rotationsCompleted),
    meanLocalWithdrawals: mean((r) => r.metrics.localWithdrawalsCompleted),
    meanCoverUtilization: mean((r) => r.metrics.coverUtilizationRate),
    meanSpacingErrorM: mean((r) => r.metrics.meanSpacingErrorM),
    totalCollisionViolations: sum((r) => r.metrics.collisionViolations),
    totalSightViolations: sum((r) => r.metrics.sightViolations),
    totalAuthorityViolations: sum((r) => r.metrics.authorityViolations),
    totalCommandOverrideViolations: sum((r) => r.metrics.commandOverrideViolations),
    totalDoctrineBoundaryViolations: sum((r) => r.metrics.doctrineBoundaryViolations),
    totalConservationViolations: sum((r) => r.metrics.conservationViolations),
    meanOfficerOverridesRespected: mean((r) => r.metrics.officerOverridesRespected),
    meanAvgStamina: mean((r) => r.metrics.avgStaminaRemaining),
    meanCommMessages: mean((r) => r.metrics.commMessagesSent),
    meanEnemyCasualties: mean((r) => r.metrics.enemyCasualties),
    meanCompositeInitiativeScore: mean((r) => r.metrics.compositeInitiativeScore),
  };
}

export interface MultiTheaterSuiteResult {
  byTheater: Record<TheaterId, Record<PolicyMode, EncounterResult[]>>;
  theaterAggregates: Record<TheaterId, Record<PolicyMode, ModeAggregate>>;
  overallAggregates: Record<PolicyMode, ModeAggregate>;
}

export function runMultiTheaterBenchmark(
  seeds: readonly number[],
  learnedWeights: FormationWeights,
): MultiTheaterSuiteResult {
  const byTheater = {} as Record<TheaterId, Record<PolicyMode, EncounterResult[]>>;
  const theaterAggregates = {} as Record<TheaterId, Record<PolicyMode, ModeAggregate>>;

  for (const theater of ALL_THEATERS) {
    byTheater[theater] = {
      rules: [],
      learned_formation: [],
      soldier_initiative: [],
    };
    theaterAggregates[theater] = {} as Record<PolicyMode, ModeAggregate>;

    for (const mode of ALL_MODES) {
      for (const seed of seeds) {
        byTheater[theater][mode].push(
          runTheaterEncounter(seed, theater, mode, { weights: learnedWeights }),
        );
      }
      theaterAggregates[theater][mode] = aggregateResults(
        mode,
        theater,
        byTheater[theater][mode],
      );
    }
  }

  const overallAggregates = {} as Record<PolicyMode, ModeAggregate>;
  for (const mode of ALL_MODES) {
    const combined: EncounterResult[] = [];
    for (const theater of ALL_THEATERS) {
      combined.push(...byTheater[theater][mode]);
    }
    overallAggregates[mode] = aggregateResults(mode, 'all_theaters', combined);
  }

  return { byTheater, theaterAggregates, overallAggregates };
}
