/**
 * Deterministic PRNG and strict seed partition guards for Delivery 56.
 * Assigned range ONLY: 124,000,000 – 124,999,999
 * - Dev/selection (85%): 124,000,000 – 124,849,999
 * - Sealed final eval (15%): 124,850,000 – 124,999,999
 * NEVER touches Astra's 67M–69.99M.
 */
import type { SeedPartition } from './types.js';

export const D56_SEED_MIN = 124_000_000;
export const D56_SEED_MAX = 124_999_999;
export const D56_DEV_SEED_MIN = 124_000_000;
export const D56_DEV_SEED_MAX = 124_849_999;
export const D56_SEALED_SEED_MIN = 124_850_000;
export const D56_SEALED_SEED_MAX = 124_999_999;

export function assertSeedInRange(seed: number, partition?: SeedPartition): void {
  if (!Number.isInteger(seed) || seed < D56_SEED_MIN || seed > D56_SEED_MAX) {
    throw new RangeError(
      `D56 seed ${seed} is outside allowed range [${D56_SEED_MIN}, ${D56_SEED_MAX}]`,
    );
  }
  if (partition === 'dev' && (seed < D56_DEV_SEED_MIN || seed > D56_DEV_SEED_MAX)) {
    throw new RangeError(
      `D56 dev seed ${seed} is outside dev partition [${D56_DEV_SEED_MIN}, ${D56_DEV_SEED_MAX}]`,
    );
  }
  if (partition === 'sealed' && (seed < D56_SEALED_SEED_MIN || seed > D56_SEALED_SEED_MAX)) {
    throw new RangeError(
      `D56 sealed seed ${seed} is outside sealed partition [${D56_SEALED_SEED_MIN}, ${D56_SEALED_SEED_MAX}]`,
    );
  }
}

/** Mulberry32 deterministic PRNG with exportable/restorable 32-bit state. */
export class SeededRng {
  public state: number;

  constructor(seed: number) {
    assertSeedInRange(seed);
    this.state = seed >>> 0;
  }

  public static fromRawState(rawState: number): SeededRng {
    const rng = Object.create(SeededRng.prototype) as SeededRng;
    rng.state = rawState >>> 0;
    return rng;
  }

  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public gaussian(): number {
    // Box-Muller transform
    const u1 = Math.max(this.next(), 1e-12);
    const u2 = this.next();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  }

  public int(minInclusive: number, maxExclusive: number): number {
    return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive));
  }
}
