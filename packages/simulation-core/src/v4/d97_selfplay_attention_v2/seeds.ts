import type { D97CommanderId, D97Split, D97TheaterId } from './types.js';

export const D97_SEED_MIN = 165_000_000;
export const D97_SEED_MAX = 165_999_999;
export const D97_DEV_SEED_MIN = 165_000_000;
export const D97_DEV_SEED_MAX = 165_849_999;
export const D97_DEV_ES_SEED_MIN = 165_000_000;
export const D97_DEV_ES_SEED_MAX = 165_499_999;
export const D97_SEALED_SEED_MIN = 165_850_000;
export const D97_SEALED_SEED_MAX = 165_999_999;

export const ASTRA_RESERVED_SEED_MIN = 67_000_000;
export const ASTRA_RESERVED_SEED_MAX = 69_999_999;

export const D97_DEFAULT_MAX_TICKS = 1600;
export const D97_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D97_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

/**
 * Strictly DEV Evolution Strategies seeds (165,000,000-165,499,999).
 * Disjoint from dev eval seeds and ALL sealed seeds.
 */
export const D97_DEFAULT_DEV_ES_SEEDS: readonly number[] = [
  165_011_007,
  165_053_019,
  165_097_031,
];

/**
 * Strictly DEV ES checkpoint-selection validation seeds (165,300,000-165,499,999).
 * Disjoint from ES training seeds, dev eval seeds, and ALL sealed seeds.
 */
export const D97_DEFAULT_DEV_VAL_SEEDS: readonly number[] = [
  165_311_013,
  165_367_029,
  165_419_041,
];

/**
 * 3 distinct DEV evaluation seeds -> 3 theaters x 3 seeds x 6 pairs x 2 side-swaps = 108 matches.
 */
export const D97_DEFAULT_DEV_EVAL_SEEDS: readonly number[] = [
  165_510_103,
  165_620_209,
  165_730_317,
];

/**
 * 3 distinct SEALED evaluation seeds (final 15%: 165,850,000-165,999,999) -> 108 matches.
 * Total paired multi-seed tournament = 216 live matches.
 */
export const D97_DEFAULT_SEALED_EVAL_SEEDS: readonly number[] = [
  165_851_021,
  165_892_047,
  165_947_083,
];

export const D97_DEFAULT_THEATERS: readonly D97TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const D97_DEFAULT_COMMANDERS: readonly D97CommanderId[] = [
  'attention_memory_v2',
  'attention_memory_trained',
  'distilled_45k_v3',
  'rules_baseline',
];

export function isD97AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD97EsSeed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D97 ES seed must be an integer, got ${seed}`);
  }
  if (isD97AstraSeed(seed)) {
    throw new Error(`D97 ES seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (seed < D97_DEV_ES_SEED_MIN || seed > D97_DEV_ES_SEED_MAX) {
    throw new Error(
      `D97 ES seed ${seed} outside allowed dev-only ES range [${D97_DEV_ES_SEED_MIN}, ${D97_DEV_ES_SEED_MAX}]`,
    );
  }
}

export function assertD97SeedInSplit(seed: number, split: D97Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D97 seed must be an integer, got ${seed}`);
  }
  if (isD97AstraSeed(seed)) {
    throw new Error(`D97 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (split === 'dev') {
    if (seed < D97_DEV_SEED_MIN || seed > D97_DEV_SEED_MAX) {
      throw new Error(
        `D97 dev seed ${seed} outside [${D97_DEV_SEED_MIN}, ${D97_DEV_SEED_MAX}]`,
      );
    }
    return;
  }
  if (seed < D97_SEALED_SEED_MIN || seed > D97_SEALED_SEED_MAX) {
    throw new Error(
      `D97 sealed seed ${seed} outside [${D97_SEALED_SEED_MIN}, ${D97_SEALED_SEED_MAX}]`,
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
