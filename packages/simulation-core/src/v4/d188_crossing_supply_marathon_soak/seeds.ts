import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D188_DELIVERY_ID = 'd188-crossing-supply-marathon-soak';
export const D188_SEED_MIN = 257_000_001;
export const D188_SEED_MAX = 257_000_010;

export const D188_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D188_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D188_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D188_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D188_CROSSING_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_crossing';
export const D188_SUPPLY_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_supply';

export const D188_ARENAS: readonly D142TrueSymmetricArenaId[] = [
  D188_CROSSING_ARENA,
  D188_SUPPLY_ARENA,
] as const;

export const D188_CROSSING_SEED = 257_000_001;
export const D188_SUPPLY_SEED = 257_000_002;

export const D188_SOAK_SEEDS: readonly number[] = [
  D188_CROSSING_SEED,
  D188_SUPPLY_SEED,
] as const;

export const D188_SOLDIERS_PER_ARMY = 5_000;
export const D188_TOTAL_DIVISION_SOLDIERS = D188_SOLDIERS_PER_ARMY * 2;
export const D188_DEFAULT_MAX_TICKS = 4_800;
export const D188_DEFAULT_CHECKPOINT_TICKS: readonly number[] = [
  1_200,
  2_400,
  3_600,
] as const;
export const D188_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D188_SNAPSHOT_INTERVAL_TICKS = 400;

export const D188_MAX_RSS_GROWTH_MB = 512;
export const D188_MAX_HEAP_GROWTH_MB = 256;

export const D188_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D188_EXPECTED_ROUTER_V4_V3_DIGEST = '4e694aabcb43368f';
export const D188_V3_PARITY_SEED = 133_000_010;
export const D188_V3_PARITY_TICK = 200;
export const D188_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD188Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D188_SEED_MIN || seed > D188_SEED_MAX) {
    throw new RangeError(
      `D188 seed ${seed} is outside partition [${D188_SEED_MIN}, ${D188_SEED_MAX}]`,
    );
  }
  if (seed >= D188_ASTRA_FORBIDDEN_MIN && seed <= D188_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D188 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D188_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D188_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D188 seed ${seed} overlaps Antigravity partition`);
  }
}
