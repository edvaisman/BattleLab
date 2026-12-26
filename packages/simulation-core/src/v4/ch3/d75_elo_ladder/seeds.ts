import type { D75Split } from './types';

export const D75_SEED_MIN = 143_000_000;
export const D75_SEED_MAX = 143_999_999;
export const D75_DEV_SEED_MIN = 143_000_000;
export const D75_DEV_SEED_MAX = 143_849_999;
export const D75_SEALED_SEED_MIN = 143_850_000;
export const D75_SEALED_SEED_MAX = 143_999_999;

// Explicitly forbidden Astra seed range (67,000,000 - 69,999,999).
export const ASTRA_SEED_MIN = 67_000_000;
export const ASTRA_SEED_MAX = 69_999_999;

export const DEFAULT_D75_DEV_SEEDS: readonly number[] = [
  143_001_011,
  143_017_023,
  143_041_037,
  143_089_053,
  143_137_071,
  143_211_097,
];

export const DEFAULT_D75_SEALED_SEEDS: readonly number[] = [
  143_851_019,
  143_887_031,
  143_917_047,
  143_947_061,
  143_977_079,
  143_991_093,
];

export function assertD75SeedInRange(seed: number, expectedSplit?: D75Split): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D75 seed must be an integer, got ${seed}`);
  }
  if (seed >= ASTRA_SEED_MIN && seed <= ASTRA_SEED_MAX) {
    throw new Error(`D75 seed ${seed} overlaps forbidden Astra range (${ASTRA_SEED_MIN}-${ASTRA_SEED_MAX})`);
  }
  if (seed < D75_SEED_MIN || seed > D75_SEED_MAX) {
    throw new Error(`D75 seed ${seed} out of assigned range (${D75_SEED_MIN}-${D75_SEED_MAX})`);
  }
  if (expectedSplit === 'dev' && (seed < D75_DEV_SEED_MIN || seed > D75_DEV_SEED_MAX)) {
    throw new Error(`D75 seed ${seed} is not in dev partition (${D75_DEV_SEED_MIN}-${D75_DEV_SEED_MAX})`);
  }
  if (expectedSplit === 'sealed' && (seed < D75_SEALED_SEED_MIN || seed > D75_SEALED_SEED_MAX)) {
    throw new Error(`D75 seed ${seed} is not in sealed partition (${D75_SEALED_SEED_MIN}-${D75_SEALED_SEED_MAX})`);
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
