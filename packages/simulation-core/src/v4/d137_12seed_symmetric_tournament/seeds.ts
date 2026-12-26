import type { D137ArenaId, D137CommanderId } from './types.js';

export const D137_SEED_MIN = 206_000_000;
export const D137_SEED_MAX = 206_999_999;

export const D137_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D137_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D137_SEALED_SEEDS: readonly number[] = [
  206_500_001,
  206_500_002,
  206_500_003,
  206_500_004,
  206_500_005,
  206_500_006,
  206_500_007,
  206_500_008,
  206_500_009,
  206_500_010,
  206_500_011,
  206_500_012,
] as const;

export const D137_DEFAULT_MAX_TICKS = 1600;
export const D137_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D137_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

export const D137_V3_PARITY_SEED = 133_000_010;
export const D137_V3_PARITY_TICK = 200;
export const D137_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export const D137_COMMANDERS: readonly D137CommanderId[] = [
  'theater_meta_router_v2',
  'attention_memory_v3',
  'attention_memory_v2',
  'rules_baseline',
] as const;

export const D137_TOURNAMENT_ARENAS: readonly D137ArenaId[] = [
  'v4_symmetric_crossing',
  'v4_symmetric_ridge',
  'v4_supply_lines',
] as const;

export function assertD137Seed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new RangeError(`D137 seed must be an integer, got ${seed}`);
  }
  if (seed >= D137_ASTRA_FORBIDDEN_MIN && seed <= D137_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D137 seed ${seed} overlaps forbidden Astra partition (67M-69.99M)`);
  }
  if (seed < D137_SEED_MIN || seed > D137_SEED_MAX) {
    throw new RangeError(
      `D137 seed ${seed} outside Delivery 137 partition [${D137_SEED_MIN}, ${D137_SEED_MAX}]`,
    );
  }
}
