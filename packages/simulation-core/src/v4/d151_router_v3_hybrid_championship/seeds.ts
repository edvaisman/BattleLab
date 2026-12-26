export const D151_SEED_MIN = 220_000_000;
export const D151_SEED_MAX = 220_999_999;

export const D151_CHAMPIONSHIP_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 220_500_001 + i,
);

export const D151_DEFAULT_MAX_TICKS = 1600;
export const D151_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D151_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D151_BOOTSTRAP_SEED = 220_999_001;

export const D151_ASTRA_SEED_MIN = 67_000_000;
export const D151_ASTRA_SEED_MAX = 69_999_999;

export const D151_V3_PARITY_SEED = 133_000_010;
export const D151_V3_PARITY_TICK = 200;
export const D151_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD151Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D151_SEED_MIN || seed > D151_SEED_MAX) {
    throw new RangeError(
      `D151 seed ${seed} is outside partition [${D151_SEED_MIN}, ${D151_SEED_MAX}]`,
    );
  }
  if (seed >= D151_ASTRA_SEED_MIN && seed <= D151_ASTRA_SEED_MAX) {
    throw new RangeError(`D151 seed ${seed} overlaps Astra partition`);
  }
}
