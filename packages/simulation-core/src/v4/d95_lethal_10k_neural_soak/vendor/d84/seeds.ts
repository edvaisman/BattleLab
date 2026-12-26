import type { D84Split } from './types.js';

export const D84_SEED_MIN = 152_000_000;
export const D84_SEED_MAX = 152_999_999;
export const D84_DEV_SEED_MIN = 152_000_000;
export const D84_DEV_SEED_MAX = 152_849_999;
export const D84_SEALED_SEED_MIN = 152_850_000;
export const D84_SEALED_SEED_MAX = 152_999_999;

// Explicitly forbidden Astra seed range (67,000,000 - 69,999,999).
export const ASTRA_SEED_MIN = 67_000_000;
export const ASTRA_SEED_MAX = 69_999_999;

// Disjoint dev-only seeds used exclusively for training.
export const DEFAULT_D84_TRAIN_SEEDS: readonly number[] = [
  152_101_003,
  152_143_017,
  152_219_029,
  152_311_041,
  152_409_059,
  152_517_073,
];

// Disjoint dev seeds used for dev Elo evaluation.
export const DEFAULT_D84_DEV_SEEDS: readonly number[] = [
  152_001_011,
  152_017_023,
  152_041_037,
  152_089_053,
  152_637_071,
  152_711_097,
];

// Sealed seeds (final 15% of 152M-152.99M) - NEVER used during training.
export const DEFAULT_D84_SEALED_SEEDS: readonly number[] = [
  152_851_019,
  152_887_031,
  152_917_047,
  152_947_061,
  152_977_079,
  152_991_093,
];

export function assertD84SeedInRange(seed: number, expectedSplit?: D84Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D84 seed must be an integer, got ${seed}`);
  }
  if (seed >= ASTRA_SEED_MIN && seed <= ASTRA_SEED_MAX) {
    throw new Error(`D84 seed ${seed} overlaps forbidden Astra range (${ASTRA_SEED_MIN}-${ASTRA_SEED_MAX})`);
  }
  if (seed < D84_SEED_MIN || seed > D84_SEED_MAX) {
    throw new Error(`D84 seed ${seed} out of assigned range (${D84_SEED_MIN}-${D84_SEED_MAX})`);
  }
  if (expectedSplit === 'dev' && (seed < D84_DEV_SEED_MIN || seed > D84_DEV_SEED_MAX)) {
    throw new Error(`D84 seed ${seed} is not in dev partition (${D84_DEV_SEED_MIN}-${D84_DEV_SEED_MAX})`);
  }
  if (expectedSplit === 'sealed' && (seed < D84_SEALED_SEED_MIN || seed > D84_SEALED_SEED_MAX)) {
    throw new Error(`D84 seed ${seed} is not in sealed partition (${D84_SEALED_SEED_MIN}-${D84_SEALED_SEED_MAX})`);
  }
}

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringHex(input: string): string {
  // Deterministic 64-bit FNV-1a encoded as 16 lowercase hex chars (browser-safe, no node:crypto).
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + ((i << 5) | (i >>> 27));
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  h1 ^= h2 >>> 13;
  h2 ^= h1 >>> 16;
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function deriveSubSeed(baseSeed: number, salt: string): number {
  const hex = hashStringHex(`${baseSeed}:${salt}`);
  return parseInt(hex.slice(0, 8), 16) >>> 0;
}
