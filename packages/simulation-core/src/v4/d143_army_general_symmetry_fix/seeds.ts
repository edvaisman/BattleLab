export const D143_SEED_MIN = 212_000_000;
export const D143_SEED_MAX = 212_999_999;

export const D143_AUDIT_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 212_500_001 + i,
);

export const D143_TICKS = 1600;
export const D143_V3_PARITY_SEED = 133_000_010;
export const D143_V3_PARITY_TICK = 200;
export const D143_V3_PARITY_EXPECTED = '261fe2f9743dce02';
