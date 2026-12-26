export const D165_SEED_MIN = 234_000_000;
export const D165_SEED_MAX = 234_999_999;

export const D165_SEEDS: readonly number[] = Object.freeze(
  Array.from({ length: 12 }, (_, i) => 234_500_001 + i),
);

export const D165_ASTRA_SEED_MIN = 67_000_000;
export const D165_ASTRA_SEED_MAX = 69_999_999;

export const D165_ANTIGRAVITY_SEED_MIN = 202_000_000;
export const D165_ANTIGRAVITY_SEED_MAX = 202_999_999;

export const D165_DEFAULT_MAX_TICKS = 1600;
export const D165_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D165_DEFAULT_BOOTSTRAP_REPLICATES = 10_000;
export const D165_BOOTSTRAP_SEED = 234_999_001;

export const D165_V3_PARITY_SEED = 133_000_010;
export const D165_V3_PARITY_TICK = 200;
export const D165_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD165Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D165_SEED_MIN || seed > D165_SEED_MAX) {
    throw new RangeError(
      `D165 seed ${seed} is outside partition [${D165_SEED_MIN}, ${D165_SEED_MAX}]`,
    );
  }
  if (seed >= D165_ASTRA_SEED_MIN && seed <= D165_ASTRA_SEED_MAX) {
    throw new RangeError(`D165 seed ${seed} collides with Astra namespace [67M, 69.99M]`);
  }
  if (seed >= D165_ANTIGRAVITY_SEED_MIN && seed <= D165_ANTIGRAVITY_SEED_MAX) {
    throw new RangeError(`D165 seed ${seed} collides with Antigravity namespace [202M]`);
  }
}
