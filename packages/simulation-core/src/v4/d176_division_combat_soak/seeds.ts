import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D176_DELIVERY_ID = 'd176-division-combat-soak';
export const D176_SEED_MIN = 245_000_000;
export const D176_SEED_MAX = 245_999_999;

export const D176_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D176_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D176_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D176_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D176_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_ridge';

export const D176_V4_VS_BASELINE_SEED = 245_500_001;
export const D176_V4V3_VS_V4_SEED = 245_500_002;

export const D176_SOAK_SEEDS: readonly number[] = [
  D176_V4_VS_BASELINE_SEED,
  D176_V4V3_VS_V4_SEED,
] as const;

export const D176_SOLDIERS_PER_ARMY = 5_000;
export const D176_TOTAL_DIVISION_SOLDIERS = D176_SOLDIERS_PER_ARMY * 2;
export const D176_DEFAULT_MAX_TICKS = 2_400;
export const D176_DEFAULT_CHECKPOINT_TICK = 1_200;
export const D176_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D176_SNAPSHOT_INTERVAL_TICKS = 400;

export const D176_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D176_EXPECTED_ROUTER_V4_V3_DIGEST = '4e694aabcb43368f';
export const D176_V3_PARITY_SEED = 133_000_010;
export const D176_V3_PARITY_TICK = 200;
export const D176_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD176Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D176_SEED_MIN || seed > D176_SEED_MAX) {
    throw new RangeError(
      `D176 seed ${seed} is outside partition [${D176_SEED_MIN}, ${D176_SEED_MAX}]`,
    );
  }
  if (seed >= D176_ASTRA_FORBIDDEN_MIN && seed <= D176_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D176 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D176_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D176_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D176 seed ${seed} overlaps Antigravity partition`);
  }
}
