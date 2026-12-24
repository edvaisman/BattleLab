import type { D90CommanderId, D90Split, D90TheaterId } from './types.js';

export const D90_SEED_MIN = 158_000_000;
export const D90_SEED_MAX = 158_999_999;
export const D90_DEV_SEED_MIN = 158_000_000;
export const D90_DEV_SEED_MAX = 158_849_999;
export const D90_SEALED_SEED_MIN = 158_850_000;
export const D90_SEALED_SEED_MAX = 158_999_999;

export const ASTRA_RESERVED_SEED_MIN = 67_000_000;
export const ASTRA_RESERVED_SEED_MAX = 69_999_999;

export const D90_DEFAULT_MAX_TICKS = 1800;
export const D90_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export const D90_DEFAULT_DEV_CALIBRATION_SEEDS: readonly number[] = [
  158_001_003,
  158_042_017,
];

export const D90_DEFAULT_DEV_EVAL_SEEDS: readonly number[] = [
  158_310_103,
];

export const D90_DEFAULT_SEALED_EVAL_SEEDS: readonly number[] = [
  158_851_021,
];

export const D90_DEFAULT_THEATERS: readonly D90TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const D90_DEFAULT_COMMANDERS: readonly D90CommanderId[] = [
  'attention_memory_trained',
  'teacher_250k_trained',
  'distilled_45k_v2',
  'rules_baseline',
];

export function isD90AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD90SeedInSplit(seed: number, split: D90Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D90 seed must be an integer, got ${seed}`);
  }
  if (isD90AstraSeed(seed)) {
    throw new Error(`D90 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (split === 'dev') {
    if (seed < D90_DEV_SEED_MIN || seed > D90_DEV_SEED_MAX) {
      throw new Error(
        `D90 dev seed ${seed} outside [${D90_DEV_SEED_MIN}, ${D90_DEV_SEED_MAX}]`,
      );
    }
    return;
  }
  if (seed < D90_SEALED_SEED_MIN || seed > D90_SEALED_SEED_MAX) {
    throw new Error(
      `D90 sealed seed ${seed} outside [${D90_SEALED_SEED_MIN}, ${D90_SEALED_SEED_MAX}]`,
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
