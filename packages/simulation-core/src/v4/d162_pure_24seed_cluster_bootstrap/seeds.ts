export const D162_SEED_MIN = 231_000_000;
export const D162_SEED_MAX = 231_999_999;

export const D162_SEEDS: readonly number[] = Object.freeze(
  Array.from({ length: 24 }, (_, i) => 231_500_001 + i),
);

export const D162_ASTRA_SEED_MIN = 67_000_000;
export const D162_ASTRA_SEED_MAX = 69_999_999;

export const D162_ANTIGRAVITY_SEED_MIN = 202_000_000;
export const D162_ANTIGRAVITY_SEED_MAX = 202_999_999;

export const D162_DEFAULT_MAX_TICKS = 1600;
export const D162_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D162_DEFAULT_BOOTSTRAP_REPLICATES = 10_000;
export const D162_BOOTSTRAP_SEED = 231_999_001;

export const D162_V3_PARITY_SEED = 133_000_010;
export const D162_V3_PARITY_TICK = 200;
export const D162_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD162Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D162_SEED_MIN || seed > D162_SEED_MAX) {
    throw new RangeError(
      `D162 seed ${seed} is outside partition [${D162_SEED_MIN}, ${D162_SEED_MAX}]`,
    );
  }
  if (seed >= D162_ASTRA_SEED_MIN && seed <= D162_ASTRA_SEED_MAX) {
    throw new RangeError(`D162 seed ${seed} overlaps Astra partition`);
  }
  if (seed >= D162_ANTIGRAVITY_SEED_MIN && seed <= D162_ANTIGRAVITY_SEED_MAX) {
    throw new RangeError(`D162 seed ${seed} overlaps Antigravity partition`);
  }
}
