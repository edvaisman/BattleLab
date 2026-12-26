export const D146_SEED_MIN = 215_000_000;
export const D146_SEED_MAX = 215_999_999;

export const D146_CHAMPIONSHIP_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 215_500_001 + i,
);

export const D146_DEFAULT_MAX_TICKS = 1600;
export const D146_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D146_DEFAULT_BOOTSTRAP_REPLICATES = 1000;
export const D146_BOOTSTRAP_SEED = 215_999_001;

export const D146_ASTRA_SEED_MIN = 67_000_000;
export const D146_ASTRA_SEED_MAX = 69_999_999;

export const D146_V3_PARITY_SEED = 133_000_010;
export const D146_V3_PARITY_TICK = 200;
export const D146_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD146Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D146_SEED_MIN || seed > D146_SEED_MAX) {
    throw new RangeError(
      `D146 seed ${seed} is outside partition [${D146_SEED_MIN}, ${D146_SEED_MAX}]`,
    );
  }
  if (seed >= D146_ASTRA_SEED_MIN && seed <= D146_ASTRA_SEED_MAX) {
    throw new RangeError(`D146 seed ${seed} overlaps Astra partition`);
  }
}
