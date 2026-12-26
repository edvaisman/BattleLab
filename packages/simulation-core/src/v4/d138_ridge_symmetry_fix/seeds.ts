export const D138_SEED_MIN = 207_000_000;
export const D138_SEED_MAX = 207_999_999;

export const D138_SEALED_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 207_500_001 + i,
);

export const D138_DEFAULT_MAX_TICKS = 1600;
export const D138_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D138_V3_PARITY_SEED = 133_000_010;
export const D138_V3_PARITY_TICK = 200;
export const D138_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD138Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D138_SEED_MIN || seed > D138_SEED_MAX) {
    throw new RangeError(
      `D138 seed ${seed} is outside partition [${D138_SEED_MIN}, ${D138_SEED_MAX}]`,
    );
  }
}
