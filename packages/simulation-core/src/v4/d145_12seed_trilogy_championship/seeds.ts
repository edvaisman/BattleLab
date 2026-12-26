export const D145_SEED_MIN = 214_000_000;
export const D145_SEED_MAX = 214_999_999;

export const D145_TOURNAMENT_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 214_500_001 + i,
);

export const D145_DEFAULT_MAX_TICKS = 1600;
export const D145_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D145_V3_PARITY_SEED = 133_000_010;
export const D145_V3_PARITY_TICK = 200;
export const D145_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD145Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D145_SEED_MIN || seed > D145_SEED_MAX) {
    throw new RangeError(
      `D145 seed ${seed} is outside partition [${D145_SEED_MIN}, ${D145_SEED_MAX}]`,
    );
  }
}
