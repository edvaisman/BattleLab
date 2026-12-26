export const D167_SEED_MIN = 236_000_000;
export const D167_SEED_MAX = 236_999_999;

export const D167_ASTRA_SEED_MIN = 67_000_000;
export const D167_ASTRA_SEED_MAX = 69_999_999;
export const D167_ANTIGRAVITY_SEED_MIN = 202_000_000;
export const D167_ANTIGRAVITY_SEED_MAX = 202_999_999;

export const D167_SEEDS: readonly number[] = Object.freeze(
  Array.from({ length: 24 }, (_, idx) => 236_500_001 + idx),
);

export const D167_DEFAULT_MAX_TICKS = 1600;
export const D167_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D167_DEFAULT_BOOTSTRAP_REPLICATES = 10_000;
export const D167_BOOTSTRAP_SEED = 0xd167_b007;

export const D167_V3_PARITY_SEED = 42;
export const D167_V3_PARITY_TICK = 400;
export const D167_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD167Seed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new RangeError(`D167 seed must be an integer, got ${seed}`);
  }
  if (seed >= D167_ASTRA_SEED_MIN && seed <= D167_ASTRA_SEED_MAX) {
    throw new RangeError(`D167 seed ${seed} overlaps forbidden Astra namespace (67M-69.99M)`);
  }
  if (seed >= D167_ANTIGRAVITY_SEED_MIN && seed <= D167_ANTIGRAVITY_SEED_MAX) {
    throw new RangeError(`D167 seed ${seed} overlaps forbidden Antigravity namespace (202M)`);
  }
  if (seed < D167_SEED_MIN || seed > D167_SEED_MAX) {
    throw new RangeError(
      `D167 seed ${seed} outside sealed namespace [${D167_SEED_MIN}, ${D167_SEED_MAX}]`,
    );
  }
}
