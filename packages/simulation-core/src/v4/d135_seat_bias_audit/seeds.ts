import type { D135CommanderId, D135TournamentArenaId } from './types.js';

export const D135_SEED_MIN = 204_000_000;
export const D135_SEED_MAX = 204_999_999;

export const D135_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D135_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D135_SEALED_SEEDS: readonly number[] = [
  204_500_001,
  204_500_002,
  204_500_003,
  204_500_004,
  204_500_005,
  204_500_006,
] as const;

export const D135_DEFAULT_MAX_TICKS = 1600;
export const D135_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D135_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

export const D135_V3_PARITY_SEED = 133_000_010;
export const D135_V3_PARITY_TICK = 200;
export const D135_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export const D135_COMMANDERS: readonly D135CommanderId[] = [
  'theater_meta_router_v2',
  'attention_memory_v3',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D135_TOURNAMENT_ARENAS: readonly D135TournamentArenaId[] = [
  'v4_symmetric_crossing',
  'v4_symmetric_ridge',
  'v4_supply_lines',
] as const;

export function assertD135Seed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new RangeError(`D135 seed must be an integer, got ${seed}`);
  }
  if (seed >= D135_ASTRA_FORBIDDEN_MIN && seed <= D135_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D135 seed ${seed} overlaps forbidden Astra partition (67M-69.99M)`);
  }
  if (seed < D135_SEED_MIN || seed > D135_SEED_MAX) {
    throw new RangeError(
      `D135 seed ${seed} outside Delivery 135 partition [${D135_SEED_MIN}, ${D135_SEED_MAX}]`,
    );
  }
}
