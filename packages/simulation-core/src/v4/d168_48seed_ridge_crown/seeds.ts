export const D168_SEED_MIN = 237_000_000;
export const D168_SEED_MAX = 237_999_999;

export const D168_SEEDS: readonly number[] = Object.freeze(
  Array.from({ length: 48 }, (_, i) => 237_500_001 + i),
);

export const D168_BOOTSTRAP_SEED = 237_999_001;
export const D168_DEFAULT_BOOTSTRAP_REPLICATES = 10_000;
export const D168_DEFAULT_MAX_TICKS = 1_600;
export const D168_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D168_V3_PARITY_SEED = 133_000_010;
export const D168_V3_PARITY_TICK = 200;
export const D168_V3_PARITY_EXPECTED_DIGEST = '261fe2f9743dce02';

// Sealed D165 Ridge H2H reference (12 seeds 234500001..234500012, n=24 matches)
export const D165_RIDGE_H2H_REFERENCE = Object.freeze({
  seedsCount: 12,
  matches: 24,
  v4v3Wins: 11,
  draws: 7,
  v4Wins: 6,
  seat0Wins: 8,
  seat1Wins: 9,
});

export function assertD168Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D168_SEED_MIN || seed > D168_SEED_MAX) {
    throw new Error(
      `D168 seed ${String(seed)} outside sealed namespace ${D168_SEED_MIN}..${D168_SEED_MAX}`,
    );
  }
  if (seed >= 67_000_000 && seed <= 69_999_999) {
    throw new Error(`D168 seed ${String(seed)} collides with Astra namespace`);
  }
  if (seed >= 202_000_000 && seed <= 202_999_999) {
    throw new Error(`D168 seed ${String(seed)} collides with Antigravity namespace`);
  }
}
