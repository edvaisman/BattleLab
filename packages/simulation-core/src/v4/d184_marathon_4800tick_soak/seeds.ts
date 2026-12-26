import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D184_DELIVERY_ID = 'd184-marathon-4800tick-soak';
export const D184_SEED_MIN = 253_000_001;
export const D184_SEED_MAX = 253_000_010;

export const D184_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D184_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D184_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D184_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D184_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_ridge';
export const D184_PRIMARY_MATCH_SEED = 253_000_001;

export const D184_SOLDIERS_PER_ARMY = 5_000;
export const D184_TOTAL_DIVISION_SOLDIERS = D184_SOLDIERS_PER_ARMY * 2;
export const D184_DEFAULT_MAX_TICKS = 4_800;
export const D184_DEFAULT_CHECKPOINT_TICKS: readonly number[] = [
  1_200,
  2_400,
  3_600,
] as const;
export const D184_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D184_SNAPSHOT_INTERVAL_TICKS = 400;

export const D184_MAX_RSS_GROWTH_MB = 512;
export const D184_MAX_HEAP_GROWTH_MB = 256;

export const D184_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D184_EXPECTED_ROUTER_V4_V3_DIGEST = '4e694aabcb43368f';
export const D184_V3_PARITY_SEED = 133_000_010;
export const D184_V3_PARITY_TICK = 200;
export const D184_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD184Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D184_SEED_MIN || seed > D184_SEED_MAX) {
    throw new RangeError(
      `D184 seed ${seed} is outside partition [${D184_SEED_MIN}, ${D184_SEED_MAX}]`,
    );
  }
  if (seed >= D184_ASTRA_FORBIDDEN_MIN && seed <= D184_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D184 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D184_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D184_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D184 seed ${seed} overlaps Antigravity partition`);
  }
}
