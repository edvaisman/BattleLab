import type { D93CommanderId, D93Split, D93TheaterId } from './types.js';

export const D93_SEED_MIN = 161_000_000;
export const D93_SEED_MAX = 161_999_999;
export const D93_DEV_SEED_MIN = 161_000_000;
export const D93_DEV_SEED_MAX = 161_849_999;
export const D93_SEALED_SEED_MIN = 161_850_000;
export const D93_SEALED_SEED_MAX = 161_999_999;

export const ASTRA_RESERVED_SEED_MIN = 67_000_000;
export const ASTRA_RESERVED_SEED_MAX = 69_999_999;

export const D93_DEFAULT_MAX_TICKS = 1600;
export const D93_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D93_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

/**
 * Strictly DEV calibration seeds (disjoint from dev eval seeds and ALL sealed seeds).
 */
export const D93_DEFAULT_DEV_CALIBRATION_SEEDS: readonly number[] = [
  161_001_007,
  161_042_019,
  161_088_031,
  161_125_047,
];

/**
 * 3 distinct DEV evaluation seeds -> 3 theaters x 3 seeds x 6 pairs x 2 side-swaps = 108 matches.
 */
export const D93_DEFAULT_DEV_EVAL_SEEDS: readonly number[] = [
  161_310_103,
  161_420_209,
  161_530_317,
];

/**
 * 3 distinct SEALED evaluation seeds (final 15%: 161,850,000-161,999,999) -> 108 matches.
 * Total paired multi-seed tournament = 216 live matches.
 */
export const D93_DEFAULT_SEALED_EVAL_SEEDS: readonly number[] = [
  161_851_021,
  161_892_047,
  161_947_083,
];

export const D93_DEFAULT_THEATERS: readonly D93TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const D93_DEFAULT_COMMANDERS: readonly D93CommanderId[] = [
  'attention_memory_trained',
  'teacher_250k_trained',
  'distilled_45k_v3',
  'rules_baseline',
];

export function isD93AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD93SeedInSplit(seed: number, split: D93Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D93 seed must be an integer, got ${seed}`);
  }
  if (isD93AstraSeed(seed)) {
    throw new Error(`D93 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (split === 'dev') {
    if (seed < D93_DEV_SEED_MIN || seed > D93_DEV_SEED_MAX) {
      throw new Error(
        `D93 dev seed ${seed} outside [${D93_DEV_SEED_MIN}, ${D93_DEV_SEED_MAX}]`,
      );
    }
    return;
  }
  if (seed < D93_SEALED_SEED_MIN || seed > D93_SEALED_SEED_MAX) {
    throw new Error(
      `D93 sealed seed ${seed} outside [${D93_SEALED_SEED_MIN}, ${D93_SEALED_SEED_MAX}]`,
    );
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringHex(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hi = (h2 >>> 0).toString(16).padStart(8, '0');
  const lo = (h1 >>> 0).toString(16).padStart(8, '0');
  return hi + lo;
}
