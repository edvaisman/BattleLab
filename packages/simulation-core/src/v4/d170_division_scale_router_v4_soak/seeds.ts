import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D170_DELIVERY_ID = 'd170-division-scale-router-v4-soak';
export const D170_SEED_MIN = 239_000_000;
export const D170_SEED_MAX = 239_999_999;

export const D170_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D170_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D170_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D170_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D170_ARENA_SEEDS: Readonly<Record<D142TrueSymmetricArenaId, number>> = Object.freeze({
  v4_true_symmetric_crossing: 239_500_001,
  v4_true_symmetric_ridge: 239_500_002,
  v4_true_symmetric_supply: 239_500_003,
});

export const D170_SOAK_SEEDS: readonly number[] = [
  D170_ARENA_SEEDS.v4_true_symmetric_crossing,
  D170_ARENA_SEEDS.v4_true_symmetric_ridge,
  D170_ARENA_SEEDS.v4_true_symmetric_supply,
] as const;

export const D170_SOLDIERS_PER_ARMY = 5_000;
export const D170_TOTAL_DIVISION_SOLDIERS = D170_SOLDIERS_PER_ARMY * 2;
export const D170_DEFAULT_MAX_TICKS = 400;
export const D170_DEFAULT_CHECKPOINT_TICK = 200;
export const D170_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D170_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D170_V3_PARITY_SEED = 133_000_010;
export const D170_V3_PARITY_TICK = 200;
export const D170_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD170Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D170_SEED_MIN || seed > D170_SEED_MAX) {
    throw new RangeError(
      `D170 seed ${seed} is outside partition [${D170_SEED_MIN}, ${D170_SEED_MAX}]`,
    );
  }
  if (seed >= D170_ASTRA_FORBIDDEN_MIN && seed <= D170_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D170 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D170_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D170_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D170 seed ${seed} overlaps Antigravity partition`);
  }
}
