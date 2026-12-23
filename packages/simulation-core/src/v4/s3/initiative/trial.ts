/**
 * Controlled paired-seed trial runner for V4 Build III · Team 11.
 * Enforces strict seed partition isolation:
 *   dev:    103,000,000 – 103,849,999
 *   sealed: 103,850,000 – 103,999,999
 */

import { runInitiativeBattle } from './engine.js';
import type {
  InitiativeBattleSummary,
  InitiativeConfig,
  InitiativeMode,
  InitiativeModeAggregate,
  PairedTrialReport,
} from './types.js';

export const DEV_SEED_RANGE = {
  min: 103_000_000,
  max: 103_849_999,
} as const;

export const SEALED_SEED_RANGE = {
  min: 103_850_000,
  max: 103_999_999,
} as const;

export function assertSeedInPartition(
  seed: number,
  partition: 'dev' | 'sealed',
): void {
  const range = partition === 'dev' ? DEV_SEED_RANGE : SEALED_SEED_RANGE;
  if (!Number.isInteger(seed) || seed < range.min || seed > range.max) {
    throw new Error(
      `Seed ${seed} is outside authorized ${partition} partition [${range.min}, ${range.max}]`,
    );
  }
}

export function generatePartitionSeeds(
  partition: 'dev' | 'sealed',
  count: number,
  stride = 1009,
): number[] {
  const range = partition === 'dev' ? DEV_SEED_RANGE : SEALED_SEED_RANGE;
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = range.min + i * stride;
    if (s > range.max) {
      throw new Error(
        `Requested ${count} seeds with stride ${stride} exceeds ${partition} partition max ${range.max}`,
      );
    }
    seeds.push(s);
  }
  return seeds;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function aggregateMode(
  mode: InitiativeMode,
  summaries: InitiativeBattleSummary[],
): InitiativeModeAggregate {
  const n = Math.max(1, summaries.length);
  const wins = summaries.filter((s) => s.winner === 'friendly').length;
  const losses = summaries.filter((s) => s.winner === 'enemy').length;
  const draws = summaries.filter((s) => s.winner === 'draw').length;
  const sum = (fn: (s: InitiativeBattleSummary) => number) =>
    summaries.reduce((acc, s) => acc + fn(s), 0);

  const totalAmmoSpent = sum((s) => s.friendlyAmmoSpent);
  const totalEnemyCasualties = sum((s) => s.enemyCasualties);

  return {
    mode,
    seeds: summaries.length,
    wins,
    losses,
    draws,
    winRate: round4(wins / n),
    avgFriendlyCasualties: round4(sum((s) => s.friendlyCasualties) / n),
    avgEnemyCasualties: round4(totalEnemyCasualties / n),
    avgFriendlyHpRemaining: round4(sum((s) => s.friendlyHpRemaining) / n),
    avgEnemyHpRemaining: round4(sum((s) => s.enemyHpRemaining) / n),
    avgAmmoSpent: round4(totalAmmoSpent / n),
    avgAmmoEfficiency:
      totalAmmoSpent > 0 ? round4(totalEnemyCasualties / totalAmmoSpent) : 0,
    avgStaminaRemaining: round4(sum((s) => s.friendlyStaminaRemaining) / n),
    avgCrossingHoldRate: round4(sum((s) => s.crossingHoldRate) / n),
    avgCoverUtilizationRate: round4(sum((s) => s.coverUtilizationRate) / n),
    avgFocusFireTicks: round4(sum((s) => s.focusFireTicks) / n),
    avgOverPursuitAvoided: round4(sum((s) => s.overPursuitAvoidedCount) / n),
    avgFlankPullbacks: round4(sum((s) => s.flankPullbackCount) / n),
    totalApproved: sum((s) => s.approvedWithinBound),
    totalClamped: sum((s) => s.clampedToBound),
    totalRejected: sum((s) => s.rejectedOutOfBound),
    totalOverridden: sum((s) => s.overriddenByOfficer),
    totalFogLeaks: sum((s) => s.fogLeakViolations),
    totalTeleportViolations: sum((s) => s.teleportViolations),
    totalCrossingViolations: sum((s) => s.crossingViolations),
    conservationPassRate: round4(
      summaries.filter((s) => s.conservationPassed).length / n,
    ),
  };
}

export function runPairedInitiativeTrial(
  seeds: number[],
  partition: 'dev' | 'sealed',
  ticksPerBattle = 80,
  config: InitiativeConfig = {},
): PairedTrialReport {
  const seen = new Set<number>();
  for (const seed of seeds) {
    assertSeedInPartition(seed, partition);
    if (seen.has(seed)) {
      throw new Error(`Duplicate seed ${seed} in ${partition} trial`);
    }
    seen.add(seed);
  }

  const perSeed: PairedTrialReport['perSeed'] = [];
  const byMode: Record<InitiativeMode, InitiativeBattleSummary[]> = {
    rigid_mandate: [],
    bounded_deputy: [],
    platoon_trial: [],
  };

  for (const seed of seeds) {
    const rigid = runInitiativeBattle(seed, 'rigid_mandate', ticksPerBattle, config).summary;
    const deputy = runInitiativeBattle(seed, 'bounded_deputy', ticksPerBattle, config).summary;
    const platoon = runInitiativeBattle(seed, 'platoon_trial', ticksPerBattle, config).summary;
    byMode.rigid_mandate.push(rigid);
    byMode.bounded_deputy.push(deputy);
    byMode.platoon_trial.push(platoon);
    perSeed.push({
      seed,
      rigid_mandate: rigid,
      bounded_deputy: deputy,
      platoon_trial: platoon,
    });
  }

  const aggregates: Record<InitiativeMode, InitiativeModeAggregate> = {
    rigid_mandate: aggregateMode('rigid_mandate', byMode.rigid_mandate),
    bounded_deputy: aggregateMode('bounded_deputy', byMode.bounded_deputy),
    platoon_trial: aggregateMode('platoon_trial', byMode.platoon_trial),
  };

  const diff = (a: InitiativeModeAggregate, b: InitiativeModeAggregate) => ({
    casualtyReduction: round4(b.avgFriendlyCasualties - a.avgFriendlyCasualties),
    enemyCasualtyGain: round4(a.avgEnemyCasualties - b.avgEnemyCasualties),
    crossingHoldDelta: round4(a.avgCrossingHoldRate - b.avgCrossingHoldRate),
    ammoEfficiencyDelta: round4(a.avgAmmoEfficiency - b.avgAmmoEfficiency),
    winRateDelta: round4(a.winRate - b.winRate),
  });

  return {
    partition,
    seedRange: partition === 'dev' ? { ...DEV_SEED_RANGE } : { ...SEALED_SEED_RANGE },
    seedCount: seeds.length,
    ticksPerBattle,
    seeds: [...seeds],
    aggregates,
    perSeed,
    deltas: {
      deputyVsRigid: diff(aggregates.bounded_deputy, aggregates.rigid_mandate),
      platoonVsRigid: diff(aggregates.platoon_trial, aggregates.rigid_mandate),
      platoonVsDeputy: diff(aggregates.platoon_trial, aggregates.bounded_deputy),
    },
  };
}
