export const D158_SEED_MIN = 227_000_000;
export const D158_SEED_MAX = 227_999_999;

export const D158_CONFIRMATION_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 227_500_001 + i,
);

export const D158_DEFAULT_MAX_TICKS = 1600;
export const D158_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D158_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D158_BOOTSTRAP_SEED = 227_999_001;
export const D158_POOLED_BOOTSTRAP_SEED = 227_999_002;

export const D158_ASTRA_SEED_MIN = 67_000_000;
export const D158_ASTRA_SEED_MAX = 69_999_999;

export const D158_V3_PARITY_SEED = 133_000_010;
export const D158_V3_PARITY_TICK = 200;
export const D158_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD158Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D158_SEED_MIN || seed > D158_SEED_MAX) {
    throw new RangeError(
      `D158 seed ${seed} is outside partition [${D158_SEED_MIN}, ${D158_SEED_MAX}]`,
    );
  }
  if (seed >= D158_ASTRA_SEED_MIN && seed <= D158_ASTRA_SEED_MAX) {
    throw new RangeError(`D158 seed ${seed} overlaps Astra partition`);
  }
}
