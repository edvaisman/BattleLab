import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export const D180_DELIVERY_ID = 'd180-crossing-supply-combat-soak';
export const D180_SEED_MIN = 249_000_000;
export const D180_SEED_MAX = 249_999_999;

export const D180_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D180_ASTRA_FORBIDDEN_MAX = 69_999_999;
export const D180_ANTIGRAVITY_FORBIDDEN_MIN = 202_000_000;
export const D180_ANTIGRAVITY_FORBIDDEN_MAX = 202_999_999;

export const D180_CROSSING_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_crossing';
export const D180_SUPPLY_ARENA: D142TrueSymmetricArenaId = 'v4_true_symmetric_supply';

export const D180_ARENAS: readonly D142TrueSymmetricArenaId[] = [
  D180_CROSSING_ARENA,
  D180_SUPPLY_ARENA,
] as const;

export const D180_CROSSING_SEED = 249_500_001;
export const D180_SUPPLY_SEED = 249_500_002;

export const D180_SOAK_SEEDS: readonly number[] = [
  D180_CROSSING_SEED,
  D180_SUPPLY_SEED,
] as const;

export const D180_SOLDIERS_PER_ARMY = 5_000;
export const D180_TOTAL_DIVISION_SOLDIERS = D180_SOLDIERS_PER_ARMY * 2;
export const D180_DEFAULT_MAX_TICKS = 2_400;
export const D180_DEFAULT_CHECKPOINT_TICK = 1_200;
export const D180_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D180_SNAPSHOT_INTERVAL_TICKS = 400;

export const D180_EXPECTED_ROUTER_V4_DIGEST = 'd62f8badd72b860a';
export const D180_V3_PARITY_SEED = 133_000_010;
export const D180_V3_PARITY_TICK = 200;
export const D180_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD180Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D180_SEED_MIN || seed > D180_SEED_MAX) {
    throw new RangeError(
      `D180 seed ${seed} is outside partition [${D180_SEED_MIN}, ${D180_SEED_MAX}]`,
    );
  }
  if (seed >= D180_ASTRA_FORBIDDEN_MIN && seed <= D180_ASTRA_FORBIDDEN_MAX) {
    throw new RangeError(`D180 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D180_ANTIGRAVITY_FORBIDDEN_MIN && seed <= D180_ANTIGRAVITY_FORBIDDEN_MAX) {
    throw new RangeError(`D180 seed ${seed} overlaps Antigravity partition`);
  }
}
