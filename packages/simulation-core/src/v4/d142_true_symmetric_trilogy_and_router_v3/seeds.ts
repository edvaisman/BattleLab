export const D142_SEED_MIN = 211_000_000;
export const D142_SEED_MAX = 211_999_999;

export const D142_AUDIT_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 211_500_001 + i,
);

export const D142_TOURNAMENT_SEEDS: readonly number[] = Array.from(
  { length: 6 },
  (_, i) => 211_600_001 + i,
);

export const D142_DEFAULT_MAX_TICKS = 1600;
export const D142_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D142_V3_PARITY_SEED = 133_000_010;
export const D142_V3_PARITY_TICK = 200;
export const D142_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

export function assertD142Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D142_SEED_MIN || seed > D142_SEED_MAX) {
    throw new RangeError(
      `D142 seed ${seed} is outside partition [${D142_SEED_MIN}, ${D142_SEED_MAX}]`,
    );
  }
}
