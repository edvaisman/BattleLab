export const D154_SEED_MIN = 223_000_000;
export const D154_SEED_MAX = 223_999_999;

export const D154_CHAMPIONSHIP_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 223_500_001 + i,
);

export const D154_DEFAULT_MAX_TICKS = 1600;
export const D154_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D154_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D154_BOOTSTRAP_SEED = 223_999_001;

export const D154_ASTRA_SEED_MIN = 67_000_000;
export const D154_ASTRA_SEED_MAX = 69_999_999;

export const D154_V3_PARITY_SEED = 133_000_010;
export const D154_V3_PARITY_TICK = 200;
export const D154_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD154Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D154_SEED_MIN || seed > D154_SEED_MAX) {
    throw new RangeError(
      `D154 seed ${seed} is outside partition [${D154_SEED_MIN}, ${D154_SEED_MAX}]`,
    );
  }
  if (seed >= D154_ASTRA_SEED_MIN && seed <= D154_ASTRA_SEED_MAX) {
    throw new RangeError(`D154 seed ${seed} overlaps Astra partition`);
  }
}
