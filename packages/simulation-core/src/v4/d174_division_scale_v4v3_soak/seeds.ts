import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D174_DELIVERY_ID = 'd174-division-scale-v4v3-soak';
export const D174_SEED_MIN = 243_000_000;
export const D174_SEED_MAX = 243_999_999;

export const D174_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D174_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D174_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D174_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D174_ARENA_SEEDS: Readonly<Record<D142TrueSymmetricArenaId, number>> = Object.freeze({
  v4_true_symmetric_crossing: 243_500_001,
  v4_true_symmetric_ridge: 243_500_002,
  v4_true_symmetric_supply: 243_500_003,
});

export const D174_RIDGE_H2H_SEED = 243_500_004;

export const D174_SOAK_SEEDS: readonly number[] = [
  D174_ARENA_SEEDS.v4_true_symmetric_crossing,
  D174_ARENA_SEEDS.v4_true_symmetric_ridge,
  D174_ARENA_SEEDS.v4_true_symmetric_supply,
  D174_RIDGE_H2H_SEED,
] as const;

export const D174_SOLDIERS_PER_ARMY = 5_000;
export const D174_TOTAL_DIVISION_SOLDIERS = D174_SOLDIERS_PER_ARMY * 2;
export const D174_DEFAULT_MAX_TICKS = 400;
export const D174_DEFAULT_CHECKPOINT_TICK = 200;
export const D174_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D174_EXPECTED_ROUTER_V4_V3_DIGEST = '4e694aabcb43368f';
export const D174_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D174_V3_PARITY_SEED = 133_000_010;
export const D174_V3_PARITY_TICK = 200;
export const D174_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD174Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D174_SEED_MIN || seed > D174_SEED_MAX) {
    throw new RangeError(
      `D174 seed ${seed} is outside partition [${D174_SEED_MIN}, ${D174_SEED_MAX}]`,
    );
  }
  if (seed >= D174_ASTRA_FORBIDDEN_MIN && seed <= D174_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D174 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D174_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D174_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D174 seed ${seed} overlaps Antigravity partition`);
  }
}
