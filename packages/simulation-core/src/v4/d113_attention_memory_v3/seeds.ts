import type { D113CommanderId, D113Split, D97TheaterId } from './types.js';

export const D113_SEED_MIN = 181_000_000;
export const D113_SEED_MAX = 181_999_999;
export const D113_DEV_SEED_MIN = 181_000_000;
export const D113_DEV_SEED_MAX = 181_499_999;
export const D113_DEV_ES_SEED_MIN = 181_000_000;
export const D113_DEV_ES_SEED_MAX = 181_399_999;
export const D113_SEALED_SEED_MIN = 181_500_000;
export const D113_SEALED_SEED_MAX = 181_999_999;

export const ASTRA_RESERVED_SEED_MIN = 67_000_000;
export const ASTRA_RESERVED_SEED_MAX = 69_999_999;

export const D113_DEFAULT_MAX_TICKS = 1600;
export const D113_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D113_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;

/**
 * Strictly DEV Evolution Strategies seeds (181,000,000-181,249,999).
 * Disjoint from validation, dev eval, and ALL sealed seeds.
 */
export const D113_DEFAULT_DEV_ES_SEEDS: readonly number[] = [
  181_011_013,
  181_053_023,
  181_097_039,
  181_139_051,
  181_181_063,
  181_223_077,
];

/**
 * Strictly DEV checkpoint-selection validation seeds (181,250,000-181,399,999).
 * Disjoint from ES training seeds, dev eval seeds, and ALL sealed seeds.
 */
export const D113_DEFAULT_DEV_VAL_SEEDS: readonly number[] = [
  181_261_019,
  181_319_033,
];

/**
 * 3 distinct DEV evaluation seeds (181,400,000-181,499,999):
 * 3 theaters x 3 seeds x 10 pairs x 2 side-swaps = 180 live matches.
 */
export const D113_DEFAULT_DEV_EVAL_SEEDS: readonly number[] = [
  181_410_107,
  181_445_213,
  181_480_327,
];

/**
 * 3 distinct SEALED evaluation seeds (181,500,000-181,999,999):
 * 3 theaters x 3 seeds x 10 pairs x 2 side-swaps = 180 live matches.
 * Total paired multi-seed tournament = 360 live matches.
 */
export const D113_DEFAULT_SEALED_EVAL_SEEDS: readonly number[] = [
  181_551_029,
  181_722_043,
  181_897_079,
];

export const D113_DEFAULT_THEATERS: readonly D97TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const D113_DEFAULT_COMMANDERS: readonly D113CommanderId[] = [
  'attention_memory_v3',
  'attention_memory_v2',
  'attention_memory_trained',
  'distilled_45k_v3',
  'rules_baseline',
];

export function isD113AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD113EsSeed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D113 ES seed must be an integer, got ${seed}`);
  }
  if (isD113AstraSeed(seed)) {
    throw new Error(`D113 ES seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (seed < D113_DEV_ES_SEED_MIN || seed > D113_DEV_ES_SEED_MAX) {
    throw new Error(
      `D113 ES seed ${seed} outside allowed dev-only ES range [${D113_DEV_ES_SEED_MIN}, ${D113_DEV_ES_SEED_MAX}]`,
    );
  }
}

export function assertD113SeedInSplit(seed: number, split: D113Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D113 seed must be an integer, got ${seed}`);
  }
  if (isD113AstraSeed(seed)) {
    throw new Error(`D113 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (split === 'dev') {
    if (seed < D113_DEV_SEED_MIN || seed > D113_DEV_SEED_MAX) {
      throw new Error(
        `D113 dev seed ${seed} outside [${D113_DEV_SEED_MIN}, ${D113_DEV_SEED_MAX}]`,
      );
    }
    return;
  }
  if (seed < D113_SEALED_SEED_MIN || seed > D113_SEALED_SEED_MAX) {
    throw new Error(
      `D113 sealed seed ${seed} outside [${D113_SEALED_SEED_MIN}, ${D113_SEALED_SEED_MAX}]`,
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
