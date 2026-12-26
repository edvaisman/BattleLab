import type { D141CommanderId, D141TournamentArenaId } from './types.js';

export const D141_SEED_MIN = 210_000_000;
export const D141_SEED_MAX = 210_999_999;

export const D141_SEALED_SEEDS: readonly number[] = [
  210500001,
  210500002,
  210500003,
  210500004,
  210500005,
  210500006,
  210500007,
  210500008,
  210500009,
  210500010,
  210500011,
  210500012,
];

export const D141_TOURNAMENT_ARENAS: readonly D141TournamentArenaId[] = [
  'v4_symmetric_crossing',
  'v4_true_symmetric_ridge',
  'v4_supply_lines',
];

export const D141_COMMANDERS: readonly D141CommanderId[] = [
  'rules_baseline',
  'attention_memory_v2',
  'attention_memory_v3',
  'theater_meta_router_v2',
];

export const D141_DEFAULT_MAX_TICKS = 1600;
export const D141_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D141_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

export const D141_V3_PARITY_SEED = 133000010;
export const D141_V3_PARITY_TICK = 200;
export const D141_V3_PARITY_DIGEST = '261fe2f9743dce02';

/** Verified D137 (symmetricExecution = false, 12 seeds 206500001-206500012) seat0Bias baselines. */
export const D137_BASELINE_SEAT0_BIAS: Record<D141TournamentArenaId | 'overall', number> = {
  v4_symmetric_crossing: -0.3472,
  v4_true_symmetric_ridge: -0.5208,
  v4_supply_lines: 0.1181,
  overall: -0.25,
};

export function assertD141Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D141_SEED_MIN || seed > D141_SEED_MAX) {
    throw new Error(
      `Seed ${seed} is outside D141 partition [${D141_SEED_MIN}, ${D141_SEED_MAX}]`,
    );
  }
}
