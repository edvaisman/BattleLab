import {
  ASTRA_RESERVED_SEED_MAX,
  ASTRA_RESERVED_SEED_MIN,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import type { D130CommanderId, D97TheaterId } from './types.js';

export const D130_SEED_MIN = 198_000_000;
export const D130_SEED_MAX = 198_999_999;
export const D130_SEALED_SEED_MIN = 198_500_000;
export const D130_SEALED_SEED_MAX = 198_999_999;

export const D130_DEFAULT_MAX_TICKS = 1600;
export const D130_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D130_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;
export const D130_BOOTSTRAP_SEED = 198_093_999;

/**
 * 6 independent sealed evaluation seeds in 198,500,000-198,999,999:
 * 6 seeds x 3 theaters x 10 unique pairs x 2 side-swaps = 360 live 1,600-tick matches.
 */
export const D130_SEALED_EVAL_SEEDS: readonly number[] = [
  198_500_001,
  198_500_002,
  198_500_003,
  198_500_004,
  198_500_005,
  198_500_006,
];

export const D130_COMMANDERS: readonly D130CommanderId[] = [
  'theater_meta_router_v2',
  'attention_memory_v3',
  'attention_memory_v2',
  'rules_baseline',
  'theater_meta_router_v1',
];

export const D130_THEATERS: readonly D97TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export function isD130AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD130SealedSeed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D130 seed must be an integer, got ${seed}`);
  }
  if (isD130AstraSeed(seed)) {
    throw new Error(`D130 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (seed < D130_SEALED_SEED_MIN || seed > D130_SEALED_SEED_MAX) {
    throw new Error(
      `D130 sealed seed ${seed} outside [${D130_SEALED_SEED_MIN}, ${D130_SEALED_SEED_MAX}]`,
    );
  }
}

export { hashStringHex, mulberry32 };
