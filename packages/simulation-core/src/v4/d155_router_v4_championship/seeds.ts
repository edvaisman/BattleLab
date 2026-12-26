export const D155_SEED_MIN = 224_000_000;
export const D155_SEED_MAX = 224_999_999;

export const D155_CHAMPIONSHIP_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 224_500_001 + i,
);

export const D155_DEFAULT_MAX_TICKS = 1600;
export const D155_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D155_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D155_BOOTSTRAP_SEED = 224_999_001;

export const D155_ASTRA_SEED_MIN = 67_000_000;
export const D155_ASTRA_SEED_MAX = 69_999_999;

export const D155_V3_PARITY_SEED = 133_000_010;
export const D155_V3_PARITY_TICK = 200;
export const D155_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD155Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D155_SEED_MIN || seed > D155_SEED_MAX) {
    throw new RangeError(
      `D155 seed ${seed} is outside partition [${D155_SEED_MIN}, ${D155_SEED_MAX}]`,
    );
  }
  if (seed >= D155_ASTRA_SEED_MIN && seed <= D155_ASTRA_SEED_MAX) {
    throw new RangeError(`D155 seed ${seed} overlaps Astra partition`);
  }
}
