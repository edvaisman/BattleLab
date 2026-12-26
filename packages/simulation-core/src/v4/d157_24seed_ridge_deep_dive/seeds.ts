export const D157_SEED_MIN = 226_000_000;
export const D157_SEED_MAX = 226_999_999;

export const D157_DEEP_DIVE_SEEDS: readonly number[] = Array.from(
  { length: 24 },
  (_, i) => 226_500_001 + i,
);

export const D157_ARENA = 'v4_true_symmetric_ridge' as const;

export const D157_DEFAULT_MAX_TICKS = 1600;
export const D157_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D157_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D157_BOOTSTRAP_SEED = 226_999_001;

export const D157_ASTRA_SEED_MIN = 67_000_000;
export const D157_ASTRA_SEED_MAX = 69_999_999;

export const D157_V3_PARITY_SEED = 133_000_010;
export const D157_V3_PARITY_TICK = 200;
export const D157_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD157Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D157_SEED_MIN || seed > D157_SEED_MAX) {
    throw new RangeError(
      `D157 seed ${seed} is outside partition [${D157_SEED_MIN}, ${D157_SEED_MAX}]`,
    );
  }
  if (seed >= D157_ASTRA_SEED_MIN && seed <= D157_ASTRA_SEED_MAX) {
    throw new RangeError(`D157 seed ${seed} overlaps Astra partition`);
  }
}
